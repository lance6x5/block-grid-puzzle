// Tessera: drag-and-drop 8x8 block puzzle on the Family Arcade kit.
// Rules live in ./logic.js (unit-tested); this file does layout, input, rendering, sound and saving.
import config from './arcade.config.js';
import { bootArcade } from './shared/arcade.js';
import {
  SIZE, PIECES, canPlace, clampPos, nearestFit, pieceFits, previewLines, comboLabel,
  newGame, applyMove, canUndo, undo, isStuck, serialize, deserialize
} from './logic.js';

const kit = bootArcade(config);
const { ui, audio, fx, scores, store } = kit;
const C = config.theme;
const canvas = document.getElementById('game');
const stage = document.getElementById('stage');
const undoBtn = document.getElementById('btn-undo');

// Tile colours (index = colour number stored on the board).
const TILE = [null, '#ff6b5e', '#ffc94d', '#2ee6c5', '#4db8ff', '#a77bff', '#ff7ac8', '#9be564', '#ff9f43'];
const H = 720;
const STUCK_DELAY = 1.4; // seconds the "No room" message shows before the game-over screen

let game = null; // logic state (see logic.js newGame)
let state = 'playing'; // playing | stuck | over
let stuckTimer = 0;
let layout = null;
let held = null; // pointer drag: { slot, x, y, sx, sy, type, moved, id }
let selected = -1; // tray slot picked with keyboard or tap
let cursor = { r: 2, c: 2 }; // top-left of the selected piece on the board
let hoverBoard = false;
const pops = new Map(); // board index -> age (placed-tile pop animation)
let clearing = []; // tiles fading out after a line clear
let sweeps = []; // { kind: 'row'|'col', i, t }
let comboFlash = 0;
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

// ---------------------------------------------------------------- layout

function computeLayout(W) {
  if (W < H * 1.05) {
    // Portrait: HUD, board, tray of 3 underneath.
    const B = Math.min(W - 24, 480);
    const bx = (W - B) / 2;
    const by = 92;
    const ty = by + B + 14;
    const th = H - ty - 10;
    const sw = (W - 24) / 3;
    return {
      portrait: true,
      board: { x: bx, y: by, size: B, cell: B / SIZE },
      hud: { x: bx, y: 8, w: B, h: 76 },
      combo: { x: bx, y: 64 },
      slots: [0, 1, 2].map((i) => ({ x: 12 + i * sw, y: ty, w: sw, h: th })),
      undo: { x: W / 2, y: 44 }
    };
  }
  // Landscape: board on the left, HUD + tray column on the right.
  const pad = 20;
  const CW = Math.min(340, Math.max(240, W * 0.3));
  const B = Math.min(H - 2 * pad, W - CW - 3 * pad);
  const bx = (W - (B + pad + CW)) / 2;
  const by = (H - B) / 2;
  const cx = bx + B + pad;
  const ty = by + 166;
  const sh = (by + B - ty) / 3;
  return {
    portrait: false,
    board: { x: bx, y: by, size: B, cell: B / SIZE },
    hud: { x: cx, y: by, w: CW, h: 150 },
    combo: { x: cx, y: by + 84 },
    slots: [0, 1, 2].map((i) => ({ x: cx, y: ty + i * sh, w: CW, h: sh })),
    undo: { x: cx + CW / 2, y: by + 134 }
  };
}

function relayout(view = engine.view) {
  layout = computeLayout(view.width);
  placeUndoButton();
}

/** Position the DOM Undo button over the HUD (CSS px inside #stage). */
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
  sweeps = [];
  comboFlash = 0;
  fx.clear();
  lastUndoLabel = '';
}

function startNew() {
  resetTransient();
  game = newGame(ui.mode);
  enterState();
  save();
  audio.sfx.start();
  updateUndoButton();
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
  if (engine.paused) engine.resume();
  updateUndoButton();
}

function finish(reason = 'stuck') {
  if (state === 'over') return;
  state = 'over';
  held = null;
  selected = -1;
  store.remove(saveKey(game.mode));
  const result = scores.submit(game.score, game.mode);
  result.isNew ? audio.sfx.highScore() : audio.sfx.gameOver();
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
  for (const { r, c } of res.placed) pops.set(r * SIZE + c, 0);

  // Sound + juice
  audio.tone({ freq: 300 + res.piece.cells.length * 20, to: 220, dur: 0.08, type: 'triangle', vol: 0.3 });
  audio.noise({ dur: 0.06, vol: 0.12, filter: 2200 });
  const mid = res.placed.reduce((a, p) => ({ r: a.r + p.r / res.placed.length, c: a.c + p.c / res.placed.length }), { r: 0, c: 0 });
  const at = cellCenter(mid.r, mid.c);
  if (res.n > 0) {
    const power = res.n * res.streak; // bigger for multi-line AND chains
    for (const t of res.cleared) clearing.push({ ...t, t: 0 });
    for (const r of res.lines.rows) sweeps.push({ kind: 'row', i: r, t: 0 });
    for (const c of res.lines.cols) sweeps.push({ kind: 'col', i: c, t: 0 });
    const size = 4 + Math.min(10, power * 1.5);
    const count = Math.min(14, 3 + power * 2);
    for (const t of res.cleared) {
      const p = cellCenter(t.r, t.c);
      fx.burst(p.x, p.y, { count, colors: [TILE[t.color] || C.accent, C.accent3, '#ffffff'], speed: 140 + power * 40, size, life: 0.6 + Math.min(0.6, power * 0.08), gravity: 380, shape: 'square' });
    }
    audio.sfx.match(1 + Math.min(8, res.streak - 1) * 0.12);
    if (res.n >= 2) {
      const notes = ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].slice(0, Math.min(6, res.n + 1)).map((n) => [n, 0.5]);
      audio.melody(notes, { bpm: 480, type: 'square', vol: 0.22 });
    }
    if (res.streak >= 2) audio.tone({ freq: 660 * (1 + Math.min(8, res.streak) * 0.06), to: 1320, dur: 0.22, type: 'sine', vol: 0.25, delay: 0.12 });
    if (res.n >= 2 || res.streak >= 3) fx.shake(3 + Math.min(10, power * 1.5), 0.3 + Math.min(0.3, power * 0.04));
    const label = res.allClear ? 'Board clear!' : comboLabel(res.n, res.streak);
    const bc = cellCenter(3.5, 3.5);
    if (label) {
      fx.floatText(bc.x, bc.y, label, { color: C.accent3, size: Math.min(56, 30 + power * 4), life: 1.3, vy: -40 });
      comboFlash = 1;
    }
    if (res.allClear) {
      audio.sfx.levelUp();
      fx.burst(bc.x, bc.y, { count: 60, colors: TILE.slice(1), speed: 420, size: 10, life: 1.2, shape: 'square' });
    }
  }
  fx.floatText(at.x, at.y - 10, `+${res.points}`, { color: '#ffffff', size: 24 + Math.min(16, res.n * 4) });
  if (res.refilled) audio.tone({ freq: 880, to: 1175, dur: 0.12, type: 'sine', vol: 0.18, delay: 0.1 });
  if (game.mode === prevMode) save();
  if (res.stuck) {
    state = 'stuck';
    stuckTimer = 0;
    audio.tone({ freq: 330, to: 165, dur: 0.4, type: 'triangle', vol: 0.3, delay: 0.2 });
  }
  updateUndoButton();
  return true;
}

function invalid() {
  audio.tone({ freq: 150, to: 110, dur: 0.14, type: 'square', vol: 0.18 });
  fx.shake(2, 0.12);
}

function doUndo() {
  if (blocked() || state === 'over' || game.mode !== 'kid') return;
  const prev = undo(game);
  if (!prev) {
    invalid();
    return;
  }
  game = prev;
  held = null;
  selected = -1;
  clearing = [];
  sweeps = [];
  enterState();
  save();
  audio.tone({ freq: 700, to: 350, dur: 0.18, type: 'triangle', vol: 0.3 });
  updateUndoButton();
}

// ---------------------------------------------------------------- keyboard

function select(slot, fromKey = true) {
  if (state !== 'playing') return;
  const id = game.tray[slot];
  if (!id) return invalid();
  if (selected === slot) {
    selected = -1; // put it back
    audio.sfx.click();
    return;
  }
  selected = slot;
  const piece = PIECES[id];
  const near = nearestFit(game.board, piece, cursor.r, cursor.c);
  [cursor.r, cursor.c] = near || clampPos(piece, cursor.r, cursor.c);
  if (fromKey) hoverBoard = true;
  audio.tone({ freq: 520, to: 700, dur: 0.06, type: 'triangle', vol: 0.22 });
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
function heldCell(h) {
  const o = heldOrigin(h);
  return { r: Math.round((o.y - layout.board.y) / layout.board.cell), c: Math.round((o.x - layout.board.x) / layout.board.cell) };
}
/** Top-left cell for a piece centred on a board point (tap-to-place and mouse hover). */
function centredCell(piece, p) {
  const cell = layout.board.cell;
  return clampPos(piece, Math.round((p.y - layout.board.y) / cell - piece.h / 2), Math.round((p.x - layout.board.x) / cell - piece.w / 2));
}

canvas.addEventListener('pointerdown', (e) => {
  if (blocked() || !layout || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const p = engine.toLogical(e.clientX, e.clientY);
  if (state !== 'playing') return;
  const slot = slotAt(p);
  if (slot >= 0 && game.tray[slot]) {
    held = { slot, id: game.tray[slot], x: p.x, y: p.y, sx: e.clientX, sy: e.clientY, type: e.pointerType, moved: false, pid: e.pointerId };
    audio.tone({ freq: 520, to: 700, dur: 0.06, type: 'triangle', vol: 0.22 });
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
function pointerEnd(e) {
  if (!layout) return;
  const p = engine.toLogical(e.clientX, e.clientY);
  const cancelled = e.type === 'pointercancel';
  if (held && e.pointerId === held.pid) {
    const h = held;
    held = null;
    if (cancelled || blocked()) return;
    if (h.moved) {
      const { r, c } = heldCell(h);
      if (!tryPlace(h.slot, r, c)) audio.tone({ freq: 400, to: 300, dur: 0.08, type: 'triangle', vol: 0.15 });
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
    if (t > 0.25) pops.delete(k);
    else pops.set(k, t + dt);
  }
  clearing = clearing.filter((t) => (t.t += dt) < 0.45);
  sweeps = sweeps.filter((s) => (s.t += dt) < 0.5);
  comboFlash = Math.max(0, comboFlash - dt * 1.5);
  if (state === 'stuck') {
    stuckTimer += dt;
    const waitForUndo = game.mode === 'kid' && canUndo(game);
    if (!waitForUndo && stuckTimer >= STUCK_DELAY) finish('stuck');
  }
  updateUndoButton();
}

// ---------------------------------------------------------------- render

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A glossy mosaic tile. */
function drawTile(ctx, x, y, s, color, alpha = 1) {
  const g = Math.max(1, s * 0.06);
  const r = s * 0.18;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  roundRect(ctx, x + g, y + g, s - 2 * g, s - 2 * g, r);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  roundRect(ctx, x + g * 2, y + g * 2, s - 4 * g, (s - 4 * g) * 0.38, r * 0.7);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(x + g + r * 0.5, y + s - g - s * 0.12, s - 2 * g - r, s * 0.08);
  ctx.globalAlpha = 1;
}

function drawPiece(ctx, piece, x, y, cell, alpha = 1, color = TILE[piece.color]) {
  for (const [r, c] of piece.cells) drawTile(ctx, x + c * cell, y + r * cell, cell, color, alpha);
}

function render(ctx, view) {
  if (!layout || layout.portrait !== view.width < H * 1.05) relayout(view);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, view.width, view.height);
  if (!game) return;
  const sh = fx.shakeOffset();
  ctx.save();
  ctx.translate(sh.x, sh.y);
  drawHud(ctx);
  drawBoard(ctx);
  drawTray(ctx);
  fx.draw(ctx);
  if (held) drawHeld(ctx);
  ctx.restore();
  if (state === 'stuck') drawStuck(ctx);
}

function drawHud(ctx) {
  const { hud, combo } = layout;
  const best = Math.max(scores.getBest(game.mode) ?? 0, 0);
  ctx.textBaseline = 'top';
  ctx.fillStyle = C.muted;
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SCORE', hud.x, hud.y);
  ctx.textAlign = 'right';
  ctx.fillText(`BEST · ${game.mode === 'pro' ? 'PRO' : 'KID'}`, hud.x + hud.w, hud.y);
  ctx.fillStyle = C.text;
  ctx.font = `800 ${layout.portrait ? 30 : 40}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText(String(game.score), hud.x, hud.y + 16);
  ctx.textAlign = 'right';
  ctx.fillStyle = C.accent3;
  ctx.fillText(String(Math.max(best, game.score)), hud.x + hud.w, hud.y + 16);
  if (game.streak >= 1) {
    const txt = game.streak >= 2 ? `Combo x${game.streak}` : 'Combo started';
    ctx.font = '800 14px system-ui, sans-serif';
    const w = ctx.measureText(txt).width + 18;
    const k = 1 + comboFlash * 0.25;
    ctx.save();
    ctx.translate(combo.x, combo.y);
    ctx.scale(k, k);
    ctx.fillStyle = game.streak >= 2 ? C.accent : C.surface;
    roundRect(ctx, 0, 0, w, 22, 11);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, 9, 11.5);
    ctx.restore();
  }
  if (!layout.portrait) {
    ctx.fillStyle = C.muted;
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`Lines ${game.lines}`, hud.x + hud.w, combo.y + 4);
  }
}

function ghostInfo() {
  // Where would the current piece land? From a drag, or the keyboard/tap cursor.
  if (state !== 'playing') return null;
  if (held && held.moved) {
    const piece = PIECES[held.id];
    const { r, c } = heldCell(held);
    return canPlace(game.board, piece, r, c) ? { piece, r, c, ok: true } : null;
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
  ctx.fillStyle = C.bg2;
  roundRect(ctx, x - 8, y - 8, size + 16, size + 16, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(46,230,197,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // empty sockets
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      roundRect(ctx, x + c * cell + cell * 0.06, y + r * cell + cell * 0.06, cell * 0.88, cell * 0.88, cell * 0.16);
      ctx.fill();
    }
  const ghost = ghostInfo();
  const lines = ghost && ghost.ok ? previewLines(game.board, ghost.piece, ghost.r, ghost.c) : { rows: [], cols: [] };
  // would-clear highlight
  if (lines.rows.length || lines.cols.length) {
    const a = 0.22 + Math.sin(time * 8) * 0.08;
    ctx.fillStyle = `rgba(255,201,77,${a})`;
    for (const r of lines.rows) ctx.fillRect(x, y + r * cell, size, cell);
    for (const c of lines.cols) ctx.fillRect(x + c * cell, y, cell, size);
  }
  // tiles
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) {
      const v = game.board[r * SIZE + c];
      if (!v) continue;
      const t = pops.get(r * SIZE + c);
      if (t !== undefined) {
        const k = 1 + Math.sin(Math.min(1, t / 0.25) * Math.PI) * 0.12;
        const cx = x + (c + 0.5) * cell;
        const cy = y + (r + 0.5) * cell;
        drawTile(ctx, cx - (cell * k) / 2, cy - (cell * k) / 2, cell * k, TILE[v]);
      } else drawTile(ctx, x + c * cell, y + r * cell, cell, TILE[v]);
    }
  // ghost preview
  if (ghost) {
    if (ghost.ok) {
      drawPiece(ctx, ghost.piece, x + ghost.c * cell, y + ghost.r * cell, cell, 0.42);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    } else {
      drawPiece(ctx, ghost.piece, x + ghost.c * cell, y + ghost.r * cell, cell, 0.3, C.danger);
      ctx.strokeStyle = C.danger;
    }
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    for (const [dr, dc] of ghost.piece.cells) {
      roundRect(ctx, x + (ghost.c + dc) * cell + 3, y + (ghost.r + dr) * cell + 3, cell - 6, cell - 6, cell * 0.16);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  // clearing animation
  for (const t of clearing) {
    const k = t.t / 0.45;
    const s = cell * (1 - k * 0.7);
    const cx = x + (t.c + 0.5) * cell;
    const cy = y + (t.r + 0.5) * cell;
    drawTile(ctx, cx - s / 2, cy - s / 2, s, k < 0.25 ? '#ffffff' : TILE[t.color] || C.accent, 1 - k);
  }
  for (const s of sweeps) {
    const k = s.t / 0.5;
    ctx.fillStyle = `rgba(255,255,255,${0.55 * (1 - k)})`;
    if (s.kind === 'row') ctx.fillRect(x, y + s.i * cell + (cell * k) / 2, size, cell * (1 - k));
    else ctx.fillRect(x + s.i * cell + (cell * k) / 2, y, cell * (1 - k), size);
  }
}

function drawTray(ctx) {
  layout.slots.forEach((s, i) => {
    const id = game.tray[i];
    const isSel = selected === i;
    ctx.fillStyle = isSel ? 'rgba(46,230,197,0.16)' : 'rgba(255,255,255,0.04)';
    roundRect(ctx, s.x + 4, s.y + 4, s.w - 8, s.h - 8, 14);
    ctx.fill();
    if (isSel) {
      ctx.strokeStyle = C.accent2;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.fillStyle = C.muted;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(String(i + 1), s.x + 14, s.y + 12);
    if (!id || (held && held.slot === i && (held.moved || held.type !== 'mouse'))) return;
    const piece = PIECES[id];
    const fits = pieceFits(game.board, piece);
    const bob = isSel ? Math.sin(time * 5) * 3 : 0;
    const tc = Math.min(layout.board.cell * 0.62, (s.w - 28) / piece.w, (s.h - 44) / piece.h);
    const px = s.x + s.w / 2 - (piece.w * tc) / 2;
    const py = s.y + s.h / 2 - (piece.h * tc) / 2 + bob;
    drawPiece(ctx, piece, px, py, tc, fits ? 1 : 0.3);
    if (!fits && state === 'playing') {
      ctx.fillStyle = C.muted;
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('No room', s.x + s.w / 2, s.y + s.h - 10);
    }
  });
}

function drawHeld(ctx) {
  const piece = PIECES[held.id];
  const cell = layout.board.cell;
  if (!held.moved && held.type === 'mouse') return; // a click picks up on release only if it was a drag
  const o = heldOrigin(held);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  drawPiece(ctx, piece, o.x, o.y, cell, 0.95);
  ctx.restore();
}

function drawStuck(ctx) {
  const { x, y, size } = layout.board;
  const waitForUndo = game.mode === 'kid' && canUndo(game);
  ctx.fillStyle = 'rgba(8,20,24,0.72)';
  roundRect(ctx, x - 8, y - 8, size + 16, size + 16, 16);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.accent3;
  ctx.font = `800 ${Math.round(size / 12)}px system-ui, sans-serif`;
  ctx.fillText('No room for any piece!', x + size / 2, y + size / 2 - size / 14);
  ctx.fillStyle = C.text;
  ctx.font = `600 ${Math.round(size / 26)}px system-ui, sans-serif`;
  const msg = waitForUndo ? 'Press Undo to try another move, or tap here to finish.' : 'None of your pieces fit on the board.';
  ctx.fillText(msg, x + size / 2, y + size / 2 + size / 20);
}

// ---------------------------------------------------------------- boot

relayout();
loadOrStart();
engine.start();
