import {
  createInitialState,
  legalMoves,
  applyMove,
  status,
  coords,
  indexOf,
  sameMove,
} from './engine.js';
import { PIECE_NAMES, PIECE_LETTERS, MOVEMENT, pieceSVG } from './pieces.js';
import { LESSONS, lessonState } from './lessons.js';
import { serializeGame, restoreGame } from './session.js';
import { AXES, axisValue, squareName, briefSquare, axisDeltaText } from './geometry4d.js';
import { createSoundEngine } from './sound.js';
import { createBoard3D } from './scene/board3d.js';

const $ = id => document.getElementById(id);
const STORAGE_KEY = 'poi.4d-chess.game.v1';
const VIEW_KEY = 'poi.4d-chess.view.v4';
const colorName = side => (side === 1 ? 'White' : 'Black');
const safeText = v =>
  String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// --- Core Game State ---
let states = [createInitialState()];
let settings = { mode: 'ai', level: 'club', human: 1 };
let notes = '';
let resigned = null;
let selected = null;
let reviewIndex = null;
let lesson = null;
let lessonPosition = null;
let lessonSolved = false;
let pendingPromotion = null;

// --- Spatial & UI State ---
let gamePhase = 'title'; // 'title' | 'playing' | 'paused' | 'gameover'
let viewMode = 'towers'; // 'towers' | 'tabletop' | 'atlas'
let projection = [0, 1];
let flipped = false;
let hints = true;
let coordinates = true;
let sightlines = true;
let deckSpread = 2.20;
let galleryTheme = 'sunlit'; // 'sunlit' (Architectural Gallery) | 'midnight' (Evening Mahogany Study)
let dockCollapsed = false;
let drawerOpen = false;
let hoveredSquare = null;
let focusedSquare = indexOf(0, 0, 1, 0);
let lastGameOverKey = null;
let cameraPresetIdx = 0;
const CAMERA_PRESETS = ['gallery', 'white', 'top'];

// --- Engine / Worker / Audio ---
let board3d = null;
const sound = createSoundEngine();
let worker = null;
let workerTimer = null;
let requestId = 0;
let thinking = false;
let aiFailed = false;
let toastTimer = null;
let lastAnnouncement = '';
let storageAvailable = true;
let renderedMoveLength = -1;

// --- Zero-Lag WeakMap Memoization for 4D Move & Status Queries ---
const statusCache = new WeakMap();
const moveCache = new WeakMap();

function getCachedStatus(state) {
  let cached = statusCache.get(state);
  if (!cached) {
    cached = status(state);
    statusCache.set(state, cached);
  }
  return cached;
}

function getCachedMovesData(state) {
  let cached = moveCache.get(state);
  if (!cached) {
    const all = legalMoves(state);
    const byFrom = new Map();
    for (let i = 0; i < all.length; i++) {
      const m = all[i];
      let bucket = byFrom.get(m.from);
      if (!bucket) {
        bucket = [];
        byFrom.set(m.from, bucket);
      }
      bucket.push(m);
    }
    cached = { all, byFrom };
    moveCache.set(state, cached);
  }
  return cached;
}

function getCachedMoves(state, fromSq = null) {
  const data = getCachedMovesData(state);
  if (fromSq === null) return data.all;
  return data.byFrom.get(fromSq) || [];
}

function currentState() {
  return lesson ? lessonPosition : reviewIndex !== null ? states[reviewIndex] : states.at(-1);
}
function liveState() {
  return states.at(-1);
}
function currentStatus() {
  const s = getCachedStatus(currentState());
  if (!lesson && reviewIndex === null && resigned !== null) {
    return { ...s, over: true, kind: 'resignation', winner: -resigned };
  }
  return s;
}
function otherAxes() {
  return [0, 1, 2, 3].filter(a => !projection.includes(a));
}
function fullAxes() {
  const [c, d] = otherAxes();
  return [...projection, c, d];
}

function showToast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4200);
}
function announce(message) {
  if (message !== lastAnnouncement) {
    $('announcement').textContent = message;
    lastAnnouncement = message;
  }
}

function setPhase(next) {
  gamePhase = next;
  document.body.dataset.state = next;
  $('hud-layer').hidden = next === 'title';
  board3d?.setTitleMode(next === 'title');
  if (next === 'playing') {
    document.activeElement?.blur?.();
    if ($('pause-dialog').open) $('pause-dialog').close();
    if ($('gameover-dialog').open) $('gameover-dialog').close();
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeGame({ states, settings, notes, resigned })));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
  }
  $('save-badge').textContent = storageAvailable ? 'Saved on device' : 'Export to save';
}

function saveView() {
  try {
    localStorage.setItem(
      VIEW_KEY,
      JSON.stringify({
        viewMode,
        projection,
        flipped,
        hints,
        coordinates,
        sightlines,
        deckSpread,
        galleryTheme,
        muted: sound.isMuted(),
      }),
    );
  } catch {}
}

function applyGalleryTheme(nextTheme) {
  galleryTheme = nextTheme === 'sunlit' ? 'sunlit' : 'midnight';
  document.body.dataset.theme = galleryTheme;
  const isMid = galleryTheme === 'midnight';
  const btn = $('theme-button');
  if (btn) btn.setAttribute('aria-pressed', String(isMid));
  if ($('theme-icon-moon')) $('theme-icon-moon').hidden = isMid;
  if ($('theme-icon-sun')) $('theme-icon-sun').hidden = !isMid;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isMid ? '#181410' : '#e5dfd4');
  board3d?.setTheme(galleryTheme);
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) ({ states, settings, notes, resigned } = restoreGame(JSON.parse(raw)));
  } catch {
    showToast('Previous save could not be opened. Starting fresh.');
  }
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
    if (v && typeof v === 'object') {
      if (['towers', 'tabletop', 'atlas'].includes(v.viewMode)) viewMode = v.viewMode;
      if (Array.isArray(v.projection) && ['01', '02', '03', '12', '13', '23'].includes(v.projection.join(''))) {
        projection = v.projection;
      }
      if (typeof v.flipped === 'boolean') flipped = v.flipped;
      if (typeof v.hints === 'boolean') hints = v.hints;
      if (typeof v.coordinates === 'boolean') coordinates = v.coordinates;
      if (typeof v.sightlines === 'boolean') sightlines = v.sightlines;
      if (typeof v.deckSpread === 'number' && v.deckSpread >= 1.1 && v.deckSpread <= 2.65) {
        deckSpread = v.deckSpread;
      }
      if (v.galleryTheme === 'sunlit' || v.galleryTheme === 'midnight') {
        galleryTheme = v.galleryTheme;
      }
      if (typeof v.muted === 'boolean') sound.setMuted(v.muted);
    }
  } catch {}

  const params = new URLSearchParams(location.search);
  const reqView = params.get('view');
  if (['towers', 'tabletop', 'atlas'].includes(reqView)) viewMode = reqView;
  const reqTheme = params.get('theme');
  if (reqTheme === 'sunlit' || reqTheme === 'midnight') galleryTheme = reqTheme;
  if (params.get('autostart') === '1') gamePhase = 'playing';

  $('notes').value = notes;
  $('difficulty').value = settings.level;
  $('projection').value = projection.join('');
  $('hints-toggle').checked = hints;
  $('coordinates-toggle').checked = coordinates;
  $('deck-spread').value = String(deckSpread);
  updateSoundButton();
}

function capturedBySide() {
  const cap = { 1: [], '-1': [] };
  if (lesson) return cap;
  const limit = reviewIndex !== null ? reviewIndex : states.length - 1;
  for (let i = 1; i <= limit; i++) {
    const m = states[i].lastMove;
    if (m?.captured) cap[Math.sign(m.piece)].push(m.captured);
  }
  return cap;
}

function updateReadout() {
  const state = currentState();
  const outcome = currentStatus();
  const selMoves = outcome.over || selected === null ? [] : getCachedMoves(state, selected);
  const destinations = selMoves.length ? new Set(selMoves.map(m => m.to)) : null;
  const checkSquare = outcome.check ? state.board.indexOf(state.turn * 6) : -1;

  let label;
  if (hoveredSquare !== null && hoveredSquare !== selected) {
    const piece = state.board[hoveredSquare];
    const contents = piece ? `${colorName(Math.sign(piece))} ${PIECE_NAMES[Math.abs(piece)].toLowerCase()}` : 'Empty';
    label = `${squareName(hoveredSquare)} · ${contents}`;
    if (hoveredSquare === checkSquare) label += ' · In check';
    if (hints && destinations && destinations.has(hoveredSquare)) {
      label += ` · ${piece ? 'Capture' : 'Move'} (${axisDeltaText(selected, hoveredSquare)})`;
    }
  } else if (selected !== null && state.board[selected]) {
    const p = state.board[selected];
    const count = destinations ? destinations.size : 0;
    label = `${colorName(Math.sign(p))} ${PIECE_NAMES[Math.abs(p)].toLowerCase()} · ${squareName(selected)} · ${count} legal`;
  } else if (hoveredSquare !== null) {
    label = `${squareName(hoveredSquare)} · Empty`;
  } else if (state.lastMove) {
    label = `Last · ${squareName(state.lastMove.from)} → ${squareName(state.lastMove.to)} (${axisDeltaText(state.lastMove.from, state.lastMove.to)})`;
  } else {
    label = 'Drag any piece in 4D, or tap to select.';
  }
  $('spatial-readout').textContent = label;
}

function renderAtlas(allMoves, checkSquare) {
  const state = currentState();
  const [a, b] = projection;
  const [c, d] = otherAxes();
  const selectedMoves = selected === null ? [] : allMoves.filter(m => m.from === selected);
  const destinations = new Set(selectedMoves.map(m => m.to));
  const rowOrder = flipped ? [0, 1, 2, 3] : [3, 2, 1, 0];
  const colOrder = flipped ? [3, 2, 1, 0] : [0, 1, 2, 3];

  $('atlas-stage').classList.toggle('coordinates-hidden', !coordinates);

  const html = rowOrder
    .map(second =>
      colOrder
        .map(first => {
          const base = [0, 0, 0, 0];
          base[c] = first;
          base[d] = second;
          let destCount = 0;
          let occupied = 0;
          let squaresHTML = '';
          for (const row of rowOrder) {
            for (const col of colOrder) {
              const q = base.slice();
              q[a] = col;
              q[b] = row;
              const sq = indexOf(...q);
              const piece = state.board[sq];
              const legal = destinations.has(sq);
              if (piece) occupied++;
              if (legal) destCount++;
              const last = state.lastMove && (state.lastMove.from === sq || state.lastMove.to === sq);
              const cls = ['square'];
              if ((q[0] + q[1] + q[2] + q[3]) % 2 === 0) cls.push('light');
              if (last) cls.push('last');
              if (selected === sq) cls.push('selected');
              if (hints && legal) cls.push('legal');
              if (hints && legal && piece) cls.push('capture');
              if (sq === checkSquare) cls.push('in-check');
              const coordLabel =
                projection.join('') === '01'
                  ? `${'ABCD'[q[0]]}${q[1] + 1}`
                  : `${axisValue(a, q[a])}${axisValue(b, q[b])}`;
              const aria = `${piece ? `${colorName(Math.sign(piece))} ${PIECE_NAMES[Math.abs(piece)].toLowerCase()}` : 'Empty'} at ${squareName(sq)}`;
              squaresHTML += `<button type="button" class="${cls.join(' ')}" data-square="${sq}" aria-label="${aria}" aria-pressed="${selected === sq}">${piece ? pieceSVG(piece) : ''}<span class="cell-coordinate" aria-hidden="true">${coordLabel}</span></button>`;
            }
          }
          const title = `${AXES[c]}${axisValue(c, first)} · ${AXES[d]}${axisValue(d, second)}`;
          const meta = hints && destCount ? `${destCount} move${destCount === 1 ? '' : 's'}` : `${occupied} pc`;
          return `<section class="plane" aria-label="Plane ${title}"><div class="plane-header"><span class="plane-title">${title}</span><span class="plane-meta ${hints && destCount ? 'destinations' : ''}">${meta}</span></div><div class="square-grid">${squaresHTML}</div></section>`;
        })
        .join(''),
    )
    .join('');

  $('boards').innerHTML = html;
}

function renderSelection(allMoves) {
  const state = currentState();
  const piece = selected === null ? 0 : state.board[selected];
  if (!piece) {
    $('selection-title').textContent = lesson ? 'Objective' : 'Selected piece';
    $('selection-count').textContent = '4 axes';
    $('selection-content').innerHTML = lesson
      ? `<p class="muted">${safeText(lessonSolved ? lesson.explanation : lesson.goal)}</p>${
          lessonSolved
            ? '<div class="lesson-success">Position solved.<button type="button" class="secondary-button" id="next-lesson-button">Choose another position</button></div>'
            : ''
        }`
      : '<p class="muted">Touch or click any piece to trace its paths across all four dimensions.</p>';
    return;
  }

  const dests = [...new Set(allMoves.filter(m => m.from === selected).map(m => m.to))].sort((x, y) => x - y);
  $('selection-title').textContent = 'Selected piece';
  $('selection-count').textContent = `${dests.length} destination${dests.length === 1 ? '' : 's'}`;
  let html = `<div class="selected-piece">${pieceSVG(piece)}<div><h4>${colorName(Math.sign(piece))} ${PIECE_NAMES[Math.abs(piece)].toLowerCase()}</h4><p>${squareName(selected)}</p></div></div><p class="movement-description">${MOVEMENT[Math.abs(piece)]}</p>`;
  if (dests.length === 0) {
    html += '<p class="setting-note">No legal moves from this square in the current position.</p>';
  } else if (viewMode !== 'atlas' && hints) {
    const opts = dests
      .map(to => `<option value="${to}">${squareName(to)} · ${axisDeltaText(selected, to)}${state.board[to] ? ' · Capture' : ''}</option>`)
      .join('');
    html += `<label class="destination-picker">Focus a legal destination<select id="spatial-destination"><option value="">Fly camera to square…</option>${opts}</select></label>`;
  }
  $('selection-content').innerHTML = html;
}

function renderHistory() {
  $('move-count').textContent = `Turn ${liveState().fullmove}`;
  if (states.length === 1) {
    $('move-list').innerHTML = '<p class="empty-state">No moves recorded yet.</p>';
    renderedMoveLength = 1;
    return;
  }
  let html = '';
  for (let i = 1; i < states.length; i += 2) {
    const cells = [i, i + 1]
      .map(ply => {
        const s = states[ply];
        if (!s) return '<span></span>';
        const m = s.lastMove;
        return `<button type="button" data-review="${ply}" class="${reviewIndex === ply ? 'active' : ''}" title="${colorName(Math.sign(m.piece))} ${PIECE_NAMES[Math.abs(m.piece)]}: ${squareName(m.from)} to ${squareName(m.to)}">${PIECE_LETTERS[Math.abs(m.piece)]} ${briefSquare(m.from)}<small>${m.captured ? '×' : '→'} ${briefSquare(m.to)}${m.promotion ? '=' + PIECE_LETTERS[m.promotion] : ''}</small></button>`;
      })
      .join('');
    html += `<div class="move-row"><span class="move-number">${(i + 1) / 2}.</span>${cells}</div>`;
  }
  $('move-list').innerHTML = html;
  if (renderedMoveLength !== states.length && reviewIndex === null) {
    $('move-list').scrollTop = $('move-list').scrollHeight;
    renderedMoveLength = states.length;
  }
}

function renderStatus(outcome) {
  const state = currentState();
  let title = `${colorName(state.turn)} to move`;
  let detail = 'Your move. Take your time.';

  if (lesson) {
    title = lessonSolved ? 'Position solved' : 'Practice · White';
    detail = lessonSolved ? 'Solved. Try another practice position or return to your match.' : lesson.goal;
  } else if (reviewIndex !== null) {
    title = `Reviewing move ${Math.ceil(reviewIndex / 2)}`;
    detail = 'Inspect the position, then return to your match.';
  } else if (outcome.over) {
    title = outcome.winner ? `${colorName(outcome.winner)} wins` : 'Game drawn';
    detail =
      {
        checkmate: 'Checkmate. Every escape across all four dimensions is covered.',
        stalemate: 'Stalemate. No legal moves, and the king is safe.',
        repetition: 'Threefold repetition draw.',
        'fifty-move': '100 half-moves without a pawn move or capture.',
        'bare-kings': 'Only the two kings remain.',
        resignation: `${colorName(resigned)} resigned.`,
      }[outcome.kind] || 'This game has ended.';
  } else if (thinking) {
    title = 'Computer thinking…';
    detail = 'Evaluating four-dimensional replies…';
  } else if (aiFailed) {
    title = 'Computer paused';
    detail = 'Retry the computer move or switch to local play.';
  } else if (outcome.check) {
    title = `${colorName(state.turn)} in check`;
    detail = 'Follow the crimson 4D beam to block, capture, or move your king.';
  } else if (settings.mode === 'ai') {
    detail = state.turn === settings.human ? 'Your move. Drag or tap a piece.' : 'Computer to move.';
  } else {
    detail = `Pass play to ${colorName(state.turn)}.`;
  }

  $('status-heading').textContent = title;
  $('status-detail').textContent = detail;
  $('turn-token').classList.toggle('white', state.turn === 1);
  $('drawer-mode-label').textContent = lesson
    ? 'Practice Position'
    : settings.mode === 'ai'
      ? 'Play the Computer'
      : 'Local Two-Player';
  $('white-player').textContent = settings.mode === 'local' ? 'Player 1' : settings.human === 1 ? 'You' : 'Computer';
  $('black-player').textContent = settings.mode === 'local' ? 'Player 2' : settings.human === -1 ? 'You' : 'Computer';

  const cap = capturedBySide();
  $('white-captures').innerHTML = cap[1].map(pieceSVG).join('');
  $('black-captures').innerHTML = cap[-1].map(pieceSVG).join('');

  $('undo-button').disabled = !!lesson || states.length === 1;
  $('resign-button').disabled = !!lesson || thinking || outcome.over || reviewIndex !== null;
  $('difficulty').disabled = settings.mode !== 'ai' || !!lesson;
  $('export-button').disabled = !!lesson;

  const retrySlot = $('ai-retry-slot');
  retrySlot.innerHTML = '';
  if (aiFailed && !lesson && reviewIndex === null && !outcome.over) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'secondary-button full-width';
    btn.textContent = 'Retry computer move';
    btn.addEventListener('click', () => { aiFailed = false; startAI(); });
    retrySlot.appendChild(btn);
  }

  $('review-banner').hidden = reviewIndex === null;
  if (reviewIndex !== null) {
    $('review-label').textContent =
      reviewIndex === 0
        ? 'Reviewing opening'
        : `Move ${Math.ceil(reviewIndex / 2)} · ${reviewIndex % 2 ? 'White' : 'Black'}`;
  }
  $('lesson-banner').hidden = !lesson;
  if (lesson) {
    $('lesson-title').textContent = lesson.title;
    $('lesson-goal').textContent = lessonSolved ? lesson.explanation : lesson.goal;
  }

  announce(`${title}. ${detail}`);

  // Trigger focused Game Over modal once per finished match
  if (!lesson && reviewIndex === null && outcome.over && gamePhase === 'playing') {
    const key = `${states.length}:${outcome.kind}:${outcome.winner}`;
    if (lastGameOverKey !== key) {
      lastGameOverKey = key;
      const totalCaptures = cap[1].length + cap[-1].length;
      $('gameover-kicker').textContent = outcome.winner ? 'Victory' : 'Draw';
      $('gameover-title').textContent = title;
      $('gameover-detail').textContent = detail;
      $('stat-turns').textContent = String(liveState().fullmove);
      $('stat-captures').textContent = String(totalCaptures);
      $('stat-outcome').textContent = outcome.kind.charAt(0).toUpperCase() + outcome.kind.slice(1);
      sound.playGameOver(outcome.winner === settings.human || settings.mode === 'local');
      setPhase('gameover');
      setTimeout(() => {
        if (gamePhase === 'gameover' && !$('gameover-dialog').open) {
          $('gameover-dialog').showModal();
        }
      }, 420);
    }
  } else if (!outcome.over) {
    lastGameOverKey = null;
  }
}

function updateSoundButton() {
  const on = !sound.isMuted();
  $('sound-button').setAttribute('aria-pressed', String(on));
  $('sound-icon-on').hidden = !on;
  $('sound-icon-off').hidden = on;
}

function render() {
  const state = currentState();
  const outcome = currentStatus();
  const moves = outcome.over ? [] : getCachedMoves(state);
  if (selected !== null && !state.board[selected]) selected = null;
  const selMoves = outcome.over || selected === null ? [] : getCachedMoves(state, selected);
  const destinations = new Set(selMoves.map(m => m.to));
  const checkSquare = outcome.check ? state.board.indexOf(state.turn * 6) : -1;

  $('view-towers').setAttribute('aria-pressed', String(viewMode === 'towers'));
  $('view-tabletop').setAttribute('aria-pressed', String(viewMode === 'tabletop'));
  $('view-atlas').setAttribute('aria-pressed', String(viewMode === 'atlas'));
  $('spread-control').hidden = viewMode !== 'towers';
  $('sightlines-btn').setAttribute('aria-pressed', String(sightlines));
  $('atlas-stage').hidden = viewMode !== 'atlas';
  $('stage-3d').hidden = viewMode === 'atlas';

  if (viewMode === 'atlas') {
    renderAtlas(moves, checkSquare);
  } else if (board3d) {
    board3d.update({
      state,
      board: state.board,
      architecture: viewMode,
      axes: fullAxes(),
      flipped,
      deckSpread,
      selected,
      destinations,
      checkSquare,
      lastMove: state.lastMove,
      hints,
      coordinates,
      sightlines,
      captured: capturedBySide(),
    });
  }

  renderSelection(moves);
  renderStatus(outcome);
  renderHistory();
  updateReadout();
}

// --- AI Worker Lifecycle ---
function stopAI() {
  requestId++;
  if (worker) {
    worker.terminate();
    worker = null;
  }
  clearTimeout(workerTimer);
  workerTimer = null;
  thinking = false;
}

function computerError(msg) {
  stopAI();
  aiFailed = true;
  render();
  showToast(msg || 'The computer paused. You can retry its move or play locally.');
}

function startAI() {
  if (
    lesson ||
    reviewIndex !== null ||
    thinking ||
    resigned !== null ||
    settings.mode !== 'ai' ||
    liveState().turn === settings.human ||
    getCachedStatus(liveState()).over
  ) {
    return;
  }
  aiFailed = false;
  thinking = true;
  const id = ++requestId;
  try {
    worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.id !== requestId || data.id !== id) return;
      if (data.type === 'error') {
        computerError(data.message);
        return;
      }
      const allowed = getCachedMoves(liveState()).find(m => sameMove(m, data.move));
      if (!allowed) {
        computerError('Computer returned an invalid move. Retry safely.');
        return;
      }
      stopAI();
      commitMove(allowed, false);
    };
    worker.onerror = () => {
      if (id === requestId) computerError('Computer worker failed to load. Local two-player play remains available.');
    };
    worker.postMessage({ id, state: liveState(), level: settings.level });
    workerTimer = setTimeout(() => computerError('Computer timed out. You can retry its move.'), 20000);
  } catch {
    computerError('Computer worker unavailable on this browser.');
    return;
  }
  render();
}

// --- Gameplay Actions ---
function canControlSquare(sq) {
  const state = currentState();
  const outcome = currentStatus();
  if (outcome.over || lessonSolved || reviewIndex !== null || thinking) return false;
  if (!lesson && settings.mode === 'ai' && state.turn !== settings.human) return false;
  return Math.sign(state.board[sq]) === state.turn;
}

function commitMove(move, human = true) {
  if (lesson) {
    if (!sameMove(move, lesson.solution)) {
      showToast('That move is legal, but try the move described in the practice goal.');
      return;
    }
    const piece = lessonPosition.board[move.from];
    const isCap = Boolean(lessonPosition.board[move.to]);
    lessonPosition = applyMove(lessonPosition, move);
    lessonSolved = true;
    selected = null;
    focusedSquare = move.to;
    sound.playPlace(piece, isCap);
    render();
    announce(`Solved. ${lesson.explanation}`);
    return;
  }

  if (reviewIndex !== null || resigned !== null || getCachedStatus(liveState()).over) return;
  if (human && (thinking || (settings.mode === 'ai' && liveState().turn !== settings.human))) return;

  try {
    const before = liveState();
    const piece = before.board[move.from];
    const isCap = Boolean(before.board[move.to]);
    const next = applyMove(before, move);
    states.push(next);
    selected = null;
    aiFailed = false;
    focusedSquare = move.to;
    save();
    sound.playPlace(piece, isCap);
    const nextStatus = getCachedStatus(next);
    if (nextStatus.check && !nextStatus.over) sound.playCheck();
    render();
    if (human) startAI();
  } catch (err) {
    showToast(err.message || 'That move is not legal.');
  }
}

function selectSquare(sq) {
  const state = currentState();
  const outcome = currentStatus();
  focusedSquare = sq;
  if (outcome.over || lessonSolved) {
    selected = state.board[sq] ? sq : null;
    render();
    return;
  }
  if (!lesson && (thinking || (settings.mode === 'ai' && state.turn !== settings.human && reviewIndex === null))) {
    showToast('The computer is considering its move.');
    return;
  }
  if (selected !== null && reviewIndex === null) {
    const candidates = getCachedMoves(state, selected).filter(m => m.to === sq);
    if (candidates.length) {
      if (candidates[0].promotion) {
        pendingPromotion = candidates;
        $('promotion-options').innerHTML = candidates
          .map(
            m =>
              `<button type="button" data-promotion="${m.promotion}" aria-label="Promote to ${PIECE_NAMES[m.promotion]}">${pieceSVG(state.turn * m.promotion)}<span>${PIECE_NAMES[m.promotion]}</span></button>`,
          )
          .join('');
        $('promotion-dialog').showModal();
      } else {
        commitMove(candidates[0]);
      }
      return;
    }
  }
  if (sq === selected) {
    selected = null;
  } else if (Math.sign(state.board[sq]) === state.turn) {
    selected = sq;
    sound.playPickup(state.board[sq]);
  } else if (state.board[sq] && reviewIndex !== null) {
    selected = sq;
  } else {
    if (selected !== null) showToast('Illegal destination. Pieces block sliding lines and your king must stay safe.');
    selected = null;
  }
  render();
}

function setDrawer(open) {
  drawerOpen = Boolean(open);
  $('match-drawer').classList.toggle('is-open', drawerOpen);
  $('match-drawer').setAttribute('aria-hidden', String(!drawerOpen));
  $('drawer-toggle-btn').setAttribute('aria-expanded', String(drawerOpen));
}

function setDockCollapsed(collapsed) {
  dockCollapsed = Boolean(collapsed);
  $('bottom-dock-wrap').classList.toggle('is-collapsed', dockCollapsed);
  $('dock-collapse-btn').setAttribute('aria-expanded', String(!dockCollapsed));
  $('dock-collapse-label').textContent = dockCollapsed ? '▴ Show controls' : '▾ Hide controls';
}

function switchView(next) {
  if (viewMode === next) return;
  viewMode = next;
  sound.playMorph();
  saveView();
  render();
}

function showPracticeModal() {
  $('lesson-choices').innerHTML = LESSONS.map(
    (l, i) =>
      `<button type="button" data-lesson="${l.id}"><span class="lesson-number">${i + 1}</span><div><h3>${safeText(l.title)}</h3><p>${safeText(l.description)}</p></div><span class="arrow" aria-hidden="true">↗</span></button>`,
  ).join('');
  $('practice-dialog').showModal();
}

function startLesson(id) {
  const candidate = LESSONS.find(l => l.id === id);
  if (!candidate) return;
  stopAI();
  aiFailed = false;
  lesson = candidate;
  lessonPosition = lessonState(lesson);
  lessonSolved = false;
  selected = null;
  reviewIndex = null;
  focusedSquare = lesson.solution.from;
  if ($('practice-dialog').open) $('practice-dialog').close();
  setPhase('playing');
  setDrawer(false);
  board3d?.fitCamera(false);
  render();
}

function exitLesson() {
  lesson = null;
  lessonPosition = null;
  lessonSolved = false;
  selected = null;
  render();
  startAI();
}

function undo() {
  if (lesson || states.length < 2) return;
  stopAI();
  resigned = null;
  reviewIndex = null;
  selected = null;
  aiFailed = false;
  let remove = 1;
  if (settings.mode === 'ai') {
    let target = states.length - 2;
    while (target > 0 && states[target].turn !== settings.human) target--;
    remove = states.length - 1 - target;
  }
  states.splice(states.length - remove);
  sound.playPickup(1);
  save();
  if (gamePhase === 'gameover') setPhase('playing');
  render();
  startAI();
}

function openNewGameDialog() {
  const form = $('new-form');
  form.elements.mode.value = settings.mode;
  form.elements.side.value = String(settings.human);
  form.elements.level.value = settings.level;
  updateNewForm();
  $('replace-warning').hidden = states.length === 1;
  $('new-dialog').showModal();
}

function updateNewForm() {
  const local = $('new-form').elements.mode.value === 'local';
  $('side-field').hidden = local;
  $('new-level-label').hidden = local;
}

function beginNewGame(event) {
  event?.preventDefault?.();
  const form = $('new-form');
  stopAI();
  settings = {
    mode: form.elements.mode.value,
    level: form.elements.level.value,
    human: Number(form.elements.side.value),
  };
  states = [createInitialState()];
  notes = '';
  resigned = null;
  selected = null;
  reviewIndex = null;
  lesson = null;
  lessonPosition = null;
  lessonSolved = false;
  aiFailed = false;
  lastGameOverKey = null;
  flipped = settings.mode === 'ai' && settings.human === -1;
  $('notes').value = '';
  $('difficulty').value = settings.level;
  if ($('new-dialog').open) $('new-dialog').close();
  setPhase('playing');
  setDrawer(false);
  save();
  saveView();
  board3d?.fitCamera(false);
  render();
  startAI();
}

function exportGame() {
  const data = serializeGame({ states, settings, notes, resigned });
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `4D-Chess-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Game exported with moves, settings, and notes.');
}

async function importGame(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 1000000) throw new Error('Choose a save file smaller than 1 MB.');
    const restored = restoreGame(JSON.parse(await file.text()));
    stopAI();
    ({ states, settings, notes, resigned } = restored);
    selected = null;
    reviewIndex = null;
    lesson = null;
    lessonPosition = null;
    lessonSolved = false;
    aiFailed = false;
    $('notes').value = notes;
    $('difficulty').value = settings.level;
    save();
    setPhase('playing');
    render();
    startAI();
    showToast('Saved match restored and verified.');
  } catch (error) {
    showToast(error.message || 'Not a valid 4D Chess save file.');
  } finally {
    event.target.value = '';
  }
}

function init3D() {
  try {
    board3d = createBoard3D($('stage-3d'), {
      canGrab: canControlSquare,
      onGrab(sq) {
        if (!canControlSquare(sq)) return false;
        selected = sq;
        focusedSquare = sq;
        sound.playPickup(currentState().board[sq]);
        render();
        return true;
      },
      onHover(sq) {
        hoveredSquare = sq;
        updateReadout();
      },
      onHoverLegal() {
        sound.playHoverTick();
      },
      onDrop(fromSq, toSq) {
        if (toSq !== null && toSq !== fromSq && getCachedMoves(currentState(), fromSq).some(m => m.to === toSq)) {
          selected = fromSq;
          selectSquare(toSq);
          return;
        }
        if (toSq !== null && toSq !== fromSq) {
          showToast(`Illegal destination. Returned to ${squareName(fromSq)}.`);
        }
        selected = null;
        render();
      },
      onCancelGrab() {
        selected = null;
        render();
      },
      onPick(sq) {
        selectSquare(sq);
      },
      onCameraChange({ yaw, pitch }) {
        const xy = $('compass-xy');
        if (xy) {
          const deg = (yaw * 180) / Math.PI;
          xy.style.transform = `rotate(${deg.toFixed(1)}deg)`;
        }
        const zLine = $('compass-z-line');
        if (zLine) {
          const zLen = 14 * Math.cos(pitch * 0.7);
          zLine.setAttribute('x2', (36 - zLen * 0.72).toFixed(1));
          zLine.setAttribute('y2', (36 - zLen * 0.86).toFixed(1));
        }
      },
    });
  } catch (err) {
    console.warn('WebGL 3D board unavailable, falling back to 2D Atlas:', err);
    viewMode = 'atlas';
    $('view-towers').disabled = true;
    $('view-tabletop').disabled = true;
  }
}

function init() {
  load();
  init3D();

  $('piece-guide').innerHTML = [4, 3, 2, 5, 6, 1]
    .map(type => `<article>${pieceSVG(type)}<div><h4>${PIECE_NAMES[type]}</h4><p>${MOVEMENT[type]}</p></div></article>`)
    .join('');

  // Title Screen Handshake
  const startPlaying = () => {
    setPhase('playing');
    render();
    startAI();
  };
  $('start-play-btn').addEventListener('click', startPlaying);
  $('title-practice-btn').addEventListener('click', showPracticeModal);
  $('title-guide-btn').addEventListener('click', () => $('guide-dialog').showModal());

  // Top HUD actions
  $('hud-practice-btn').addEventListener('click', showPracticeModal);
  $('guide-button').addEventListener('click', () => $('guide-dialog').showModal());
  $('drawer-toggle-btn').addEventListener('click', () => setDrawer(!drawerOpen));
  $('drawer-close-btn').addEventListener('click', () => setDrawer(false));
  $('pause-button').addEventListener('click', () => {
    setPhase('paused');
    $('pause-dialog').showModal();
  });

  // Pause modal actions
  $('resume-button').addEventListener('click', () => setPhase('playing'));
  $('pause-new-button').addEventListener('click', () => {
    $('pause-dialog').close();
    openNewGameDialog();
  });
  $('pause-practice-button').addEventListener('click', () => {
    $('pause-dialog').close();
    showPracticeModal();
  });
  $('pause-guide-button').addEventListener('click', () => {
    $('pause-dialog').close();
    $('guide-dialog').showModal();
  });
  $('pause-title-button').addEventListener('click', () => {
    $('pause-dialog').close();
    setDrawer(false);
    setPhase('title');
  });
  $('pause-dialog').addEventListener('close', () => {
    if (gamePhase === 'paused') setPhase('playing');
  });

  // Game Over modal actions
  $('gameover-again-btn').addEventListener('click', () => {
    $('gameover-dialog').close();
    openNewGameDialog();
  });
  $('gameover-inspect-btn').addEventListener('click', () => setPhase('playing'));

  // Bottom Control Dock
  $('dock-collapse-btn').addEventListener('click', () => setDockCollapsed(!dockCollapsed));
  $('view-towers').addEventListener('click', () => switchView('towers'));
  $('view-tabletop').addEventListener('click', () => switchView('tabletop'));
  $('view-atlas').addEventListener('click', () => switchView('atlas'));

  $('deck-spread').addEventListener('input', event => {
    deckSpread = Number(event.target.value);
    saveView();
    render();
  });

  $('projection').addEventListener('change', event => {
    projection = event.target.value.split('').map(Number);
    const [a, b, c, d] = fullAxes();
    if ($('compass-a')) $('compass-a').textContent = AXES[a];
    if ($('compass-b')) $('compass-b').textContent = AXES[b];
    if ($('compass-c')) $('compass-c').textContent = AXES[c];
    if ($('compass-d')) $('compass-d').textContent = AXES[d];
    sound.playMorph();
    saveView();
    render();
  });

  $('sightlines-btn').addEventListener('click', () => {
    sightlines = !sightlines;
    saveView();
    render();
  });
  $('flip-button').addEventListener('click', () => {
    flipped = !flipped;
    sound.playMorph();
    saveView();
    render();
  });
  $('camera-angle-btn')?.addEventListener('click', () => {
    cameraPresetIdx = (cameraPresetIdx + 1) % CAMERA_PRESETS.length;
    board3d?.setCameraPreset(CAMERA_PRESETS[cameraPresetIdx], false);
  });
  $('axis-compass')?.addEventListener('click', () => {
    cameraPresetIdx = 0;
    board3d?.fitCamera(false);
  });
  $('spatial-reset').addEventListener('click', () => {
    cameraPresetIdx = 0;
    board3d?.fitCamera(false);
  });
  $('undo-button').addEventListener('click', undo);
  $('theme-button')?.addEventListener('click', () => {
    applyGalleryTheme(galleryTheme === 'sunlit' ? 'midnight' : 'sunlit');
    saveView();
  });
  $('sound-button').addEventListener('click', () => {
    sound.setMuted(!sound.isMuted());
    updateSoundButton();
    saveView();
  });

  // Review & Lesson banners
  $('live-button').addEventListener('click', () => {
    reviewIndex = null;
    selected = null;
    render();
    startAI();
  });
  $('exit-lesson').addEventListener('click', exitLesson);

  // Drawer & Dialog controls
  $('new-button').addEventListener('click', openNewGameDialog);
  $('new-form').addEventListener('submit', beginNewGame);
  $('new-form').addEventListener('change', updateNewForm);
  $('resign-button').addEventListener('click', () => $('confirm-dialog').showModal());
  $('confirm-resign').addEventListener('click', () => {
    stopAI();
    resigned = settings.mode === 'ai' ? settings.human : liveState().turn;
    selected = null;
    $('confirm-dialog').close();
    save();
    render();
  });

  $('promotion-options').addEventListener('click', event => {
    const b = event.target.closest('[data-promotion]');
    if (!b || !pendingPromotion) return;
    const move = pendingPromotion.find(m => m.promotion === Number(b.dataset.promotion));
    pendingPromotion = null;
    $('promotion-dialog').close();
    if (move) commitMove(move);
  });
  $('promotion-dialog').addEventListener('close', () => { pendingPromotion = null; });

  $('lesson-choices').addEventListener('click', event => {
    const b = event.target.closest('[data-lesson]');
    if (b) startLesson(b.dataset.lesson);
  });
  $('guide-practice').addEventListener('click', () => {
    $('guide-dialog').close();
    showPracticeModal();
  });

  $('selection-content').addEventListener('click', event => {
    if (event.target.id === 'next-lesson-button') showPracticeModal();
  });
  $('selection-content').addEventListener('change', event => {
    if (event.target.id !== 'spatial-destination' || event.target.value === '') return;
    const sq = Number(event.target.value);
    hoveredSquare = sq;
    board3d?.focusSquare(sq);
    updateReadout();
  });

  $('move-list').addEventListener('click', event => {
    const b = event.target.closest('[data-review]');
    if (!b || lesson) return;
    stopAI();
    reviewIndex = Number(b.dataset.review);
    selected = null;
    render();
  });

  $('boards').addEventListener('click', event => {
    const sqBtn = event.target.closest('[data-square]');
    if (sqBtn) selectSquare(Number(sqBtn.dataset.square));
  });

  $('hints-toggle').addEventListener('change', event => {
    hints = event.target.checked;
    saveView();
    render();
  });
  $('coordinates-toggle').addEventListener('change', event => {
    coordinates = event.target.checked;
    saveView();
    render();
  });
  $('difficulty').addEventListener('change', event => {
    settings.level = event.target.value;
    if (thinking) stopAI();
    save();
    render();
    startAI();
  });
  $('notes').addEventListener('input', event => {
    notes = event.target.value;
    save();
  });
  $('export-button').addEventListener('click', exportGame);
  $('import-button').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', importGame);

  // Close buttons & backdrop click for all native <dialog> elements
  document.querySelectorAll('[data-close]').forEach(btn =>
    btn.addEventListener('click', () => btn.closest('dialog')?.close()),
  );
  document.querySelectorAll('dialog').forEach(dialog =>
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    }),
  );

  // Global keyboard shortcuts (Title Enter/Space, Escape Pause/Deselect, H Dock, M Sound, F Fit)
  window.addEventListener('keydown', event => {
    if (event.target.matches('input, textarea, select')) return;
    const openDialog = document.querySelector('dialog[open]');

    if (gamePhase === 'title' && !openDialog) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        startPlaying();
      }
      return;
    }

    if (openDialog) return;

    if (event.key === 'Escape') {
      if (drawerOpen) {
        setDrawer(false);
      } else if (selected !== null) {
        selected = null;
        render();
      } else if (gamePhase === 'playing') {
        setPhase('paused');
        $('pause-dialog').showModal();
      }
      return;
    }

    if (gamePhase !== 'playing') return;
    const k = event.key.toLowerCase();
    if (k === 'h') setDockCollapsed(!dockCollapsed);
    else if (k === 'l') {
      applyGalleryTheme(galleryTheme === 'sunlit' ? 'midnight' : 'sunlit');
      saveView();
    } else if (k === 'm') {
      sound.setMuted(!sound.isMuted());
      updateSoundButton();
      saveView();
    } else if (k === 'f' || k === '0') {
      board3d?.fitCamera(false);
    } else if (k === '1' || k === '2' || k === '3' || k === '4') {
      board3d?.focusTower(Number(k) - 1);
    }
  });

  window.addEventListener('blur', () => {
    board3d?.cancelDrag();
  });

  // Sync compass axis labels with loaded projection
  const [a, b, c, d] = fullAxes();
  if ($('compass-a')) $('compass-a').textContent = AXES[a];
  if ($('compass-b')) $('compass-b').textContent = AXES[b];
  if ($('compass-c')) $('compass-c').textContent = AXES[c];
  if ($('compass-d')) $('compass-d').textContent = AXES[d];

  // Boot into initial phase ('title' unless ?autostart=1)
  applyGalleryTheme(galleryTheme);
  setPhase(gamePhase);
  render();
  if (gamePhase === 'playing') startAI();
}

init();
