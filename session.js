import { applyMove, createInitialState, status } from './engine.js';

export const SESSION_SCHEMA = '4d-chess-v1';
const MAX_MOVES = 1000;
const MAX_NOTES = 4000;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeSettings(settings) {
  const source = isRecord(settings) ? settings : {};
  return {
    mode: source.mode === 'local' ? 'local' : 'ai',
    level: ['gentle', 'club', 'deep'].includes(source.level) ? source.level : 'club',
    human: source.human === -1 ? -1 : 1,
  };
}

// Notes are data, never markup. Consumers must use textContent or a textarea's value.
function sanitizeNotes(notes) {
  if (typeof notes !== 'string') return '';
  return notes.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, MAX_NOTES);
}

function normalizeResignation(resigned) {
  if (resigned === undefined || resigned === null) return null;
  if (resigned !== 1 && resigned !== -1) throw new Error('The saved resignation must identify White or Black.');
  return resigned;
}

function normalizeMove(move, index) {
  const label = `Move ${index + 1}`;
  if (!isRecord(move)) throw new Error(`${label} is missing or malformed.`);
  if (![move.from, move.to].every(square => Number.isInteger(square) && square >= 0 && square < 256)) {
    throw new Error(`${label} must use numbered squares from 0 to 255.`);
  }
  const normalized = { from: move.from, to: move.to };
  if (Object.hasOwn(move, 'promotion')) {
    if (!Number.isInteger(move.promotion) || move.promotion < 2 || move.promotion > 5) {
      throw new Error(`${label} has an invalid promotion piece.`);
    }
    normalized.promotion = move.promotion;
  }
  return normalized;
}

/** Export only moves and harmless preferences, never trusted board state. */
export function serializeGame({ states, settings, notes, resigned } = {}) {
  if (!Array.isArray(states) || states.length === 0) throw new Error('There is no game to save.');
  if (states.length - 1 > MAX_MOVES) throw new Error('A saved game may contain at most 1,000 moves.');
  return {
    schema: SESSION_SCHEMA,
    moves: states.slice(1).map((state, index) => normalizeMove(state?.lastMove, index)),
    settings: sanitizeSettings(settings),
    notes: sanitizeNotes(notes),
    resigned: normalizeResignation(resigned),
  };
}

/** Rebuild a save from the fixed starting position and validate every move. */
export function restoreGame(data) {
  if (!isRecord(data) || data.schema !== SESSION_SCHEMA) throw new Error('This is not a supported 4D-Chess save file.');
  if (!Array.isArray(data.moves)) throw new Error('The save file must contain a list of moves.');
  if (data.moves.length > MAX_MOVES) throw new Error('A saved game may contain at most 1,000 moves.');
  const moves = data.moves.map(normalizeMove);
  const resigned = normalizeResignation(data.resigned);
  const states = [createInitialState()];
  for (let index = 0; index < moves.length; index++) {
    const previous = states[states.length - 1];
    if (status(previous).over) throw new Error(`Move ${index + 1} occurs after the game has ended.`);
    try {
      states.push(applyMove(previous, moves[index]));
    } catch {
      throw new Error(`Move ${index + 1} is illegal in the saved position.`);
    }
  }
  return { states, settings: sanitizeSettings(data.settings), notes: sanitizeNotes(data.notes), resigned };
}
