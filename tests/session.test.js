import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMove, createInitialState, indexOf, status } from '../engine.js';
import { restoreGame, serializeGame } from '../session.js';

const cycle = [
  { from: 16, to: 0 },
  { from: 220, to: 204 },
  { from: 0, to: 16 },
  { from: 204, to: 220 },
];
const save = (moves = []) => ({ schema: '4d-chess-v1', moves });

test('a legal game round-trips through JSON with reconstructed history and preferences', () => {
  const states = [createInitialState()];
  for (const move of cycle) states.push(applyMove(states.at(-1), move));
  const original = { states, settings: { mode: 'local', level: 'deep', human: -1 }, notes: 'A diagonal across W.\nReview the rook.', resigned: 1 };
  const encoded = serializeGame(original);
  assert.deepEqual(encoded.moves, cycle);
  assert.equal('board' in encoded, false);
  assert.equal('states' in encoded, false);
  assert.deepEqual(restoreGame(JSON.parse(JSON.stringify(encoded))), original);
});

test('empty game saves restore to the fixed initial state', () => {
  const result = restoreGame(save());
  assert.deepEqual(result.states, [createInitialState()]);
  assert.deepEqual(result.settings, { mode: 'ai', level: 'club', human: 1 });
  assert.equal(result.notes, '');
  assert.equal(result.resigned, null);
});

test('restore rejects unsupported schema, missing moves and oversized histories', () => {
  for (const data of [null, [], {}, { schema: '4d-chess-v2', moves: [] }]) {
    assert.throws(() => restoreGame(data), /supported 4D-Chess save/);
  }
  assert.throws(() => restoreGame({ schema: '4d-chess-v1' }), /list of moves/);
  assert.throws(() => restoreGame(save(Array(1001).fill(cycle[0]))), /at most 1,000/);
});

test('restore rejects malformed squares, promotion types and impossible moves', () => {
  for (const move of [null, [], { from: '16', to: 0 }, { from: -1, to: 0 }, { from: 16, to: 256 }, { from: 16.5, to: 0 }]) {
    assert.throws(() => restoreGame(save([move])), /Move 1/);
  }
  for (const promotion of [1, 6, '5', 2.5, null]) {
    assert.throws(() => restoreGame(save([{ ...cycle[0], promotion }])), /invalid promotion/);
  }
  assert.throws(() => restoreGame(save([{ from: 220, to: 204 }])), /Move 1 is illegal/);
  assert.throws(() => restoreGame(save([{ from: 16, to: 16 }])), /Move 1 is illegal/);
  assert.throws(() => restoreGame(save([{ ...cycle[0], promotion: 5 }])), /Move 1 is illegal/);
});

test('import cannot capture a king or substitute a fabricated board', () => {
  const fakeBoard = Array(256).fill(0);
  fakeBoard[16] = 5;
  fakeBoard[0] = -6;
  const harmless = restoreGame({ ...save([cycle[0]]), board: fakeBoard, states: [{ board: fakeBoard }], repetitions: { fake: 999 } });
  assert.equal(harmless.states[1].board[0], 4);
  assert.equal(harmless.states[1].board[indexOf(3, 3, 2, 3)], -6);
  assert.throws(() => restoreGame(save([{ from: 19, to: indexOf(3, 3, 2, 3) }])), /Move 1 is illegal/);
});

test('terminal repetitions restore, but subsequent moves are rejected', () => {
  const moves = [...cycle, ...cycle];
  const result = restoreGame(save(moves));
  assert.equal(status(result.states.at(-1)).kind, 'repetition');
  assert.throws(() => restoreGame(save([...moves, cycle[0]])), /Move 9 occurs after the game has ended/);
});

test('notes and settings are bounded plain data without executable or prototype fields', () => {
  const data = JSON.parse('{"schema":"4d-chess-v1","moves":[],"settings":{"mode":"local","level":"unknown","human":"-1","__proto__":{"polluted":true}},"__proto__":{"polluted":true}}');
  data.notes = '<script>globalThis.injected = true</script>\u0000\r\n' + 'a'.repeat(4500);
  const result = restoreGame(data);
  assert.equal(result.notes.length, 4000);
  assert.ok(result.notes.startsWith('<script>globalThis.injected = true</script>\n'));
  assert.equal(globalThis.injected, undefined);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(result.settings, { mode: 'local', level: 'club', human: 1 });
  assert.deepEqual(Object.keys(result), ['states', 'settings', 'notes', 'resigned']);
  assert.equal(restoreGame({ ...save(), notes: { html: 'x' } }).notes, '');
});

test('serialize rejects corrupt source history and never emits incidental move fields', () => {
  assert.throws(() => serializeGame({ states: [] }), /no game/);
  assert.throws(() => serializeGame({ states: [{}, {}] }), /Move 1/);
  assert.throws(() => serializeGame({ states: Array(1002).fill({}) }), /at most 1,000/);
  const initial = createInitialState();
  const next = applyMove(initial, cycle[0]);
  const exported = serializeGame({ states: [initial, next], notes: 'b'.repeat(4500), settings: { mode: 'untrusted', level: 'gentle', human: 7 } });
  assert.deepEqual(exported.moves, [cycle[0]]);
  assert.equal(exported.notes.length, 4000);
  assert.deepEqual(exported.settings, { mode: 'ai', level: 'gentle', human: 1 });
  for (const resigned of [0, '1', {}, false]) assert.throws(() => restoreGame({ ...save(), resigned }), /resignation/);
});
