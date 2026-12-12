// Tessera: pure game rules (no DOM). Unit-tested in tests/logic.test.mjs.
// Board = flat array of SIZE*SIZE numbers (0 = empty, 1..8 = tile colour), row-major.
// Pieces are referenced by id (e.g. "l4-2") so game state is plain JSON and easy to save.

export const SIZE = 8;
export const TRAY_SIZE = 3;
export const UNDO_PER_GAME = 3;
export const SAVE_VERSION = 1;
export const ALL_CLEAR_BONUS = 300;

// ---------------------------------------------------------------- pieces

/** Parse an ASCII shape ("##.|.##") into normalized [row, col] cells. */
export function parseShape(str) {
  const cells = [];
  str.split('|').forEach((line, r) => [...line].forEach((ch, c) => ch === '#' && cells.push([r, c])));
  return normalize(cells);
}

/** Move cells so the smallest row/col is 0, sorted for stable comparison. */
export function normalize(cells) {
  const minR = Math.min(...cells.map((c) => c[0]));
  const minC = Math.min(...cells.map((c) => c[1]));
  return cells.map(([r, c]) => [r - minR, c - minC]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

const rotate = (cells) => normalize(cells.map(([r, c]) => [c, -r]));
const key = (cells) => cells.map((c) => c.join(',')).join(';');

/** All distinct 90-degree rotations of a shape. */
export function rotations(cells) {
  const out = [];
  const seen = new Set();
  let cur = normalize(cells);
  for (let i = 0; i < 4; i++) {
    const k = key(cur);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(cur);
    }
    cur = rotate(cur);
  }
  return out;
}

// Base shapes: name -> [ascii, colour index]. Every rotation becomes its own piece id.
const SHAPES = {
  dot: ['#', 1],
  i2: ['##', 2],
  i3: ['###', 3],
  i4: ['####', 4],
  i5: ['#####', 5],
  l3: ['#.|##', 6],
  o2: ['##|##', 7],
  o3: ['###|###|###', 8],
  r23: ['###|###', 4],
  l4: ['#.|#.|##', 1],
  j4: ['.#|.#|##', 2],
  t4: ['###|.#.', 6],
  s4: ['.##|##.', 3],
  z4: ['##.|.##', 5],
  l5: ['#..|#..|###', 7]
};

/** Piece catalogue: id -> { id, name, cells, w, h, color }. */
export const PIECES = {};
for (const [name, [ascii, color]] of Object.entries(SHAPES)) {
  rotations(parseShape(ascii)).forEach((cells, i) => {
    const id = `${name}-${i}`;
    PIECES[id] = {
      id,
      name,
      cells,
      w: Math.max(...cells.map((c) => c[1])) + 1,
      h: Math.max(...cells.map((c) => c[0])) + 1,
      color
    };
  });
}
export const pieceIds = (name) => Object.keys(PIECES).filter((id) => PIECES[id].name === name);

/** Which shapes each mode deals, with relative weights. Kid: small and simple. Pro: big and awkward. */
export const POOLS = {
  kid: { dot: 3, i2: 4, i3: 4, l3: 4, o2: 3 },
  pro: { i2: 1, i3: 2, l3: 2, o2: 2, i4: 3, i5: 2, l4: 3, j4: 3, t4: 3, s4: 2, z4: 2, o3: 2, r23: 2, l5: 3 }
};

/** Small seeded PRNG (mulberry32) so tests and deals can be reproducible. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick a random piece id for a mode. */
export function randomPiece(mode, rng = Math.random) {
  const pool = POOLS[mode] || POOLS.kid;
  const entries = Object.entries(pool);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let roll = rng() * total;
  let name = entries[entries.length - 1][0];
  for (const [n, w] of entries) {
    if ((roll -= w) < 0) {
      name = n;
      break;
    }
  }
  const ids = pieceIds(name);
  return ids[Math.min(ids.length - 1, Math.floor(rng() * ids.length))];
}

// ---------------------------------------------------------------- board

export const emptyBoard = () => new Array(SIZE * SIZE).fill(0);
export const idx = (r, c) => r * SIZE + c;

/** Can this piece go with its top-left cell at (row, col)? */
export function canPlace(board, piece, row, col) {
  if (!piece) return false;
  for (const [dr, dc] of piece.cells) {
    const r = row + dr;
    const c = col + dc;
    if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) return false;
    if (board[idx(r, c)]) return false;
  }
  return true;
}

/** Return a new board with the piece placed (assumes canPlace). */
export function place(board, piece, row, col, color = piece.color) {
  const b = board.slice();
  for (const [dr, dc] of piece.cells) b[idx(row + dr, col + dc)] = color;
  return b;
}

/** Every top-left position where the piece fits. */
export function fitPositions(board, piece) {
  const out = [];
  if (!piece) return out;
  for (let r = 0; r <= SIZE - piece.h; r++) for (let c = 0; c <= SIZE - piece.w; c++) if (canPlace(board, piece, r, c)) out.push([r, c]);
  return out;
}

/** Keep a piece's top-left inside the board. */
export function clampPos(piece, row, col) {
  return [Math.max(0, Math.min(SIZE - piece.h, row)), Math.max(0, Math.min(SIZE - piece.w, col))];
}

/** The fitting position closest to (row, col), or null if the piece fits nowhere (keyboard cursor helper). */
export function nearestFit(board, piece, row, col) {
  let best = null;
  let bestD = Infinity;
  for (const [r, c] of fitPositions(board, piece)) {
    const d = (r - row) ** 2 + (c - col) ** 2;
    if (d < bestD) {
      bestD = d;
      best = [r, c];
    }
  }
  return best;
}

export function pieceFits(board, piece) {
  if (!piece) return false;
  for (let r = 0; r <= SIZE - piece.h; r++) for (let c = 0; c <= SIZE - piece.w; c++) if (canPlace(board, piece, r, c)) return true;
  return false;
}

/** Rows and columns that are completely filled. */
export function findFullLines(board) {
  const rows = [];
  const cols = [];
  for (let r = 0; r < SIZE; r++) {
    let full = true;
    for (let c = 0; c < SIZE && full; c++) if (!board[idx(r, c)]) full = false;
    if (full) rows.push(r);
  }
  for (let c = 0; c < SIZE; c++) {
    let full = true;
    for (let r = 0; r < SIZE && full; r++) if (!board[idx(r, c)]) full = false;
    if (full) cols.push(c);
  }
  return { rows, cols };
}

/** Cells (with their colours) covered by the given lines; a cell on a row AND a column is listed once. */
export function lineCells(board, { rows, cols }) {
  const seen = new Set();
  const out = [];
  const add = (r, c) => {
    const i = idx(r, c);
    if (seen.has(i)) return;
    seen.add(i);
    out.push({ r, c, color: board[i] });
  };
  for (const r of rows) for (let c = 0; c < SIZE; c++) add(r, c);
  for (const c of cols) for (let r = 0; r < SIZE; r++) add(r, c);
  return out;
}

/** Empty the given rows and columns at the same time (no gravity). */
export function clearLines(board, lines) {
  const b = board.slice();
  for (const { r, c } of lineCells(board, lines)) b[idx(r, c)] = 0;
  return b;
}

/** Lines that WOULD clear if the piece were placed at (row, col): for the drag preview. */
export function previewLines(board, piece, row, col) {
  if (!canPlace(board, piece, row, col)) return { rows: [], cols: [] };
  return findFullLines(place(board, piece, row, col));
}

// ---------------------------------------------------------------- scoring

/** Points for clearing n lines in one move: 10, 30, 60, 100, ... (multi-line bonus). */
export const linePoints = (n) => (10 * n * (n + 1)) / 2;

/**
 * Score one move.
 * - 1 point per placed cell.
 * - Clearing lines: linePoints(n) x combo, where combo = consecutive moves that cleared lines (this one included).
 * - Emptying the whole board: +ALL_CLEAR_BONUS.
 * A move that clears nothing resets the combo to 0.
 */
export function scoreMove({ cells, lines, streak = 0, allClear = false }) {
  const combo = lines > 0 ? streak + 1 : 0;
  const lp = lines > 0 ? linePoints(lines) * combo : 0;
  const bonus = lines > 0 && allClear ? ALL_CLEAR_BONUS : 0;
  return { points: cells + lp + bonus, linePoints: lp, bonus, streak: combo };
}

/** Short celebration label for a move (or '' when nothing special happened). */
export function comboLabel(lines, streak) {
  const names = ['', '', 'Double!', 'Triple!', 'Quad!'];
  const parts = [];
  if (lines >= 2) parts.push(names[lines] || `${lines} lines!`);
  if (streak >= 2) parts.push(`Combo x${streak}`);
  return parts.join(' ');
}

// ---------------------------------------------------------------- game state

/** Deal a fresh tray. Kid Mode re-rolls (a few times) so at least one piece always fits. */
export function dealTray(board, mode, rng = Math.random) {
  let tray = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    tray = Array.from({ length: TRAY_SIZE }, () => randomPiece(mode, rng));
    if (mode !== 'kid' || tray.some((id) => pieceFits(board, PIECES[id]))) return tray;
  }
  // Kid fallback: a single dot fits on any board with a gap.
  if (mode === 'kid' && board.some((v) => !v)) tray[0] = 'dot-0';
  return tray;
}

/** Game over: no remaining piece in the tray fits anywhere. */
export function isStuck(board, tray) {
  const left = tray.filter(Boolean);
  if (!left.length) return false;
  return !left.some((id) => pieceFits(board, PIECES[id]));
}

export function newGame(mode = 'kid', rng = Math.random) {
  const board = emptyBoard();
  return {
    mode: mode === 'pro' ? 'pro' : 'kid',
    board,
    tray: dealTray(board, mode, rng),
    score: 0,
    streak: 0,
    bestStreak: 0,
    lines: 0,
    moves: 0,
    undoLeft: mode === 'pro' ? 0 : UNDO_PER_GAME,
    history: []
  };
}

const snapshot = (s) => ({ board: s.board.slice(), tray: s.tray.slice(), score: s.score, streak: s.streak, bestStreak: s.bestStreak, lines: s.lines, moves: s.moves });

/**
 * Place tray piece `slot` with its top-left at (row, col). Returns null if the move is illegal,
 * otherwise { state, piece, placed, lines, cleared, n, points, linePoints, bonus, streak, allClear, refilled, stuck }.
 */
export function applyMove(state, slot, row, col, rng = Math.random) {
  const id = state.tray[slot];
  const piece = id && PIECES[id];
  if (!piece || !canPlace(state.board, piece, row, col)) return null;
  const placedBoard = place(state.board, piece, row, col);
  const lines = findFullLines(placedBoard);
  const n = lines.rows.length + lines.cols.length;
  const cleared = lineCells(placedBoard, lines);
  const board = clearLines(placedBoard, lines);
  const allClear = n > 0 && board.every((v) => !v);
  const s = scoreMove({ cells: piece.cells.length, lines: n, streak: state.streak, allClear });

  let tray = state.tray.slice();
  tray[slot] = null;
  let refilled = false;
  if (tray.every((t) => !t)) {
    tray = dealTray(board, state.mode, rng);
    refilled = true;
  }
  const history = state.undoLeft > 0 ? [...state.history, snapshot(state)].slice(-state.undoLeft) : [];
  const next = {
    ...state,
    board,
    tray,
    score: state.score + s.points,
    streak: s.streak,
    bestStreak: Math.max(state.bestStreak, s.streak),
    lines: state.lines + n,
    moves: state.moves + 1,
    history
  };
  return {
    state: next,
    piece,
    placed: piece.cells.map(([dr, dc]) => ({ r: row + dr, c: col + dc })),
    lines,
    cleared,
    n,
    points: s.points,
    linePoints: s.linePoints,
    bonus: s.bonus,
    streak: s.streak,
    allClear,
    refilled,
    stuck: isStuck(board, tray)
  };
}

export const canUndo = (state) => state.undoLeft > 0 && state.history.length > 0;

/** Undo the last move (Kid Mode, UNDO_PER_GAME per game). Returns the previous state, or null. */
export function undo(state) {
  if (!canUndo(state)) return null;
  const prev = state.history[state.history.length - 1];
  return { ...state, ...snapshot(prev), undoLeft: state.undoLeft - 1, history: state.history.slice(0, -1) };
}

// ---------------------------------------------------------------- save / restore

const boardToString = (b) => b.join('');
const isTray = (t) => Array.isArray(t) && t.length === TRAY_SIZE && t.every((id) => id === null || Object.hasOwn(PIECES, id)) && t.some(Boolean);
const isCount = (n) => Number.isInteger(n) && n >= 0;

function boardFromString(str) {
  if (typeof str !== 'string' || str.length !== SIZE * SIZE || !/^[0-8]+$/.test(str)) return null;
  return [...str].map(Number);
}

/** Plain JSON for storage (board as a 64-character string). */
export function serialize(state) {
  const snap = (s) => ({ board: boardToString(s.board), tray: s.tray, score: s.score, streak: s.streak, bestStreak: s.bestStreak, lines: s.lines, moves: s.moves });
  return { v: SAVE_VERSION, mode: state.mode, ...snap(state), undoLeft: state.undoLeft, history: state.history.map(snap) };
}

function restoreSnap(o) {
  if (!o || typeof o !== 'object') return null;
  const board = boardFromString(o.board);
  if (!board || !isTray(o.tray)) return null;
  for (const k of ['score', 'streak', 'bestStreak', 'lines', 'moves']) if (!isCount(o[k])) return null;
  return { board, tray: o.tray.slice(), score: o.score, streak: o.streak, bestStreak: o.bestStreak, lines: o.lines, moves: o.moves };
}

/** Validate saved JSON and rebuild a state; returns null for anything missing, corrupt or from another version. */
export function deserialize(obj) {
  if (!obj || typeof obj !== 'object' || obj.v !== SAVE_VERSION) return null;
  if (obj.mode !== 'kid' && obj.mode !== 'pro') return null;
  const base = restoreSnap(obj);
  if (!base) return null;
  if (!Number.isInteger(obj.undoLeft) || obj.undoLeft < 0 || obj.undoLeft > UNDO_PER_GAME) return null;
  if (obj.mode === 'pro' && obj.undoLeft !== 0) return null;
  if (!Array.isArray(obj.history)) return null;
  const history = obj.history.map(restoreSnap);
  if (history.some((h) => !h)) return null;
  return { mode: obj.mode, ...base, undoLeft: obj.undoLeft, history: obj.undoLeft ? history.slice(-obj.undoLeft) : [] };
}

// ---------------------------------------------------------------- drag + feedback helpers

/**
 * Magnetic drop target for a dragged piece whose top-left sits at the fractional cell (fr, fc).
 * Tries the nearest whole cell first, then the neighbouring cells within `radius` cells, and
 * returns the closest position where the piece fits, or null. Keeps drops crisp without
 * pixel-perfect aim.
 */
export function snapTarget(board, piece, fr, fc, radius = 0.85) {
  if (!piece) return null;
  // Slightly over an edge (up to 3/4 of a cell) counts as at the edge; further out is no drop.
  const maxR = SIZE - piece.h;
  const maxC = SIZE - piece.w;
  if (fr < -0.75 || fc < -0.75 || fr > maxR + 0.75 || fc > maxC + 0.75) return null;
  fr = Math.max(0, Math.min(maxR, fr));
  fc = Math.max(0, Math.min(maxC, fc));
  const r0 = Math.round(fr);
  const c0 = Math.round(fc);
  let best = null;
  let bestD = Infinity;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const r = r0 + dr;
      const c = c0 + dc;
      const d = Math.hypot(r - fr, c - fc);
      if (d > radius && !(dr === 0 && dc === 0)) continue;
      if (d < bestD && canPlace(board, piece, r, c)) {
        best = [r, c];
        bestD = d;
      }
    }
  }
  return best;
}

/** One-line chain hint for the HUD ('' when no chain is running). */
export function streakHint(streak) {
  if (!streak) return '';
  if (streak === 1) return 'Clear again for x2';
  return `Combo x${streak} · next x${streak + 1}`;
}

const PIECE_NAMES = {
  dot: 'single square',
  i2: '2-square bar',
  i3: '3-square bar',
  i4: '4-square bar',
  i5: '5-square bar',
  l3: 'small corner',
  o2: '2 by 2 square',
  o3: '3 by 3 block',
  r23: '2 by 3 block',
  l4: 'L shape',
  j4: 'J shape',
  t4: 'T shape',
  s4: 'S shape',
  z4: 'Z shape',
  l5: 'big corner'
};

/** Plain-words name of a piece for screen-reader announcements ("3-square bar, upright"). */
export function describePiece(piece) {
  if (!piece) return '';
  const base = PIECE_NAMES[piece.name] || 'piece';
  if (/^i\d$/.test(piece.name)) return `${base}, ${piece.h > piece.w ? 'upright' : 'flat'}`;
  return base;
}
