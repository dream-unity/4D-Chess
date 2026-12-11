import test from 'node:test';
import assert from 'node:assert/strict';
import { P, N, B, R, Q, K, createState, indexOf } from '../engine.js';
import {
  computeLayout3D,
  captureSlotPosition,
  classifyMove,
  moveWaypoints,
  findCheckRays,
} from '../geometry4d.js';

const allProjections = [
  [0, 1, 2, 3],
  [0, 2, 1, 3],
  [0, 3, 1, 2],
  [1, 2, 0, 3],
  [1, 3, 0, 2],
  [2, 3, 0, 1],
];

test('computeLayout3D maps all 256 squares uniquely across both architectures and all 6 projections', () => {
  for (const architecture of ['towers', 'tabletop']) {
    for (const axes of allProjections) {
      for (const flipped of [false, true]) {
        const layout = computeLayout3D({ architecture, axes, flipped, deckSpread: 1.9 });
        assert.equal(layout.groups.length, 4);
        assert.equal(layout.decks.length, 16);
        assert.equal(layout.squares.length, 256);
        const worldKeys = new Set();
        for (let sq = 0; sq < 256; sq++) {
          const entry = layout.squares[sq];
          assert.equal(entry.square, sq);
          const key = entry.world.map(n => n.toFixed(3)).join(',');
          assert.ok(!worldKeys.has(key), `Duplicate 3D position in ${architecture}`);
          worldKeys.add(key);
        }
        assert.equal(worldKeys.size, 256);
      }
    }
  }
});

test('towers architecture raises Z decks strictly with deckSpread', () => {
  const compact = computeLayout3D({ architecture: 'towers', deckSpread: 1.2 });
  const expanded = computeLayout3D({ architecture: 'towers', deckSpread: 2.4 });
  assert.ok(expanded.decks[3].center[1] > compact.decks[3].center[1]);
  for (const group of expanded.groups) {
    for (let i = 1; i < 4; i++) {
      assert.ok(group.decks[i].center[1] > group.decks[i - 1].center[1]);
    }
  }
});

test('moveWaypoints traces exact 4D slider lines and marks knight jumps', () => {
  const qLine = moveWaypoints(indexOf(0, 0, 0, 0), indexOf(3, 3, 3, 3), Q);
  assert.equal(qLine.isJump, false);
  assert.deepEqual(qLine.squares, [
    indexOf(0, 0, 0, 0),
    indexOf(1, 1, 1, 1),
    indexOf(2, 2, 2, 2),
    indexOf(3, 3, 3, 3),
  ]);
  const info = classifyMove(indexOf(0, 0, 0, 0), indexOf(3, 3, 3, 3), Q);
  assert.equal(info.kind, '4d');
  assert.equal(info.axesChanged, 4);

  const nJump = moveWaypoints(indexOf(1, 1, 0, 1), indexOf(1, 1, 2, 2), N);
  assert.equal(nJump.isJump, true);
  assert.equal(nJump.squares.length, 2);
});

test('findCheckRays returns exact 4D checking beams including intermediate squares', () => {
  const board = Array(256).fill(0);
  board[indexOf(0, 0, 0, 0)] = K;
  board[indexOf(3, 3, 3, 3)] = -K;
  board[indexOf(0, 0, 0, 3)] = -R; // W-axis check along W=3 -> W=0
  board[indexOf(2, 1, 0, 0)] = -N; // Knight check
  const state = createState(board, 1);
  const rays = findCheckRays(state, 1);
  assert.equal(rays.length, 2);
  const rookRay = rays.find(r => Math.abs(r.piece) === R);
  assert.ok(rookRay);
  assert.deepEqual(rookRay.squares, [
    indexOf(0, 0, 0, 3),
    indexOf(0, 0, 0, 2),
    indexOf(0, 0, 0, 1),
    indexOf(0, 0, 0, 0),
  ]);
});

test('captureSlotPosition produces distinct non-overlapping resting slots for 16 captures per side', () => {
  for (const architecture of ['towers', 'tabletop']) {
    const keys = new Set();
    for (const side of [1, -1]) {
      for (let i = 0; i < 16; i++) {
        const pos = captureSlotPosition(architecture, side, i);
        keys.add(pos.map(n => n.toFixed(2)).join(','));
      }
    }
    assert.equal(keys.size, 32);
  }
});
