import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, lessonState } from '../lessons.js';
import { applyMove, inCheck, indexOf, legalMoves, positionKey, status } from '../engine.js';

function matches(actual, expected) {
  return actual.from === expected.from && actual.to === expected.to
    && (actual.promotion || null) === (expected.promotion || null);
}

for (const lesson of LESSONS) {
  test(`lesson: ${lesson.id} starts safely and accepts its stated solution`, () => {
    const state = lessonState(lesson);
    const original = JSON.stringify(lesson.state);
    assert.equal(state.board.length, 256);
    assert.equal(state.board.filter(p => p === 6).length, 1);
    assert.equal(state.board.filter(p => p === -6).length, 1);
    assert.equal(inCheck(state, 1), false, 'White must not start in unexplained check');
    assert.equal(inCheck(state, -1), false, 'Black must not start in unexplained check');
    assert.equal(state.repetitions[positionKey(state)], 1);
    assert.equal(status(state).over, false);
    const solution = legalMoves(state).find(candidate => matches(candidate, lesson.solution));
    assert.ok(solution, 'The lesson solution must be a legal move');
    const next = applyMove(state, solution);
    assert.equal(next.turn, -1);
    assert.equal(next.board[solution.from], 0);
    assert.equal(next.board[solution.to], state.board[solution.from]);
    assert.equal(inCheck(next, 1), false);
    assert.equal(JSON.stringify(lesson.state), original, 'Playing a lesson must not mutate its template');
  });
}

test('the pinned rook cannot leave the line protecting its king', () => {
  const lesson = LESSONS.find(item => item.id === 'rook-pin');
  const state = lessonState(lesson);
  const sideways = { from: indexOf(0, 0, 0, 1), to: indexOf(1, 0, 0, 1) };
  assert.equal(legalMoves(state).some(candidate => matches(candidate, sideways)), false);
  const exposed = lessonState(lesson);
  exposed.board[sideways.to] = exposed.board[sideways.from];
  exposed.board[sideways.from] = 0;
  assert.equal(inCheck(exposed, 1), true, 'The distracting sideways move really exposes the king');
});

test('the queen lesson requires an unobstructed four-axis diagonal', () => {
  const lesson = LESSONS.find(item => item.id === 'queen-four-axis-diagonal');
  const blocked = lessonState(lesson);
  blocked.board[indexOf(1, 1, 1, 1)] = 4;
  assert.equal(legalMoves(blocked).some(candidate => matches(candidate, lesson.solution)), false);
});

test('the final lesson has one verified checkmate-in-one solution', () => {
  const lesson = LESSONS.find(item => item.id === 'supported-queen-mate');
  const state = lessonState(lesson);
  const winning = legalMoves(state).filter(candidate => {
    const outcome = status(applyMove(state, candidate));
    return outcome.over && outcome.kind === 'checkmate' && outcome.winner === 1;
  });
  assert.equal(winning.length, 1, 'Do not reject another valid mating move in this lesson');
  assert.ok(matches(winning[0], lesson.solution));
  const finalState = applyMove(state, winning[0]);
  const result = status(finalState);
  assert.equal(result.check, true);
  assert.equal(legalMoves(finalState).length, 0);
});
