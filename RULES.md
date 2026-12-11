# 4D-Chess — rules

4D-Chess is a two-player chess variant played in four **spatial** dimensions. White moves first, then the players alternate one move at a time. The goal is checkmate. The rules stay fixed throughout every game; difficulty changes the computer's search, not the movement rules.

This is the ruleset implemented by this project. The starting position, pawn movement and draw handling are deliberate variant choices; they are not presented as a universal standard for every game called “4D chess.”

## The board

The board has four independent coordinates, **X, Y, Z and W**, each with four positions. There are therefore **4 × 4 × 4 × 4 = 256 cells**.

The interface arranges sixteen ordinary-looking 4 × 4 boards. X and Y locate a cell inside one board; Z and W identify which board it belongs to. Moving between those boards is movement through the same continuous four-dimensional grid. The rules never change when a view or board is selected.

Coordinates in this document are **one-based**, written `(X, Y, Z, W)`, with values 1–4. The engine uses the equivalent values 0–3 internally. Thus `(1, 1, 1, 1)` is the corner at engine coordinates `[0, 0, 0, 0]`.

## Pieces

Each player starts with one king, one queen, two rooks, two bishops, two knights and eight pawns.

Except for knights, a moving piece cannot pass through an occupied cell. A piece captures an opposing piece by landing on its cell. It cannot land on another friendly piece. A king is never captured: checkmate ends the game first.

| Piece | Movement |
|---|---|
| **Rook** | Any unobstructed distance along **exactly one axis**. The other three coordinates stay fixed. |
| **Bishop** | Any unobstructed distance along **exactly two axes**, changing both by the same number of steps. Each changing axis can independently increase or decrease. |
| **Knight** | A jump of **two steps on one axis and one step on a different axis**. The other two coordinates stay fixed. Knights can jump over pieces. |
| **Queen** | Any unobstructed distance along **one, two, three or four axes**, changing every chosen axis by the same number of steps. Each changing axis can independently increase or decrease. |
| **King** | **One step** along any combination of axes: change each coordinate by −1, 0 or +1, with at least one coordinate changing. It must finish on a safe cell. |
| **Pawn** | One step forward along **either Y or W**, with separate capture rules below. |

For example, a queen can move from `(1, 1, 1, 1)` to `(3, 3, 3, 3)` if `(2, 2, 2, 2)` is empty. A bishop cannot make that move because it changes four axes. A bishop can instead move from `(1, 2, 1, 2)` to `(3, 2, 3, 2)`, provided the intervening cell is empty.

A knight can jump from `(1, 1, 2, 2)` to `(3, 2, 2, 2)`, or from `(2, 2, 1, 1)` to `(2, 2, 3, 2)`. No intermediate cell needs to be empty.

### Exact geometry

For a nonzero displacement vector `d = (dx, dy, dz, dw)`:

- A rook changes exactly one coordinate.
- A bishop changes exactly two coordinates whose absolute displacements are equal.
- A queen changes any nonempty subset of coordinates whose nonzero absolute displacements are equal.
- A knight's absolute coordinate changes, in some order, are `2, 1, 0, 0`.
- A king's coordinate changes are all at most one in absolute value.

On an unrestricted grid, these definitions give rooks **8 directional rays**, bishops **24**, queens **80**, knights **48 jump offsets** and kings **80 neighboring offsets**. Board edges, blockers and king safety reduce the moves actually available. These counts describe geometry, not a promise that a piece can make that many moves from a particular position.

## Pawns: two forward axes

White advances toward larger Y and W values; Black advances toward smaller ones. A pawn chooses **one** of those forward axes on each turn.

### Moving without a capture

A White pawn at `(2, 2, 2, 2)` may move to either:

- `(2, 3, 2, 2)` — one step forward on Y.
- `(2, 2, 2, 3)` — one step forward on W.

The destination must be empty. The pawn cannot move on both forward axes in the same non-capturing move, move backward or take a two-square opening step.

A Black pawn at `(2, 3, 2, 3)` may similarly move to `(2, 2, 2, 3)` or `(2, 3, 2, 2)`.

### Capturing

A capture combines **one forward step on Y or W** with **one sideways step on X or Z**. The destination must contain an opposing piece. There are at most eight capture destinations before board edges and king safety are considered.

For the White pawn at `(2, 2, 2, 2)`, examples include:

- `(3, 3, 2, 2)` — forward on Y, sideways on X.
- `(1, 3, 2, 2)` — forward on Y, sideways the other way on X.
- `(2, 2, 3, 3)` — forward on W, sideways on Z.
- `(2, 2, 1, 3)` — forward on W, sideways the other way on Z.

A pawn cannot capture directly forward. Advancing on both Y and W together is not a capture: neither is a sideways axis for a pawn.

### Promotion

White promotes on a cell where **Y=4 and W=4**. Black promotes where **Y=1 and W=1**. Reaching just one of those edges is insufficient: the pawn can continue along the other forward axis.

For example, a White pawn at `(2, 4, 2, 3)` can advance on W to `(2, 4, 2, 4)` and promote. A pawn at `(2, 3, 2, 4)` can reach that same cell by advancing on Y.

Promotion is mandatory and replaces the pawn with a **queen, rook, bishop or knight**, chosen by the player. Captures that reach the promotion corner also promote. The piece need not have been captured earlier; a player can have multiple queens.

## Starting position

White's major pieces occupy the plane **Y=1, W=1**. Black's occupy **Y=4, W=4**. Both use the same X/Z arrangement:

| Z coordinate | X=1 | X=2 | X=3 | X=4 |
|---|---|---|---|---|
| Z=2 | Rook | Knight | Bishop | Queen |
| Z=3 | Rook | Knight | Bishop | King |

The eight White pawns have the same X/Z coordinates on **Y=2, W=2**. Black's eight pawns occupy **Y=3, W=3**. All other cells start empty.

Reflecting Y and W and exchanging colors maps the two armies onto one another. Neither king starts in check. The bishops begin on opposite parity colors of the four-dimensional checkerboard.

## Check, legal moves and game endings

A king is in **check** when an opposing piece attacks its cell. A player must answer check and may never make a move that leaves their own king attacked. This includes moves that uncover a rook, bishop or queen's line through any combination of dimensions.

Kings cannot finish next to one another under the four-dimensional king movement rule. A pinned opposing piece still makes its geometrically attacked cells unsafe for a king.

- **Checkmate:** the player to move is in check and has no legal move. The other player wins.
- **Stalemate:** the player to move has no legal move but is not in check. The game is drawn.
- **Threefold repetition:** the same piece placement with the same player to move occurs three times. This implementation declares the draw automatically.
- **100 quiet halfmoves:** 100 consecutive individual moves occur without a pawn move or capture. This implementation declares the draw automatically. A pawn move or capture resets the counter.
- **Bare kings:** only the two kings remain. The game is drawn.

Checkmate and stalemate are checked before the repetition and quiet-move counters. In particular, a move that delivers checkmate still wins if it also reaches the quiet-move limit.

The engine does not assume that king-and-bishop or king-and-knight endings have the same mating limitations as ordinary chess. Only bare kings receive an automatic material draw.

There is **no castling or en passant**, and pawns have no initial double move. No score bonuses, timed memory tasks or changing movement rules interrupt a match. Optional learning exercises use the same movement engine.

## The computer opponent

Gentle, Club and Deep use the same legal rules and evaluate moves with increasing search budgets. The opponent searches possible replies and favors material, development, safe positions and checkmate. It runs separately from the interface so its thinking does not block interaction.

These levels are relative settings for this variant, not established chess ratings. Legal correctness is covered by automated tests; strategic balance and long-term playing strength still benefit from human playtesting.

## Design purpose

The game offers sustained planning and reasoning about interdependent spatial relationships. That is a design objective, not evidence that playing it raises IQ or produces a measured improvement in general intelligence. The four-dimensional rules stand on their own as a game.
