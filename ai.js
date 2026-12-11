import {P, N, B, R, Q, K, coords, legalMoves, applyLegalMove, inCheck, automaticDraw, sameMove} from './engine.js';

const VALUES = [0, 120, 420, 450, 600, 1400, 0];
const MATE = 100000;
const LEVELS = {
  gentle: {timeMs: 350, nodeLimit: 2500, maxDepth: 2},
  club: {timeMs: 1000, nodeLimit: 10000, maxDepth: 3},
  deep: {timeMs: 2200, nodeLimit: 25000, maxDepth: 5},
};
function evaluate(state) {
  let result = 0;
  const heavy = state.board.some(p => Math.abs(p) === Q);
  for (let i = 0; i < 256; i++) {
    const piece = state.board[i]; if (!piece) continue;
    const side = Math.sign(piece), type = Math.abs(piece), c = coords(i);
    const centrality = c.reduce((sum, n) => sum + (n === 1 || n === 2 ? 1 : 0), 0);
    let score = VALUES[type];
    if (type === P) score += (side === 1 ? c[1] + c[3] : 6 - c[1] - c[3]) * 18 + centrality * 3;
    else if (type === K) score += centrality * (heavy ? -9 : 12);
    else score += centrality * (type === N ? 12 : type === Q ? 3 : 6);
    result += side * score;
  }
  return result * state.turn;
}
function orderMoves(state, moves, preferred = null) {
  const priority = m => {
    const victim = Math.abs(state.board[m.to]), attacker = Math.abs(state.board[m.from]);
    const central = coords(m.to).filter(c => c === 1 || c === 2).length;
    return (sameMove(m, preferred) ? 100000 : 0) + (victim ? VALUES[victim] * 16 - VALUES[attacker] : 0)
      + (m.promotion ? VALUES[m.promotion] * 8 : 0) + central;
  };
  return moves.map(move => ({move, priority: priority(move)})).sort((a, b) => b.priority - a.priority).map(item => item.move);
}

/** Iterative deepening, legal alpha-beta search and a small capture/check extension. */
export function chooseMove(state, options = {}) {
  const config = {...(LEVELS[options.level] || LEVELS.club), ...options};
  config.timeMs = Math.max(30, Math.min(10000, Number(config.timeMs) || 1000));
  config.nodeLimit = Math.max(10, Math.min(200000, Number(config.nodeLimit) || 10000));
  const start = Date.now(), deadline = start + config.timeMs, timeout = {};
  let nodes = 0, finishedDepth = 0, bestScore = 0;
  const rootMoves = orderMoves(state, legalMoves(state));
  if (!rootMoves.length || automaticDraw(state)) return {move: null, score: rootMoves.length || !inCheck(state) ? 0 : -MATE, depth: 0, nodes, elapsedMs: Date.now() - start};
  let bestMove = rootMoves[0];
  function checkBudget() {
    nodes++;
    if (nodes > config.nodeLimit || Date.now() >= deadline) throw timeout;
  }
  function search(position, depth, alpha, beta, ply, extension = 2) {
    checkBudget();
    const moves = legalMoves(position), check = inCheck(position);
    if (!moves.length) return check ? -MATE + ply : 0;
    if (automaticDraw(position)) return 0;
    if (depth <= 0) {
      const standing = evaluate(position);
      if (extension <= 0) return standing;
      if (!check) {
        if (standing >= beta) return standing;
        alpha = Math.max(alpha, standing);
      }
      const forcing = check ? moves : moves.filter(m => position.board[m.to] || m.promotion);
      for (const move of orderMoves(position, forcing)) {
        const score = -search(applyLegalMove(position, move), 0, -beta, -alpha, ply + 1, extension - 1);
        if (score >= beta) return score;
        if (score > alpha) alpha = score;
      }
      return alpha;
    }
    let value = -Infinity;
    for (const move of orderMoves(position, moves)) {
      const score = -search(applyLegalMove(position, move), depth - 1, -beta, -alpha, ply + 1, extension);
      value = Math.max(value, score); alpha = Math.max(alpha, score);
      if (alpha >= beta) break;
    }
    return value;
  }
  for (let depth = 1; depth <= config.maxDepth; depth++) {
    let iterationMove = bestMove, iterationScore = -Infinity, alpha = -Infinity;
    try {
      for (const move of orderMoves(state, rootMoves, bestMove)) {
        const score = -search(applyLegalMove(state, move), depth - 1, -Infinity, -alpha, 1);
        if (score > iterationScore) { iterationScore = score; iterationMove = move; }
        alpha = Math.max(alpha, score);
      }
      bestMove = iterationMove; bestScore = iterationScore; finishedDepth = depth;
      options.onProgress?.({move: bestMove, score: bestScore, depth, nodes, elapsedMs: Date.now() - start});
      if (Math.abs(bestScore) > MATE - 100) break;
    } catch (error) {
      if (error !== timeout) throw error;
      // When the first iteration is interrupted, retain its best fully evaluated move.
      if (!finishedDepth && iterationScore > -Infinity) { bestMove = iterationMove; bestScore = iterationScore; }
      break;
    }
  }
  return {move: bestMove, score: bestScore, depth: finishedDepth, nodes, elapsedMs: Date.now() - start};
}
