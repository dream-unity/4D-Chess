import test from 'node:test';
import assert from 'node:assert/strict';
import {P,N,B,R,Q,K,coords,indexOf,createState,createInitialState,legalMoves,applyMove,inCheck,status,positionKey,isAttacked,geometry} from '../engine.js';
import {chooseMove} from '../ai.js';

const square = c => indexOf(...c);
function position(entries, turn=1) {
  const board = Array(256).fill(0);
  for (const [piece, c] of entries) board[square(c)] = piece;
  return createState(board, turn);
}
const move = (a,b,promotion) => ({from:square(a),to:square(b),...(promotion ? {promotion} : {})});
function contains(state,a,b,promotion) { return legalMoves(state,square(a)).some(m=>m.to===square(b) && (m.promotion||0)===(promotion||0)); }
function withPiece(piece, at=[1,1,1,1], extras=[]) {
  return position([[K,[0,0,0,0]],[-K,[3,3,3,3]],[piece,at],...extras]);
}

test('coordinate mapping is bijective across 256 cells, without boundary wrap',()=>{
  for(let i=0;i<256;i++) assert.equal(indexOf(...coords(i)),i);
  assert.equal(indexOf(4,0,0,0),-1); assert.equal(indexOf(0,-1,0,0),-1);
  assert.equal(indexOf([3,3,3,3]),255);
});
test('the declared four-dimensional movement families have the intended geometry',()=>{
  assert.deepEqual(geometry,{queenRays:80,rookRays:8,bishopRays:24,knightOffsets:48,kingOffsets:80});
  const start=[1,1,1,1];
  assert(contains(withPiece(R),start,[1,1,1,3]));
  assert(!contains(withPiece(R),start,[2,2,1,1]));
  assert(contains(withPiece(B),start,[3,1,3,1]));
  assert(!contains(withPiece(B),start,[2,2,2,1]));
  assert(!contains(withPiece(B),start,[3,2,1,1]));
  assert(contains(withPiece(Q),start,[2,2,2,1]));
  assert(contains(withPiece(Q),start,[2,2,2,2]));
  assert(!contains(withPiece(Q),start,[3,2,1,1]));
  assert(contains(withPiece(N),start,[1,1,3,2]));
  assert(!contains(withPiece(N),start,[2,2,2,1]));
});
test('initial position is symmetric, has 16 pieces per side and gives both sides 136 moves',()=>{
  const state=createInitialState();
  assert.equal(state.board.filter(n=>n>0).length,16);
  assert.equal(state.board.filter(n=>n<0).length,16);
  assert.equal(inCheck(state,1),false); assert.equal(inCheck(state,-1),false);
  assert.equal(legalMoves(state).length,136);
  assert.equal(legalMoves({...state,turn:-1}).length,136);
  for(let i=0;i<256;i++) {
    const [x,y,z,w]=coords(i);
    assert.equal(state.board[i],-state.board[indexOf(x,3-y,z,3-w)] || 0);
  }
  assert.equal(status(state).kind,'playing');
});
test('sliders stop at a blocker and captures cannot continue through it; knights jump',()=>{
  const state=withPiece(R,[1,1,1,0],[[P,[1,1,1,1]],[-N,[3,1,1,0]]]);
  assert(!contains(state,[1,1,1,0],[1,1,1,2]));
  assert(contains(state,[1,1,1,0],[3,1,1,0]));
  const blocked=withPiece(Q,[0,1,1,1],[[-R,[1,1,1,1]]]);
  assert(contains(blocked,[0,1,1,1],[1,1,1,1]));
  assert(!contains(blocked,[0,1,1,1],[2,1,1,1]));
  assert(contains(withPiece(N,[1,1,1,1],[[P,[1,1,2,1]]]),[1,1,1,1],[1,1,3,2]));
});
test('pawns advance on either fixed forward axis and capture only forward plus lateral',()=>{
  const start=[1,1,1,1], state=withPiece(P,start,[[-N,[2,2,1,1]],[-B,[1,1,0,2]]]);
  assert(contains(state,start,[1,2,1,1])); assert(contains(state,start,[1,1,1,2]));
  assert(contains(state,start,[2,2,1,1])); assert(contains(state,start,[1,1,0,2]));
  assert(!contains(state,start,[1,2,1,2])); assert(!contains(state,start,[0,2,1,1]));
  assert(!contains(state,start,[1,3,1,1])); assert(!contains(state,start,[1,0,1,1]));
  const occupied=withPiece(P,start,[[-N,[1,2,1,1]]]);
  assert(!contains(occupied,start,[1,2,1,1]));
  const black=position([[K,[0,0,0,0]],[-K,[3,3,3,3]],[-P,[2,2,2,2]],[N,[1,1,2,2]]],-1);
  assert(contains(black,[2,2,2,2],[2,1,2,2])); assert(contains(black,[2,2,2,2],[2,2,2,1]));
  assert(contains(black,[2,2,2,2],[1,1,2,2]));
});
test('promotion requires both far forward edges and an explicit Q/R/B/N choice',()=>{
  const state=withPiece(P,[1,3,1,2]);
  const promotions=legalMoves(state,square([1,3,1,2])).filter(m=>m.to===square([1,3,1,3]));
  assert.deepEqual(promotions.map(m=>m.promotion).sort(),[N,B,R,Q]);
  assert.throws(()=>applyMove(state,move([1,3,1,2],[1,3,1,3])),/not legal/);
  for(const p of [N,B,R,Q]) assert.equal(applyMove(state,move([1,3,1,2],[1,3,1,3],p)).board[square([1,3,1,3])],p);
  const notYet=withPiece(P,[1,2,1,1]);
  assert(contains(notYet,[1,2,1,1],[1,3,1,1]));
  const black=position([[K,[3,3,3,3]],[-K,[0,0,0,0]],[-P,[2,0,2,1]]],-1);
  assert.equal(applyMove(black,move([2,0,2,1],[2,0,2,0],N)).board[square([2,0,2,0])],-N);
  // Reaching the far corner through Y must offer every same underpromotion as W.
  const throughY=withPiece(P,[1,2,1,3]);
  const blackY=position([[K,[3,3,3,3]],[-K,[0,0,0,0]],[-P,[2,1,2,0]]],-1);
  for(const p of [N,B,R,Q]) {
    assert.equal(applyMove(throughY,move([1,2,1,3],[1,3,1,3],p)).board[square([1,3,1,3])],p);
    assert.equal(applyMove(blackY,move([2,1,2,0],[2,0,2,0],p)).board[square([2,0,2,0])],-p);
  }
});
test('a pinned rook cannot expose its king along a four-axis diagonal',()=>{
  const state=position([[K,[0,0,0,0]],[R,[1,1,1,1]],[-Q,[3,3,3,3]],[-K,[3,3,0,0]]]);
  assert.equal(inCheck(state),false);
  assert.equal(legalMoves(state,square([1,1,1,1])).length,0);
  assert.throws(()=>applyMove(state,move([1,1,1,1],[2,1,1,1])),/not legal/);
  const queen={...state,board:state.board.map(p=>p===R?Q:p)};
  assert(contains(queen,[1,1,1,1],[2,2,2,2]));
});
test('kings cannot meet diagonally across four axes or capture a protected piece',()=>{
  const state=position([[K,[0,0,0,0]],[-K,[2,2,2,2]],[R,[3,0,0,0]]]);
  assert(!contains(state,[0,0,0,0],[1,1,1,1]));
  const pin=position([[K,[0,0,0,0]],[R,[3,0,1,1]],[-K,[3,3,1,1]],[-R,[3,1,1,1]],[-N,[1,1,1,1]]]);
  assert(isAttacked(pin,square([1,1,1,1]),-1));
  assert(!contains(pin,[0,0,0,0],[1,1,1,1]));
});
test('a king is never offered as a capturable target',()=>{
  const state=withPiece(Q);
  assert(!contains(state,[1,1,1,1],[3,3,3,3]));
});
test('four-dimensional queen-and-king mating net is checkmate',()=>{
  const mate=position([[K,[0,0,0,0]],[-Q,[1,1,1,1]],[-K,[2,2,2,2]]]);
  assert.deepEqual(status(mate),{over:true,kind:'checkmate',winner:-1,check:true,legalMoves:0});
  assert.equal(status({...mate,halfmove:100}).kind,'checkmate');
});
test('stalemate is distinguished from mate in a complete four-axis escape net',()=>{
  const entries=[[K,[0,0,0,0]],[-K,[3,3,3,3]]];
  for(let axis=0;axis<4;axis++) {const c=[1,1,1,1];c[axis]=2;entries.push([-Q,c]);}
  const state=position(entries);
  assert.deepEqual(status(state),{over:true,kind:'stalemate',winner:null,check:false,legalMoves:0});
  assert.equal(status({...state,halfmove:100}).kind,'stalemate');
});
test('moves are immutable, fullmove advances after Black, and captures reset the halfmove count',()=>{
  const state=createInitialState(), snapshot=JSON.stringify(state);
  const next=applyMove(state,legalMoves(state)[0]);
  assert.equal(JSON.stringify(state),snapshot); assert.equal(next.turn,-1); assert.equal(next.fullmove,1);
  const again=applyMove(next,legalMoves(next)[0]); assert.equal(again.fullmove,2);
  const cap={...withPiece(R,[1,1,1,1],[[-N,[2,1,1,1]]]),halfmove:40};
  assert.equal(applyMove(cap,move([1,1,1,1],[2,1,1,1])).halfmove,0);
  assert.equal(applyMove({...withPiece(P),halfmove:40},move([1,1,1,1],[1,2,1,1])).halfmove,0);
});
test('threefold repetition counts complete positions including the side to move',()=>{
  let state=position([[K,[0,0,0,0]],[-K,[3,3,3,3]],[N,[1,0,0,0]],[-N,[2,3,3,3]]]);
  const key=positionKey(state);
  assert.notEqual(key,positionKey({...state,turn:-1}));
  const cycle=[move([1,0,0,0],[1,2,1,0]),move([2,3,3,3],[2,1,2,3]),move([1,2,1,0],[1,0,0,0]),move([2,1,2,3],[2,3,3,3])];
  for(let repetition=0;repetition<2;repetition++) for(const m of cycle) state=applyMove(state,m);
  assert.equal(state.repetitions[key],3); assert.equal(status(state).kind,'repetition');
  assert.throws(()=>applyMove(state,cycle[0]),/ended/);
});
test('100 quiet halfmoves and bare kings draw; ordinary 2D minor-piece assumptions are not imported',()=>{
  const state={...withPiece(N,[1,0,0,0]),halfmove:99};
  assert.equal(status(applyMove(state,move([1,0,0,0],[1,2,1,0]))).kind,'fifty-move');
  const kings=position([[K,[0,0,0,0]],[-K,[3,3,3,3]]]);
  assert.equal(status(kings).kind,'bare-kings');
  assert.equal(status(withPiece(B)).over,false);
});
test('AI finds a legal mate in one and returns a legal move even on a small budget',()=>{
  const state=position([[K,[2,2,2,2]],[Q,[1,1,1,2]],[-K,[0,0,0,0]]]);
  const result=chooseMove(state,{level:'club',timeMs:1500,nodeLimit:20000});
  assert(result.move); assert.equal(status(applyMove(state,result.move)).kind,'checkmate');
  const initial=createInitialState(), limited=chooseMove(initial,{timeMs:30,nodeLimit:10});
  assert.doesNotThrow(()=>applyMove(initial,limited.move));
});
test('AI scores are relative to the moving side, including Black and terminal outcomes',()=>{
  const entries=[[K,[2,2,2,2]],[Q,[1,1,1,2]],[-K,[0,0,0,0]]];
  const white=position(entries), black=position(entries.map(([p,c])=>[-p,c]),-1);
  const w=chooseMove(white,{timeMs:500,maxDepth:1}), b=chooseMove(black,{timeMs:500,maxDepth:1});
  assert.equal(w.score,99999); assert.equal(b.score,w.score);
  assert.equal(status(applyMove(black,b.move)).winner,-1);
  const mate=applyMove(white,w.move), ended=chooseMove(mate);
  assert.equal(ended.move,null); assert.equal(ended.score,-100000);
  const drawn=position([[K,[0,0,0,0]],[-K,[3,3,3,3]]]);
  assert.equal(chooseMove(drawn).move,null); assert.equal(chooseMove(drawn).score,0);
});
test('AI budget fallback returns a legal check evasion and imported malformed moves are rejected',()=>{
  const checked=position([[K,[0,0,0,0]],[N,[1,0,0,0]],[-R,[0,0,0,3]],[-K,[3,3,3,3]]]);
  assert(inCheck(checked));
  const result=chooseMove(checked,{timeMs:30,nodeLimit:10});
  assert(result.move);
  assert.equal(inCheck(applyMove(checked,result.move),1),false);
  const state=createInitialState();
  for(const malformed of [null,{}, {from:'1',to:2}, {from:-1,to:2}, {from:17,to:26,promotion:'5'}, {from:17,to:999}])
    assert.throws(()=>applyMove(state,malformed));
});
