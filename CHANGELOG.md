# Changelog

All notable changes to Tessera are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-11

### Changed

- A new look: the board is now a Byzantine mosaic floor. Empty squares are small stone tesserae set in visible grout, the pieces are glass smalti in lapis, terracotta, ochre, verdigris, porphyry and gold leaf with slightly hand-cut edges and a glassy sheen, the floor has a border of gold tesserae, and the score sits in a panel framed with a key pattern. Headings and the score use Cinzel, everything else Alegreya Sans (both stored with the game, so it still works offline).
- Tessera now has a light theme (warm limestone) and a dark theme (a candlelit basilica in deep umber and gold). It follows your device's light or dark setting.
- Cleared lines flash to gold leaf that catches the light as it runs along the line, then the tiles lift away. With reduced motion turned on in your device settings the line simply clears, with no flash, shake or flying chips.
- Drops are more forgiving: let go of a piece close to a spot where it fits and it snaps in. A piece you drop where it can't go slides back to its place in the tray instead of jumping there.
- The chain bonus is explained where it happens: a ribbon on the floor's border says "Clear again for x2", then "Combo x2 · next x3".
- On a new game an empty floor tells you what to do first ("Place your first piece").
- How to Play is shorter, shows the touch controls first on phones and tablets, lists gestures as plain words, and keeps the "Let's play!" button in reach while you scroll.
- The "No room for any piece" message now sits on a framed plaque over the dimmed floor; in Kid Mode the Undo button glows until you choose.
- The score counts up to its new value, and a placed piece settles into the floor with a small press.

### Added

- A "New best score!" moment in the middle of a game: the first time your score passes your saved best, the ribbon turns gold, the score panel catches the light and a short chime plays (once per game).
- Light haptic taps on phones that support vibration: a tap when a piece is set, a stronger one on clears and a new best. The sound switch turns them off too.
- Screen readers now hear what happens: the piece you pick up, points scored, lines cleared, combos, new pieces, undo, a new best and "No room for any piece".

### Fixed

- The game-over screen showed the word "null" above the score when you didn't set a new high score.

## [1.0.0] - 2026-11-27

### Added

- Tessera, a relaxing drag-and-drop block puzzle on an 8x8 grid: 3 random pieces at a time, a see-through ghost preview that snaps to the grid, and rows/columns that light up when your drop would clear them. No timer.
- Row and column clears (at the same time, no gravity) with a multi-line bonus (10 / 30 / 60 / 100 ... points) and consecutive-turn chain combos (line points x combo), plus a 300-point bonus for emptying the board. Bigger combos mean bigger particle bursts, more screen shake and rising sounds.
- Game over only when none of the remaining pieces fit, with a clear "No room for any piece!" message on the board and a "Why: No piece fits" line on the game-over screen.
- Kid Mode: smaller, simpler pieces (at most 4 squares), every new set contains a piece that fits, and an Undo button with 3 undos per game (when no piece fits, the game waits so you can undo). Pro Mode: bigger pieces (bars of 4 and 5, L, J, T, S, Z, 2x3, big L and a 3x3 block) and no undo. Kid and Pro best scores are saved separately.
- The game in progress is saved after every move (per mode, `familyArcade:block-grid-puzzle:save:kid` / `save:pro`), so closing the tab doesn't lose it.
- Touch: the dragged piece floats above your finger so you can always see it. Tap a piece, then tap the grid, as an alternative to dragging. Mouse drag and keyboard play (1/2/3 pick a piece, arrows or WASD move it, Space/Enter drop it, U undoes).
- How to Play dialog (first visit and "?"), pause/resume with P, Esc or the pause button, auto-pause when the tab is hidden, game-over screen with score, best, lines cleared, best combo and pieces placed, and a "New high score!" celebration.
- Synthesized sound effects (Web Audio) with the global Family Arcade mute; particles, floating points and screen shake that respect `prefers-reduced-motion`.
- "Install app" button in the header when the browser can install the game.
- Installable, offline-capable PWA with a service worker (`familyArcade-block-grid-puzzle-v1.0.0`) that only deletes its own old caches and never touches the visit counter request.
- Branding: Tessera logo and mark (a mosaic of glossy tiles with the last tile about to drop into its socket), favicon, SVG + PNG PWA icons, deep teal / coral / mint / saffron palette.
- In-app Feedback menu (footer and pause menu) opening pre-filled GitHub issue forms, issue templates and CONTRIBUTING.md with the triage flow.
- Anonymous visit counter in the footer via [Abacus](https://github.com/JasonLovesDoggo/abacus): one hit per browser session, no game data, skipped on localhost and with Do Not Track / Global Privacy Control.
- Studio credit in the footer (Silverlight DevTech mark, copyright, license link and "More apps" link), a "More games" link in the header, `LICENSE.md` (PolyForm Noncommercial 1.0.0), README License and Trademarks sections.
- Built on the Family Arcade kit (`shared/`, unchanged), with plain-Node unit tests (piece fitting, line clearing, combo scoring, game-over detection, undo, save/restore) and a dependency-free headless-browser smoke test.

[Unreleased]: https://github.com/lance6x5/block-grid-puzzle/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/lance6x5/block-grid-puzzle/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/lance6x5/block-grid-puzzle/releases/tag/v1.0.0
