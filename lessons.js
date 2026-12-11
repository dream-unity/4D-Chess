import { createState, indexOf, N, R, Q, K } from './engine.js';

// These are optional, hand-authored lessons with explicit goals. They never
// change the rules of a match or claim to measure general intelligence.
function position(pieces) {
  const board = Array(256).fill(0);
  for (const [piece, coordinates] of pieces) board[indexOf(...coordinates)] = piece;
  return createState(board, 1);
}
function move(from, to) { return { from: indexOf(...from), to: indexOf(...to) }; }

export const LESSONS = [
  {
    id: 'rook-fourth-axis',
    title: 'The fourth axis',
    description: 'A rook keeps three coordinates fixed and changes the remaining one.',
    goal: 'Capture the black knight with your rook, moving only along W.',
    explanation: 'X, Y and Z stay the same. W changes by three steps. Every intermediate square on that line is empty, so this is one ordinary rook move in four-dimensional space.',
    state: position([
      [K, [3, 0, 0, 0]], [-K, [3, 3, 3, 3]],
      [R, [0, 1, 1, 0]], [-N, [0, 1, 1, 3]],
    ]),
    solution: move([0, 1, 1, 0], [0, 1, 1, 3]),
  },
  {
    id: 'knight-layer-jump',
    title: 'A familiar jump',
    description: 'The knight still moves two steps along one axis and one along another.',
    goal: 'Capture the black rook with your knight, using Z and W.',
    explanation: 'This jump changes Z by two and W by one. X and Y do not change. The same two-plus-one pattern works with any pair of the four axes; a knight has no intermediate squares to block.',
    state: position([
      [K, [0, 0, 0, 0]], [-K, [3, 3, 3, 3]],
      [N, [1, 1, 0, 1]], [-R, [1, 1, 2, 2]],
    ]),
    solution: move([1, 1, 0, 1], [1, 1, 2, 2]),
  },
  {
    id: 'queen-four-axis-diagonal',
    title: 'One continuous diagonal',
    description: 'A queen can change all four coordinates by the same number of steps.',
    goal: 'Capture the black rook by moving your queen along all four axes at once.',
    explanation: 'X, Y, Z and W each increase by two. The path passes through the square one step along every axis. This is a single straight four-dimensional diagonal, not several separate turns or a jump.',
    state: position([
      [K, [0, 3, 0, 3]], [-K, [3, 0, 2, 0]],
      [Q, [0, 0, 0, 0]], [-R, [2, 2, 2, 2]],
    ]),
    solution: move([0, 0, 0, 0], [2, 2, 2, 2]),
  },
  {
    id: 'rook-pin',
    title: 'Keep the king covered',
    description: 'Your rook is the only piece between your king and the enemy rook.',
    goal: 'Capture the black rook without exposing your own king.',
    explanation: 'Moving sideways would uncover a W-axis attack on your king, so those moves are illegal. Your rook can stay on the line and capture the attacker. The same pin principle from ordinary chess applies across the fourth axis.',
    state: position([
      [K, [0, 0, 0, 0]], [-K, [3, 3, 2, 3]],
      [R, [0, 0, 0, 1]], [-R, [0, 0, 0, 3]],
    ]),
    solution: move([0, 0, 0, 1], [0, 0, 0, 3]),
  },
  {
    id: 'supported-queen-mate',
    title: 'Close every escape',
    description: 'Your king can protect a queen placed beside the cornered enemy king.',
    goal: 'Deliver checkmate in one move with your queen.',
    explanation: 'The queen checks along a four-axis diagonal and controls every square the cornered king could reach. Your own king protects the queen, so capturing her is also illegal. The win comes from combining those two relationships.',
    state: position([
      [K, [2, 2, 2, 2]], [-K, [0, 0, 0, 0]],
      [Q, [3, 1, 1, 1]],
    ]),
    solution: move([3, 1, 1, 1], [1, 1, 1, 1]),
  },
];

export function lessonState(lesson) {
  // Fresh state keeps replaying a lesson independent of earlier attempts.
  return createState(lesson.state.board.slice(), lesson.state.turn);
}
