import { createInitialState, legalMoves, applyMove, inCheck, status, coords, indexOf, sameMove } from './engine.js';
import { PIECE_NAMES, PIECE_LETTERS, MOVEMENT, pieceSVG } from './pieces.js';
import { LESSONS, lessonState } from './lessons.js';
import { serializeGame, restoreGame } from './session.js';
import { createSpatialScene } from './spatial-scene.js?v=tabletop-1';
import { createTableLoupe } from './table-loupe.js';

const $ = id => document.getElementById(id);
const AXES = ['X', 'Y', 'Z', 'W'];
const STORAGE_KEY = 'poi.4d-chess.game.v1';
const VIEW_KEY = 'poi.4d-chess.view.v1';
const colorName = side => side === 1 ? 'White' : 'Black';
const safeText = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const squareName = square => { const [x,y,z,w] = coords(square); return `${'ABCD'[x]}${y+1} · Z${z+1} W${w+1}`; };
const briefSquare = square => { const [x,y,z,w] = coords(square); return `${'ABCD'[x]}${y+1}/${z+1}${w+1}`; };
const axisValue = (axis, value) => axis === 0 ? 'ABCD'[value] : String(value + 1);
let states = [createInitialState()];
let settings = {mode:'ai',level:'club',human:1};
let notes = '', resigned = null, selected = null, reviewIndex = null;
const VIEWS = ['tabletop', 'closeup', 'overview', 'focus'];
let view = 'tabletop';
let projection = [0,1], flipped = false, hints = true, coordinates = true;
let focusedSquare = indexOf(0,0,1,0), planeAnchor = coords(focusedSquare);
let spatialScene = null, isolatedLayer = false, keyboardFocus = false;
let spatialModel = null, hoveredSquare = null;
let heldPiece = null;
let tableLoupe = null;
function usesScene() { return view === 'tabletop' || view === 'closeup'; }
let worker = null, workerTimer = null, requestId = 0, thinking = false, aiFailed = false;
let pendingPromotion = null, lesson = null, lessonPosition = null, lessonSolved = false;
let toastTimer = null, lastAnnouncement = '', storageAvailable = true;
let renderedMoveLength = -1;

function currentState() { return lesson ? lessonPosition : reviewIndex !== null ? states[reviewIndex] : states.at(-1); }
function liveState() { return states.at(-1); }
function currentStatus() {
  const s = status(currentState());
  if (!lesson && reviewIndex === null && resigned !== null) return {...s,over:true,kind:'resignation',winner:-resigned};
  return s;
}
function otherAxes() { return [0,1,2,3].filter(a => !projection.includes(a)); }
function showToast(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => {$('toast').hidden = true;}, 4500);
}
function announce(message) { if (message !== lastAnnouncement) { $('announcement').textContent = message; lastAnnouncement=message; } }
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeGame({states,settings,notes,resigned})));
    storageAvailable = true;
  } catch { storageAvailable=false; }
  $('save-badge').textContent = storageAvailable ? 'Saved on device' : 'Export to save';
}
function saveView() {
  try { localStorage.setItem(VIEW_KEY, JSON.stringify({layoutVersion:2,view,projection,flipped,hints,coordinates})); } catch {}
}
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) ({states,settings,notes,resigned} = restoreGame(JSON.parse(raw)));
  } catch { showToast('The previous save could not be opened. A fresh game is ready.'); }
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
    if (v && typeof v === 'object') {
      // Older builds saved a one-slice camera. Introduce the full table once,
      // then honour any view explicitly chosen in this build.
      if (v.layoutVersion === 2 && VIEWS.includes(v.view)) view = v.view;
      if (Array.isArray(v.projection) && ['01','02','03','12','13','23'].includes(v.projection.join(''))) projection=v.projection;
      for (const key of ['flipped','hints','coordinates']) if (typeof v[key] !== 'boolean') delete v[key];
      flipped=v.flipped ?? flipped; hints=v.hints ?? hints; coordinates=v.coordinates ?? coordinates;
    }
  } catch {}
  if (states.length > 1) planeAnchor = coords(liveState().lastMove.to);
  else if (settings.human === -1) planeAnchor = [0,3,1,3];
  focusedSquare = indexOf(...planeAnchor);
  const requested = new URLSearchParams(location.search).get('view');
  if (requested === 'spatial') view = 'tabletop';
  else if (VIEWS.includes(requested)) view = requested;
  $('notes').value=notes;
  $('difficulty').value=settings.level;
  $('projection').value=projection.join('');
  $('hints-toggle').checked=hints;
  $('coordinates-toggle').checked=coordinates;
}

function planeHTML(first, second, allMoves, checkSquare) {
  const state = currentState(), [a,b] = projection, [c,d] = otherAxes();
  const base = [0,0,0,0]; base[c]=first; base[d]=second;
  const selectedMoves = selected === null ? [] : allMoves.filter(m => m.from === selected);
  const destinations = new Set(selectedMoves.map(m=>m.to));
  const inPlane = square => {const q=coords(square);return q[c]===first&&q[d]===second;};
  const destinationCount = [...destinations].filter(inPlane).length;
  let occupied = 0, squares='';
  const rowOrder = flipped ? [0,1,2,3] : [3,2,1,0];
  const columnOrder = flipped ? [3,2,1,0] : [0,1,2,3];
  for (const row of rowOrder) for (const col of columnOrder) {
    const q=base.slice(); q[a]=col; q[b]=row;
    const square=indexOf(...q), piece=state.board[square], legal=destinations.has(square);
    if (piece) occupied++;
    const last = state.lastMove && [state.lastMove.from,state.lastMove.to].includes(square);
    const classes=['square'];
    if (q.reduce((s,v)=>s+v,0)%2===0) classes.push('light');
    if (last) classes.push('last');
    if (selected===square) classes.push('selected');
    if (hints&&legal) classes.push('legal');
    if (hints&&legal&&piece) classes.push('capture');
    if (square===checkSquare) classes.push('in-check');
    const desc=`${piece?`${colorName(Math.sign(piece))} ${PIECE_NAMES[Math.abs(piece)].toLowerCase()}`:'Empty square'} at ${squareName(square)}${hints&&legal?', legal destination':''}${square===selected?', selected':''}${square===checkSquare?', king in check':''}`;
    const cellCoordinate = projection.join('')==='01' ? `${'ABCD'[q[0]]}${q[1]+1}` : `${axisValue(a,q[a])}${axisValue(b,q[b])}`;
    squares+=`<button type="button" class="${classes.join(' ')}" data-square="${square}" tabindex="${square===focusedSquare?0:-1}" aria-label="${desc}" aria-pressed="${square===selected}" title="${desc}">${piece?pieceSVG(piece):''}<span class="cell-coordinate" aria-hidden="true">${cellCoordinate}</span></button>`;
  }
  const title=`${AXES[c]}${axisValue(c,first)} · ${AXES[d]}${axisValue(d,second)}`;
  const meta=hints&&destinationCount?`${destinationCount} move${destinationCount===1?'':'s'}`:`${occupied} piece${occupied===1?'':'s'}`;
  return `<section class="plane" aria-label="Plane ${title}"><div class="plane-header"><button class="plane-title" data-plane="${first},${second}" title="Enlarge this plane">${title}</button><span class="plane-meta ${hints&&destinationCount?'destinations':''}">${meta}</span></div><div class="square-grid" role="group" aria-label="${AXES[a]} and ${AXES[b]} squares">${squares}</div></section>`;
}
function axisDelta(from, to) {
  const source = coords(from);
  return coords(to).flatMap((value, axis) => {
    const delta = value - source[axis];
    return delta ? [`${AXES[axis]} ${delta > 0 ? '+' : '−'}${Math.abs(delta)}`] : [];
  }).join(' · ');
}

function updateSpatialReadout() {
  if (!spatialModel || !usesScene()) return;
  const {board, destinations, lastMove, checkSquare} = spatialModel;
  const square = hoveredSquare ?? (keyboardFocus ? focusedSquare : null);
  let label;
  if (square !== null) {
    const piece = board[square];
    const contents = piece ? `${colorName(Math.sign(piece))} ${PIECE_NAMES[Math.abs(piece)].toLowerCase()}` : 'Empty';
    label = `${squareName(square)} · ${contents}`;
    if (square === checkSquare) label += ' · In check';
    if (hints && destinations.has(square)) label += ` · ${piece ? 'Capture' : 'Move'} · ${axisDelta(selected, square)}`;
  } else if (heldPiece) {
    label = `Holding ${PIECE_NAMES[Math.abs(board[heldPiece.from])].toLowerCase()} · ${squareName(heldPiece.from)}`;
  } else if (selected !== null) {
    label = `Selected · ${squareName(selected)}`;
  } else if (lastMove) {
    label = `Last move · ${squareName(lastMove.from)} → ${squareName(lastMove.to)} · ${axisDelta(lastMove.from, lastMove.to)}`;
  } else {
    label = 'Drag a chessman, or tap to select it.';
  }
  $('spatial-readout').textContent = label;
  if (keyboardFocus) $('spatial-canvas').setAttribute('aria-label', `3D chessboard. ${label}`);
}

// Each miniature shows all 64 squares in its slice, with levels in reading order.
// Keep the minimaps aligned to board axes even while the main camera orbits.
function drawSliceMap(canvas, model, slice) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const [a,b,c,d] = model.axes;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const square = [0,0,0,0];
  square[d] = slice;
  for (let level = 0; level < 4; level++) {
    square[c] = level;
    const left = (level % 2) * 35, top = Math.floor(level / 2) * 35;
    for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
      square[a] = model.flipped ? 3-col : col;
      square[b] = model.flipped ? row : 3-row;
      const index = indexOf(...square), piece = model.board[index];
      const x = left + col*8, y = top + row*8;
      ctx.fillStyle = (row+col+level+slice)%2 ? '#2d4849' : '#3f5b59';
      ctx.fillRect(x,y,8,8);
      if (piece) {
        ctx.fillStyle = piece > 0 ? '#f4e9cc' : '#102227';
        ctx.beginPath();
        ctx.arc(x+4,y+4,2.8,0,Math.PI*2);
        ctx.fill();
        if (piece < 0) { ctx.lineWidth=1.35;ctx.strokeStyle='#8eaeae';ctx.stroke(); }
      }
      if (index === model.selected || index === model.checkSquare || (model.hints && model.destinations.has(index))) {
        ctx.strokeStyle = index === model.checkSquare ? '#ff9181' : index === model.selected ? '#a9ffdf' : '#ffd77b';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(x+1.1,y+1.1,5.8,5.8);
      }
    }
  }
}

function renderSpatial(allMoves, checkSquare) {
  const state = currentState(), [c, d] = otherAxes();
  const targets = allMoves.filter(move => move.from === selected);
  const destinations = new Set(targets.map(move => move.to));
  const slice = planeAnchor[d];
  const layer = view === 'closeup' && isolatedLayer ? planeAnchor[c] : null;
  const axes = [...projection, c, d];
  if (view === 'closeup') {
    const cursor = coords(focusedSquare);
    cursor[d] = slice;
    if (layer !== null) cursor[c] = layer;
    focusedSquare = indexOf(...cursor);
  }
  const model = {board:state.board, axes, slice, layer, tabletop:view === 'tabletop', selected,
    destinations, checkSquare, lastMove:state.lastMove, flipped, hints, coordinates, focusedSquare, keyboardFocus};
  if (view === 'closeup') updateSliceMaps(model);
  if (!spatialModel || spatialModel.tabletop !== model.tabletop || spatialModel.board !== state.board ||
      (view === 'closeup' && (spatialModel.slice !== slice || spatialModel.layer !== layer)) ||
      spatialModel.axes.join() !== axes.join() || spatialModel.flipped !== flipped) hoveredSquare = null;
  spatialModel = model;
  spatialScene.update(model);
  updateSpatialReadout();
}

function updateSliceMaps(model) {
  const {board, destinations, axes, slice, layer} = model;
  const [, , c, d] = axes;
  const pieceCounts = [0, 0, 0, 0], moveCounts = [0, 0, 0, 0];
  board.forEach((piece, i) => { if (piece) pieceCounts[coords(i)[d]]++; });
  destinations.forEach(i => moveCounts[coords(i)[d]]++);

  $('spatial-slice-label').textContent = `${AXES[d]} slices`;
  $('spatial-layer-label').textContent = `${AXES[c]} levels`;
  const levelSelect = $('spatial-layers');
  for (let i = 0; i < 4; i++) levelSelect.options[i + 1].textContent = `${AXES[c]}${axisValue(c, i)} only`;
  levelSelect.value = layer === null ? 'all' : String(layer);
  for (const button of $('spatial-slices').children) {
    const i = Number(button.dataset.slice);
    const hasMoves = hints && moveCounts[i] > 0;
    const count = hints && selected !== null ? moveCounts[i] : pieceCounts[i];
    const unit = hints && selected !== null ? 'move' : 'piece';
    const name = `${AXES[d]}${axisValue(d, i)}`;
    const detail = `${count} ${unit}${count === 1 ? '' : 's'}`;
    button.firstElementChild.textContent = name;
    button.querySelector('small').textContent = detail;
    button.classList.toggle('has-destinations', hasMoves);
    button.setAttribute('aria-pressed', String(i === slice));
    button.setAttribute('aria-label', `${name}, ${detail} across all four levels`);
    drawSliceMap(button.querySelector('canvas'), model, i);
  }
}

function renderBoard(allMoves, outcome) {
  const state=currentState(), [a,b]=projection, [c,d]=otherAxes();
  const checkSquare=outcome.check?state.board.indexOf(state.turn*6):-1;
  const rowOrder=flipped?[0,1,2,3]:[3,2,1,0], cols=flipped?[3,2,1,0]:[0,1,2,3];
  $('board-region').classList.toggle('coordinates-hidden',!coordinates);
  $('overview-button').setAttribute('aria-pressed',String(view==='overview'));
  $('focus-button').setAttribute('aria-pressed',String(view==='focus'));
  $('spatial-button').setAttribute('aria-pressed',String(view==='closeup'));
  $('tabletop-button').setAttribute('aria-pressed',String(view==='tabletop'));
  $('board-region').classList.toggle('is-tabletop', view==='tabletop');
  $('spatial-container').hidden = !usesScene();
  $('spatial-navigation').hidden = view !== 'closeup';
  $('tabletop-expand').hidden = view !== 'tabletop';
  $('spatial-canvas').setAttribute('aria-describedby',
    (view === 'tabletop' ? 'tabletop-instructions' : 'spatial-instructions') + ' spatial-readout');
  $('boards').hidden=view!=='overview'; $('focus-container').hidden=view!=='focus';
  $('orientation-text').textContent=`Inside: ${AXES[a]} ${flipped?'←':'→'} · ${AXES[b]} ${flipped?'↓':'↑'}     Between boards: ${AXES[c]} ${flipped?'←':'→'} · ${AXES[d]} ${flipped?'↓':'↑'}`;
  if (usesScene()) {
    $('orientation-text').textContent = view === 'tabletop'
      ? `Squares ${AXES[a]} · ${AXES[b]}　/　Levels ${AXES[c]}　/　Trays ${AXES[d]}`
      : `Board ${AXES[a]} · ${AXES[b]}　/　Levels ${AXES[c]}　/　Slices ${AXES[d]}`;
    renderSpatial(allMoves, checkSquare);
  } else if (view==='overview') {
    $('boards').innerHTML=rowOrder.map(y=>cols.map(x=>planeHTML(x,y,allMoves,checkSquare)).join('')).join('');
  } else {
    const anchor=planeAnchor.slice();
    if (coords(focusedSquare)[c]!==anchor[c] || coords(focusedSquare)[d]!==anchor[d]) {
      const q=coords(focusedSquare);q[c]=anchor[c];q[d]=anchor[d];focusedSquare=indexOf(...q);
    }
    $('focus-board').innerHTML=planeHTML(anchor[c],anchor[d],allMoves,checkSquare);
    $('navigator-axis').textContent=`${AXES[c]} ${flipped?'←':'→'} across · ${AXES[d]} ${flipped?'↓':'↑'} rows`;
    const targets=selected===null?[]:allMoves.filter(m=>m.from===selected).map(m=>m.to);
    $('plane-map').innerHTML=rowOrder.map(y=>cols.map(x=>{
      const destinations=new Set(targets.filter(s=>{const q=coords(s);return q[c]===x&&q[d]===y;})).size;
      let occupied=0;state.board.forEach((p,i)=>{if(p){const q=coords(i);if(q[c]===x&&q[d]===y)occupied++;}});
      const active=anchor[c]===x&&anchor[d]===y;
      return `<button data-plane="${x},${y}" class="${hints&&destinations?'has-destinations':''}" aria-pressed="${active}" aria-label="${AXES[c]} ${axisValue(c,x)}, ${AXES[d]} ${axisValue(d,y)}, ${occupied} pieces${hints&&destinations?`, ${destinations} legal destinations`:''}"><span>${axisValue(c,x)} · ${axisValue(d,y)}</span>${hints&&destinations?`<strong>${destinations}</strong>`:`<span class="plane-occupancy">${occupied?`${occupied} pc`:'—'}</span>`}</button>`;
    }).join('')).join('');
  }
  $('review-banner').hidden=reviewIndex===null;
  if(reviewIndex!==null)$('review-label').textContent=`Reviewing ${reviewIndex===0?'the opening':`move ${Math.ceil(reviewIndex/2)}${reviewIndex%2?' · White':' · Black'}`}`;
  $('lesson-banner').hidden=!lesson;
  if(lesson){$('lesson-title').textContent=lesson.title;$('lesson-goal').textContent=lessonSolved?lesson.explanation:lesson.goal;}
}
function renderSelection(allMoves) {
  const state=currentState(), piece=selected===null?0:state.board[selected];
  if(!piece){
    $('selection-title').textContent=lesson?'The objective':'Your next move';
    $('selection-count').textContent='4 AXES';
    $('selection-content').innerHTML=lesson?`<p class="muted">${safeText(lessonSolved?lesson.explanation:lesson.goal)}</p>${lessonSolved?'<div class="lesson-success">Position solved.<button class="secondary-button" id="next-lesson-button">Choose another position →</button></div>':''}`:'<p class="muted">Choose a piece to see its paths through all four dimensions.</p>';
    return;
  }
  const count=new Set(allMoves.filter(m=>m.from===selected).map(m=>m.to)).size;
  $('selection-title').textContent='Selected piece';$('selection-count').textContent=`${count} DESTINATION${count===1?'':'S'}`;
  $('selection-content').innerHTML=`<div class="selected-piece">${pieceSVG(piece)}<div><h3>${colorName(Math.sign(piece))} ${PIECE_NAMES[Math.abs(piece)].toLowerCase()}</h3><p>${squareName(selected)}</p></div></div><p class="movement-description">${MOVEMENT[Math.abs(piece)]}</p>${count===0?'<p class="setting-note">This piece has no legal move in the current position.</p>':''}`;
  if (usesScene() && hints && count > 0) {
    const destinations = [...new Set(allMoves.filter(m => m.from === selected).map(m => m.to))].sort((a,b) => a-b);
    const options = destinations.map(to => `<option value="${to}">${squareName(to)} · ${axisDelta(selected,to)}${state.board[to] ? ' · Capture' : ''}</option>`);
    $('selection-content').insertAdjacentHTML('beforeend', `<label class="destination-picker">Locate a legal destination<select id="spatial-destination"><option value="">Choose a square…</option>${options.join('')}</select></label>`);
  }

}
function moveText(move) { return `${PIECE_LETTERS[Math.abs(move.piece)]} ${briefSquare(move.from)}${move.captured?'×':'→'}${briefSquare(move.to)}${move.promotion?'='+PIECE_LETTERS[move.promotion]:''}`; }
function renderHistory() {
  $('move-count').textContent=`TURN ${liveState().fullmove}`;
  if(states.length===1){$('move-list').innerHTML='<p class="empty-state">No moves recorded yet.</p>';return;}
  let html='';
  for(let i=1;i<states.length;i+=2){
    const cells=[i,i+1].map(ply=>{
      const s=states[ply]; if(!s)return '<span></span>';
      const m=s.lastMove, text=moveText(m);
      return `<button data-review="${ply}" class="${reviewIndex===ply?'active':''}" title="${colorName(Math.sign(m.piece))} ${PIECE_NAMES[Math.abs(m.piece)]}: ${squareName(m.from)} to ${squareName(m.to)}">${PIECE_LETTERS[Math.abs(m.piece)]} ${briefSquare(m.from)}<small>${m.captured?'×':'→'} ${briefSquare(m.to)}${m.promotion?' = '+PIECE_LETTERS[m.promotion]:''}</small></button>`;
    }).join('');
    html+=`<div class="move-row"><span class="move-number">${(i+1)/2}.</span>${cells}</div>`;
  }
  $('move-list').innerHTML=html;
  if(renderedMoveLength!==states.length && reviewIndex===null){$('move-list').scrollTop=$('move-list').scrollHeight;renderedMoveLength=states.length;}
}
function renderStatus(outcome) {
  const state=currentState();
  let title=`${colorName(state.turn)} to move`,detail='Take your time. Every dimension matters.';
  if(lesson){title=lessonSolved?'Position solved':'White to move';detail=lessonSolved?'Explore another position or return to your game.':'Find the move described above the board.';}
  else if(reviewIndex!==null){title='Reviewing position';detail='Inspect the position, then return to your game.';}
  else if(outcome.over){
    title=outcome.winner?`${colorName(outcome.winner)} wins`:'Game drawn';
    detail=({checkmate:'Checkmate. Every escape is covered.',stalemate:'Stalemate. No legal moves, and the king is safe.',repetition:'The same position occurred three times.','fifty-move':'100 half-moves without a capture or pawn move.','bare-kings':'Only the two kings remain.',resignation:`${colorName(resigned)} resigned.`})[outcome.kind]||'This game has ended.';
  } else if(thinking){detail='Computer is considering its reply…';}
  else if(aiFailed){detail='Computer paused. Retry its move or play locally.';}
  else if(outcome.check){title=`${colorName(state.turn)} is in check`;detail='Move your king, capture the attacker, or block the line.';}
  else if(settings.mode==='ai'){detail=state.turn===settings.human?'Your move. Take your time.':'Computer to move.';}
  else detail=`Pass the board to ${colorName(state.turn)}.`;
  $('status-heading').textContent=title;$('status-detail').textContent=detail;
  $('board-turn').textContent = title;
  $('turn-token').classList.toggle('white',state.turn===1);
  $('mode-label').textContent=lesson?'PRACTICE POSITION':settings.mode==='ai'?'PLAY THE COMPUTER':'PLAY A FRIEND';
  $('white-player').textContent=settings.mode==='local'?'Player one':settings.human===1?'You':'Computer';
  $('black-player').textContent=settings.mode==='local'?'Player two':settings.human===-1?'You':'Computer';
  const captured={1:[],'-1':[]};
  states.slice(1).forEach(s=>{const m=s.lastMove;if(m.captured)captured[Math.sign(m.piece)].push(m.captured);});
  $('white-captures').innerHTML=captured[1].map(pieceSVG).join('');$('black-captures').innerHTML=captured[-1].map(pieceSVG).join('');
  $('undo-button').disabled=!!lesson||states.length===1;
  $('resign-button').disabled=!!lesson||thinking||outcome.over||reviewIndex!==null;
  $('difficulty').disabled=settings.mode!=='ai'||!!lesson;
  $('export-button').disabled=!!lesson;
  const existingRetry=$('ai-retry');if(existingRetry)existingRetry.remove();
  if(aiFailed&&!lesson&&reviewIndex===null&&!outcome.over){const retry=document.createElement('button');retry.id='ai-retry';retry.className='secondary-button';retry.textContent='Retry computer move';retry.addEventListener('click',()=>{aiFailed=false;startAI();});$('status-detail').after(retry);}
  if(lessonSolved)$('board-instruction').textContent='Solved. Return to your game whenever you are ready.';
  else if(reviewIndex!==null)$('board-instruction').textContent='Review mode. Return to the game to make a move.';
  else if(heldPiece && view === 'tabletop')$('board-instruction').textContent='Carry the piece to any visible square. Release to play.';
  else if(heldPiece)$('board-instruction').textContent='Pause over a slice arrow or a level tab to carry the piece across the board.';
  else if(selected!==null)$('board-instruction').textContent=hints?'Choose a marked square, including on another plane.':'Choose a destination. Legal-move markers are switched off.';
  else $('board-instruction').textContent=usesScene()?'Drag a piece to move. Drag empty space to orbit.':'Select a piece, then its destination.';
  announce(`${title}. ${detail}`);
}
function render() {
  if (heldPiece && (view !== heldPiece.view || currentState() !== heldPiece.position ||
      reviewIndex !== null || resigned !== null || selected !== heldPiece.from ||
      projection.join('') !== heldPiece.projection || flipped !== heldPiece.flipped)) {
    isolatedLayer = heldPiece.isolated;
    heldPiece = null;
    spatialScene.cancelGrab();
  }
  const keyboardSquare = document.activeElement?.dataset?.square;
  const state=currentState(), outcome=currentStatus();
  const moves=outcome.over?[]:legalMoves(state);
  if(selected!==null&&!state.board[selected])selected=null;
  renderBoard(moves,outcome);renderSelection(moves);renderStatus(outcome);renderHistory();
  if(keyboardSquare!==undefined){const container=view==='focus'?$('focus-board'):$('boards');container.querySelector(`[data-square="${keyboardSquare}"]`)?.focus({preventScroll:true});}
}

function stopAI() {
  requestId++;if(worker){worker.terminate();worker=null;}clearTimeout(workerTimer);workerTimer=null;thinking=false;
}
function computerError(message) { stopAI();aiFailed=true;render();showToast(message||'The computer could not finish. You can retry, undo, or start a local game.'); }
function startAI() {
  if(lesson||reviewIndex!==null||thinking||resigned!==null||settings.mode!=='ai'||liveState().turn===settings.human||status(liveState()).over)return;
  aiFailed=false;thinking=true;
  const id=++requestId;
  try{
    worker=new Worker(new URL('./ai-worker.js',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      if(data.id!==requestId||data.id!==id)return;
      if(data.type==='error'){computerError(data.message);return;}
      const allowed=legalMoves(liveState()).find(m=>sameMove(m,data.move));
      if(!allowed){computerError('The computer returned an invalid move. Your position is safe; try again.');return;}
      stopAI();commitMove(allowed,false);
    };
    worker.onerror=()=>{if(id===requestId)computerError('The computer could not load. Retry, or use New game to play a friend on this device.');};
    worker.postMessage({id,state:liveState(),level:settings.level});
    workerTimer=setTimeout(()=>computerError('The computer took too long. Your game is saved; try its move again.'),20000);
  }catch{computerError('This browser could not start the computer opponent. Local two-player games are still available.');return;}
  render();
}
function commitMove(move, human=true) {
  if(lesson){
    if(!sameMove(move,lesson.solution)){showToast('That move is legal. For this exercise, look for the move described above the board.');return;}
    lessonPosition=applyMove(lessonPosition,move);lessonSolved=true;selected=null;planeAnchor=coords(move.to);focusedSquare=move.to;render();announce(`Solved. ${lesson.explanation}`);return;
  }
  if(reviewIndex!==null||resigned!==null||status(liveState()).over)return;
  if(human&&(thinking||(settings.mode==='ai'&&liveState().turn!==settings.human)))return;
  try{
    const next=applyMove(liveState(),move);states.push(next);selected=null;aiFailed=false;focusedSquare=move.to;planeAnchor=coords(move.to);save();render();
    if(human)startAI();
  }catch(error){showToast(error.message||'That move is not legal.');}
}
function selectSquare(square) {
  const state=currentState(), outcome=currentStatus();
  focusedSquare=square;
  if(outcome.over||lessonSolved){selected=state.board[square]?square:null;render();return;}
  if(!lesson&&(thinking||(settings.mode==='ai'&&state.turn!==settings.human&&reviewIndex===null))){showToast('The computer is moving. You can change the board view while it thinks.');return;}
  if(selected!==null&&reviewIndex===null){
    const candidates=legalMoves(state,selected).filter(m=>m.to===square);
    if(candidates.length){
      if(candidates[0].promotion){
        pendingPromotion=candidates;$('promotion-options').innerHTML=candidates.map(m=>`<button data-promotion="${m.promotion}" aria-label="Promote to ${PIECE_NAMES[m.promotion]}">${pieceSVG(state.turn*m.promotion)}<span>${PIECE_NAMES[m.promotion]}</span></button>`).join('');$('promotion-dialog').showModal();
      }else commitMove(candidates[0]);
      return;
    }
  }
  if(square===selected)selected=null;
  else if(Math.sign(state.board[square])===state.turn)selected=square;
  else if(state.board[square]&&reviewIndex!==null)selected=square;
  else{if(selected!==null)showToast('That destination is not legal. Pieces block sliding moves, and your king must stay safe.');selected=null;}
  render();
}
function selectPlane(value) {
  const values=value.split(',').map(Number),[a,b]=otherAxes();
  planeAnchor[a]=values[0];planeAnchor[b]=values[1];view='focus';saveView();render();
}
function showPractice() {
  $('lesson-choices').innerHTML=LESSONS.map((l,i)=>`<button data-lesson="${l.id}"><span class="lesson-number">${i+1}</span><div><h3>${safeText(l.title)}</h3><p>${safeText(l.description)}</p></div><span class="arrow" aria-hidden="true">↗</span></button>`).join('');
  $('practice-dialog').showModal();
}
function startLesson(id) {
  const candidate=LESSONS.find(l=>l.id===id);if(!candidate)return;
  stopAI();aiFailed=false;lesson=candidate;lessonPosition=lessonState(lesson);lessonSolved=false;selected=null;reviewIndex=null;planeAnchor=coords(lesson.solution.from);focusedSquare=lesson.solution.from;
  $('practice-dialog').close();
  if (view === 'tabletop') spatialScene.reset();
  render();
  $('board-region').scrollIntoView({block:'start', behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
}
function exitLesson() {lesson=null;lessonPosition=null;lessonSolved=false;selected=null;planeAnchor=coords(liveState().lastMove?.to??indexOf(0,0,1,0));render();startAI();}
function undo() {
  if(lesson||states.length<2)return;
  stopAI();resigned=null;reviewIndex=null;selected=null;aiFailed=false;
  let remove=1;
  if(settings.mode==='ai'){
    let target=states.length-2;
    while(target>0&&states[target].turn!==settings.human)target--;
    remove=states.length-1-target;
  }
  states.splice(states.length-remove);planeAnchor=coords(liveState().lastMove?.to??indexOf(0,0,1,0));save();render();startAI();
}
function setNewForm(){
  const form=$('new-form');form.elements.mode.value=settings.mode;form.elements.side.value=String(settings.human);form.elements.level.value=settings.level;
  updateNewForm();$('replace-warning').hidden=states.length===1; $('new-dialog').showModal();
}
function updateNewForm(){const local=$('new-form').elements.mode.value==='local';$('side-field').hidden=local;$('new-level-label').hidden=local;}
function beginNewGame(event){
  event.preventDefault();const form=$('new-form');stopAI();
  settings={mode:form.elements.mode.value,level:form.elements.level.value,human:Number(form.elements.side.value)};
  states=[createInitialState()];notes='';resigned=null;selected=null;reviewIndex=null;lesson=null;lessonPosition=null;lessonSolved=false;aiFailed=false;
  planeAnchor=settings.human===-1&&settings.mode==='ai'?[0,3,1,3]:[0,0,1,0];focusedSquare=indexOf(...planeAnchor);
  if (view === 'tabletop') spatialScene.reset();
  $('notes').value='';$('difficulty').value=settings.level;$('new-dialog').close();save();render();startAI();
}
function exportGame(){
  const data=serializeGame({states,settings,notes,resigned});
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=`4D-Chess-${new Date().toISOString().slice(0,10)}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  showToast('Game exported with its moves, settings, and notes.');
}
async function importGame(event){
  const file=event.target.files?.[0];if(!file)return;
  try{
    if(file.size>1000000)throw new Error('Please choose a 4D-Chess save smaller than 1 MB.');
    const restored=restoreGame(JSON.parse(await file.text()));
    if(states.length>1&&!window.confirm('Replace the current game with this saved game? Export the current game first if you want to keep it.'))return;
    stopAI();({states,settings,notes,resigned}=restored);selected=null;reviewIndex=null;lesson=null;lessonPosition=null;lessonSolved=false;aiFailed=false;
    if (view === 'tabletop') spatialScene.reset();
    planeAnchor=coords(liveState().lastMove?.to??indexOf(0,0,1,0));$('notes').value=notes;$('difficulty').value=settings.level;save();render();startAI();showToast('Saved game restored. Every move was checked.');
  }catch(error){showToast(error.message||'This file is not a valid 4D-Chess save.');}
  finally{event.target.value='';}
}
function keyboardBoard(event){
  const spatial = event.target === $('spatial-canvas');
  const button=event.target.closest('[data-square]');if(!spatial && !button)return;
  if (heldPiece) {
    if (event.key === 'Escape') spatialScene.cancelGrab();
    return;
  }
  const square=spatial ? focusedSquare : Number(button.dataset.square),q=coords(square),[a,b]=projection,[c,d]=otherAxes();
  if (spatial) {
    hoveredSquare = null;
    keyboardFocus = true;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!event.repeat) selectSquare(square);
      return;
    }
  }
  const direction=flipped?-1:1;let changed=true;
  if(event.key==='ArrowRight')q[a]+=direction;
  else if(event.key==='ArrowLeft')q[a]-=direction;
  else if(event.key==='ArrowUp')q[b]+=direction;
  else if(event.key==='ArrowDown')q[b]-=direction;
  else if(event.key==='PageUp')q[event.shiftKey?d:c]+=spatial ? 1 : direction;
  else if(event.key==='PageDown')q[event.shiftKey?d:c]-=spatial ? 1 : direction;
  else if(event.key==='Escape'){
    if (selected === null && $('board-region').classList.contains('is-expanded')) { leaveExpanded(); return; }
    event.preventDefault();selected=null;render();return;
  }
  else changed=false;
  if(!changed)return;event.preventDefault();
  const next=indexOf(...q);if(next<0)return;
  focusedSquare=next;planeAnchor=q.slice();render();
  if (spatial) {announce($('spatial-readout').textContent);return;}
  const container=view==='focus'?$('focus-board'):$('boards');container.querySelector(`[data-square="${next}"]`)?.focus({preventScroll:true});
}
function grabChessman(from) {
  const position = currentState();
  if (heldPiece || reviewIndex !== null || lessonSolved || thinking || currentStatus().over ||
      Math.sign(position.board[from]) !== position.turn ||
      (!lesson && settings.mode === 'ai' && settings.human !== position.turn)) return false;
  heldPiece = {from, position, view, anchor:planeAnchor.slice(), isolated:isolatedLayer,
    projection:projection.join(''), flipped};
  selected = focusedSquare = from;
  planeAnchor = coords(from);
  keyboardFocus = false;
  render();
  return true;
}

function finishGrab(to) {
  const grab = heldPiece;
  if (!grab) return;
  heldPiece = null;
  isolatedLayer = grab.isolated;
  hoveredSquare = null;
  if (view !== grab.view || currentState() !== grab.position) return;
  // Revalidate on release. Only the normal move path can commit a turn or ask for promotion.
  if (to != null && legalMoves(grab.position, grab.from).some(move => move.to === to)) {
    planeAnchor = coords(to);
    selected = grab.from;
    selectSquare(to);
    // A promotion or practice challenge can pause the move before the position changes.
    if (currentState() === grab.position) render();
    return;
  }
  selected = null;
  focusedSquare = grab.from;
  planeAnchor = grab.anchor;
  render();
  if (to != null && to !== grab.from) showToast(`Illegal destination. Piece returned to ${squareName(grab.from)}.`);
}

function bindSliceStrip(strip) {
  let pointer = null, suppressClick = false;
  function showSlice(button) {
    if (!button) return;
    const axis = otherAxes()[1], slice = Number(button.dataset.slice);
    if (planeAnchor[axis] === slice) return;
    planeAnchor[axis] = slice;
    render();
  }
  strip.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = {id:event.pointerId, x:event.clientX, y:event.clientY, sliding:false};
    suppressClick = false;
  });
  strip.addEventListener('pointermove', event => {
    if (!pointer || event.pointerId !== pointer.id || !event.buttons) return;
    if (!pointer.sliding) {
      const dx = Math.abs(event.clientX-pointer.x), dy = Math.abs(event.clientY-pointer.y);
      if (dx < 7 || dx <= dy) return;
      pointer.sliding = true;
      strip.setPointerCapture(event.pointerId);
    }
    const rect = strip.getBoundingClientRect();
    const x = Math.min(rect.right-1, Math.max(rect.left+1, event.clientX));
    showSlice(document.elementFromPoint(x, rect.top+rect.height/2)?.closest('#spatial-slices [data-slice]'));
  });
  const finish = event => {
    if (pointer?.id !== event.pointerId) return;
    suppressClick = pointer.sliding;
    pointer = null;
  };
  strip.addEventListener('pointerup', finish);
  strip.addEventListener('pointercancel', finish);
  strip.addEventListener('lostpointercapture', event => {
    if (event.target === strip) finish(event);
  });
  strip.addEventListener('click', event => {
    if (!suppressClick || event.detail === 0) showSlice(event.target.closest('[data-slice]'));
    suppressClick = false;
  });
}

function setExpanded(expanded) {
  $('board-region').classList.toggle('is-expanded', expanded);
  $('tabletop-expand').setAttribute('aria-pressed', String(expanded));
  $('tabletop-expand').setAttribute('aria-label', expanded ? 'Exit expanded table' : 'Expand table');
  $('tabletop-expand-label').textContent = expanded ? 'Exit' : 'Expand';
}

function leaveExpanded() {
  if (document.fullscreenElement === $('board-region')) document.exitFullscreen().catch(() => {});
  setExpanded(false);
}

function changeView(next) {
  if (view === next) return;
  if (heldPiece) spatialScene.cancelGrab();
  if (view === 'tabletop') {
    leaveExpanded();
    tableLoupe?.hide();
  }
  view = next;
  if (selected !== null) planeAnchor = coords(selected);
  saveView();
  render();
}

function initSpatial() {
  const canvas = $('spatial-canvas');
  try {
    tableLoupe = createTableLoupe(canvas, $('tabletop-loupe'));
    spatialScene = createSpatialScene(canvas, {
      onTableAim(point) {
        if (point && view === 'tabletop') tableLoupe.show(point);
        else tableLoupe.hide();
      },
      onPick(square) {
        keyboardFocus = false;
        planeAnchor = coords(square);
        selectSquare(square);
      },
      onGrab:grabChessman,
      onDrop(from, to) {
        if (heldPiece?.from === from) finishGrab(to);
      },
      onCancelGrab() { finishGrab(null); },
      onDragSlice(direction) {
        if (!heldPiece || view !== 'closeup') return;
        const axis = otherAxes()[1], next = planeAnchor[axis] + direction;
        if (next < 0 || next > 3) return;
        planeAnchor[axis] = next;
        render();
      },
      onDragLevel(level) {
        if (!heldPiece || view !== 'closeup' || !Number.isInteger(level) || level < 0 || level > 3) return;
        isolatedLayer = true;
        planeAnchor[otherAxes()[0]] = level;
        render();
      },
      onHover(square) {
        hoveredSquare = square;
        updateSpatialReadout();
      }
    });
  } catch (error) {
    console.warn('3D board initialization failed', error);
    if (usesScene()) view = 'overview';
    for (const id of ['tabletop-button','spatial-button']) {
      $(id).disabled = true;
      $(id).title = 'The 3D canvas is unavailable on this device';
    }
    return;
  }
  const sliceButtons = $('spatial-slices');
  for (let i = 0; i < 4; i++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.slice = i;
    const map = document.createElement('canvas');
    map.width = map.height = 67;
    map.className = 'slice-atlas';
    map.setAttribute('aria-hidden', 'true');
    button.append(document.createElement('strong'), document.createElement('small'), map);
    sliceButtons.append(button);
  }
  bindSliceStrip(sliceButtons);
  $('spatial-layers').addEventListener('change', event => {
    isolatedLayer = event.target.value !== 'all';
    if (isolatedLayer) planeAnchor[otherAxes()[0]] = Number(event.target.value);
    render();
  });
  $('tabletop-button').addEventListener('click', () => changeView('tabletop'));
  $('spatial-button').addEventListener('click', () => changeView('closeup'));
  const region = $('board-region');
  $('tabletop-expand').addEventListener('click', async () => {
    if (region.classList.contains('is-expanded')) { leaveExpanded(); return; }
    // A fixed, viewport-sized board also works when embedded or on browsers
    // without element fullscreen. A second press always restores the page.
    setExpanded(true);
    try {
      if (document.fullscreenEnabled && region.requestFullscreen) await region.requestFullscreen();
    } catch { /* The expanded board already fills the viewport. */ }
  });
  document.addEventListener('fullscreenchange', () => setExpanded(document.fullscreenElement === region));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]') &&
        region.classList.contains('is-expanded') && !document.fullscreenElement) leaveExpanded();
  });
  for (const button of document.querySelectorAll('[data-pan]')) {
    const direction = {left:[-1,0], right:[1,0], up:[0,-1], down:[0,1]}[button.dataset.pan];
    if (direction) button.addEventListener('click', () => {
      const step = Math.min(canvas.clientWidth,canvas.clientHeight) * .18;
      spatialScene.pan(direction[0] * step, direction[1] * step);
    });
  }
  $('spatial-left').addEventListener('click', () => spatialScene.rotate(-Math.PI / 8));
  $('spatial-right').addEventListener('click', () => spatialScene.rotate(Math.PI / 8));
  $('spatial-zoom-in').addEventListener('click', () => spatialScene.zoom(1.18));
  $('spatial-zoom-out').addEventListener('click', () => spatialScene.zoom(1 / 1.18));
  $('spatial-reset').addEventListener('click', () => spatialScene.reset());
  canvas.addEventListener('keydown', keyboardBoard);
  document.addEventListener('pointerdown', event => {
    if (heldPiece && event.target !== canvas) spatialScene.cancelGrab();
  }, true);
  const updateCursor = visible => {
    keyboardFocus = visible;
    if (spatialModel && usesScene()) {
      spatialModel = {...spatialModel, keyboardFocus};
      spatialScene.update(spatialModel);
      updateSpatialReadout();
    }
  };
  canvas.addEventListener('focus', () => updateCursor(canvas.matches(':focus-visible')));
  canvas.addEventListener('blur', () => updateCursor(false));
  $('selection-content').addEventListener('change', event => {
    if (event.target.id !== 'spatial-destination' || event.target.value === '') return;
    focusedSquare = Number(event.target.value);
    planeAnchor = coords(focusedSquare);
    if (view === 'closeup') isolatedLayer = true;
    hoveredSquare = null;
    canvas.focus({preventScroll:true});
    keyboardFocus = true;
    render();
    if (view === 'tabletop') spatialScene.focusSquare(focusedSquare);
    canvas.scrollIntoView({block:'nearest'});
    announce(`${$('spatial-readout').textContent}. Press Enter or tap the square to play.`);
  });
}
function init(){
  load();
  initSpatial();
  $('piece-guide').innerHTML=[4,3,2,5,6,1].map(type=>`<article>${pieceSVG(type)}<div><h4>${PIECE_NAMES[type]}</h4><p>${MOVEMENT[type]}</p></div></article>`).join('');
  document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}}));
  for(const id of ['boards','focus-board']){$(id).addEventListener('click',event=>{const square=event.target.closest('[data-square]');if(square){selectSquare(Number(square.dataset.square));return;}const plane=event.target.closest('[data-plane]');if(plane)selectPlane(plane.dataset.plane);});$(id).addEventListener('keydown',keyboardBoard);}
  $('plane-map').addEventListener('click',event=>{const plane=event.target.closest('[data-plane]');if(plane)selectPlane(plane.dataset.plane);});
  $('overview-button').addEventListener('click',()=>changeView('overview'));
  $('focus-button').addEventListener('click',()=>changeView('focus'));
  $('projection').addEventListener('change',event=>{projection=event.target.value.split('').map(Number);if(selected!==null)planeAnchor=coords(selected);saveView();render();});
  $('flip-button').addEventListener('click',()=>{flipped=!flipped;saveView();render();});
  $('guide-button').addEventListener('click',()=>$('guide-dialog').showModal());
  $('axes-help-button').addEventListener('click',()=>$('guide-dialog').showModal());
  $('new-button').addEventListener('click',setNewForm);
  $('new-form').addEventListener('submit',beginNewGame);$('new-form').addEventListener('change',updateNewForm);
  $('undo-button').addEventListener('click',undo);
  $('resign-button').addEventListener('click',()=>$('confirm-dialog').showModal());
  $('confirm-resign').addEventListener('click',()=>{stopAI();resigned=settings.mode==='ai'?settings.human:liveState().turn;selected=null;$('confirm-dialog').close();save();render();});
  $('promotion-options').addEventListener('click',event=>{const b=event.target.closest('[data-promotion]');if(!b||!pendingPromotion)return;const move=pendingPromotion.find(m=>m.promotion===Number(b.dataset.promotion));pendingPromotion=null;$('promotion-dialog').close();if(move)commitMove(move);});
  $('promotion-dialog').addEventListener('close',()=>{pendingPromotion=null;});
  $('move-list').addEventListener('click',event=>{const b=event.target.closest('[data-review]');if(!b||lesson)return;stopAI();reviewIndex=Number(b.dataset.review);selected=null;planeAnchor=coords(states[reviewIndex].lastMove.to);focusedSquare=states[reviewIndex].lastMove.to;render();});
  $('live-button').addEventListener('click',()=>{reviewIndex=null;selected=null;planeAnchor=coords(liveState().lastMove?.to??focusedSquare);render();startAI();});
  $('hints-toggle').addEventListener('change',event=>{hints=event.target.checked;saveView();render();});
  $('coordinates-toggle').addEventListener('change',event=>{coordinates=event.target.checked;saveView();render();});
  $('difficulty').addEventListener('change',event=>{settings.level=event.target.value;if(thinking)stopAI();save();render();startAI();});
  $('notes').addEventListener('input',event=>{notes=event.target.value;save();});
  $('export-button').addEventListener('click',exportGame);
  $('import-button').addEventListener('click',()=>$('import-file').click());
  $('import-file').addEventListener('change',importGame);
  $('practice-button').addEventListener('click',showPractice);
  $('guide-practice').addEventListener('click',()=>{$('guide-dialog').close();showPractice();});
  $('lesson-choices').addEventListener('click',event=>{const b=event.target.closest('[data-lesson]');if(b)startLesson(b.dataset.lesson);});
  $('exit-lesson').addEventListener('click',exitLesson);
  $('selection-content').addEventListener('click',event=>{if(event.target.closest('#next-lesson-button'))showPractice();});
  render();save();startAI();
}
init();
