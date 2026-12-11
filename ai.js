import { P, N, B, R, Q, K, coords, legalMoves, applyLegalMove, inCheck, automaticDraw, sameMove } from './engine.js';

const VALUES = [0, 120, 420, 460, 620, 1420, 0];
const MATE = 100000;
const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;

const LEVELS = {
  gentle: { timeMs: 380, nodeLimit: 4000, maxDepth: 2 },
  club: { timeMs: 1150, nodeLimit: 24000, maxDepth: 4 },
  deep: { timeMs: 2600, nodeLimit: 65000, maxDepth: 6 },
};

// Deterministic 64-bit Zobrist keys (SplitMix64) for fast transposition hashing.
const ZOBRIST_PIECE = new BigUint64Array(256 * 13);
const ZOBRIST_TURN = 0x9e3779b97f4a7c15n;
{
  let seed = 0x4d43484553533444n;
  const nextRand = () => {
    seed = (seed + 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
    let z = seed;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & 0xffffffffffffffffn;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & 0xffffffffffffffffn;
    return (z ^ (z >> 31n)) & 0xffffffffffffffffn;
  };
  for (let i = 0; i < ZOBRIST_PIECE.length; i++) ZOBRIST_PIECE[i] = nextRand();
}

function hashPosition(state) {
  let h = state.turn === 1 ? 0n : ZOBRIST_TURN;
  const board = state.board;
  for (let i = 0; i < 256; i++) {
    const p = board[i];
    if (p) h ^= ZOBRIST_PIECE[i * 13 + (p + 6)];
  }
  return h;
}

// Precomputed 4D hypercube centrality (0..4) and dual-axis pawn progression per square.
const CENTRALITY = new Uint8Array(256);
const WHITE_PAWN_ADV = new Uint8Array(256);
const BLACK_PAWN_ADV = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const c = coords(i);
  CENTRALITY[i] = (c[0] === 1 || c[0] === 2 ? 1 : 0)
    + (c[1] === 1 || c[1] === 2 ? 1 : 0)
    + (c[2] === 1 || c[2] === 2 ? 1 : 0)
    + (c[3] === 1 || c[3] === 2 ? 1 : 0);
  WHITE_PAWN_ADV[i] = c[1] + c[3];
  BLACK_PAWN_ADV[i] = 6 - c[1] - c[3];
}

function evaluate(state) {
  const board = state.board;
  let result = 0;
  let whiteQueens = 0, blackQueens = 0;
  let whiteBishops = 0, blackBishops = 0;
  let whiteKingSq = -1, blackKingSq = -1;

  for (let i = 0; i < 256; i++) {
    const piece = board[i];
    if (!piece) continue;
    const side = piece > 0 ? 1 : -1;
    const type = piece > 0 ? piece : -piece;
    const central = CENTRALITY[i];
    let score = VALUES[type];

    if (type === P) {
      const adv = side === 1 ? WHITE_PAWN_ADV[i] : BLACK_PAWN_ADV[i];
      // Reward dual-axis progression with strong acceleration near (Y=4, W=4) / (Y=1, W=1)
      score += adv * 20 + (adv >= 5 ? 75 : adv === 4 ? 24 : 0) + central * 4;
    } else if (type === K) {
      if (side === 1) whiteKingSq = i;
      else blackKingSq = i;
    } else {
      if (type === Q) {
        if (side === 1) whiteQueens++;
        else blackQueens++;
        score += central * 5;
      } else if (type === B) {
        if (side === 1) whiteBishops++;
        else blackBishops++;
        score += central * 9;
      } else if (type === N) {
        score += central * 15;
      } else {
        // Rook: slightly better on central X/Z coordinates where all 4 rays open up
        score += central * 7;
      }
    }
    result += side * score;
  }

  // Bishop pair synergy across 4D parity hyperplanes
  if (whiteBishops >= 2) result += 35;
  if (blackBishops >= 2) result -= 35;

  // King safety vs endgame king activity
  const queensOnBoard = whiteQueens + blackQueens > 0;
  if (whiteKingSq >= 0) result += CENTRALITY[whiteKingSq] * (queensOnBoard ? -14 : 15);
  if (blackKingSq >= 0) result -= CENTRALITY[blackKingSq] * (queensOnBoard ? -14 : 15);

  return result * state.turn;
}

function moveCode(move) {
  return (move.from << 11) | (move.to << 3) | (move.promotion || 0);
}

/**
 * Iterative deepening negamax alpha-beta with Zobrist transposition table,
 * killer/history move ordering, and capture/check quiescence extension.
 */
export function chooseMove(state, options = {}) {
  const config = { ...(LEVELS[options.level] || LEVELS.club), ...options };
  config.timeMs = Math.max(30, Math.min(10000, Number(config.timeMs) || 1000));
  config.nodeLimit = Math.max(10, Math.min(200000, Number(config.nodeLimit) || 24000));

  const start = Date.now();
  const deadline = start + config.timeMs;
  const timeout = {};
  let nodes = 0;
  let finishedDepth = 0;
  let bestScore = 0;

  const tt = new Map();
  const MAX_TT = 32768;
  const killers = Array.from({ length: 32 }, () => [null, null]);
  const history = new Int32Array(256 * 256);

  function orderMoves(position, moves, ply = 0, preferred = null) {
    const board = position.board;
    const k0 = killers[ply]?.[0];
    const k1 = killers[ply]?.[1];
    return moves
      .map(move => {
        const victim = Math.abs(board[move.to]);
        const attacker = Math.abs(board[move.from]);
        let priority = CENTRALITY[move.to];
        if (preferred && sameMove(move, preferred)) priority += 1000000;
        if (victim) priority += 100000 + VALUES[victim] * 16 - VALUES[attacker];
        if (move.promotion) priority += 90000 + VALUES[move.promotion] * 8;
        if (!victim && k0 && sameMove(move, k0)) priority += 40000;
        else if (!victim && k1 && sameMove(move, k1)) priority += 30000;
        else if (!victim) priority += Math.min(20000, history[(move.from << 8) | move.to]);
        return { move, priority };
      })
      .sort((a, b) => b.priority - a.priority)
      .map(item => item.move);
  }

  const rootMoves = orderMoves(state, legalMoves(state), 0);
  if (!rootMoves.length || automaticDraw(state)) {
    return {
      move: null,
      score: rootMoves.length || !inCheck(state) ? 0 : -MATE,
      depth: 0,
      nodes,
      elapsedMs: Date.now() - start,
    };
  }
  let bestMove = rootMoves[0];

  function checkBudget() {
    nodes++;
    if (nodes > config.nodeLimit || (nodes & 63) === 0 && Date.now() >= deadline) {
      throw timeout;
    }
  }

  function storeTT(key, depth, flag, score, move) {
    if (tt.size >= MAX_TT && !tt.has(key)) return;
    tt.set(key, { depth, flag, score, move });
  }

  function search(position, depth, alpha, beta, ply, extension = 2) {
    checkBudget();
    if (automaticDraw(position)) return 0;

    const alphaOrig = alpha;
    const key = hashPosition(position);
    let ttMove = null;
    if (depth > 0) {
      const entry = tt.get(key);
      if (entry) {
        ttMove = entry.move;
        if (entry.depth >= depth) {
          let ttScore = entry.score;
          if (ttScore > MATE - 200) ttScore -= ply;
          else if (ttScore < -MATE + 200) ttScore += ply;
          if (entry.flag === TT_EXACT) return ttScore;
          if (entry.flag === TT_LOWER) alpha = Math.max(alpha, ttScore);
          else if (entry.flag === TT_UPPER) beta = Math.min(beta, ttScore);
          if (alpha >= beta) return ttScore;
        }
      }
    }

    const moves = legalMoves(position);
    const check = inCheck(position);
    if (!moves.length) return check ? -MATE + ply : 0;

    if (depth <= 0) {
      const standing = evaluate(position);
      if (extension <= 0) return standing;
      if (!check) {
        if (standing >= beta) return standing;
        alpha = Math.max(alpha, standing);
      }
      const forcing = check ? moves : moves.filter(m => position.board[m.to] || m.promotion);
      for (const move of orderMoves(position, forcing, ply, ttMove)) {
        const score = -search(applyLegalMove(position, move), 0, -beta, -alpha, ply + 1, extension - 1);
        if (score >= beta) return score;
        if (score > alpha) alpha = score;
      }
      return alpha;
    }

    let bestValue = -Infinity;
    let bestLocal = null;
    const ordered = orderMoves(position, moves, ply, ttMove);
    for (let i = 0; i < ordered.length; i++) {
      const move = ordered[i];
      const next = applyLegalMove(position, move);
      const score = -search(next, depth - 1, -beta, -alpha, ply + 1, extension);
      if (score > bestValue) {
        bestValue = score;
        bestLocal = move;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (!position.board[move.to] && !move.promotion && killers[ply]) {
          if (!sameMove(killers[ply][0], move)) {
            killers[ply][1] = killers[ply][0];
            killers[ply][0] = move;
          }
          history[(move.from << 8) | move.to] += depth * depth * 4;
        }
        break;
      }
    }

    let storedScore = bestValue;
    if (storedScore > MATE - 200) storedScore += ply;
    else if (storedScore < -MATE + 200) storedScore -= ply;
    const flag = bestValue <= alphaOrig ? TT_UPPER : bestValue >= beta ? TT_LOWER : TT_EXACT;
    storeTT(key, depth, flag, storedScore, bestLocal);
    return bestValue;
  }

  for (let depth = 1; depth <= config.maxDepth; depth++) {
    let iterationMove = bestMove;
    let iterationScore = -Infinity;
    let alpha = -Infinity;
    try {
      const orderedRoot = orderMoves(state, rootMoves, 0, bestMove);
      for (const move of orderedRoot) {
        const score = -search(applyLegalMove(state, move), depth - 1, -Infinity, -alpha, 1);
        if (score > iterationScore) {
          iterationScore = score;
          iterationMove = move;
        }
        alpha = Math.max(alpha, score);
      }
      bestMove = iterationMove;
      bestScore = iterationScore;
      finishedDepth = depth;
      options.onProgress?.({ move: bestMove, score: bestScore, depth, nodes, elapsedMs: Date.now() - start });
      if (Math.abs(bestScore) > MATE - 100) break;
    } catch (error) {
      if (error !== timeout) throw error;
      if (!finishedDepth && iterationScore > -Infinity) {
        bestMove = iterationMove;
        bestScore = iterationScore;
      }
      break;
    }
  }

  return {
    move: bestMove,
    score: bestScore,
    depth: finishedDepth,
    nodes,
    elapsedMs: Date.now() - start,
    code: bestMove ? moveCode(bestMove) : 0,
  };
}
