// Tessera game rules: piece fitting, line clearing, combo scoring, game-over detection, save/restore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SIZE, PIECES, POOLS, UNDO_PER_GAME, ALL_CLEAR_BONUS, parseShape, rotations, pieceIds, mulberry32, randomPiece,
  emptyBoard, idx, canPlace, place, fitPositions, pieceFits, clampPos, nearestFit, findFullLines, lineCells, clearLines, previewLines,
  linePoints, scoreMove, comboLabel, dealTray, isStuck, newGame, applyMove, canUndo, undo, serialize, deserialize,
  snapTarget, streakHint, describePiece
} from '../logic.js';

/** Build a board from 8 strings ('#' filled, '.' empty). */
function board(rows) {
  const b = emptyBoard();
  rows.forEach((line, r) => [...line].forEach((ch, c) => ch === '#' && (b[idx(r, c)] = 3)));
  return b;
}
const FULL = '########';
const EMPTY = '........';

// ---------------------------------------------------------------- pieces

test('piece catalogue: rotations are distinct and normalized', () => {
  assert.equal(rotations(parseShape('##|##')).length, 1, 'square has 1 rotation');
  assert.equal(rotations(parseShape('####')).length, 2, 'line has 2 rotations');
  assert.equal(rotations(parseShape('###|.#.')).length, 4, 'T has 4 rotations');
  assert.equal(rotations(parseShape('.##|##.')).length, 2, 'S has 2 rotations');
  for (const p of Object.values(PIECES)) {
    assert.ok(p.cells.every(([r, c]) => r >= 0 && c >= 0 && r < p.h && c < p.w), p.id);
    assert.ok(p.cells.some(([r]) => r === 0) && p.cells.some(([, c]) => c === 0), `${p.id} normalized`);
    assert.ok(p.color >= 1 && p.color <= 8, `${p.id} colour`);
  }
  assert.deepEqual(pieceIds('i3').sort(), ['i3-0', 'i3-1']);
});

test('Kid pieces are small and simple, Pro pieces include larger ones', () => {
  const size = (name) => PIECES[pieceIds(name)[0]].cells.length;
  const kidMax = Math.max(...Object.keys(POOLS.kid).map(size));
  const proMax = Math.max(...Object.keys(POOLS.pro).map(size));
  assert.ok(kidMax <= 4, `kid max ${kidMax}`);
  assert.ok(proMax >= 9, `pro max ${proMax}`);
  const rng = mulberry32(7);
  for (let i = 0; i < 500; i++) assert.ok(PIECES[randomPiece('kid', rng)].cells.length <= 4);
  let big = 0;
  for (let i = 0; i < 500; i++) if (PIECES[randomPiece('pro', rng)].cells.length >= 5) big++;
  assert.ok(big > 100, `pro deals plenty of big pieces (${big}/500)`);
});

test('seeded RNG is reproducible', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
});

// ---------------------------------------------------------------- fitting

test('canPlace respects the board edges and filled cells', () => {
  const b = board(['#.......', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  const sq = PIECES['o2-0'];
  assert.equal(canPlace(b, sq, 0, 0), false, 'overlaps a filled cell');
  assert.equal(canPlace(b, sq, 0, 1), true);
  assert.equal(canPlace(b, sq, 6, 6), true, 'bottom-right corner');
  assert.equal(canPlace(b, sq, 7, 6), false, 'off the bottom');
  assert.equal(canPlace(b, sq, 6, 7), false, 'off the right');
  assert.equal(canPlace(b, sq, -1, 2), false, 'off the top');
  assert.equal(canPlace(b, null, 0, 0), false);
});

test('place does not mutate and writes the piece colour', () => {
  const b = emptyBoard();
  const p = PIECES['i3-0'];
  const nb = place(b, p, 2, 3);
  assert.equal(b.filter(Boolean).length, 0);
  assert.deepEqual([nb[idx(2, 3)], nb[idx(2, 4)], nb[idx(2, 5)]], [p.color, p.color, p.color]);
  assert.equal(nb.filter(Boolean).length, 3);
});

test('fitPositions / pieceFits / nearestFit on a nearly full board', () => {
  const rows = Array(8).fill(FULL);
  rows[4] = '###..###';
  const b = board(rows);
  assert.deepEqual(fitPositions(b, PIECES['i2-0']), [[4, 3]]);
  assert.equal(pieceFits(b, PIECES['i2-0']), true);
  assert.equal(pieceFits(b, PIECES['i2-1']), false, 'vertical domino has no room');
  assert.equal(pieceFits(b, PIECES['o2-0']), false);
  assert.deepEqual(nearestFit(b, PIECES['dot-0'], 0, 0), [4, 3]);
  assert.equal(nearestFit(b, PIECES['o2-0'], 0, 0), null);
  assert.deepEqual(clampPos(PIECES['i5-0'], 9, 9), [7, 3]);
  assert.deepEqual(fitPositions(emptyBoard(), PIECES['o3-0']).length, 36);
});

// ---------------------------------------------------------------- line clearing

test('full rows and columns are found and cleared together, without gravity', () => {
  const b = board(['#.......', FULL, '#.......', '#.......', '#.......', '#.......', '#.......', '#......#']);
  const lines = findFullLines(b);
  assert.deepEqual(lines, { rows: [1], cols: [0] });
  assert.equal(lineCells(b, lines).length, 15, 'the shared corner cell counts once');
  const nb = clearLines(b, lines);
  assert.equal(nb.filter(Boolean).length, 1, 'only the bottom-right cell stays');
  assert.equal(nb[idx(7, 7)], 3, 'nothing falls');
});

test('previewLines shows what a drop would clear', () => {
  const b = board(['######..', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  assert.deepEqual(previewLines(b, PIECES['i2-0'], 0, 6), { rows: [0], cols: [] });
  assert.deepEqual(previewLines(b, PIECES['i2-0'], 1, 6), { rows: [], cols: [] });
  assert.deepEqual(previewLines(b, PIECES['i2-0'], 0, 5), { rows: [], cols: [] }, 'illegal drop previews nothing');
});

// ---------------------------------------------------------------- scoring

test('multi-line bonus and consecutive-turn combos', () => {
  assert.deepEqual([1, 2, 3, 4].map(linePoints), [10, 30, 60, 100]);
  assert.deepEqual(scoreMove({ cells: 4, lines: 0, streak: 3 }), { points: 4, linePoints: 0, bonus: 0, streak: 0 }, 'no clear resets the combo');
  assert.deepEqual(scoreMove({ cells: 3, lines: 1, streak: 0 }), { points: 13, linePoints: 10, bonus: 0, streak: 1 });
  assert.deepEqual(scoreMove({ cells: 3, lines: 2, streak: 0 }), { points: 33, linePoints: 30, bonus: 0, streak: 1 });
  assert.deepEqual(scoreMove({ cells: 2, lines: 1, streak: 2 }), { points: 32, linePoints: 30, bonus: 0, streak: 3 }, '3rd clear in a row = x3');
  assert.equal(scoreMove({ cells: 2, lines: 2, streak: 0, allClear: true }).bonus, ALL_CLEAR_BONUS);
  assert.equal(comboLabel(1, 1), '');
  assert.equal(comboLabel(2, 1), 'Double!');
  assert.equal(comboLabel(1, 3), 'Combo x3');
  assert.equal(comboLabel(3, 2), 'Triple! Combo x2');
  assert.equal(comboLabel(6, 1), '6 lines!');
});

test('applyMove scores, clears, tracks the combo and refills the tray', () => {
  const rows = Array(8).fill(EMPTY);
  rows[0] = '######..';
  rows[1] = '#######.';
  rows[7] = '.......#';
  let s = { ...newGame('pro', mulberry32(1)), board: board(rows), tray: ['i2-0', 'dot-0', 'i3-0'] };
  const move1 = applyMove(s, 0, 0, 6, mulberry32(2));
  assert.equal(move1.n, 1);
  assert.deepEqual(move1.lines.rows, [0]);
  assert.equal(move1.points, 2 + 10);
  assert.equal(move1.streak, 1);
  assert.equal(move1.cleared.length, 8);
  assert.deepEqual(move1.state.tray, [null, 'dot-0', 'i3-0']);
  const move2 = applyMove(move1.state, 1, 1, 7, mulberry32(2));
  assert.equal(move2.n, 1, 'second consecutive clear');
  assert.equal(move2.streak, 2);
  assert.equal(move2.points, 1 + 10 * 2);
  assert.equal(move2.allClear, false);
  const move3 = applyMove(move2.state, 2, 5, 0, mulberry32(3));
  assert.equal(move3.streak, 0, 'a move without a clear breaks the chain');
  assert.equal(move3.refilled, true);
  assert.equal(move3.state.tray.filter(Boolean).length, 3);
  assert.equal(move3.state.score, 12 + 21 + 3);
  assert.equal(move3.state.bestStreak, 2);
  assert.equal(move3.state.lines, 2);
  assert.equal(move3.state.moves, 3);
  assert.equal(applyMove(move3.state, 0, 9, 9), null, 'illegal move');
});

test('all-clear bonus', () => {
  const rows = Array(8).fill(EMPTY);
  rows[0] = '#######.';
  const s = { ...newGame('kid', mulberry32(1)), board: board(rows), tray: ['dot-0', 'dot-0', 'dot-0'] };
  const r = applyMove(s, 0, 0, 7);
  assert.equal(r.allClear, true);
  assert.equal(r.points, 1 + 10 + ALL_CLEAR_BONUS);
});

// ---------------------------------------------------------------- game over

test('game over only when no remaining piece fits', () => {
  const rows = Array(8).fill(FULL);
  rows[3] = '##.#####';
  const b = board(rows);
  assert.equal(isStuck(b, ['o2-0', 'i3-0', null]), true);
  assert.equal(isStuck(b, ['o2-0', 'dot-0', null]), false, 'the dot still fits');
  assert.equal(isStuck(b, [null, null, null]), false, 'empty tray is not game over (it refills)');
  assert.equal(isStuck(emptyBoard(), ['o3-0', 'i5-0', 'l5-0']), false);
});

test('applyMove reports when the next position is stuck', () => {
  const rows = Array(8).fill('#.#.#.#.');
  rows[7] = '.#.#.#.#';
  const s = { ...newGame('pro'), board: board(rows), tray: ['dot-0', 'o2-0', null] };
  const r = applyMove(s, 0, 0, 1);
  assert.equal(r.n, 0);
  assert.equal(r.stuck, true, 'the 2x2 square cannot fit anywhere');
});

test('Kid deals always contain a piece that fits; Pro deals may not', () => {
  const rows = Array(8).fill(FULL);
  rows[2] = '#.######';
  const b = board(rows);
  const rng = mulberry32(99);
  for (let i = 0; i < 50; i++) {
    const tray = dealTray(b, 'kid', rng);
    assert.equal(tray.length, 3);
    assert.ok(tray.some((id) => pieceFits(b, PIECES[id])), 'kid tray has a fitting piece');
  }
  const proStuck = Array.from({ length: 50 }, () => isStuck(b, dealTray(b, 'pro', rng))).filter(Boolean).length;
  assert.ok(proStuck > 0, 'pro is not rigged');
});

// ---------------------------------------------------------------- undo

test('Kid Mode undo: 3 per game, restores board, tray and score; Pro has none', () => {
  let s = newGame('kid', mulberry32(5));
  assert.equal(s.undoLeft, UNDO_PER_GAME);
  assert.equal(canUndo(s), false, 'nothing to undo yet');
  const before = s;
  const slot = s.tray.findIndex(Boolean);
  const r = applyMove(s, slot, 0, 0, mulberry32(6));
  s = r.state;
  assert.equal(canUndo(s), true);
  const u = undo(s);
  assert.deepEqual(u.board, before.board);
  assert.deepEqual(u.tray, before.tray);
  assert.equal(u.score, 0);
  assert.equal(u.undoLeft, 2);
  // Use up all undos
  let t = u;
  for (let i = 0; i < 5; i++) {
    const sl = t.tray.findIndex(Boolean);
    const pos = fitPositions(t.board, PIECES[t.tray[sl]])[0];
    t = applyMove(t, sl, pos[0], pos[1], mulberry32(10 + i)).state;
    assert.ok(t.history.length <= t.undoLeft, 'history never exceeds remaining undos');
  }
  t = undo(undo(t));
  assert.equal(t.undoLeft, 0);
  assert.equal(undo(t), null, 'no more undos');
  const p = newGame('pro', mulberry32(5));
  const pr = applyMove(p, p.tray.findIndex(Boolean), 0, 0).state;
  assert.equal(p.undoLeft, 0);
  assert.equal(pr.history.length, 0);
  assert.equal(undo(pr), null);
});

// ---------------------------------------------------------------- save / restore

test('save/restore round-trips a game in progress (including undo history)', () => {
  let s = newGame('kid', mulberry32(11));
  for (let i = 0; i < 4; i++) {
    const sl = s.tray.findIndex(Boolean);
    const pos = fitPositions(s.board, PIECES[s.tray[sl]])[0];
    s = applyMove(s, sl, pos[0], pos[1], mulberry32(20 + i)).state;
  }
  const json = JSON.parse(JSON.stringify(serialize(s)));
  assert.equal(typeof json.board, 'string');
  assert.equal(json.board.length, SIZE * SIZE);
  const back = deserialize(json);
  assert.deepEqual(back, s);
  assert.deepEqual(undo(back), undo(s));
});

test('restore rejects missing, corrupt or foreign saves', () => {
  const good = serialize(newGame('pro', mulberry32(3)));
  assert.ok(deserialize(good));
  assert.equal(deserialize(null), null);
  assert.equal(deserialize('nope'), null);
  assert.equal(deserialize({ ...good, v: 99 }), null, 'other save version');
  assert.equal(deserialize({ ...good, mode: 'easy' }), null);
  assert.equal(deserialize({ ...good, board: 'x'.repeat(64) }), null);
  assert.equal(deserialize({ ...good, board: '0'.repeat(63) }), null);
  assert.equal(deserialize({ ...good, tray: ['not-a-piece', null, null] }), null);
  assert.equal(deserialize({ ...good, tray: [null, null, null] }), null);
  assert.equal(deserialize({ ...good, score: -5 }), null);
  assert.equal(deserialize({ ...good, undoLeft: 3 }), null, 'pro cannot have undos');
  assert.equal(deserialize({ ...good, history: [{}] }), null);
});

// ---------------------------------------------------------------- drag + feedback helpers

test('snapTarget: exact spot, magnetic snap to a nearby fit, and no snap from too far away', () => {
  const b = board([
    '##......',
    '##......',
    EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY
  ]);
  const sq = PIECES['o2-0'];
  assert.deepEqual(snapTarget(b, sq, 4, 4), [4, 4], 'free spot is used as-is');
  assert.deepEqual(snapTarget(b, sq, 0.3, 1.4), [0, 2], 'blocked spot snaps to the nearest fit');
  assert.deepEqual(snapTarget(b, sq, 6.4, 6.4), [6, 6], 'rounds to the nearest cell');
  assert.deepEqual(snapTarget(b, sq, 6.7, 6.6), [6, 6], 'a little off the edge snaps back inside');
  assert.equal(snapTarget(b, sq, 8, 3), null, 'well off the board is no drop');
  const full = board(['########', '########', '########', '########', '########', '########', '########', '#######.']);
  assert.equal(snapTarget(full, sq, 6, 6), null, 'nowhere to go');
  assert.equal(snapTarget(full, PIECES['dot-0'], 5.2, 5.2), null, 'the only gap is too far away to snap to');
  assert.deepEqual(snapTarget(full, PIECES['dot-0'], 6.6, 6.7), [7, 7]);
  assert.equal(snapTarget(b, null, 0, 0), null);
});

test('streakHint explains the chain', () => {
  assert.equal(streakHint(0), '');
  assert.equal(streakHint(1), 'Clear again for x2');
  assert.equal(streakHint(3), 'Combo x3 · next x4');
});

test('describePiece gives every piece a plain name', () => {
  for (const p of Object.values(PIECES)) assert.ok(describePiece(p).length > 3, p.id);
  assert.equal(describePiece(PIECES['i3-0']), '3-square bar, flat');
  assert.equal(describePiece(PIECES['i3-1']), '3-square bar, upright');
  assert.equal(describePiece(PIECES['o2-0']), '2 by 2 square');
  assert.equal(describePiece(null), '');
});
