// Tessera: drag-and-drop 8x8 block puzzle on the Family Arcade kit, drawn as a Byzantine mosaic floor.
// Rules live in ./logic.js (unit-tested); this file does layout, input, rendering, sound and saving.
// Colours come from the CSS tokens in style.css (light limestone / dark candlelit basilica).
import config from './arcade.config.js';
import { bootArcade } from './shared/arcade.js';
import {
  SIZE, PIECES, canPlace, clampPos, nearestFit, pieceFits, previewLines, comboLabel,
  newGame, applyMove, canUndo, undo, isStuck, serialize, deserialize, snapTarget, streakHint, describePiece
} from './logic.js';

const kit = bootArcade(config);
const { ui, audio, fx, scores, store } = kit;
const canvas = document.getElementById('game');
const stage = document.getElementById('stage');
const undoBtn = document.getElementById('btn-undo');
const statusEl = document.getElementById('status');

const H = 720;
const STUCK_DELAY = 1.6; // seconds the "No room" plaque shows before the game-over screen
const CLEAR_TIME = 0.5; // gold-leaf flash per tile
const FD = '"Cinzel", "Times New Roman", Georgia, serif';
const FU = '"Alegreya Sans", "Gill Sans", "Segoe UI", system-ui, sans-serif';

// ---------------------------------------------------------------- theme + preferences

const media = (q) => (typeof matchMedia === 'function' ? matchMedia(q) : { matches: false, addEventListener() {} });
const darkQ = media('(prefers-color-scheme: dark)');
const motionQ = media('(prefers-reduced-motion: reduce)');
const coarseQ = media('(pointer: coarse)');
let RM = motionQ.matches;

function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  return {
    id: darkQ.matches ? 'dark' : 'light',
    bg: v('--bg'), bg2: v('--bg-2'), surface: v('--surface'), text: v('--text'), muted: v('--muted'), line: v('--line'),
    accent: v('--accent'), onAccent: v('--on-accent'), accent3: v('--accent-3'), danger: v('--danger'), scrim: v('--scrim'), shadow: v('--shadow'),
    gold: v('--gold'), onGold: v('--on-gold'), goldHi: v('--gold-hi'), goldDeep: v('--gold-deep'), grout: v('--grout'), floor: v('--floor'), floor2: v('--floor-2'),
    niche: v('--niche'), nicheEdge: v('--niche-edge'), band: v('--band'), bandLine: v('--band-line'), rim: v('--rim'), sinopia: v('--sinopia'),
    tiles: [null, ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => v(`--t${i}`))]
  };
}
let T = readTheme();
let staticKey = '';
darkQ.addEventListener?.('change', () => {
  T = readTheme();
  staticKey = '';
});
motionQ.addEventListener?.('change', (e) => (RM = e.matches));
document.fonts?.ready?.then(() => (staticKey = ''));

// ---------------------------------------------------------------- state

let game = null; // logic state (see logic.js newGame)
let state = 'playing'; // playing | stuck | over
let stuckTimer = 0;
let layout = null;
let held = null; // pointer drag: { slot, id, x, y, sx, sy, type, moved, pid }
let selected = -1; // tray slot picked with keyboard or tap
let cursor = { r: 2, c: 2 }; // top-left of the selected piece on the board
let hoverBoard = false;
let lastPointer = 'mouse';
const pops = new Map(); // board index -> age (a tile settling into the bed)
let clearing = []; // tiles flashing to gold leaf after a line clear
let returning = null; // a dropped piece sliding back to its niche { slot, id, x, y, cell, t }
let texts = []; // floating labels (+12, Double!, New best!)
let comboFlash = 0;
let bestFlash = 0;
let bestAtStart = 0;
let celebratedBest = false;
let scoreShown = 0;
let time = 0;
let lastUndoLabel = '';

let engine = null; // assigned below (createEngine calls onResize/render once before returning)
engine = kit.createEngine({ canvas, container: stage, height: H, minAspect: 0.6, maxAspect: 1.7, update, render, onResize: relayout });
const input = kit.createInput({
  element: canvas,
  keys: {
    pick1: ['Digit1', 'Numpad1'],
    pick2: ['Digit2', 'Numpad2'],
    pick3: ['Digit3', 'Numpad3'],
    enter: ['Enter', 'NumpadEnter'],
    drop: ['Space'],
    left: ['ArrowLeft', 'KeyA'],
    right: ['ArrowRight', 'KeyD'],
    up: ['ArrowUp', 'KeyW'],
    down: ['ArrowDown', 'KeyS'],
    undo: ['KeyU', 'Backspace', 'KeyZ']
  },
  toLogical: engine.toLogical,
  isBlocked: () => ui.isBlocking() || ui.paused
});
const blocked = () => ui.isBlocking() || ui.paused;

// ---------------------------------------------------------------- feedback helpers

function announce(msg) {
  if (!statusEl || !msg) return;
  // Re-setting identical text is not re-read by some screen readers; nudge it.
  statusEl.textContent = statusEl.textContent === msg ? `${msg} ` : msg;
}

/** A light haptic tap on phones that support it (follows the sound switch). */
function buzz(pattern) {
  if (lastPointer !== 'touch' || audio.isMuted() || typeof navigator === 'undefined' || !navigator.vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* not allowed here */
  }
}

function floatText(x, y, text, { size = 24, color = T.text, life = 0.9, vy = -50, pop = false } = {}) {
  texts.push({ x, y, text, size, color, life, max: life, vy: RM ? 0 : vy, pop: pop && !RM });
}

// ---------------------------------------------------------------- layout

function computeLayout(W) {
  if (W < H * 1.05) {
    // Portrait: score panel, mosaic floor, three niches underneath.
    const f = 10;
    const B = Math.min(W - 24 - 2 * f, 468);
    const bx = (W - B) / 2;
    const hud = { x: bx - f, y: 6, w: B + 2 * f, h: 88, band: 11 };
    const by = hud.y + hud.h + 14 + f;
    const ty = by + B + f + 10;
    const th = H - ty - 8;
    const sw = (B + 2 * f) / 3;
    return {
      portrait: true,
      f,
      board: { x: bx, y: by, size: B, cell: B / SIZE },
      hud,
      slots: [0, 1, 2].map((i) => ({ x: bx - f + i * sw, y: ty, w: sw, h: th })),
      undo: { x: W / 2, y: hud.y + hud.h / 2 }
    };
  }
  // Landscape: the floor on the left, score panel + niches on the right.
  const f = 14;
  const pad = 16;
  const gap = 26;
  const CW = Math.min(340, Math.max(250, W * 0.3));
  const B = Math.min(H - 2 * (pad + f), W - CW - 2 * pad - 2 * f - gap);
  const total = B + 2 * f + gap + CW;
  const bx = (W - total) / 2 + f;
  const by = (H - B) / 2;
  const cx = bx + B + f + gap;
  const hud = { x: cx, y: by - f, w: CW, h: 180, band: 15 };
  const ty = hud.y + hud.h + 12;
  const sh = (by + B + f - ty) / 3;
  return {
    portrait: false,
    f,
    board: { x: bx, y: by, size: B, cell: B / SIZE },
    hud,
    slots: [0, 1, 2].map((i) => ({ x: cx, y: ty + i * sh, w: CW, h: sh })),
    undo: { x: cx + CW - hud.band - 70, y: hud.y + 136 }
  };
}

function relayout(view = engine.view) {
  layout = computeLayout(view.width);
  staticKey = '';
  placeUndoButton();
}

/** Position the DOM Undo button over the score panel (CSS px inside #stage). */
function placeUndoButton() {
  if (!undoBtn || !layout || !engine) return;
  const r = canvas.getBoundingClientRect();
  const s = r.width / engine.view.width || 1;
  undoBtn.style.left = `${canvas.offsetLeft + layout.undo.x * s}px`;
  undoBtn.style.top = `${canvas.offsetTop + layout.undo.y * s}px`;
}
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => requestAnimationFrame(placeUndoButton)).observe(canvas);

function updateUndoButton() {
  if (!undoBtn || !game) return;
  const pro = game.mode === 'pro';
  undoBtn.hidden = pro;
  if (pro) return;
  const label = `${game.undoLeft}|${canUndo(game) && state !== 'over'}|${state}`;
  if (label === lastUndoLabel) return;
  lastUndoLabel = label;
  undoBtn.disabled = !(canUndo(game) && state !== 'over');
  undoBtn.querySelector('.undo-count').textContent = String(game.undoLeft);
  undoBtn.setAttribute('aria-label', `Undo last move (${game.undoLeft} left)`);
  undoBtn.classList.toggle('pulse', state === 'stuck' && canUndo(game));
}

// ---------------------------------------------------------------- game flow

const saveKey = (mode) => `save:${mode}`;
function save() {
  if (game && state !== 'over') store.setJSON(saveKey(game.mode), serialize(game));
}

function enterState() {
  state = isStuck(game.board, game.tray) ? 'stuck' : 'playing';
  stuckTimer = 0;
}

function resetTransient() {
  held = null;
  selected = -1;
  hoverBoard = false;
  pops.clear();
  clearing = [];
  returning = null;
  texts = [];
  comboFlash = 0;
  bestFlash = 0;
  fx.clear();
  lastUndoLabel = '';
}

function startBestTracking() {
  bestAtStart = scores.getBest(game.mode) ?? 0;
  celebratedBest = bestAtStart > 0 && game.score > bestAtStart; // a resumed game already past it
  scoreShown = game.score;
}

function startNew() {
  resetTransient();
  game = newGame(ui.mode);
  enterState();
  save();
  startBestTracking();
  audio.sfx.start();
  updateUndoButton();
  announce(`New ${game.mode === 'pro' ? 'Pro' : 'Kid'} game. ${trayWords()}`);
}

/** Resume this mode's saved game, or start a new one. */
function loadOrStart() {
  resetTransient();
  const saved = deserialize(store.getJSON(saveKey(ui.mode)));
  if (saved && saved.mode === ui.mode) {
    game = saved;
    enterState();
  } else {
    game = newGame(ui.mode);
    enterState();
    save();
  }
  startBestTracking();
  if (engine.paused) engine.resume();
  updateUndoButton();
}

function trayWords() {
  const parts = game.tray.map((id, i) => (id ? `${i + 1}: ${describePiece(PIECES[id])}` : null)).filter(Boolean);
  return parts.length ? `Pieces ${parts.join(', ')}.` : '';
}

function finish(reason = 'stuck') {
  if (state === 'over') return;
  state = 'over';
  held = null;
  selected = -1;
  store.remove(saveKey(game.mode));
  const result = scores.submit(game.score, game.mode);
  result.isNew ? audio.sfx.highScore() : audio.sfx.gameOver();
  if (result.isNew) buzz([20, 40, 20, 40, 60]);
  updateUndoButton();
  const details = [];
  if (reason === 'stuck') details.push(['Why', 'No piece fits']);
  details.push(['Lines cleared', game.lines], ['Best combo', game.bestStreak ? `x${game.bestStreak}` : '—'], ['Pieces placed', game.moves]);
  ui.showGameOver({
    score: game.score,
    best: result.best,
    isNew: result.isNew,
    title: reason === 'stuck' ? 'No more room!' : 'Game over',
    details,
    onPlayAgain: startNew
  });
}

// ---------------------------------------------------------------- moves

const cellCenter = (r, c) => ({ x: layout.board.x + (c + 0.5) * layout.board.cell, y: layout.board.y + (r + 0.5) * layout.board.cell });

function tryPlace(slot, row, col) {
  if (state !== 'playing') return false;
  const prevMode = game.mode;
  const res = applyMove(game, slot, row, col);
  if (!res) {
    invalid();
    return false;
  }
  game = res.state;
  selected = -1;
  held = null;
  if (!RM) for (const { r, c } of res.placed) pops.set(r * SIZE + c, 0);

  // Sound + touch: a clean set into the mortar.
  audio.tone({ freq: 300 + res.piece.cells.length * 20, to: 220, dur: 0.08, type: 'triangle', vol: 0.3 });
  audio.noise({ dur: 0.06, vol: 0.12, filter: 2200 });
  buzz(res.n > 0 ? [14, 30, 22] : 8);
  const mid = res.placed.reduce((a, p) => ({ r: a.r + p.r / res.placed.length, c: a.c + p.c / res.placed.length }), { r: 0, c: 0 });
  const at = cellCenter(mid.r, mid.c);
  const words = [];
  if (res.n > 0) {
    const power = res.n * res.streak; // bigger for multi-line AND chains
    if (!RM) {
      // Gold leaf runs along each line like light crossing it.
      const order = new Map();
      res.lines.rows.forEach((r) => { for (let c = 0; c < SIZE; c++) if (!order.has(r * SIZE + c)) order.set(r * SIZE + c, c); });
      res.lines.cols.forEach((c) => { for (let r = 0; r < SIZE; r++) if (!order.has(r * SIZE + c)) order.set(r * SIZE + c, r); });
      for (const t of res.cleared) clearing.push({ ...t, t: 0, delay: (order.get(t.r * SIZE + t.c) ?? 0) * 0.022 });
      const count = Math.min(6, 2 + power);
      for (const t of res.cleared) {
        const p = cellCenter(t.r, t.c);
        fx.burst(p.x, p.y, { count, colors: [T.gold, T.goldHi, T.tiles[t.color] || T.gold], speed: 120 + power * 30, size: 3 + Math.min(6, power), life: 0.55 + Math.min(0.5, power * 0.06), gravity: 420, shape: 'square' });
      }
      if (res.n >= 2 || res.streak >= 3) fx.shake(2 + Math.min(8, power * 1.2), 0.25 + Math.min(0.25, power * 0.03));
    }
    audio.sfx.match(1 + Math.min(8, res.streak - 1) * 0.12);
    if (res.n >= 2) {
      const notes = ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].slice(0, Math.min(6, res.n + 1)).map((n) => [n, 0.5]);
      audio.melody(notes, { bpm: 480, type: 'square', vol: 0.22 });
    }
    if (res.streak >= 2) audio.tone({ freq: 660 * (1 + Math.min(8, res.streak) * 0.06), to: 1320, dur: 0.22, type: 'sine', vol: 0.25, delay: 0.12 });
    const label = res.allClear ? 'Board clear!' : comboLabel(res.n, res.streak);
    const bc = cellCenter(3.5, 3.5);
    if (label) {
      floatText(bc.x, bc.y, label, { color: T.accent3, size: Math.min(54, 30 + power * 4), life: 1.3, vy: -36, pop: true });
      comboFlash = 1;
    }
    if (res.allClear) {
      audio.sfx.levelUp();
      if (!RM) fx.burst(bc.x, bc.y, { count: 60, colors: [T.gold, T.goldHi, ...T.tiles.slice(1)], speed: 420, size: 9, life: 1.2, shape: 'square' });
    }
    words.push(`${res.n === 1 ? 'Line' : `${res.n} lines`} cleared!`);
    if (res.streak >= 2) words.push(`Combo x${res.streak}.`);
    if (res.allClear) words.push('Board clear!');
  }
  floatText(at.x, at.y - 10, `+${res.points}`, { color: T.text, size: 24 + Math.min(16, res.n * 4) });
  words.push(`+${res.points}. Score ${game.score}.`);
  if (res.refilled) {
    audio.tone({ freq: 880, to: 1175, dur: 0.12, type: 'sine', vol: 0.18, delay: 0.1 });
    words.push(`New pieces. ${trayWords()}`);
  }
  checkNewBest(words);
  if (game.mode === prevMode) save();
  if (res.stuck) {
    state = 'stuck';
    stuckTimer = 0;
    audio.tone({ freq: 330, to: 165, dur: 0.4, type: 'triangle', vol: 0.3, delay: 0.2 });
    buzz(40);
    words.push(game.mode === 'kid' && canUndo(game) ? 'No room for any piece. Press U to undo, or Enter to finish.' : 'No room for any piece.');
  }
  announce(words.join(' '));
  updateUndoButton();
  return true;
}

/** The mid-game "New best" moment: once per game, the first time the score passes the saved best. */
function checkNewBest(words) {
  if (celebratedBest || bestAtStart <= 0 || game.score <= bestAtStart) return;
  celebratedBest = true;
  bestFlash = 1;
  audio.melody([['G5', 0.5], ['C6', 0.5], ['E6', 1]], { bpm: 520, type: 'triangle', vol: 0.22 });
  buzz([20, 40, 30]);
  words.push(`New best score! You passed ${bestAtStart}.`);
}

function invalid(msg = "That piece doesn't fit there.") {
  audio.tone({ freq: 150, to: 110, dur: 0.14, type: 'square', vol: 0.18 });
  if (!RM) fx.shake(2, 0.12);
  buzz(25);
  announce(msg);
}

function doUndo() {
  if (blocked() || state === 'over' || game.mode !== 'kid') return;
  const prev = undo(game);
  if (!prev) {
    invalid(game.undoLeft ? 'Nothing to undo yet.' : 'No undos left in this game.');
    return;
  }
  game = prev;
  held = null;
  selected = -1;
  clearing = [];
  returning = null;
  enterState();
  save();
  scoreShown = game.score;
  audio.tone({ freq: 700, to: 350, dur: 0.18, type: 'triangle', vol: 0.3 });
  updateUndoButton();
  announce(`Move undone. Score ${game.score}. ${game.undoLeft} ${game.undoLeft === 1 ? 'undo' : 'undos'} left.`);
}

// ---------------------------------------------------------------- keyboard

function select(slot, fromKey = true) {
  if (state !== 'playing') return;
  const id = game.tray[slot];
  if (!id) return invalid(`Niche ${slot + 1} is empty.`);
  if (selected === slot) {
    selected = -1; // put it back
    audio.sfx.click();
    announce('Piece put back.');
    return;
  }
  selected = slot;
  const piece = PIECES[id];
  const near = nearestFit(game.board, piece, cursor.r, cursor.c);
  [cursor.r, cursor.c] = near || clampPos(piece, cursor.r, cursor.c);
  if (fromKey) hoverBoard = true;
  audio.tone({ freq: 520, to: 700, dur: 0.06, type: 'triangle', vol: 0.22 });
  if (fromKey) announce(`Picked up ${describePiece(piece)}. Arrow keys move it, Space sets it. Row ${cursor.r + 1}, column ${cursor.c + 1}.`);
  else announce(`Picked up ${describePiece(piece)}. Tap a square on the floor to set it.`);
}
const firstSlot = () => game.tray.findIndex(Boolean);

function keyDropOrPick() {
  if (state === 'stuck') return finish('stuck');
  if (state !== 'playing') return;
  if (selected < 0) return select(firstSlot());
  tryPlace(selected, cursor.r, cursor.c);
}
function keyMove(dr, dc) {
  if (state !== 'playing') return;
  if (selected < 0) return select(firstSlot());
  const piece = PIECES[game.tray[selected]];
  [cursor.r, cursor.c] = clampPos(piece, cursor.r + dr, cursor.c + dc);
  hoverBoard = true;
  audio.tone({ freq: 440, dur: 0.03, type: 'square', vol: 0.08 });
}

input.on('pick1', () => select(0));
input.on('pick2', () => select(1));
input.on('pick3', () => select(2));
input.on('enter', keyDropOrPick);
input.on('drop', keyDropOrPick);
input.on('left', () => keyMove(0, -1));
input.on('right', () => keyMove(0, 1));
input.on('up', () => keyMove(-1, 0));
input.on('down', () => keyMove(1, 0));
input.on('undo', doUndo);
undoBtn?.addEventListener('click', () => {
  doUndo();
  ui.focusGame();
});

// ---------------------------------------------------------------- pointer (drag with ghost, or tap-tap)

const inRect = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const onBoard = (p) => inRect(p, { x: layout.board.x, y: layout.board.y, w: layout.board.size, h: layout.board.size });
const slotAt = (p) => layout.slots.findIndex((s) => inRect(p, s));

/** Top-left (logical px) of a dragged piece: centred on the pointer, lifted above a finger. */
function heldOrigin(h) {
  const piece = PIECES[h.id];
  const cell = layout.board.cell;
  const w = piece.w * cell;
  const hh = piece.h * cell;
  const lift = h.type === 'mouse' ? 0 : hh / 2 + cell * 1.1;
  return { x: h.x - w / 2, y: h.y - hh / 2 - lift };
}
/** Fractional board cell under a dragged piece's top-left. */
function heldFrac(h) {
  const o = heldOrigin(h);
  return { fr: (o.y - layout.board.y) / layout.board.cell, fc: (o.x - layout.board.x) / layout.board.cell };
}
/** Where a drop would land (with magnetic snap), or null. */
function heldTarget(h) {
  const { fr, fc } = heldFrac(h);
  const t = snapTarget(game.board, PIECES[h.id], fr, fc);
  return t && { r: t[0], c: t[1] };
}
function nearBoard(h) {
  const piece = PIECES[h.id];
  const { fr, fc } = heldFrac(h);
  return fr > -1 && fc > -1 && fr < SIZE - piece.h + 1 && fc < SIZE - piece.w + 1;
}
/** Top-left cell for a piece centred on a board point (tap-to-place and mouse hover), snapped to a fit. */
function centredCell(piece, p) {
  const cell = layout.board.cell;
  const fr = (p.y - layout.board.y) / cell - piece.h / 2;
  const fc = (p.x - layout.board.x) / cell - piece.w / 2;
  return snapTarget(game.board, piece, fr, fc) || clampPos(piece, Math.round(fr), Math.round(fc));
}

canvas.addEventListener('pointerdown', (e) => {
  lastPointer = e.pointerType || 'mouse';
  if (blocked() || !layout || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const p = engine.toLogical(e.clientX, e.clientY);
  if (state !== 'playing') return;
  const slot = slotAt(p);
  if (slot >= 0 && game.tray[slot]) {
    held = { slot, id: game.tray[slot], x: p.x, y: p.y, sx: e.clientX, sy: e.clientY, type: e.pointerType, moved: false, pid: e.pointerId };
    returning = null;
    try {
      canvas.setPointerCapture(e.pointerId); // keep the drag even if the finger leaves the canvas
    } catch {
      /* ignore */
    }
    audio.tone({ freq: 520, to: 700, dur: 0.06, type: 'triangle', vol: 0.22 });
    buzz(6);
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!layout) return;
  const p = engine.toLogical(e.clientX, e.clientY);
  if (held && e.pointerId === held.pid) {
    held.x = p.x;
    held.y = p.y;
    if (Math.hypot(e.clientX - held.sx, e.clientY - held.sy) > 8) held.moved = true;
    return;
  }
  if (selected >= 0 && e.pointerType === 'mouse' && state === 'playing' && !blocked()) {
    hoverBoard = onBoard(p);
    if (hoverBoard) [cursor.r, cursor.c] = centredCell(PIECES[game.tray[selected]], p);
  }
});
function sendBack(h) {
  if (RM) return;
  const o = heldOrigin(h);
  returning = { slot: h.slot, id: h.id, x: o.x, y: o.y, cell: layout.board.cell, t: 0 };
}
function pointerEnd(e) {
  if (!layout) return;
  const p = engine.toLogical(e.clientX, e.clientY);
  const cancelled = e.type === 'pointercancel';
  if (held && e.pointerId === held.pid) {
    const h = held;
    held = null;
    if (cancelled || blocked()) return;
    if (h.moved) {
      const t = heldTarget(h);
      if (t) tryPlace(h.slot, t.r, t.c);
      else {
        sendBack(h);
        if (nearBoard(h)) invalid();
        else audio.tone({ freq: 400, to: 300, dur: 0.08, type: 'triangle', vol: 0.15 });
      }
    } else {
      select(h.slot, false);
      hoverBoard = false;
    }
    return;
  }
  if (cancelled || blocked()) return;
  if (state === 'stuck') {
    finish('stuck');
    return;
  }
  if (state === 'playing' && selected >= 0 && onBoard(p)) {
    const [r, c] = centredCell(PIECES[game.tray[selected]], p);
    tryPlace(selected, r, c);
  }
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'mouse' && !held) hoverBoard = false;
});

// ---------------------------------------------------------------- kit wiring

ui.bind({
  canPause: () => state === 'playing' || state === 'stuck',
  onPause: () => {
    held = null;
    engine.pause();
  },
  onResume: () => engine.resume(),
  onRestart: () => {
    if (engine.paused) engine.resume();
    startNew();
  },
  onModeChange: loadOrStart // each mode keeps its own saved game
});
kit.expose({
  getState: () => ({ state, score: game.score, mode: game.mode, lines: game.lines, streak: game.streak, moves: game.moves, undoLeft: game.undoLeft, tray: game.tray.slice(), selected }),
  getLayout: () => layout && { ...layout, width: engine.view.width, height: H }, // used by the interaction test
  forceGameOver: () => {
    if (state === 'over') return false;
    finish('forced');
    return true;
  }
});

// ---------------------------------------------------------------- update

function update(dt) {
  time += dt;
  fx.update(dt);
  for (const [k, t] of pops) {
    if (t > 0.22) pops.delete(k);
    else pops.set(k, t + dt);
  }
  clearing = clearing.filter((t) => (t.t += dt) < CLEAR_TIME + t.delay);
  texts = texts.filter((t) => {
    t.life -= dt;
    t.y += t.vy * dt;
    return t.life > 0;
  });
  if (returning && (returning.t += dt) > 0.22) returning = null;
  comboFlash = Math.max(0, comboFlash - dt * 1.6);
  bestFlash = Math.max(0, bestFlash - dt * 0.55);
  scoreShown = RM ? game.score : scoreShown + (game.score - scoreShown) * Math.min(1, dt * 14);
  if (Math.abs(game.score - scoreShown) < 0.5) scoreShown = game.score;
  if (state === 'stuck') {
    stuckTimer += dt;
    const waitForUndo = game.mode === 'kid' && canUndo(game);
    if (!waitForUndo && stuckTimer >= STUCK_DELAY) finish('stuck');
  }
  updateUndoButton();
}

// ---------------------------------------------------------------- mosaic drawing

/** Deterministic 0..1 noise, so every tessera keeps its own slightly irregular cut. */
const hash = (n) => {
  const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** The four corners of a hand-cut tessera filling a cell of size s at (x, y). */
function quad(x, y, s, seed, gapK = 0.07, jitK = 0.035) {
  const g = s * gapK;
  const a = s * jitK;
  const j = (k) => (hash(seed * 8.13 + k * 1.7) - 0.5) * 2 * a;
  return [x + g + j(0), y + g + j(1), x + s - g + j(2), y + g + j(3), x + s - g + j(4), y + s - g + j(5), x + g + j(6), y + s - g + j(7)];
}
function tracePoly(ctx, p) {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.closePath();
}

/** A glass smalto: colour, a glassy sheen from the top-left, a dark setting rim and one glint. */
function drawSmalto(ctx, x, y, s, color, seed, alpha = 1) {
  const p = quad(x, y, s, seed);
  ctx.globalAlpha = alpha;
  tracePoly(ctx, p);
  ctx.fillStyle = color;
  ctx.fill();
  const g = ctx.createLinearGradient(x, y, x + s, y + s);
  g.addColorStop(0, 'rgba(255,255,255,0.34)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.03)');
  g.addColorStop(0.62, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.24)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = Math.max(1, s * 0.035);
  ctx.strokeStyle = T.rim;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(p[0] + s * 0.1, p[1] + s * 0.09);
  ctx.lineTo(p[0] + s * 0.46, p[1] + s * 0.07);
  ctx.lineTo(p[0] + s * 0.09, p[1] + s * 0.4);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.26)';
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** Gold leaf tessera, with a band of light crossing it at `glint` (0..1, or <0 for none). */
function drawGoldLeaf(ctx, x, y, s, seed, alpha = 1, glint = -1) {
  const p = quad(x, y, s, seed);
  ctx.globalAlpha = alpha;
  tracePoly(ctx, p);
  const g = ctx.createLinearGradient(x, y, x + s, y + s);
  g.addColorStop(0, T.goldHi);
  g.addColorStop(0.5, T.gold);
  g.addColorStop(1, T.goldDeep);
  ctx.fillStyle = g;
  ctx.fill();
  if (glint >= 0 && glint <= 1) {
    ctx.save();
    ctx.clip();
    const gx = x - s + glint * 3 * s;
    const lg = ctx.createLinearGradient(gx - s * 0.4, y, gx + s * 0.4, y + s * 0.3);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, 'rgba(255,255,255,0.85)');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(x, y, s, s);
    ctx.restore();
  }
  ctx.lineWidth = Math.max(1, s * 0.03);
  ctx.strokeStyle = T.goldDeep;
  tracePoly(ctx, p);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawPiece(ctx, piece, x, y, cell, alpha = 1, color = T.tiles[piece.color], seedBase = 0) {
  for (const [r, c] of piece.cells) drawSmalto(ctx, x + c * cell, y + r * cell, cell, color, seedBase + r * SIZE + c, alpha);
}

/** Running key pattern on a band of width b around a rectangle (same drawing as icons/meander.svg). */
function drawMeanderPanel(ctx, x, y, w, h, b, inner) {
  ctx.fillStyle = T.band;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = inner;
  ctx.fillRect(x + b, y + b, w - 2 * b, h - 2 * b);
  ctx.strokeStyle = T.bandLine;
  ctx.lineWidth = Math.max(1.2, b * 0.1);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'square';
  const k = b / 24;
  ctx.strokeRect(x + 2.2 * k, y + 2.2 * k, w - 4.4 * k, h - 4.4 * k);
  ctx.strokeRect(x + 21 * k, y + 21 * k, w - 42 * k, h - 42 * k);
  const edge = (ox, oy, angle, L) => {
    const n = Math.max(1, Math.round(L / b));
    const u = L / n;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(angle);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const sx = i * u;
      const ux = u / 24;
      ctx.moveTo(sx + 17 * ux, 21 * k);
      ctx.lineTo(sx + 17 * ux, 7 * k);
      ctx.lineTo(sx + 6 * ux, 7 * k);
      ctx.lineTo(sx + 6 * ux, 16 * k);
      ctx.lineTo(sx + 12 * ux, 16 * k);
    }
    ctx.stroke();
    ctx.restore();
  };
  edge(x + b, y, 0, w - 2 * b);
  edge(x + w, y + b, Math.PI / 2, h - 2 * b);
  edge(x + w - b, y + h, Math.PI, w - 2 * b);
  edge(x, y + h - b, -Math.PI / 2, h - 2 * b);
  ctx.fillStyle = T.bandLine;
  for (const [cx, cy] of [[x + b / 2, y + b / 2], [x + w - b / 2, y + b / 2], [x + w - b / 2, y + h - b / 2], [x + b / 2, y + h - b / 2]]) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - b * 0.27);
    ctx.lineTo(cx + b * 0.27, cy);
    ctx.lineTo(cx, cy + b * 0.27);
    ctx.lineTo(cx - b * 0.27, cy);
    ctx.closePath();
    ctx.fill();
  }
}

// ---------------------------------------------------------------- static layer (floor, borders, niches), cached

let staticCanvas = null;
function ensureStatic(view) {
  const key = `${canvas.width}x${canvas.height}|${view.width}|${T.id}|${layout.portrait}`;
  if (key === staticKey && staticCanvas) return;
  staticKey = key;
  staticCanvas = staticCanvas || document.createElement('canvas');
  staticCanvas.width = canvas.width;
  staticCanvas.height = canvas.height;
  const sctx = staticCanvas.getContext('2d');
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, staticCanvas.width, staticCanvas.height);
  sctx.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0);
  drawFloor(sctx);
  const { hud } = layout;
  drawMeanderPanel(sctx, hud.x, hud.y, hud.w, hud.h, hud.band, T.surface);
  for (const s of layout.slots) {
    const x = s.x + 5;
    const y = s.y + 5;
    const w = s.w - 10;
    const h = s.h - 10;
    sctx.fillStyle = T.niche;
    sctx.fillRect(x, y, w, h);
    sctx.fillStyle = T.nicheEdge;
    sctx.fillRect(x, y, w, 3);
    sctx.fillRect(x, y, 3, h);
    sctx.strokeStyle = T.nicheEdge;
    sctx.lineWidth = 1;
    sctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
}

function drawFloor(ctx) {
  const { x, y, size, cell } = layout.board;
  const f = layout.f;
  // Border band: gold dentils set in lapis (limestone theme) or umber (basilica theme).
  ctx.fillStyle = T.band;
  ctx.fillRect(x - f, y - f, size + 2 * f, size + 2 * f);
  const n = Math.round(size / (f * 1.05));
  const step = size / n;
  const t = f * 0.62;
  let seed = 900;
  const dentil = (cx, cy) => {
    const p = quad(cx - t / 2, cy - t / 2, t, seed++, 0, 0.06);
    tracePoly(ctx, p);
    ctx.fill();
  };
  ctx.fillStyle = T.bandLine;
  for (let i = 0; i < n; i += 2) {
    const o = (i + 0.5) * step;
    dentil(x + o, y - f / 2);
    dentil(x + size - o, y + size + f / 2);
    dentil(x - f / 2, y + size - o);
    dentil(x + size + f / 2, y + o);
  }
  for (const [cx, cy] of [[x - f / 2, y - f / 2], [x + size + f / 2, y - f / 2], [x - f / 2, y + size + f / 2], [x + size + f / 2, y + size + f / 2]]) dentil(cx, cy);
  // Mortar bed and the stone floor tesserae.
  ctx.fillStyle = T.grout;
  ctx.fillRect(x, y, size, size);
  // Each square of the grid is a field of four small stone tesserae (opus tessellatum), so the
  // floor reads as mosaic while the wider grout keeps the 8x8 grid obvious.
  const m = cell * 0.05;
  const q = (cell - 2 * m) / 2;
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      const i = r * SIZE + c;
      for (let k = 0; k < 4; k++) {
        const sx = x + c * cell + m + (k % 2) * q;
        const sy = y + r * cell + m + Math.floor(k / 2) * q;
        tracePoly(ctx, quad(sx, sy, q, i * 4 + k + 5000, 0.065, 0.035));
        ctx.fillStyle = hash(i * 4 + k + 0.37) > 0.6 ? T.floor2 : T.floor;
        ctx.fill();
      }
    }
}

// ---------------------------------------------------------------- render

function render(ctx, view) {
  if (!layout || layout.portrait !== view.width < H * 1.05) relayout(view);
  ctx.clearRect(0, 0, view.width, view.height);
  if (!game) return;
  ensureStatic(view);
  const sh = RM ? { x: 0, y: 0 } : fx.shakeOffset();
  ctx.save();
  ctx.translate(sh.x, sh.y);
  ctx.drawImage(staticCanvas, 0, 0, view.width, view.height);
  drawHud(ctx);
  drawBoard(ctx);
  drawTray(ctx);
  fx.draw(ctx);
  drawTexts(ctx);
  if (held) drawHeld(ctx);
  ctx.restore();
  if (state === 'stuck') drawStuck(ctx);
}

function setSpacing(ctx, v) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = v;
}

function drawHud(ctx) {
  const { hud, portrait } = layout;
  const b = hud.band;
  const best = Math.max(scores.getBest(game.mode) ?? 0, 0);
  const shownBest = Math.max(best, game.score);
  const ix = hud.x + b + (portrait ? 12 : 16);
  const rx = hud.x + hud.w - b - (portrait ? 12 : 16);
  const ly = hud.y + b + (portrait ? 9 : 14);
  ctx.textBaseline = 'top';
  ctx.font = `700 ${portrait ? 12 : 13}px ${FU}`;
  setSpacing(ctx, '0.14em');
  ctx.fillStyle = T.muted;
  ctx.textAlign = 'left';
  ctx.fillText('SCORE', ix, ly);
  ctx.textAlign = 'right';
  const isBest = celebratedBest && game.score >= shownBest;
  ctx.fillStyle = isBest ? T.accent3 : T.muted;
  ctx.fillText(isBest ? 'NEW BEST' : `BEST · ${game.mode === 'pro' ? 'PRO' : 'KID'}`, rx + (('letterSpacing' in ctx) ? 2 : 0), ly);
  setSpacing(ctx, '0px');
  const ny = ly + (portrait ? 17 : 20);
  ctx.font = `700 ${portrait ? 31 : 44}px ${FD}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = T.text;
  ctx.fillText(String(Math.round(scoreShown)), ix, ny);
  ctx.textAlign = 'right';
  ctx.fillStyle = T.accent3;
  ctx.fillText(String(Math.max(best, Math.round(scoreShown))), rx, ny);
  if (!portrait) {
    const y = hud.y + 136;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `700 13px ${FU}`;
    setSpacing(ctx, '0.14em');
    ctx.fillStyle = T.muted;
    ctx.fillText('LINES', ix, y);
    const lw = ctx.measureText('LINES').width;
    setSpacing(ctx, '0px');
    ctx.font = `700 22px ${FD}`;
    ctx.fillStyle = T.text;
    ctx.fillText(String(game.lines), ix + lw + 10, y + 1);
  }
  // Gold leaf catching the light across the panel when you pass your best.
  if (bestFlash > 0 && !RM) {
    const k = 1 - bestFlash;
    ctx.save();
    ctx.beginPath();
    ctx.rect(hud.x, hud.y, hud.w, hud.h);
    ctx.clip();
    const gx = hud.x - hud.w * 0.4 + k * hud.w * 1.8;
    const g = ctx.createLinearGradient(gx - 60, hud.y, gx + 60, hud.y + hud.h);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,240,190,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(hud.x, hud.y, hud.w, hud.h);
    ctx.restore();
  }
}

/** The chain hint, set like a ribbon on the floor's top border. */
function drawRibbon(ctx) {
  const best = bestFlash > 0;
  const txt = best ? 'New best score!' : streakHint(game.streak);
  if (!txt) return;
  const { x, y, size } = layout.board;
  const f = layout.f;
  ctx.font = `700 ${layout.portrait ? 14 : 15}px ${FU}`;
  const w = ctx.measureText(txt).width + 30;
  const h = layout.portrait ? 24 : 26;
  const k = RM ? 1 : 1 + Math.max(comboFlash, best ? Math.min(1, bestFlash * 1.5) - 0.5 : 0) * 0.18;
  ctx.save();
  ctx.translate(x + size / 2, y - f / 2);
  ctx.scale(k, k);
  ctx.fillStyle = best ? T.gold : game.streak >= 2 ? T.accent : T.surface;
  ctx.beginPath();
  ctx.moveTo(-w / 2 - 8, -h / 2);
  ctx.lineTo(w / 2 + 8, -h / 2);
  ctx.lineTo(w / 2, 0);
  ctx.lineTo(w / 2 + 8, h / 2);
  ctx.lineTo(-w / 2 - 8, h / 2);
  ctx.lineTo(-w / 2, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = T.bandLine;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = best ? T.onGold : game.streak >= 2 ? T.onAccent : T.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, 0, 1);
  ctx.restore();
}

function ghostInfo() {
  // Where would the current piece land? From a drag (snapped), or the keyboard/tap cursor.
  if (state !== 'playing') return null;
  if (held && held.moved) {
    const piece = PIECES[held.id];
    const t = heldTarget(held);
    if (t) return { piece, r: t.r, c: t.c, ok: true };
    if (!nearBoard(held)) return null;
    const { fr, fc } = heldFrac(held);
    const [r, c] = clampPos(piece, Math.round(fr), Math.round(fc));
    return { piece, r, c, ok: false };
  }
  if (!held && selected >= 0 && hoverBoard) {
    const piece = PIECES[game.tray[selected]];
    const ok = canPlace(game.board, piece, cursor.r, cursor.c);
    return { piece, r: cursor.r, c: cursor.c, ok };
  }
  return null;
}

function drawBoard(ctx) {
  const { x, y, size, cell } = layout.board;
  const ghost = ghostInfo();
  const lines = ghost && ghost.ok ? previewLines(game.board, ghost.piece, ghost.r, ghost.c) : { rows: [], cols: [] };
  const clearingAt = new Set(clearing.map((t) => t.r * SIZE + t.c));
  // set tesserae
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      const i = r * SIZE + c;
      const v = game.board[i];
      if (!v || clearingAt.has(i)) continue;
      const t = pops.get(i);
      if (t !== undefined) {
        const e = Math.min(1, t / 0.22);
        const k = 1 + (1 - e) * (1 - e) * 0.14; // drops in slightly large, settles into the bed
        const cx = x + (c + 0.5) * cell;
        const cy = y + (r + 0.5) * cell;
        drawSmalto(ctx, cx - (cell * k) / 2, cy - (cell * k) / 2, cell * k, T.tiles[v], i);
      } else drawSmalto(ctx, x + c * cell, y + r * cell, cell, T.tiles[v], i);
    }
  // ghost: the sinopia, the red underdrawing a mosaicist sketches before setting stone
  if (ghost) {
    const col = ghost.ok ? T.tiles[ghost.piece.color] : T.danger;
    for (const [dr, dc] of ghost.piece.cells) {
      const r = ghost.r + dr;
      const c = ghost.c + dc;
      drawSmalto(ctx, x + c * cell, y + r * cell, cell, col, r * SIZE + c, ghost.ok ? 0.45 : 0.3);
    }
    ctx.strokeStyle = ghost.ok ? T.sinopia : T.danger;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    for (const [dr, dc] of ghost.piece.cells) {
      const r = ghost.r + dr;
      const c = ghost.c + dc;
      tracePoly(ctx, quad(x + c * cell, y + r * cell, cell, r * SIZE + c, 0.1, 0.02));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  // lines this drop would clear glow gold
  if (lines.rows.length || lines.cols.length) {
    const a = RM ? 0.26 : 0.22 + Math.sin(time * 7) * 0.07;
    ctx.globalAlpha = a;
    ctx.fillStyle = T.gold;
    for (const r of lines.rows) ctx.fillRect(x, y + r * cell, size, cell);
    for (const c of lines.cols) ctx.fillRect(x + c * cell, y, cell, size);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = T.goldHi;
    ctx.lineWidth = 2;
    for (const r of lines.rows) ctx.strokeRect(x + 1, y + r * cell + 1, size - 2, cell - 2);
    for (const c of lines.cols) ctx.strokeRect(x + c * cell + 1, y + 1, cell - 2, size - 2);
  }
  // cleared lines: each tessera turns to gold leaf, catches the light, then lifts away
  for (const t of clearing) {
    const i = t.r * SIZE + t.c;
    const k = (t.t - t.delay) / CLEAR_TIME;
    const px = x + t.c * cell;
    const py = y + t.r * cell;
    if (k < 0) {
      drawSmalto(ctx, px, py, cell, T.tiles[t.color] || T.gold, i);
    } else if (k < 0.4) {
      drawSmalto(ctx, px, py, cell, T.tiles[t.color] || T.gold, i, 1 - k / 0.4);
      drawGoldLeaf(ctx, px, py, cell, i, Math.min(1, k / 0.18), k / 0.4);
    } else {
      const e = (k - 0.4) / 0.6;
      const s = cell * (1 - e * 0.55);
      drawGoldLeaf(ctx, px + (cell - s) / 2, py + (cell - s) / 2 - e * cell * 0.25, s, i, 1 - e);
    }
  }
  drawRibbon(ctx);
  // first move on an empty floor: say what to do
  if (game.moves === 0 && state === 'playing' && !held && selected < 0 && game.board.every((v) => !v)) {
    const cx = x + size / 2;
    const cy = y + size / 2;
    const pw = Math.min(size - cell, 380);
    ctx.fillStyle = T.surface;
    ctx.globalAlpha = 0.92;
    ctx.fillRect(cx - pw / 2, cy - cell * 0.9, pw, cell * 1.8);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = T.line;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - pw / 2, cy - cell * 0.9, pw, cell * 1.8);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = T.text;
    ctx.font = `700 ${Math.round(Math.min(24, size / 17))}px ${FD}`;
    ctx.fillText('Place your first piece', cx, cy - cell * 0.28);
    ctx.fillStyle = T.muted;
    ctx.font = `500 ${Math.round(Math.min(17, size / 24))}px ${FU}`;
    ctx.fillText(coarseQ.matches ? 'Drag one from below onto the floor' : 'Drag one onto the floor, or press 1, 2 or 3', cx, cy + cell * 0.36);
  }
}

function drawTray(ctx) {
  layout.slots.forEach((s, i) => {
    const id = game.tray[i];
    const isSel = selected === i;
    if (isSel) {
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = T.gold;
      ctx.fillRect(s.x + 5, s.y + 5, s.w - 10, s.h - 10);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = T.accent3;
      ctx.lineWidth = 3;
      ctx.strokeRect(s.x + 6.5, s.y + 6.5, s.w - 13, s.h - 13);
    }
    ctx.fillStyle = isSel ? T.accent3 : T.muted;
    ctx.font = `700 15px ${FD}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(String(i + 1), s.x + 15, s.y + 13);
    if (!id || (held && held.slot === i && (held.moved || held.type !== 'mouse'))) return;
    const piece = PIECES[id];
    const fits = pieceFits(game.board, piece);
    const bob = isSel && !RM ? Math.sin(time * 5) * 2.5 : 0;
    const lift = held && held.slot === i ? 1.06 : 1;
    const tc = Math.min(layout.board.cell * (layout.portrait ? 0.7 : 0.64), (s.w - 30) / piece.w, (s.h - 46) / piece.h) * lift;
    let px = s.x + s.w / 2 - (piece.w * tc) / 2;
    let py = s.y + s.h / 2 - (piece.h * tc) / 2 + bob;
    let cell = tc;
    if (returning && returning.slot === i) {
      const e = 1 - Math.pow(1 - Math.min(1, returning.t / 0.22), 3);
      px = returning.x + (px - returning.x) * e;
      py = returning.y + (py - returning.y) * e;
      cell = returning.cell + (tc - returning.cell) * e;
    }
    drawPiece(ctx, piece, px, py, cell, fits ? 1 : 0.32, T.tiles[piece.color], 100 + i * 64);
    if (!fits && state === 'playing') {
      ctx.fillStyle = T.muted;
      ctx.font = `700 13px ${FU}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('No room', s.x + s.w / 2, s.y + s.h - 11);
    }
  });
}

function drawHeld(ctx) {
  const piece = PIECES[held.id];
  const cell = layout.board.cell;
  if (!held.moved && held.type === 'mouse') return; // a click picks up on release only if it was a drag
  const o = heldOrigin(held);
  ctx.save();
  ctx.shadowColor = T.shadow;
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 10;
  drawPiece(ctx, piece, o.x, o.y, cell, 0.96, T.tiles[piece.color], 100 + held.slot * 64);
  ctx.restore();
}

function drawTexts(ctx) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const t of texts) {
    const age = 1 - t.life / t.max;
    const k = t.pop ? 0.7 + 0.3 * Math.min(1, age / 0.12) : 1;
    ctx.globalAlpha = Math.max(0, Math.min(1, t.life / (t.max * 0.4)));
    let size = Math.round(t.size * k);
    ctx.font = `700 ${size}px ${FD}`;
    const maxW = layout.board.size - 16; // a long combo label never runs off the floor
    const w = ctx.measureText(t.text).width;
    if (w > maxW) {
      size = Math.floor((size * maxW) / w);
      ctx.font = `700 ${size}px ${FD}`;
    }
    const half = ctx.measureText(t.text).width / 2;
    const tx = Math.min(layout.board.x + layout.board.size - 8 - half, Math.max(layout.board.x + 8 + half, t.x));
    ctx.lineWidth = Math.max(3, size * 0.16);
    ctx.strokeStyle = T.bg;
    ctx.strokeText(t.text, tx, t.y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, tx, t.y);
  }
  ctx.globalAlpha = 1;
}

function drawStuck(ctx) {
  const { x, y, size } = layout.board;
  const f = layout.f;
  const waitForUndo = game.mode === 'kid' && canUndo(game);
  const k = RM ? 1 : Math.min(1, stuckTimer / 0.3);
  ctx.globalAlpha = k;
  ctx.fillStyle = T.scrim;
  ctx.fillRect(x - f, y - f, size + 2 * f, size + 2 * f);
  const pw = Math.min(size - 24, 420);
  const ph = Math.min(size * 0.42, 170);
  const px = x + (size - pw) / 2;
  const py = y + (size - ph) / 2;
  drawMeanderPanel(ctx, px, py, pw, ph, 10, T.bg2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = T.text;
  ctx.font = `700 ${Math.round(Math.min(28, size / 15))}px ${FD}`;
  ctx.fillText('No room for any piece', x + size / 2, py + ph * 0.36);
  ctx.fillStyle = T.muted;
  ctx.font = `500 ${Math.round(Math.min(17, size / 25))}px ${FU}`;
  const msg = waitForUndo ? 'Undo to try another move, or tap here to finish' : 'None of your pieces fit on the floor';
  ctx.fillText(msg, x + size / 2, py + ph * 0.66);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- boot

relayout();
loadOrStart();
engine.start();
