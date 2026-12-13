import { P, N, B, R, Q, K, coords, indexOf } from './engine.js';

export const AXES = Object.freeze(['X', 'Y', 'Z', 'W']);

export function axisValue(axis, value) {
  return axis === 0 ? 'ABCD'[value] : String(value + 1);
}

export function squareName(square) {
  const [x, y, z, w] = coords(square);
  return `${'ABCD'[x]}${y + 1} · Z${z + 1} W${w + 1}`;
}

export function briefSquare(square) {
  const [x, y, z, w] = coords(square);
  return `${'ABCD'[x]}${y + 1}/${z + 1}${w + 1}`;
}

export function axisDeltaText(from, to) {
  const source = coords(from);
  return coords(to)
    .flatMap((value, axis) => {
      const delta = value - source[axis];
      return delta ? [`${AXES[axis]} ${delta > 0 ? '+' : '−'}${Math.abs(delta)}`] : [];
    })
    .join(' · ');
}

/**
 * Computes deterministic 3D world transforms for all 16 decks and 256 squares
 * across both physical 4D architectures:
 * - 'towers': Four Crystal Towers (4 x [4x4x4]) arranged in a gentle gallery arc
 * - 'tabletop': Grand Terraced Walnut Tabletop (4 trays x 4 raised open decks)
 */
export function computeLayout3D({
  architecture = 'towers',
  axes = [0, 1, 2, 3],
  flipped = false,
  deckSpread = 1.85,
} = {}) {
  const [aAxis, bAxis, cAxis, dAxis] = axes;
  const spread = Math.max(1.05, Math.min(2.7, Number(deckSpread) || 1.85));
  const groups = [];
  const decks = [];
  const squares = new Array(256);

  if (architecture === 'towers') {
    const towerPitchX = 5.08;
    const baseY = 0.36;
    for (let slice = 0; slice < 4; slice++) {
      const visualSlice = flipped ? 3 - slice : slice;
      const offsetFromCenter = visualSlice - 1.5;
      const gx = offsetFromCenter * towerPitchX;
      // Graceful museum amphitheater arc draws outer W1 & W4 towers closer to the player
      const gz = Math.abs(offsetFromCenter) > 1 ? 0.88 : -0.42;
      const group = {
        slice,
        center: [gx, 0, gz],
        label: AXES[dAxis] + axisValue(dAxis, slice),
        decks: [],
      };
      for (let level = 0; level < 4; level++) {
        const dy = baseY + level * spread;
        const deck = {
          id: slice * 4 + level,
          slice,
          level,
          center: [gx, dy, gz],
          label: AXES[cAxis] + axisValue(cAxis, level),
        };
        group.decks.push(deck);
        decks.push(deck);
      }
      groups.push(group);
    }
  } else {
    // Grand Terraced Walnut Tabletop: 4 trays (2x2), each with 4 stepped open decks (2x2)
    const groupX = 9.9;
    const groupZ = 10.35;
    const boardPitch = 4.58;
    const firstDeckY = 0.34;
    const deckRise = 0.44;
    const place2x2 = (val, px, pz) => {
      const i = flipped ? 3 - val : val;
      return [((i % 2) - 0.5) * px, (0.5 - Math.floor(i / 2)) * pz];
    };
    for (let slice = 0; slice < 4; slice++) {
      const [gx, gz] = place2x2(slice, groupX, groupZ);
      const group = {
        slice,
        center: [gx, 0, gz],
        label: AXES[dAxis] + axisValue(dAxis, slice),
        decks: [],
      };
      for (let level = 0; level < 4; level++) {
        const [dx, dz] = place2x2(level, boardPitch, boardPitch);
        const dy = firstDeckY + level * deckRise;
        const deck = {
          id: slice * 4 + level,
          slice,
          level,
          center: [gx + dx, dy, gz + dz],
          label: AXES[cAxis] + axisValue(cAxis, level),
        };
        group.decks.push(deck);
        decks.push(deck);
      }
      groups.push(group);
    }
  }

  for (const deck of decks) {
    for (let b = 0; b < 4; b++) {
      for (let a = 0; a < 4; a++) {
        const pos4 = [0, 0, 0, 0];
        pos4[aAxis] = a;
        pos4[bAxis] = b;
        pos4[cAxis] = deck.level;
        pos4[dAxis] = deck.slice;
        const square = indexOf(pos4);
        const lx = flipped ? 1.5 - a : a - 1.5;
        const lz = flipped ? b - 1.5 : 1.5 - b;
        const parity = (pos4[0] + pos4[1] + pos4[2] + pos4[3]) & 1;
        squares[square] = {
          square,
          deckId: deck.id,
          slice: deck.slice,
          level: deck.level,
          localX: lx,
          localZ: lz,
          world: [deck.center[0] + lx, deck.center[1], deck.center[2] + lz],
          parity,
          a,
          b,
        };
      }
    }
  }

  const maxY = decks.reduce((m, d) => Math.max(m, d.center[1]), 0) + 1.25;
  return {
    architecture,
    axes,
    flipped,
    deckSpread: spread,
    groups,
    decks,
    squares,
    maxY,
  };
}

/**
 * Physical resting slot for a captured piece inside the table's recessed velvet rails.
 * capturedBySide: 1 (White's captured Black pieces) or -1 (Black's captured White pieces)
 */
export function captureSlotPosition(architecture, capturedBySide, slotIndex) {
  const row = Math.floor(slotIndex / 8);
  const col = slotIndex % 8;
  if (architecture === 'towers') {
    // Discreet slim recessed capture gallery along front-left & front-right apron bevels
    const sideSign = capturedBySide === 1 ? -1 : 1;
    const x = sideSign * (2.55 + col * 0.86);
    const z = 3.56 + row * 0.68;
    return [x, 0.03, z];
  }
  // Along left and right recessed obsidian galleries of the Grand Tabletop
  const sideSign = capturedBySide === 1 ? -1 : 1;
  const x = sideSign * (11.15 + row * 0.86);
  const z = (col - 3.5) * 1.15;
  return [x, 0.03, z];
}

/**
 * Classifies a 4D move by its geometric dimensionality for sightline styling and readouts.
 */
export function classifyMove(from, to, piece = 0) {
  const a = coords(from);
  const b = coords(to);
  const delta = b.map((v, i) => v - a[i]);
  const axesChanged = delta.filter(Boolean).length;
  const absPiece = Math.abs(piece);
  let kind = '1d';
  if (absPiece === N) kind = 'knight';
  else if (absPiece === P) kind = 'pawn';
  else if (axesChanged === 1) kind = '1d';
  else if (axesChanged === 2) kind = '2d';
  else if (axesChanged === 3) kind = '3d';
  else if (axesChanged === 4) kind = '4d';
  return {
    axesChanged,
    delta,
    kind,
    distance: Math.max(...delta.map(Math.abs)),
  };
}

/**
 * Returns the exact sequence of logical 4D squares traversed by a move.
 * Knights jump directly from origin to destination; sliders and king visit every collinear cell.
 */
export function moveWaypoints(from, to, piece = 0) {
  if (Math.abs(piece) === N) {
    return { squares: [from, to], isJump: true };
  }
  const a = coords(from);
  const b = coords(to);
  const delta = b.map((v, i) => v - a[i]);
  const steps = Math.max(...delta.map(Math.abs));
  if (steps <= 1) return { squares: [from, to], isJump: false };
  const squares = [from];
  for (let s = 1; s < steps; s++) {
    const q = a.map((v, i) => v + (delta[i] * s) / steps);
    if (q.every(Number.isInteger)) {
      const sq = indexOf(q);
      if (sq >= 0) squares.push(sq);
    }
  }
  squares.push(to);
  return { squares, isJump: false };
}

/**
 * Identifies every enemy piece currently attacking the side-to-move's King,
 * returning the full 4D attack ray (attacker -> intermediate blocking squares -> king).
 */
export function findCheckRays(state, side = state.turn) {
  const board = state.board;
  const kingSq = board.indexOf(side * K);
  if (kingSq < 0) return [];
  const kingCoords = coords(kingSq);
  const attackerSide = -side;
  const rays = [];

  for (let sq = 0; sq < 256; sq++) {
    const p = board[sq];
    if (Math.sign(p) !== attackerSide) continue;
    const type = Math.abs(p);
    const c = coords(sq);
    const delta = kingCoords.map((v, i) => v - c[i]);
    const abs = delta.map(Math.abs);
    const nonZero = abs.filter(Boolean);
    const maxStep = Math.max(...abs);

    if (type === N) {
      const sorted = abs.slice().sort((x, y) => y - x);
      if (sorted[0] === 2 && sorted[1] === 1 && sorted[2] === 0 && sorted[3] === 0) {
        rays.push({ attacker: sq, king: kingSq, piece: p, squares: [sq, kingSq], isJump: true });
      }
      continue;
    }

    if (type === P) {
      // Attacker pawn moves +attackerSide on Y(1) or W(3), and +-1 on X(0) or Z(2)
      const fwdY = delta[1] === attackerSide && delta[3] === 0;
      const fwdW = delta[3] === attackerSide && delta[1] === 0;
      const latX = abs[0] === 1 && abs[2] === 0;
      const latZ = abs[2] === 1 && abs[0] === 0;
      if ((fwdY || fwdW) && (latX || latZ)) {
        rays.push({ attacker: sq, king: kingSq, piece: p, squares: [sq, kingSq], isJump: false });
      }
      continue;
    }

    if (type === K) {
      if (maxStep === 1) {
        rays.push({ attacker: sq, king: kingSq, piece: p, squares: [sq, kingSq], isJump: false });
      }
      continue;
    }

    // Sliders: R (1 axis), B (2 axes), Q (1..4 axes) with equal nonzero magnitude
    const axesCount = nonZero.length;
    if (axesCount === 0) continue;
    if (!nonZero.every(v => v === maxStep)) continue;
    if ((type === R && axesCount !== 1) || (type === B && axesCount !== 2)) continue;

    // Verify unobstructed line
    const stepVec = delta.map(v => Math.sign(v));
    const line = [sq];
    let blocked = false;
    for (let s = 1; s < maxStep; s++) {
      const mid = indexOf(c[0] + stepVec[0] * s, c[1] + stepVec[1] * s, c[2] + stepVec[2] * s, c[3] + stepVec[3] * s);
      if (board[mid] !== 0) {
        blocked = true;
        break;
      }
      line.push(mid);
    }
    if (!blocked) {
      line.push(kingSq);
      rays.push({ attacker: sq, king: kingSq, piece: p, squares: line, isJump: false });
    }
  }

  return rays;
}
