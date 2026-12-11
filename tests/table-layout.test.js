import assert from 'node:assert/strict';
import test from 'node:test';
import {coords} from '../engine.js';
import {pieceMesh} from '../spatial-pieces.js';
import {deckSquare,tableGeometry} from '../table-layout.js';

const axes=[0,1,2,3];
const projections=[];
for (const a of axes) for (const b of axes) {
  if (a<b) projections.push([a,b,...axes.filter(axis=>axis!==a && axis!==b)]);
}

function allCells(geometry,projection,flipped) {
  const output=new Map();
  for (const deck of geometry.decks) {
    for (let a=0; a<4; a++) for (let b=0; b<4; b++) {
      const cell=deckSquare(projection,deck.level,deck.slice,a,b,flipped);
      const logical=coords(cell.square);
      assert.deepEqual(projection.map(axis=>logical[axis]),[a,b,deck.level,deck.slice]);
      assert.ok(!output.has(cell.square),'A logical square cannot appear on two decks');
      output.set(cell.square,[deck.center[0]+cell.x,deck.center[1],deck.center[2]+cell.z]);
    }
  }
  return output;
}

test('all six projections present all 256 logical cells at distinct tabletop positions',()=>{
  for (const projection of projections) for (const flipped of [false,true]) {
    const table=tableGeometry(960,600,projection,flipped);
    const cells=allCells(table,projection,flipped);
    assert.equal(cells.size,256);
    assert.equal(new Set([...cells.values()].map(([x,y,z])=>x+','+z)).size,256);
  }
});

test('each of four labelled slices owns four correctly ordered, individually raised decks',()=>{
  for (const projection of projections) for (const flipped of [false,true]) {
    const table=tableGeometry(390,510,projection,flipped);
    assert.equal(table.groups.length,4);
    assert.equal(table.decks.length,16);
    assert.deepEqual(table.groups.flatMap(group=>group.decks),table.decks);
    table.groups.forEach((group,slice)=>{
      const outer=projection[3];
      const coordinate=outer===0?'ABCD'[slice]:String(slice+1);
      assert.equal(group.label,'XYZW'[outer]+coordinate);
      assert.equal(group.slice,slice);
      assert.deepEqual(group.decks.map(deck=>deck.level),[0,1,2,3]);
      group.decks.forEach((deck,level)=>{
        assert.equal(deck.slice,slice);
        if (level>0) assert.ok(deck.center[1]>group.decks[level-1].center[1]);
      });
    });
  }
});

test('flipping reverses both horizontal coordinates and preserves square IDs and height on every deck',()=>{
  for (const projection of projections) {
    const upright=tableGeometry(1280,700,projection,false);
    const flipped=tableGeometry(1280,700,projection,true);
    const before=allCells(upright,projection,false);
    const after=allCells(flipped,projection,true);
    for (const [square,[x,y,z]] of before) {
      assert.deepEqual(after.get(square),[-x,y,-z]);
    }
    // A device resize preserves the physical position a player has learned.
    assert.deepEqual(tableGeometry(320,485,projection,true).decks,flipped.decks);
  }
});

test('the fitting volume encloses every complete square and the tallest sculpt on any deck',()=>{
  const tallest=Math.max(...[1,2,3,4,5,6].flatMap(type=>
    pieceMesh(type).flatMap(face=>face.points.map(point=>point[1]))));
  const projection=projections[0], table=tableGeometry(320,460,projection,false);
  const {bounds}=table;
  for (const [x,y,z] of allCells(table,projection,false).values()) {
    assert.ok(Math.abs(x)+.5<=bounds.x);
    assert.ok(Math.abs(z)+.5<=bounds.z);
    assert.ok(y>bounds.minY);
    // The sculpt's base is lifted slightly above its board to reveal the rim.
    assert.ok(y+.029+tallest<=bounds.maxY);
  }
  assert.equal(table.corners.length,8);
  for (const x of [-bounds.x,bounds.x]) for (const y of [bounds.minY,bounds.maxY]) {
    for (const z of [-bounds.z,bounds.z]) {
      assert.ok(table.corners.some(p=>p[0]===x && p[1]===y && p[2]===z));
    }
  }
});
