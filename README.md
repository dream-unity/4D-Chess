# 4D-Chess

**Four spatial dimensions. One game of chess.**

A complete, browser-native two-player chess variant on a **4 × 4 × 4 × 4** board. It preserves alternating turns, recognizable pieces, captures, king safety and checkmate. Its movement rules are fixed throughout a game. The fourth dimension is spatial, not time travel.

Play at **https://www.philosophyofintelligence.life/4D-Chess/**. The Games roster intentionally shows a locked **Coming Soon** card while the direct game route is available. That roster lock is a release presentation choice, not access control.

## Play

Select one of your pieces, then its destination. Gold markers identify legal moves, including moves on other planes. Choose **How to play** for the full movement guide.

- **Tabletop** opens with the entire position in one perspective view. All four W trays share one base. Each tray carries four raised Z boards, each with sixteen X–Y squares. The sixteen boards, all 256 squares and both armies have fixed places on the table. A camera turn changes your viewpoint.
- **Move a chessman** with one continuous finger or mouse drag from its source to its destination, even when all four coordinates change. A precision loupe enlarges the area under your pointer while you carry it. Release on a legal square to play. You can also tap the piece and destination separately.
- Drag empty space to orbit. Use a two-finger gesture to pan and pinch to zoom, or Shift-drag/right-drag and scroll with a mouse. **Fit** returns the entire table to view. **Expand** gives the board the full screen.
- When hints are on, selecting a piece marks legal moves throughout the table. Hover or focus a destination for its exact axis changes. **Locate a legal destination** centres the camera on a square. Tap it or press Enter to play.
- **Close-up** enlarges one stack, with a slice strip and a level selector. Its edge arrows and level tabs let you change slices and decks during a drag. **Plane atlas** lays out all sixteen planes as grids. **Focus** enlarges one grid with a map of the other planes.
- **View axes** offers all six choices of two axes inside the small boards. It changes the representation, never the actual coordinates or rules.
- Play the **computer** as either color, or a **friend on the same device**.
- **Explorer, Strategist and Challenger** increase the computer's search budget. They are relative levels for this variant, not rated chess strengths.
- **Undo** takes back your last turn, including a computer reply when present.
- Select a recorded move to inspect that position; **Return to game** resumes play.
- Optional practice contains five handcrafted, engine-verified positions, including a genuine mate in one. Practice preserves the current match and never interrupts it.
- Legal-move markers and coordinates can be switched off. Reflection notes are optional and do not change gameplay.
- Games and notes save on the current device. **Export game** downloads a portable JSON save; imports replay and validate every move before replacing a game.

For keyboard navigation, Tab enters the board, arrow keys move within its displayed plane, Page Up/Down changes the first outer axis, and Shift+Page Up/Down changes the second. Enter or Space selects a square. Escape clears selection. Dialogs support Escape and normal keyboard focus.

## Rules

See [RULES.md](RULES.md) for the precise specification and worked examples.

| Piece | Geometry |
|---|---|
| Rook | Slide on exactly one axis. |
| Bishop | Slide equal distances on exactly two axes. |
| Knight | Jump two on one axis and one on another. |
| Queen | Slide equal distances on any nonempty subset of the four axes. |
| King | One step on any nonempty subset of axes, into safety. |
| Pawn | Advance on either fixed forward axis, Y or W. Capture one forward step plus one lateral step on X or Z. Promote only at both far forward edges. |

White starts with sixteen pieces at the near Y/W corner; Black has the reflected setup at the opposite corner. There is no castling, initial double pawn move or en passant. Repetition, the 100 quiet half-move limit and bare kings are automatic draws in this variant. Queens include three- and four-axis diagonals beyond the bishop's two-axis movement.

The rules engine enforces blocked lines, pins, king safety, mandatory promotion choice and terminal positions. It never permits a king capture. These are deliberate rules for this project, not a claim that there is one universal 4D-chess ruleset.

## Development

No runtime packages, API keys, remote fonts or external scripts are required. A modern browser with JavaScript modules, Web Workers and native dialogs is sufficient.

```sh
npm test
npm run build
npm start
```

`npm start` uses Python 3 to serve the root at http://localhost:4173. Open through HTTP rather than double-clicking the HTML file, because browsers restrict module workers on `file:` URLs.

The build writes a self-contained static deployment directory to `dist/`. The repository root is also directly deployable. Source responsibilities:

| File | Purpose |
|---|---|
| `engine.js` | Four-dimensional movement, legal moves, king safety and game outcomes. |
| `ai.js`, `ai-worker.js` | Iterative legal alpha-beta search with computation limits, running off the UI thread. |
| `app.js`, `index.html`, `styles.css`, `pieces.js` | Responsive interface, projections, custom vector pieces and controls. |
| `spatial-scene.js`, `spatial-pieces.js`, `table-layout.js`, `table-loupe.js` | Interactive perspective rendering, square picking the six sculpted chess meshes, tabletop furniture and precision loupe. |
| `lessons.js` | Five fixed, independently verified practice positions. |
| `session.js` | Portable move-based saves and validated replay. |
| `tests/` | Geometry, legality, outcome, AI, lesson and saved-game regression tests. |

## Publication

This repository owns the game. The main website mounts it as the **`4D-Chess` Git submodule**, tracking **`web-release`**.

1. A push to `main` runs `.github/workflows/publish-web.yml`.
2. The workflow runs the tests and static build.
3. It verifies that the tested commit is still the current `main` head and advances `web-release` to that commit, without a force push.
4. The website's existing module-update workflow advances its submodule reference on its schedule, then requests a Pages build.

The Games card and its generated cover asset live only in the main website repository. The game does not load that cover image. Future gameplay changes belong here, not in duplicated files in the main website.

## Scope and validation

This release provides complete playable matches, a bounded local computer opponent, same-device two-player play, multiple projections, practice and persistence. Online multiplayer is not included. Search strength is limited by the large four-dimensional move tree; deeper search is not a guarantee of optimal play.

Automated tests verify the rule system and particular game outcomes. Strategic balance and enjoyment need real playtesting. Relational reasoning is a design objective; no measured intelligence or IQ benefit is claimed.
