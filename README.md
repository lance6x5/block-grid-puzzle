<p align="center"><img src="icons/logo.svg" alt="Tessera" width="420" /></p>

# Tessera

**Place the pieces. Clear the lines. Take your time.** A relaxing drag-and-drop block puzzle for kids and grown-ups, set as a Byzantine mosaic. Fit pieces of glass smalti onto an 8x8 mosaic floor; fill a whole row or column and it clears away in a flash of gold leaf. There's no timer, so kids can take their time while grown-ups chase big combos.

A **Silverlight DevTech** project · © 2026 Silverlight DevTech. Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md).

More apps: https://lance6x5.github.io/

![Visits](https://abacus.jasoncameron.dev/get/lance6x5.github.io/block-grid-puzzle/shield)

_Repository: `block-grid-puzzle`. Game 5 of the Family Arcade._

**Play it:** https://lance6x5.github.io/block-grid-puzzle/

## How to play

You always have 3 pieces. Drag one onto the grid: a see-through outline shows exactly where it will land, and any rows or columns it would complete glow gold. Let go close to a spot where the piece fits and it snaps in; drop it where it can't go and it slides back to the tray. When all 3 pieces are used you get 3 new ones. Pieces never fall and can't be rotated. The game ends only when **none** of your remaining pieces fit anywhere; the board then says "No room for any piece!".

| | Keyboard | Touch / mouse |
| --- | --- | --- |
| Pick up a piece | 1 / 2 / 3 (or Enter for the next one) | Press on it in the tray |
| Move it | ← ↑ → ↓ or W A S D | Drag it (on touch it floats above your finger) |
| Drop it | Space or Enter | Let go where the ghost shows |
| Another way to place | | Tap a piece, then tap the grid |
| Undo (Kid Mode) | U or Backspace | Undo button |
| Pause / resume | P or Esc | Pause button |

### Scoring

- **1 point** for every square you place.
- **Line clears**: 10 for one line, 30 for two at once, 60 for three, 100 for four, and so on (rows and columns count the same, and clear at the same time).
- **Chain combo**: clear lines on turns in a row and the line points are multiplied: x2 on the second turn, x3 on the third... A turn that clears nothing ends the chain.
- **Board clear**: +300 when the whole grid is empty after a clear.

Bigger combos get more gold-leaf chips, a little screen shake, a rising chime and labels like "Double!" or "Combo x3". A ribbon on the floor's border shows the chain ("Clear again for x2", "Combo x2 · next x3"), and the first time in a game that your score passes your saved best, the ribbon turns gold and says "New best score!".

### Kid Mode vs. Pro Mode

- **Kid Mode**: small, simple pieces (single squares, 2- and 3-bars, small corners and the 2x2 square), every new set has at least one piece that fits, and an **Undo** button with **3 undos per game**. If no piece fits, the game waits so you can use an undo (or tap to finish).
- **Pro Mode**: bigger pieces (bars of 4 and 5, L, J, T, S and Z shapes, 2x3 blocks, a big corner and a 3x3 block), purely random sets, and no undo.
- Kid and Pro best scores are saved separately on your device, and each mode keeps its own game in progress, so switching modes never throws a game away. Use **Restart** in the pause menu for a fresh game.

### Saved games

Your game is saved after every move (in browser storage, `familyArcade:block-grid-puzzle:save:kid` / `save:pro`), so you can close the tab or the app and carry on later. A finished game removes its save.

How to Play opens automatically on your first visit and any time from the **?** button. The game pauses by itself when you switch tabs. Sound is synthesized in the browser; the mute button mutes every Family Arcade game on this site.

## Features

- Zero dependencies, no build step: plain HTML, CSS and ES modules, Canvas 2D graphics and Web Audio sound.
- Drag with ghost preview and snapping, line-clear preview, tap-tap placement and full keyboard play (the keyboard cursor jumps to the nearest spot where the piece fits).
- On touch screens the dragged piece is lifted above your finger so it is never hidden.
- Responsive layout: tray under the board in portrait, beside it in landscape; crisp on high-DPI screens.
- Works offline after the first visit (great for car trips) and can be installed as an app: an **Install app** button appears in the header when your browser supports it (on iPhone/iPad it shows the Share > Add to Home Screen steps).
- Light and dark themes (warm limestone / candlelit basilica) that follow the device setting.
- Respects `prefers-reduced-motion`: lines clear instantly, with no gold-leaf flash, shake, flying chips or bobbing.
- Screen-reader announcements (a polite live region) for picking up pieces, points, clears, combos, undo, a new best and game over.
- Light haptic taps on phones that support vibration (off when the sound is muted).
- Kid-safe: no ads, no accounts, no links out except the homepage, feedback and license links.

## Run locally

No install needed. Serve the **parent** folder so relative paths are tested from a subfolder, just like on GitHub Pages:

```bash
cd ..            # the folder that contains block-grid-puzzle/
python -m http.server 8000
# open http://localhost:8000/block-grid-puzzle/
```

Tests (Node 22+, no npm packages):

```bash
node --test                                                     # logic + kit unit tests
node tests/smoke.mjs http://localhost:8000/block-grid-puzzle/   # headless Chrome/Edge smoke test
```

`tests/logic.test.mjs` covers piece fitting, line clearing, multi-line and chain-combo scoring, game-over detection, undo, and save/restore (including rejecting corrupt saves). The smoke test checks for console errors, How to Play, keyboard/touch/mouse input, the Kid/Pro toggle, pause/resume, a forced game over with the high score saved, no page scroll at 375px and 1100px, an offline reload through the service worker, and installability.

## Deployment

GitHub Pages serves the `main` branch root as-is (`.nojekyll` is present). Every path is relative, so the game works at `https://lance6x5.github.io/block-grid-puzzle/`. The service worker cache is named `familyArcade-block-grid-puzzle-v<version>`; bump `CACHE_VERSION` in `sw.js` with `version.js` on each release so players get the update.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html`, `style.css` | The game page (with the Kid Mode Undo button) and its styles: the light and dark colour tokens that both the page and the canvas use, fonts, dialogs |
| `game.js` | Layout, drag/tap/keyboard input, mosaic rendering, effects, sound, saving and wiring to the kit |
| `logic.js` | Pure game rules: piece catalogue and deals, fitting, line clearing, scoring, game over, undo, save/restore (unit-tested) |
| `arcade.config.js` | Per-game kit configuration (id, brand, version, repo, colours, How to Play text) |
| `version.js` | The version shown in the footer and pause menu |
| `shared/` | The **Family Arcade kit** (copy; 1.1.0 fixes a "null" line on the game-over screen in `ui.js`): `arcade.js`, `install.js` + `install.css`, `audio.js`, `scores.js`, `input.js`, `ui.js`, `fx.js`, `engine.js`, `feedback.js`, `visits.js` |
| `style.base.css` | Kit base styles (header, dialogs, footer) |
| `fonts/` | Cinzel and Alegreya Sans (woff2, SIL Open Font License; see THIRD-PARTY-NOTICES.md) |
| `sw.js`, `manifest.json`, `icons/` | PWA files; `icons/meander.svg` is the key-pattern border of the dialogs |
| `tests/` | `logic.test.mjs` (game), `kit.test.mjs`, `helpers.mjs`, `smoke.mjs` (kit) |

### Adding a piece

Pieces are ASCII shapes in `SHAPES` in `logic.js` (`#` = square, `|` = new row) with a colour number; every distinct rotation becomes its own piece. Add the shape name to `POOLS.kid` and/or `POOLS.pro` with a weight. Keep Kid pieces at 4 squares or fewer (a test checks this).

## Privacy & analytics

Your scores, settings and saved game stay on your device (browser storage, keys starting with `familyArcade:`). There's no backend, no accounts and no ads.

The only outside request is an anonymous visit counter, shown in the footer:

- One anonymous page-load count per browser session, via the open-source [Abacus](https://github.com/JasonLovesDoggo/abacus) counter. Later loads in the same session only read the total.
- The request is always the same fixed URL (`/hit/lance6x5.github.io/block-grid-puzzle`). It **never** includes scores, settings, saved games or anything about how you play. It is sent without cookies or credentials and with `referrerPolicy: no-referrer`. No cookies are set and no personal data is stored.
- [Do Not Track](https://developer.mozilla.org/docs/Web/HTTP/Headers/DNT) and [Global Privacy Control](https://globalprivacycontrol.org/) are respected (nothing is counted), and local development is never counted.
- Like any web request, the call reveals your IP address to the counter service.
- The count is approximate (it includes bots and is not unique visitors) and public (see the badge above).
- The page's Content Security Policy only allows connections to the site itself and the counter, and the service worker never caches or intercepts the counter request.

## Feedback & issues

Found a bug or have an idea? Use the **Feedback** menu in the game footer or pause menu, or go to the [Issues page](https://github.com/lance6x5/block-grid-puzzle/issues):

- [Report a bug](https://github.com/lance6x5/block-grid-puzzle/issues/new?template=bug_report.yml)
- [Request a feature](https://github.com/lance6x5/block-grid-puzzle/issues/new?template=feature_request.yml)

The in-app links open a pre-filled GitHub issue form. They include only the game version and your browser, never your scores. A free GitHub account is required. See [CONTRIBUTING.md](CONTRIBUTING.md) for how issues are triaged.

## Versioning

Tessera follows [Semantic Versioning](https://semver.org/):

- **MAJOR**: a breaking change to saved data (e.g. stored scores, settings or saved games need migration or are reset).
- **MINOR**: new features (new pieces, modes, options).
- **PATCH**: bug fixes.

The current version is shown in the footer and the pause menu ("Tessera v1.1.0"). All changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

Tessera is **source-available**, not open source in the OSI sense. It is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md) (SPDX: `PolyForm-Noncommercial-1.0.0`).

- **Free for noncommercial use:** personal, educational, research, nonprofit and other noncommercial use is allowed under the license terms.
- **Commercial use needs a separate license:** this includes selling it, hosting it as a paid service, or using it inside a business product. Commercial licenses are available from Silverlight DevTech; to ask, open a [GitHub issue on this repo](https://github.com/lance6x5/block-grid-puzzle/issues).
- **Redistribution:** anyone who shares a copy must keep [LICENSE.md](LICENSE.md) and its `Required Notice:` line.

There are no third-party code dependencies; all code, art and sound are original. The two typefaces (Cinzel and Alegreya Sans) are included under the SIL Open Font License; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Trademarks

Tessera and its logo are trademarks of Silverlight DevTech. The license covers the code only, not the names or logos, so forks must use a different name and logo.
