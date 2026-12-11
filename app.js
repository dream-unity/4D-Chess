import { createInitialState, legalMoves, applyMove, inCheck, status, coords, indexOf, sameMove } from './engine.js';
import { PIECE_NAMES, PIECE_LETTERS, MOVEMENT, pieceSVG } from './pieces.js';
import { LESSONS, lessonState } from './lessons.js';
import { serializeGame, restoreGame } from './session.js';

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
let view = matchMedia('(max-width:700px)').matches ? 'focus' : 'overview';
let projection = [0,1], flipped = false, hints = true, coordinates = true;
let focusedSquare = indexOf(0,0,1,0), planeAnchor = coords(focusedSquare);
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
  try { localStorage.setItem(VIEW_KEY, JSON.stringify({view,projection,flipped,hints,coordinates})); } catch {}
}
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) ({states,settings,notes,resigned} = restoreGame(JSON.parse(raw)));
  } catch { showToast('The previous save could not be opened. A fresh game is ready.'); }
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
    if (v && typeof v === 'object') {
      if (['focus','overview'].includes(v.view)) view=v.view;
      if (Array.isArray(v.projection) && ['01','02','03','12','13','23'].includes(v.projection.join(''))) projection=v.projection;
      for (const key of ['flipped','hints','coordinates']) if (typeof v[key] !== 'boolean') delete v[key];
      flipped=v.flipped ?? flipped; hints=v.hints ?? hints; coordinates=v.coordinates ?? coordinates;
    }
  } catch {}
  if (states.length > 1) planeAnchor = coords(liveState().lastMove.to);
  else if (settings.human === -1) planeAnchor = [0,3,1,3];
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
function renderBoard(allMoves, outcome) {
  const state=currentState(), [a,b]=projection, [c,d]=otherAxes();
  const checkSquare=outcome.check?state.board.indexOf(state.turn*6):-1;
  const rowOrder=flipped?[0,1,2,3]:[3,2,1,0], cols=flipped?[3,2,1,0]:[0,1,2,3];
  $('board-region').classList.toggle('coordinates-hidden',!coordinates);
  $('overview-button').setAttribute('aria-pressed',String(view==='overview'));
  $('focus-button').setAttribute('aria-pressed',String(view==='focus'));
  $('boards').hidden=view!=='overview'; $('focus-container').hidden=view!=='focus';
  $('orientation-text').textContent=`Inside: ${AXES[a]} ${flipped?'←':'→'} · ${AXES[b]} ${flipped?'↓':'↑'}     Between boards: ${AXES[c]} ${flipped?'←':'→'} · ${AXES[d]} ${flipped?'↓':'↑'}`;
  if (view==='overview') {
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
}
function moveText(move) { return `${PIECE_LETTERS[Math.abs(move.piece)]} ${briefSquare(move.from)}${move.captured?'×':'→'}${briefSquare(move.to)}${move.promotion?'='+PIECE_LETTERS[move.promotion]:''}`; }
function renderHistory() {
  $('move-count').textContent=`TURN ${liveState().fullmove}`;
  if(states.length===1){$('move-list').innerHTML='<p class="empty-state">Every great game begins with a possibility.</p>';return;}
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
  else if(selected!==null)$('board-instruction').textContent=hints?'Choose a marked square, including on another plane.':'Choose a destination. Legal-move markers are switched off.';
  else $('board-instruction').textContent='Select a piece, then its destination. Change view axes to see another perspective.';
  announce(`${title}. ${detail}`);
}
function render() {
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
  $('practice-dialog').close();render();$('board-region').scrollIntoView({block:'start',behavior:'smooth'});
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
    planeAnchor=coords(liveState().lastMove?.to??indexOf(0,0,1,0));$('notes').value=notes;$('difficulty').value=settings.level;save();render();startAI();showToast('Saved game restored. Every move was checked.');
  }catch(error){showToast(error.message||'This file is not a valid 4D-Chess save.');}
  finally{event.target.value='';}
}
function keyboardBoard(event){
  const button=event.target.closest('[data-square]');if(!button)return;
  const square=Number(button.dataset.square),q=coords(square),[a,b]=projection,[c,d]=otherAxes();
  const direction=flipped?-1:1;let changed=true;
  if(event.key==='ArrowRight')q[a]+=direction;
  else if(event.key==='ArrowLeft')q[a]-=direction;
  else if(event.key==='ArrowUp')q[b]+=direction;
  else if(event.key==='ArrowDown')q[b]-=direction;
  else if(event.key==='PageUp')q[event.shiftKey?d:c]+=direction;
  else if(event.key==='PageDown')q[event.shiftKey?d:c]-=direction;
  else if(event.key==='Escape'){selected=null;render();}
  else changed=false;
  if(!changed)return;event.preventDefault();
  const next=indexOf(...q);if(next<0)return;
  focusedSquare=next;planeAnchor=q.slice();render();
  const container=view==='focus'?$('focus-board'):$('boards');container.querySelector(`[data-square="${next}"]`)?.focus({preventScroll:true});
}
function init(){
  load();
  $('piece-guide').innerHTML=[4,3,2,5,6,1].map(type=>`<article>${pieceSVG(type)}<div><h4>${PIECE_NAMES[type]}</h4><p>${MOVEMENT[type]}</p></div></article>`).join('');
  document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}}));
  for(const id of ['boards','focus-board']){$(id).addEventListener('click',event=>{const square=event.target.closest('[data-square]');if(square){selectSquare(Number(square.dataset.square));return;}const plane=event.target.closest('[data-plane]');if(plane)selectPlane(plane.dataset.plane);});$(id).addEventListener('keydown',keyboardBoard);}
  $('plane-map').addEventListener('click',event=>{const plane=event.target.closest('[data-plane]');if(plane)selectPlane(plane.dataset.plane);});
  $('overview-button').addEventListener('click',()=>{view='overview';saveView();render();});
  $('focus-button').addEventListener('click',()=>{view='focus';if(selected!==null)planeAnchor=coords(selected);saveView();render();});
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
