// Per-game configuration for the Family Arcade kit (shared/*.js reads only this object).
import { VERSION } from './version.js';

export default {
  id: 'block-grid-puzzle', // repo/folder name; storage prefix becomes familyArcade:block-grid-puzzle:
  brand: 'Tessera',
  tagline: 'Place the pieces. Clear the lines. Take your time.',
  version: VERSION,
  repo: 'lance6x5/block-grid-puzzle', // feedback links + license link
  counter: { owner: 'lance6x5' }, // visit counter key: lance6x5.github.io/block-grid-puzzle (false to disable)
  // Enter picks up a piece, arrows move it, Space drops it (the game is always ready: there's no timer).
  smoke: { keys: ['Enter', 'ArrowLeft', 'ArrowDown', 'Space'] },
  // No `theme` here on purpose: colours live in style.css as light + dark tokens (the kit would
  // pin them inline and switch off the dark theme). game.js reads the same tokens for the canvas.
  howToPlay: {
    goal: 'Drag a piece onto the mosaic floor. Fill a whole row or column and it clears away in a flash of gold. Clear several lines at once, or on turns in a row, for combo points. No timer: the game ends only when none of your pieces fit.',
    keyboard: [
      ['1 / 2 / 3', 'Pick up a piece'],
      ['Enter', 'Pick up the next piece (or drop the one you hold)'],
      ['← ↑ → ↓ or W A S D', 'Move the piece on the grid'],
      ['Space / Enter', 'Drop the piece'],
      ['U or Backspace', 'Undo (Kid Mode)'],
      ['P / Esc', 'Pause']
    ],
    touch: [
      ['Drag a piece', 'It floats above your finger; a see-through outline shows where it will land'],
      ['Let go', 'It snaps into the nearest spot that fits'],
      ['Tap a piece, then tap the grid', 'Another way to place it'],
      ['Undo button', 'Take back your last move (Kid Mode)'],
      ['Pause button', 'Pause']
    ],
    kid: 'Smaller, simpler pieces (at most 4 squares), and every new set has at least one piece that fits. Undo up to 3 times per game.',
    pro: 'Bigger, trickier pieces: long bars, L shapes, zig-zags, even a 3x3 block. No undo.',
    tips: [
      'Rows and columns that would clear glow gold while you drag.',
      'Your game is saved after every move, so you can close the tab and come back later.',
      'Keep space for the big pieces: an empty 3x3 corner is gold in Pro Mode.'
    ]
  }
};
