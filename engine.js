/* 4D-Chess: the complete, fixed rules for a four-spatial-dimensional variant. */
export const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
export const SIZE = 4;
export const PROMOTIONS = Object.freeze([Q, R, B, N]);

export function indexOf(x, y, z, w) {
  if (Array.isArray(x)) [x, y, z, w] = x;
  if (![x, y, z, w].every(n => Number.isInteger(n) && n >= 0 && n < 4)) return -1;
  return x + 4 * y + 16 * z + 64 * w;
}
export function coords(i) { return [i & 3, (i >> 2) & 3, (i >> 4) & 3, (i >> 6) & 3]; }
const sign = n => n > 0 ? 1 : n < 0 ? -1 : 0;
const directions = [];
for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++)
  for (let z = -1; z <= 1; z++) for (let w = -1; w <= 1; w++) {
    const vector = [x, y, z, w], axes = vector.filter(Boolean).length;
    if (axes) directions.push({vector, axes});
  }
const knightOffsets = [];
for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b)
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
    const v = [0, 0, 0, 0]; v[a] = sa * 2; v[b] = sb; knightOffsets.push(v);
  }
const tables = Array.from({length: 256}, (_, i) => {
  const c = coords(i);
  const rays = directions.map(({vector, axes}) => {
    const squares = [];
    for (let n = 1; n < 4; n++) {
      const sq = indexOf(...c.map((v, a) => v + vector[a] * n));
      if (sq < 0) break;
      squares.push(sq);
    }
    return {axes, squares};
  });
  return {
    rays,
    kings: rays.filter(r => r.squares.length).map(r => r.squares[0]),
    knights: knightOffsets.map(v => indexOf(...c.map((n, a) => n + v[a]))).filter(n => n >= 0),
    pawnMoves: {}, pawnCaptures: {}, pawnAttackers: {},
  };
});
for (let i = 0; i < 256; i++) for (const side of [1, -1]) {
  const c = coords(i), advances = [], captures = [], attackers = [];
  for (const forward of [1, 3]) {
    const next = c.slice(); next[forward] += side;
    const sq = indexOf(...next); if (sq >= 0) advances.push(sq);
    for (const lateral of [0, 2]) for (const direction of [-1, 1]) {
      const cap = next.slice(); cap[lateral] += direction;
      const capSq = indexOf(...cap); if (capSq >= 0) captures.push(capSq);
      const origin = c.slice(); origin[forward] -= side; origin[lateral] += direction;
      const originSq = indexOf(...origin); if (originSq >= 0) attackers.push(originSq);
    }
  }
  tables[i].pawnMoves[side] = advances;
  tables[i].pawnCaptures[side] = captures;
  tables[i].pawnAttackers[side] = attackers;
}

/** A position key contains every rules-relevant item; there are no castling or EP rights. */
export function positionKey(state) {
  let key = state.turn === 1 ? 'W' : 'B';
  for (const p of state.board) key += String.fromCharCode(71 + p);
  return key;
}
export function createState(board, turn = 1) {
  if (!Array.isArray(board) || board.length !== 256 || !board.every(p => Number.isInteger(p) && p >= -6 && p <= 6))
    throw new Error('A position must contain 256 valid piece codes.');
  if (turn !== 1 && turn !== -1) throw new Error('Invalid side to move.');
  const state = {board: board.slice(), turn, halfmove: 0, fullmove: 1, ply: 0, repetitions: {}, lastMove: null};
  state.repetitions[positionKey(state)] = 1;
  return state;
}
export function createInitialState() {
  const board = Array(256).fill(0);
  const back = [[R, N, B, Q], [R, N, B, K]];
  for (const side of [1, -1]) {
    const home = side === 1 ? 0 : 3, front = side === 1 ? 1 : 2;
    for (let z = 1; z <= 2; z++) for (let x = 0; x < 4; x++) {
      board[indexOf(x, home, z, home)] = side * back[z - 1][x];
      board[indexOf(x, front, z, front)] = side * P;
    }
  }
  return createState(board);
}

/** Attacks are geometric, including attacks by pinned pieces, as required for king safety. */
export function isAttacked(boardOrState, square, bySide) {
  const board = Array.isArray(boardOrState) ? boardOrState : boardOrState.board;
  if (square < 0 || square >= 256) return false;
  const table = tables[square];
  for (const i of table.pawnAttackers[bySide]) if (board[i] === bySide * P) return true;
  for (const i of table.knights) if (board[i] === bySide * N) return true;
  for (const i of table.kings) if (board[i] === bySide * K) return true;
  for (const {axes, squares} of table.rays) for (const i of squares) {
    const p = board[i];
    if (!p) continue;
    if (sign(p) === bySide && (Math.abs(p) === Q || (Math.abs(p) === R && axes === 1) || (Math.abs(p) === B && axes === 2))) return true;
    break;
  }
  return false;
}
export function inCheck(state, side = state.turn) {
  const king = state.board.indexOf(side * K);
  return king < 0 || isAttacked(state.board, king, -side);
}
function promotionSquare(square, side) {
  const c = coords(square), edge = side === 1 ? 3 : 0;
  return c[1] === edge && c[3] === edge;
}
function pseudoMoves(state, from = null) {
  const {board, turn} = state, moves = [];
  const add = (origin, to) => {
    const p = Math.abs(board[origin]);
    if (sign(board[to]) === turn || Math.abs(board[to]) === K) return;
    if (p === P && promotionSquare(to, turn)) {
      for (const promotion of PROMOTIONS) moves.push({from: origin, to, promotion});
    } else moves.push({from: origin, to});
  };
  for (let origin = from === null ? 0 : from; origin < (from === null ? 256 : from + 1); origin++) {
    const piece = board[origin];
    if (sign(piece) !== turn) continue;
    const p = Math.abs(piece), table = tables[origin];
    if (p === P) {
      for (const to of table.pawnMoves[turn]) if (!board[to]) add(origin, to);
      for (const to of table.pawnCaptures[turn]) if (sign(board[to]) === -turn) add(origin, to);
    } else if (p === K || p === N) {
      for (const to of p === K ? table.kings : table.knights) add(origin, to);
    } else {
      for (const {axes, squares} of table.rays) {
        if ((p === R && axes !== 1) || (p === B && axes !== 2)) continue;
        for (const to of squares) { add(origin, to); if (board[to]) break; }
      }
    }
  }
  return moves;
}
export function legalMoves(state, from = null) {
  if (from !== null && (!Number.isInteger(from) || from < 0 || from >= 256)) return [];
  const board = state.board.slice(), side = state.turn, king = board.indexOf(side * K);
  if (king < 0) return [];
  const candidates = pseudoMoves(state, from), legal = [];
  for (const move of candidates) {
    const piece = board[move.from], captured = board[move.to];
    board[move.from] = 0; board[move.to] = move.promotion ? side * move.promotion : piece;
    if (!isAttacked(board, Math.abs(piece) === K ? move.to : king, -side)) legal.push(move);
    board[move.from] = piece; board[move.to] = captured;
  }
  return legal;
}
export function sameMove(a, b) {
  return !!a && !!b && a.from === b.from && a.to === b.to && (a.promotion || 0) === (b.promotion || 0);
}
export function bareKings(state) { return state.board.every(p => !p || Math.abs(p) === K); }
export function automaticDraw(state) {
  if ((state.repetitions?.[positionKey(state)] || 0) >= 3) return 'repetition';
  if (state.halfmove >= 100) return 'fifty-move';
  if (bareKings(state)) return 'bare-kings';
  return null;
}
/** Internal search helper: the caller must supply a legal move. */
export function applyLegalMove(state, move) {
  const board = state.board.slice(), piece = board[move.from], captured = board[move.to];
  board[move.from] = 0; board[move.to] = move.promotion ? state.turn * move.promotion : piece;
  const next = {
    board, turn: -state.turn,
    halfmove: Math.abs(piece) === P || captured ? 0 : state.halfmove + 1,
    fullmove: state.fullmove + (state.turn === -1 ? 1 : 0), ply: (state.ply || 0) + 1,
    repetitions: {...state.repetitions}, lastMove: {...move, piece, captured},
  };
  const key = positionKey(next);
  next.repetitions[key] = (next.repetitions[key] || 0) + 1;
  return next;
}
export function applyMove(state, move) {
  if (automaticDraw(state)) throw new Error('This game has already ended in a draw.');
  const legal = legalMoves(state, move?.from).find(candidate => sameMove(candidate, move));
  if (!legal) throw new Error('That move is not legal.');
  return applyLegalMove(state, legal);
}
export function status(state) {
  const check = inCheck(state), moves = legalMoves(state);
  if (!moves.length) return {over: true, kind: check ? 'checkmate' : 'stalemate', winner: check ? -state.turn : null, check, legalMoves: 0};
  const draw = automaticDraw(state);
  return {over: !!draw, kind: draw || (check ? 'check' : 'playing'), winner: null, check, legalMoves: moves.length};
}

export const geometry = Object.freeze({queenRays: directions.length, rookRays: directions.filter(d => d.axes === 1).length,
  bishopRays: directions.filter(d => d.axes === 2).length, knightOffsets: knightOffsets.length, kingOffsets: directions.length});
