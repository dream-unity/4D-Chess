import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  AXES,
  axisValue,
  computeLayout3D,
  captureSlotPosition,
  classifyMove,
  moveWaypoints,
  findCheckRays,
} from '../geometry4d.js';
import { createMaterialLibrary, makePlaqueTexture, makeEdgeStripTexture, makeStudioFloorTexture } from './materials.js';
import { createPieceFactory } from './pieces3d.js';

// Scratch vectors/matrices outside render loop (zero per-frame GC).
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hitPt = new THREE.Vector3();

function detectSoftwareGl() {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function defaultCameraPose(architecture, aspect, isTitle = false) {
  const safeAspect = Math.max(0.38, aspect || 1.6);
  const vFovRad = (37 * Math.PI) / 180;
  const tanHalfV = Math.tan(vFovRad / 2);
  const tanHalfH = tanHalfV * safeAspect;

  if (architecture === 'towers') {
    const halfSpanX = isTitle ? 15.6 : 13.4;
    const minDistForWidth = halfSpanX / tanHalfH + 4.8;
    if (isTitle && safeAspect >= 1.05) {
      const dist = Math.max(25.8, minDistForWidth);
      return {
        pos: new THREE.Vector3(3.6, dist * 0.44, dist * 0.94),
        target: new THREE.Vector3(-2.6, 2.55, 0.35),
      };
    }
    const dist = Math.max(23.8, minDistForWidth);
    return {
      pos: new THREE.Vector3(0, dist * 0.47, dist * 0.95),
      target: new THREE.Vector3(0, 2.55, 0.35),
    };
  }

  // Grand Tabletop panoramic elevation (clear of bottom dock)
  const minDistForWidth = 14.4 / tanHalfH + 6.5;
  const dist = Math.max(32.5, minDistForWidth);
  return {
    pos: new THREE.Vector3(0, dist * 0.78, dist * 0.68),
    target: new THREE.Vector3(0, 0.1, 1.9),
  };
}

export function createBoard3D(container, callbacks = {}) {
  const isSoftwareGl = detectSoftwareGl();

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'webgl-canvas';
  renderer.domElement.setAttribute('tabindex', '0');
  renderer.domElement.setAttribute('role', 'application');
  renderer.domElement.setAttribute('aria-label', 'Interactive four-dimensional 3D chessboard');
  renderer.domElement.setAttribute('data-testid', 'chessboard-canvas');
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x081114);
  scene.fog = new THREE.FogExp2(0x081114, 0.009);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  const initW = Math.max(container.clientWidth || window.innerWidth, 300);
  const initH = Math.max(container.clientHeight || window.innerHeight, 300);
  const camera = new THREE.PerspectiveCamera(37, initW / initH, 0.2, 220);
  const initialPose = defaultCameraPose('towers', initW / initH, true);
  camera.position.copy(initialPose.pos);
  renderer.setSize(initW, initH, false);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(initialPose.target);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.075;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.95;
  controls.panSpeed = 0.85;
  controls.minDistance = 6.5;
  controls.maxDistance = 88;
  controls.minPolarAngle = 0.14;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.update();

  // --- Studio 3-Point Lighting + Gallery Softbox ---
  const hemi = new THREE.HemisphereLight(0xbcd8e6, 0x241c15, 0.72);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.95);
  keyLight.position.set(-14, 26, 16);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 68;
    const d = 18;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x88c9d4, 0.88);
  rimLight.position.set(18, 12, -18);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xd9e6ea, 0.36);
  fillLight.position.set(12, 8, 18);
  scene.add(fillLight);

  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    const softbox = new THREE.RectAreaLight(0xfff4e0, 2.2, 22, 7);
    softbox.position.set(0, 17, 2);
    softbox.lookAt(0, 2, 0);
    scene.add(softbox);
  }

  // Seamless radial-faded gallery spotlight beneath the walnut table (zero horizon seam)
  const floorGeo = new THREE.PlaneGeometry(76, 76);
  floorGeo.rotateX(-Math.PI / 2);
  const floorTex = makeStudioFloorTexture();
  const floorMat = new THREE.MeshBasicMaterial({
    map: floorTex,
    transparent: true,
    depthWrite: false,
  });
  const studioFloor = new THREE.Mesh(floorGeo, floorMat);
  studioFloor.position.y = -0.78;
  scene.add(studioFloor);

  const mats = createMaterialLibrary(renderer, isSoftwareGl);
  const pieceFactory = createPieceFactory(mats, !isSoftwareGl);

  // --- Architectural Furniture Groups ---
  const towersFurniture = new THREE.Group();
  const tabletopFurniture = new THREE.Group();
  scene.add(towersFurniture);
  scene.add(tabletopFurniture);

  // Reusable plaque textures cache
  const plaqueCache = new Map();
  function getPlaqueMat(text, accent = '#f3d89c') {
    const key = `${text}|${accent}`;
    if (plaqueCache.has(key)) return plaqueCache.get(key);
    const tex = makePlaqueTexture(text, mats.maxAniso, { accent });
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.35,
      metalness: 0.25,
    });
    plaqueCache.set(key, { tex, mat });
    return plaqueCache.get(key);
  }

  const edgeStripCache = new Map();
  function getEdgeStripMat(labels) {
    const key = labels.join(',');
    if (edgeStripCache.has(key)) return edgeStripCache.get(key);
    const tex = makeEdgeStripTexture(labels, mats.maxAniso);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.86,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    edgeStripCache.set(key, { tex, mat });
    return edgeStripCache.get(key);
  }

  // --- Build Towers Furniture (Gallery Plinth, 4 Pedestals, 16 Brass Columns, 4 W Plaques, 2 Velvet Capture Gutters) ---
  // Top of dark walnut plinth sits at y = -0.02; brushed brass molding collar wraps the perimeter cleanly beneath it.
  const towerPlinth = new THREE.Mesh(new THREE.BoxGeometry(24.2, 0.56, 10.1), mats.walnut);
  towerPlinth.position.set(0, -0.30, 0.82);
  towerPlinth.receiveShadow = !isSoftwareGl;
  towersFurniture.add(towerPlinth);

  const towerPlinthBrass = new THREE.Mesh(new THREE.BoxGeometry(24.38, 0.052, 10.28), mats.brassTrim);
  towerPlinthBrass.position.set(0, -0.068, 0.82);
  towersFurniture.add(towerPlinthBrass);

  // Subtle inlaid brass hairline border on top of the walnut gallery plinth
  const inlayH = 0.008;
  for (const zEdge of [0.82 - 4.82, 0.82 + 4.82]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(23.72, inlayH, 0.04), mats.darkBrassTrim);
    bar.position.set(0, -0.018, zEdge);
    towersFurniture.add(bar);
  }
  for (const xEdge of [-11.84, 11.84]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.04, inlayH, 9.68), mats.darkBrassTrim);
    bar.position.set(xEdge, -0.018, 0.82);
    towersFurniture.add(bar);
  }

  // Front velvet capture gutters built into the walnut gallery plinth
  for (const sideSign of [-1, 1]) {
    const gutterFrame = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.08, 1.85), mats.brassTrim);
    gutterFrame.position.set(sideSign * 5.85, -0.01, 4.52);
    towersFurniture.add(gutterFrame);

    const gutterVelvet = new THREE.Mesh(new THREE.BoxGeometry(7.72, 0.09, 1.66), mats.captureVelvet);
    gutterVelvet.position.set(sideSign * 5.85, 0.005, 4.52);
    gutterVelvet.receiveShadow = !isSoftwareGl;
    towersFurniture.add(gutterVelvet);
  }

  const towerPedestals = [];
  const towerColumns = []; // 4 groups of 4 brass columns
  const towerPlaques = [];
  const colGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 12);
  const colCapGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.07, 14);
  const plaqueGeo = new THREE.PlaneGeometry(1.42, 0.62);

  for (let s = 0; s < 4; s++) {
    const pedGroup = new THREE.Group();
    const pedBase = new THREE.Mesh(new THREE.BoxGeometry(4.56, 0.22, 4.56), mats.lacquerFrame);
    pedBase.position.y = 0.07;
    pedBase.receiveShadow = !isSoftwareGl;
    pedGroup.add(pedBase);

    const pedTrim = new THREE.Mesh(new THREE.BoxGeometry(4.64, 0.04, 4.64), mats.brassTrim);
    pedTrim.position.y = 0.18;
    pedGroup.add(pedTrim);

    // Angled engraved brass W-plaque on front lip of pedestal
    const plaqueHolder = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.68, 0.08), mats.brassTrim);
    plaqueHolder.position.set(0, 0.08, 2.48);
    plaqueHolder.rotation.x = -0.58;
    pedGroup.add(plaqueHolder);

    const plaqueFace = new THREE.Mesh(plaqueGeo, getPlaqueMat(`W${s + 1}`).mat);
    plaqueFace.position.set(0, 0.095, 2.525);
    plaqueFace.rotation.x = -0.58;
    pedGroup.add(plaqueFace);
    towerPlaques.push(plaqueFace);

    // 4 slender brushed-brass architectural columns rising through the crystal decks
    const cols = [];
    for (const cx of [-2.12, 2.12]) {
      for (const cz of [-2.12, 2.12]) {
        const col = new THREE.Mesh(colGeo, mats.brassTrim);
        col.position.set(cx, 3.0, cz);
        pedGroup.add(col);
        const cap = new THREE.Mesh(colCapGeo, mats.brassTrim);
        cap.position.set(cx, 6.0, cz);
        pedGroup.add(cap);
        cols.push({ col, cap });
      }
    }
    towerColumns.push(cols);
    towerPedestals.push(pedGroup);
    towersFurniture.add(pedGroup);
  }

  // --- Build Grand Tabletop Furniture (Heirloom Walnut Table, 4 Trays, Side Velvet Capture Gutters) ---
  // Top of dark walnut table sits at y = -0.02; brushed brass molding collar wraps the outer rim below it.
  const grandBase = new THREE.Mesh(new THREE.BoxGeometry(25.4, 0.72, 22.8), mats.walnut);
  grandBase.position.set(0, -0.38, 0);
  grandBase.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandBase);

  const grandBrass = new THREE.Mesh(new THREE.BoxGeometry(25.60, 0.06, 23.0), mats.brassTrim);
  grandBrass.position.set(0, -0.075, 0);
  tabletopFurniture.add(grandBrass);

  const grandField = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.04, 21.6), mats.lacquerFrame);
  grandField.position.set(0, -0.015, 0);
  grandField.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandField);

  // Left and right recessed velvet capture gutters on the Grand Tabletop
  for (const sideSign of [-1, 1]) {
    const railFrame = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.05, 10.6), mats.brassTrim);
    railFrame.position.set(sideSign * 11.58, -0.01, 0);
    tabletopFurniture.add(railFrame);

    const railVelvet = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.06, 10.4), mats.captureVelvet);
    railVelvet.position.set(sideSign * 11.58, 0.005, 0);
    railVelvet.receiveShadow = !isSoftwareGl;
    tabletopFurniture.add(railVelvet);
  }

  const tabletopTrays = [];
  const tabletopPlaques = [];
  for (let s = 0; s < 4; s++) {
    const trayGroup = new THREE.Group();
    const trayBody = new THREE.Mesh(new THREE.BoxGeometry(9.45, 0.20, 9.85), mats.walnut);
    trayBody.position.y = 0.09;
    trayBody.receiveShadow = !isSoftwareGl;
    trayGroup.add(trayBody);

    const trayRim = new THREE.Mesh(new THREE.BoxGeometry(9.55, 0.04, 9.95), mats.brassTrim);
    trayRim.position.y = 0.145;
    trayGroup.add(trayRim);

    const trayWell = new THREE.Mesh(new THREE.BoxGeometry(9.12, 0.03, 9.50), mats.lacquerFrame);
    trayWell.position.y = 0.186;
    trayGroup.add(trayWell);

    const tPlaque = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.66), getPlaqueMat(`W${s + 1}`).mat);
    tPlaque.position.set(0, 0.22, 4.86);
    tPlaque.rotation.x = -Math.PI / 2 + 0.12;
    trayGroup.add(tPlaque);
    tabletopPlaques.push(tPlaque);

    tabletopTrays.push(trayGroup);
    tabletopFurniture.add(trayGroup);
  }

  // --- 16 Shared Playable 4x4 Decks (Morph smoothly between Towers and Tabletop!) ---
  const decksRoot = new THREE.Group();
  scene.add(decksRoot);

  const deckObjects = [];
  const hitTargets = []; // 16 lightweight 4x4 raycast hit planes (instant raycasting)
  const tileGeo = new THREE.BoxGeometry(0.955, 0.052, 0.955);
  const frameGeo = new THREE.BoxGeometry(4.28, 0.095, 4.28);
  const brassLipGeo = new THREE.BoxGeometry(4.33, 0.028, 4.33);
  const hitPlaneGeo = new THREE.PlaneGeometry(4.0, 4.0);
  hitPlaneGeo.rotateX(-Math.PI / 2);
  const hitPlaneMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  const zPlaqueGeo = new THREE.PlaneGeometry(0.76, 0.34);
  const edgeStripGeo = new THREE.PlaneGeometry(3.92, 0.44);
  edgeStripGeo.rotateX(-Math.PI / 2);

  for (let deckId = 0; deckId < 16; deckId++) {
    const slice = Math.floor(deckId / 4);
    const level = deckId % 4;
    const deckGroup = new THREE.Group();
    deckGroup.userData = { deckId, slice, level };

    const frame = new THREE.Mesh(frameGeo, mats.towerGlassFrame);
    frame.position.y = -0.055;
    frame.receiveShadow = !isSoftwareGl;
    deckGroup.add(frame);

    const brassLip = new THREE.Mesh(brassLipGeo, mats.brassTrim);
    brassLip.position.y = -0.025;
    deckGroup.add(brassLip);

    // Walnut terrace riser visible in tabletop mode
    const riser = new THREE.Mesh(new THREE.BoxGeometry(4.12, 1.0, 4.12), mats.walnut);
    riser.position.y = -0.55;
    riser.visible = false;
    deckGroup.add(riser);

    // 16 physical checkerboard tiles
    const tiles = [];
    for (let b = 0; b < 4; b++) {
      for (let a = 0; a < 4; a++) {
        const isLight = ((a + b + level + slice) & 1) === 0;
        const tile = new THREE.Mesh(tileGeo, isLight ? mats.tileLightGlass : mats.tileDarkGlass);
        tile.position.set(a - 1.5, -0.026, 1.5 - b);
        tile.receiveShadow = !isSoftwareGl;
        tile.userData = { a, b, isLight };
        deckGroup.add(tile);
        tiles.push(tile);
      }
    }

    // Z-level engraved brass tab at front-left lip of deck
    const zPlaque = new THREE.Mesh(zPlaqueGeo, getPlaqueMat(`Z${level + 1}`, '#e9d39f').mat);
    zPlaque.position.set(-1.72, 0.03, 2.18);
    zPlaque.rotation.x = -0.52;
    deckGroup.add(zPlaque);

    // Coordinate edge strips (front = axis A, left = axis B)
    const stripA = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['A', 'B', 'C', 'D']).mat);
    stripA.position.set(0, 0.008, 2.09);
    deckGroup.add(stripA);

    const stripB = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['4', '3', '2', '1']).mat);
    stripB.position.set(-2.09, 0.008, 0);
    stripB.rotation.y = Math.PI / 2;
    deckGroup.add(stripB);

    // Dedicated invisible hit plane at y = 0.005 for instantaneous raycasting
    const hitPlane = new THREE.Mesh(hitPlaneGeo, hitPlaneMat);
    hitPlane.position.y = 0.005;
    hitPlane.userData = { deckId, slice, level };
    deckGroup.add(hitPlane);
    hitTargets.push(hitPlane);

    decksRoot.add(deckGroup);
    deckObjects.push({
      deckId,
      slice,
      level,
      group: deckGroup,
      frame,
      riser,
      tiles,
      zPlaque,
      stripA,
      stripB,
      targetPos: new THREE.Vector3(),
      initialized: false,
    });
  }

  // --- Markers, Sightlines, Check Beams & Drag Plumb-Line ---
  const markersGroup = new THREE.Group();
  scene.add(markersGroup);

  const sightlinesGroup = new THREE.Group();
  scene.add(sightlinesGroup);

  const checkRaysGroup = new THREE.Group();
  scene.add(checkRaysGroup);

  const piecesRoot = new THREE.Group();
  scene.add(piecesRoot);

  const capturesRoot = new THREE.Group();
  scene.add(capturesRoot);

  // Reusable marker geometries & materials
  const ringLegalGeo = new THREE.RingGeometry(0.19, 0.30, 24);
  ringLegalGeo.rotateX(-Math.PI / 2);
  const dotLegalGeo = new THREE.CircleGeometry(0.13, 20);
  dotLegalGeo.rotateX(-Math.PI / 2);
  const ringCaptureGeo = new THREE.RingGeometry(0.32, 0.45, 28);
  ringCaptureGeo.rotateX(-Math.PI / 2);
  const squareFrameGeo = new THREE.RingGeometry(0.39, 0.48, 4);
  squareFrameGeo.rotateX(-Math.PI / 2);
  squareFrameGeo.rotateY(Math.PI / 4);

  const matSelected = new THREE.MeshBasicMaterial({ color: 0xfad885, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matLastMove = new THREE.MeshBasicMaterial({ color: 0x6edbc9, side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false });
  const matLegalDot = new THREE.MeshBasicMaterial({ color: 0xf6d887, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matCapture = new THREE.MeshBasicMaterial({ color: 0xff8d63, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matCheck = new THREE.MeshBasicMaterial({ color: 0xff5a45, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matHover = new THREE.MeshBasicMaterial({ color: 0xfff5d6, side: THREE.DoubleSide, transparent: true, opacity: 0.94, depthWrite: false });

  const hoverReticle = new THREE.Mesh(squareFrameGeo, matHover);
  hoverReticle.visible = false;
  hoverReticle.renderOrder = 8;
  scene.add(hoverReticle);

  // Vertical golden drop-plumb laser shown while physically carrying a piece
  const plumbGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 8);
  plumbGeo.translate(0, 0.5, 0);
  const plumbMat = new THREE.MeshBasicMaterial({ color: 0xffe296, transparent: true, opacity: 0.88, depthWrite: false });
  const dragPlumb = new THREE.Mesh(plumbGeo, plumbMat);
  dragPlumb.visible = false;
  dragPlumb.renderOrder = 9;
  scene.add(dragPlumb);

  const dragDropRing = new THREE.Mesh(ringCaptureGeo, matSelected);
  dragDropRing.visible = false;
  dragDropRing.renderOrder = 9;
  scene.add(dragDropRing);

  // Luminous volumetric 4D sightline materials (1D/2D gold vs 3D/4D hyper-diagonal celadon-cyan)
  const matRaySoft = new THREE.MeshBasicMaterial({ color: 0xf5d07a, transparent: true, opacity: 0.46, depthWrite: false });
  const matRayHyper = new THREE.MeshBasicMaterial({ color: 0x6de8d8, transparent: true, opacity: 0.56, depthWrite: false });
  const matRayActive = new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.98, depthWrite: false });
  const matRayCheck = new THREE.MeshBasicMaterial({ color: 0xff5b45, transparent: true, opacity: 0.94, depthWrite: false });
  const waypointGeo = new THREE.SphereGeometry(0.095, 10, 8);

  // --- Scene State ---
  let model = null;
  let layout = computeLayout3D({ architecture: 'towers', axes: [0, 1, 2, 3], flipped: false, deckSpread: 1.85 });
  let prevArchitecture = null;
  let prevAxesKey = '';
  let prevFlipped = null;
  let hoveredSquare = null;
  let isTitleMode = true;

  // Live board pieces mapped by logical square -> { mesh, piece, square, anim, settleT }
  const activePieces = new Map();
  // Physical captured pieces sitting in the velvet gutters
  const capturedMeshes = [];

  // Smooth camera transition state (cancelled on user OrbitControls 'start')
  let camGoalPos = null;
  let camGoalTarget = null;

  // Physical drag state
  let pointerState = null; // { id, startX, startY, fromSquare, isTouch, dragging, pieceMesh, lastX, lastY, tiltX, tiltZ, targetSquare }
  let lastClickTime = 0;
  let lastClickDeck = -1;

  // On-demand render & software-WebGL afterDraw scheduler
  let frameId = 0;
  let renderBusy = false;
  let renderDirty = false;
  let lastTickTime = performance.now();
  let disposed = false;

  const raycaster = new THREE.Raycaster();

  function afterDraw(cb) {
    const gl = renderer.getContext();
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 75);
        }
      };
      frameId = window.setTimeout(poll, 5);
    } else {
      frameId = window.setTimeout(cb, 80);
    }
  }

  function requestRender() {
    if (disposed) return;
    if (renderBusy) {
      renderDirty = true;
      return;
    }
    renderBusy = true;
    frameId = requestAnimationFrame(() => {
      if (disposed) return;
      renderDirty = false;
      const now = performance.now();
      const dt = Math.min((now - lastTickTime) / 1000, 0.05);
      lastTickTime = now;

      const stillMoving = stepSimulation(dt, now);
      controls.update();
      renderer.render(scene, camera);

      const done = () => {
        renderBusy = false;
        if (renderDirty || stillMoving) requestRender();
      };
      if (isSoftwareGl) afterDraw(done);
      else done();
    });
  }

  controls.addEventListener('change', () => requestRender());
  controls.addEventListener('start', () => {
    camGoalPos = null;
    camGoalTarget = null;
  });

  // Live world position of any square using the deck's current (interpolating) position
  function liveSquareWorld(square, out = new THREE.Vector3()) {
    const sqInfo = layout.squares[square];
    if (!sqInfo) return out.set(0, 0, 0);
    const deckObj = deckObjects[sqInfo.deckId];
    return out.set(
      deckObj.group.position.x + sqInfo.localX,
      deckObj.group.position.y + 0.004,
      deckObj.group.position.z + sqInfo.localZ,
    );
  }

  function clearGroup(group, disposeGeo = false) {
    while (group.children.length > 0) {
      const child = group.children.pop();
      if (disposeGeo && child.geometry) child.geometry.dispose();
    }
  }

  function rebuildVisualOverlays() {
    clearGroup(markersGroup, false);
    clearGroup(sightlinesGroup, true);
    clearGroup(checkRaysGroup, true);
    if (!model) return;

    const { board, selected, destinations, lastMove, checkSquare, hints, sightlines } = model;

    // 1. Last move markers
    if (lastMove) {
      for (const sq of [lastMove.from, lastMove.to]) {
        const m = new THREE.Mesh(squareFrameGeo, matLastMove);
        liveSquareWorld(sq, m.position);
        m.position.y += 0.018;
        m.renderOrder = 3;
        m.userData.square = sq;
        markersGroup.add(m);
      }
    }

    // 2. Selected square frame
    if (selected !== null) {
      const m = new THREE.Mesh(squareFrameGeo, matSelected);
      liveSquareWorld(selected, m.position);
      m.position.y += 0.024;
      m.renderOrder = 4;
      m.userData.square = selected;
      markersGroup.add(m);
    }

    // 3. King in check frame + live 4D check attack beams
    if (checkSquare >= 0) {
      const m = new THREE.Mesh(squareFrameGeo, matCheck);
      liveSquareWorld(checkSquare, m.position);
      m.position.y += 0.028;
      m.renderOrder = 5;
      m.userData.square = checkSquare;
      markersGroup.add(m);

      const checkRays = findCheckRays(model.state, model.state.turn);
      for (const ray of checkRays) {
        addBeamCurve(checkRaysGroup, ray.squares, ray.isJump, matRayCheck, 0.036, true);
      }
    }

    // 4. Legal move medallions + volumetric 4D sightlines
    if (selected !== null && hints && destinations.size > 0) {
      const activeTarget = pointerState?.dragging ? pointerState.targetSquare : hoveredSquare;
      const movingPiece = board[selected];

      for (const dest of destinations) {
        const isCap = Boolean(board[dest]);
        if (isCap) {
          const capRing = new THREE.Mesh(ringCaptureGeo, matCapture);
          liveSquareWorld(dest, capRing.position);
          capRing.position.y += 0.024;
          capRing.renderOrder = 5;
          capRing.userData.square = dest;
          markersGroup.add(capRing);
        } else {
          const dot = new THREE.Mesh(dotLegalGeo, matLegalDot);
          liveSquareWorld(dest, dot.position);
          dot.position.y += 0.022;
          dot.renderOrder = 4;
          dot.userData.square = dest;
          markersGroup.add(dot);

          const halo = new THREE.Mesh(ringLegalGeo, matLegalDot);
          liveSquareWorld(dest, halo.position);
          halo.position.y += 0.02;
          halo.renderOrder = 4;
          halo.userData.square = dest;
          markersGroup.add(halo);
        }

        if (sightlines) {
          const isHoveredDest = dest === activeTarget;
          const { squares: wps, isJump } = moveWaypoints(selected, dest, movingPiece);
          const info = classifyMove(selected, dest, movingPiece);
          const mat = isHoveredDest
            ? matRayActive
            : info.kind === '3d' || info.kind === '4d' || info.kind === 'knight'
              ? matRayHyper
              : matRaySoft;
          const radius = isHoveredDest ? 0.044 : (info.kind === '3d' || info.kind === '4d' ? 0.025 : 0.021);
          addBeamCurve(sightlinesGroup, wps, isJump, mat, radius, isHoveredDest);
        }
      }
    }

    // Also show luminous last-move 4D arc when no piece is selected and sightlines are enabled
    if (selected === null && sightlines && lastMove) {
      const { squares: wps, isJump } = moveWaypoints(lastMove.from, lastMove.to, lastMove.piece);
      addBeamCurve(sightlinesGroup, wps, isJump, matRayHyper, 0.026, true);
    }

    // Dim non-participating decks subtly in Towers mode when a piece is selected
    const activeDeckIds = new Set();
    if (selected !== null && hints && layout.architecture === 'towers') {
      activeDeckIds.add(layout.squares[selected].deckId);
      for (const dest of destinations) activeDeckIds.add(layout.squares[dest].deckId);
    }
    for (const d of deckObjects) {
      const highlight = activeDeckIds.size === 0 || activeDeckIds.has(d.deckId);
      d.frame.material = layout.architecture === 'towers' ? mats.towerGlassFrame : mats.lacquerFrame;
      d.zPlaque.scale.setScalar(highlight ? 1.0 : 0.88);
    }
  }

  function addBeamCurve(targetGroup, squareSeq, isJump, material, radius, withWaypoints) {
    if (!squareSeq || squareSeq.length < 2) return;
    const pts = squareSeq.map(sq => {
      const p = liveSquareWorld(sq, new THREE.Vector3());
      p.y += 0.12;
      return p;
    });
    if (isJump) {
      const mid = pts[0].clone().lerp(pts[1], 0.5);
      mid.y += Math.min(2.6, pts[0].distanceTo(pts[1]) * 0.34 + 0.9);
      const curve = new THREE.QuadraticBezierCurve3(pts[0], mid, pts[1]);
      const tubeGeo = new THREE.TubeGeometry(curve, 18, radius, 6, false);
      const mesh = new THREE.Mesh(tubeGeo, material);
      mesh.renderOrder = 6;
      targetGroup.add(mesh);
    } else {
      const curve = pts.length === 2
        ? new THREE.LineCurve3(pts[0], pts[1])
        : new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.15);
      const segs = Math.max(8, (pts.length - 1) * 8);
      const tubeGeo = new THREE.TubeGeometry(curve, segs, radius, 6, false);
      const mesh = new THREE.Mesh(tubeGeo, material);
      mesh.renderOrder = 6;
      targetGroup.add(mesh);

      if (withWaypoints && pts.length > 2) {
        for (let i = 1; i < pts.length - 1; i++) {
          const node = new THREE.Mesh(waypointGeo.clone(), material);
          node.position.copy(pts[i]);
          node.renderOrder = 7;
          targetGroup.add(node);
        }
      }
    }
  }

  function updateArchitectureFurniture() {
    const isTowers = layout.architecture === 'towers';
    towersFurniture.visible = isTowers;
    tabletopFurniture.visible = !isTowers;

    const [aAxis, bAxis, cAxis, dAxis] = layout.axes;
    const labelsA = [0, 1, 2, 3].map(i => axisValue(aAxis, layout.flipped ? 3 - i : i));
    const labelsB = [0, 1, 2, 3].map(i => axisValue(bAxis, layout.flipped ? i : 3 - i));
    const stripMatA = getEdgeStripMat(labelsA).mat;
    const stripMatB = getEdgeStripMat(labelsB).mat;

    for (let s = 0; s < 4; s++) {
      const grp = layout.groups[s];
      const plaqueMat = getPlaqueMat(grp.label).mat;
      if (isTowers) {
        towerPedestals[s].position.set(grp.center[0], 0, grp.center[2]);
        towerPlaques[s].material = plaqueMat;
        const topDeckY = grp.decks[3].center[1];
        const colH = topDeckY - 0.12;
        for (const { col, cap } of towerColumns[s]) {
          col.scale.y = colH;
          col.position.y = 0.12 + colH / 2;
          cap.position.y = topDeckY + 0.03;
        }
      } else {
        tabletopTrays[s].position.set(grp.center[0], 0, grp.center[2]);
        tabletopPlaques[s].material = plaqueMat;
      }
    }

    for (const d of layout.decks) {
      const obj = deckObjects[d.id];
      obj.targetPos.set(d.center[0], d.center[1], d.center[2]);
      if (!obj.initialized) {
        obj.group.position.copy(obj.targetPos);
        obj.initialized = true;
      }
      obj.zPlaque.material = getPlaqueMat(AXES[cAxis] + axisValue(cAxis, d.level), '#ecd6a0').mat;
      obj.stripA.material = stripMatA;
      obj.stripB.material = stripMatB;
      obj.stripA.visible = Boolean(model?.coordinates);
      obj.stripB.visible = Boolean(model?.coordinates);

      // Update tile material style (smoked crystal glass in Towers, honed opaque marble in Tabletop)
      for (const tile of obj.tiles) {
        const light = tile.userData.isLight;
        tile.material = isTowers
          ? (light ? mats.tileLightGlass : mats.tileDarkGlass)
          : (light ? mats.tileLightOpaque : mats.tileDarkOpaque);
      }
      obj.riser.visible = !isTowers;
      if (!isTowers) {
        const riserH = Math.max(0.14, d.center[1] - 0.19);
        obj.riser.scale.y = riserH;
        obj.riser.position.y = -0.055 - riserH / 2;
      }
    }
  }

  function syncPiecesWithModel(prevBoard, nextBoard, lastMove, capturedLists) {
    // Detect single-move animation opportunity (human click, AI reply, or drag release)
    let animatedFrom = -1;
    let animatedTo = -1;
    if (prevBoard && lastMove && prevBoard[lastMove.from] && nextBoard[lastMove.to]) {
      let diffs = 0;
      for (let i = 0; i < 256; i++) {
        if (prevBoard[i] !== nextBoard[i]) diffs++;
      }
      if (diffs === 2 && prevBoard[lastMove.from] === lastMove.piece && nextBoard[lastMove.from] === 0) {
        animatedFrom = lastMove.from;
        animatedTo = lastMove.to;
      }
    }

    // Handle piece animation reuse when moving cleanly from -> to
    if (animatedFrom >= 0 && animatedTo >= 0 && activePieces.has(animatedFrom)) {
      const movingEntry = activePieces.get(animatedFrom);
      activePieces.delete(animatedFrom);

      // Remove captured piece at destination if present
      if (activePieces.has(animatedTo)) {
        const capEntry = activePieces.get(animatedTo);
        piecesRoot.remove(capEntry.mesh);
        activePieces.delete(animatedTo);
      }

      // If promotion occurred, replace mesh with promoted piece
      const newPieceCode = nextBoard[animatedTo];
      if (movingEntry.piece !== newPieceCode) {
        piecesRoot.remove(movingEntry.mesh);
        movingEntry.mesh = pieceFactory.buildPieceMesh(newPieceCode);
        piecesRoot.add(movingEntry.mesh);
        movingEntry.piece = newPieceCode;
      }

      movingEntry.square = animatedTo;
      const startPos = movingEntry.mesh.position.clone();
      const { squares: wps, isJump } = moveWaypoints(animatedFrom, animatedTo, lastMove.piece);
      const alreadyAtDest = startPos.distanceTo(liveSquareWorld(animatedTo, _vA)) < 0.28;
      if (!alreadyAtDest && !isSoftwareGl) {
        movingEntry.anim = {
          waypoints: wps,
          startPos,
          isJump,
          elapsed: 0,
          duration: isJump ? 0.44 : Math.min(0.46, 0.24 + (wps.length - 1) * 0.08),
        };
      } else {
        movingEntry.anim = null;
        liveSquareWorld(animatedTo, movingEntry.mesh.position);
        movingEntry.settleT = isSoftwareGl ? 0 : 1;
      }
      activePieces.set(animatedTo, movingEntry);
    }

    // Reconcile any remaining squares cleanly (handles Undo, Review, New Game, Practice, Promotion)
    for (const [sq, entry] of [...activePieces.entries()]) {
      if (nextBoard[sq] !== entry.piece) {
        piecesRoot.remove(entry.mesh);
        activePieces.delete(sq);
      }
    }
    for (let sq = 0; sq < 256; sq++) {
      const code = nextBoard[sq];
      if (!code) continue;
      if (!activePieces.has(sq)) {
        const mesh = pieceFactory.buildPieceMesh(code);
        liveSquareWorld(sq, mesh.position);
        piecesRoot.add(mesh);
        activePieces.set(sq, { mesh, piece: code, square: sq, anim: null, settleT: 0 });
      }
    }

    // Sync physical captured pieces in the recessed velvet brass rails
    while (capturedMeshes.length > 0) {
      capturesRoot.remove(capturedMeshes.pop());
    }
    if (capturedLists) {
      for (const side of [1, -1]) {
        const list = capturedLists[side] || [];
        list.forEach((pieceCode, idx) => {
          if (idx >= 16) return;
          const mesh = pieceFactory.buildPieceMesh(pieceCode);
          mesh.scale.setScalar(0.84);
          const [cx, cy, cz] = captureSlotPosition(layout.architecture, side, idx);
          mesh.position.set(cx, cy, cz);
          capturesRoot.add(mesh);
          capturedMeshes.push(mesh);
        });
      }
    }
  }

  function stepSimulation(dt, now) {
    let active = false;
    const dampAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-9.5 * dt);

    // 1. Subtle gentle title showcase orbit on GPU
    if (isTitleMode && !isSoftwareGl && !camGoalPos) {
      const angle = Math.sin(now * 0.00022) * 0.28;
      const aspect = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
      const base = defaultCameraPose(layout.architecture, aspect, true);
      const radius = Math.hypot(base.pos.x, base.pos.z);
      camera.position.x = Math.sin(angle + 0.26) * radius;
      camera.position.z = Math.cos(angle + 0.26) * radius;
      camera.position.y = base.pos.y + Math.sin(now * 0.00045) * 0.35;
      controls.target.copy(base.target);
      active = true;
    }

    // 2. Smooth camera glide transitions
    if (camGoalPos && camGoalTarget) {
      const camAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-7.5 * dt);
      camera.position.lerp(camGoalPos, camAlpha);
      controls.target.lerp(camGoalTarget, camAlpha);
      if (camera.position.distanceToSquared(camGoalPos) < 0.002 &&
          controls.target.distanceToSquared(camGoalTarget) < 0.002) {
        camera.position.copy(camGoalPos);
        controls.target.copy(camGoalTarget);
        camGoalPos = null;
        camGoalTarget = null;
      } else {
        active = true;
      }
    }

    // 3. Smooth 3D deck morphing (Towers <-> Tabletop, Spread, Flip, Axis swap)
    let decksMoved = false;
    for (const d of deckObjects) {
      if (d.group.position.distanceToSquared(d.targetPos) > 0.0001) {
        d.group.position.lerp(d.targetPos, dampAlpha);
        decksMoved = true;
        active = true;
      } else {
        d.group.position.copy(d.targetPos);
      }
    }

    // 4. Piece trajectories, landing settle, and carried-piece pendulum physics
    for (const entry of activePieces.values()) {
      const isDragged = pointerState?.dragging && pointerState.fromSquare === entry.square;
      if (isDragged) {
        // Damped pendulum tilt as piece moves through the air
        entry.mesh.rotation.x = THREE.MathUtils.damp(entry.mesh.rotation.x, pointerState.tiltX, 14, dt);
        entry.mesh.rotation.z = THREE.MathUtils.damp(entry.mesh.rotation.z, pointerState.tiltZ, 14, dt);
        pointerState.tiltX = THREE.MathUtils.damp(pointerState.tiltX, 0, 10, dt);
        pointerState.tiltZ = THREE.MathUtils.damp(pointerState.tiltZ, 0, 10, dt);
        if (entry.mesh.userData.shadowMesh) entry.mesh.userData.shadowMesh.visible = false;
        active = true;
        continue;
      }

      if (entry.mesh.userData.shadowMesh) entry.mesh.userData.shadowMesh.visible = true;
      entry.mesh.rotation.x = THREE.MathUtils.damp(entry.mesh.rotation.x, 0, 14, dt);
      entry.mesh.rotation.z = THREE.MathUtils.damp(entry.mesh.rotation.z, 0, 14, dt);

      if (entry.anim) {
        entry.anim.elapsed += dt;
        const u = Math.min(1, entry.anim.elapsed / entry.anim.duration);
        const ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        const wps = entry.anim.waypoints;
        if (entry.anim.isJump || wps.length <= 2) {
          liveSquareWorld(entry.square, _vB);
          entry.mesh.position.lerpVectors(entry.anim.startPos, _vB, ease);
          const arc = entry.anim.isJump ? 1.75 : 0.42;
          entry.mesh.position.y += Math.sin(u * Math.PI) * arc;
        } else {
          // Multi-square 4D slider interpolation along exact collinear waypoints
          const totalSegs = wps.length - 1;
          const scaled = ease * totalSegs;
          const segIdx = Math.min(totalSegs - 1, Math.floor(scaled));
          const localT = scaled - segIdx;
          if (segIdx === 0) _vA.copy(entry.anim.startPos);
          else liveSquareWorld(wps[segIdx], _vA);
          liveSquareWorld(wps[segIdx + 1], _vB);
          entry.mesh.position.lerpVectors(_vA, _vB, localT);
          entry.mesh.position.y += Math.sin(u * Math.PI) * 0.34;
        }
        if (u >= 1) {
          entry.anim = null;
          entry.settleT = 1;
          liveSquareWorld(entry.square, entry.mesh.position);
        }
        active = true;
      } else {
        liveSquareWorld(entry.square, _vC);
        if (entry.settleT > 0) {
          entry.settleT = Math.max(0, entry.settleT - dt * 5.5);
          const bounce = Math.sin(entry.settleT * Math.PI) * 0.08;
          _vC.y += bounce;
          active = true;
        }
        if (entry.mesh.position.distanceToSquared(_vC) > 0.0001) {
          entry.mesh.position.lerp(_vC, dampAlpha);
          active = true;
        } else {
          entry.mesh.position.copy(_vC);
        }
      }
    }

    // Keep markers and sightlines synchronized while decks morph
    if (decksMoved) {
      rebuildVisualOverlays();
    } else if (markersGroup.children.length > 0) {
      for (const m of markersGroup.children) {
        if (m.userData.square != null) {
          liveSquareWorld(m.userData.square, _vA);
          m.position.x = _vA.x;
          m.position.z = _vA.z;
        }
      }
    }

    return active;
  }

  // --- Precision Raycasting (Multi-Tier Smart Preference for Crystal Towers) ---
  function updateNdc(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    return true;
  }

  function hitToSquare(hit) {
    const { deckId, slice, level } = hit.object.userData;
    const deckObj = deckObjects[deckId];
    const localX = hit.point.x - deckObj.group.position.x;
    const localZ = hit.point.z - deckObj.group.position.z;
    const rawA = Math.floor(localX + 2);
    const rawB = Math.floor(2 - localZ);
    if (rawA < 0 || rawA > 3 || rawB < 0 || rawB > 3) return null;
    const a = layout.flipped ? 3 - rawA : rawA;
    const b = layout.flipped ? 3 - rawB : rawB;
    const [aAxis, bAxis, cAxis, dAxis] = layout.axes;
    const pos4 = [0, 0, 0, 0];
    pos4[aAxis] = a;
    pos4[bAxis] = b;
    pos4[cAxis] = level;
    pos4[dAxis] = slice;
    const sq = pos4[0] + 4 * pos4[1] + 16 * pos4[2] + 64 * pos4[3];
    return { square: sq, deckId, point: hit.point };
  }

  function pickSquareAt(clientX, clientY, { preferLegal = false } = {}) {
    if (!model || !updateNdc(clientX, clientY)) return null;
    raycaster.setFromCamera(_ndc, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (!hits.length) return null;

    const candidates = hits.map(hitToSquare).filter(Boolean);
    if (!candidates.length) return null;

    // In Crystal Towers mode, a ray can pierce multiple stacked transparent decks.
    // 1. If a piece is selected or dragged and a legal destination lies on the ray, snap to it first!
    if (preferLegal && model.destinations.size > 0) {
      const legalHit = candidates.find(c => model.destinations.has(c.square));
      if (legalHit) return legalHit;
    }
    // 2. When hovering/picking fresh (not dragging), prefer a deck on the ray that has a movable piece!
    if (!preferLegal && model.selected === null) {
      const ownPieceHit = candidates.find(c => Math.sign(model.board[c.square]) === model.state.turn);
      if (ownPieceHit) return ownPieceHit;
      const anyPieceHit = candidates.find(c => model.board[c.square] !== 0);
      if (anyPieceHit) return anyPieceHit;
    }
    return candidates[0];
  }

  function setHover(square) {
    if (hoveredSquare === square) return;
    hoveredSquare = square;
    if (square !== null && !isTitleMode) {
      liveSquareWorld(square, hoverReticle.position);
      hoverReticle.position.y += 0.032;
      hoverReticle.visible = true;
    } else {
      hoverReticle.visible = false;
    }
    renderer.domElement.style.cursor = pointerState?.dragging
      ? 'grabbing'
      : square !== null
        ? 'pointer'
        : 'grab';
    callbacks.onHover?.(square);
    if (model?.selected !== null && model?.sightlines) {
      rebuildVisualOverlays();
    }
    requestRender();
  }

  function positionDraggedPiece(clientX, clientY) {
    if (!pointerState?.dragging) return;
    const hit = pickSquareAt(clientX, clientY, { preferLegal: true });
    const prevTarget = pointerState.targetSquare;
    const nextTarget = hit ? hit.square : null;
    pointerState.targetSquare = nextTarget;

    const entry = activePieces.get(pointerState.fromSquare);
    if (!entry) return;

    const liftHeight = pointerState.isTouch ? 1.25 : 0.72;
    const isLegal = nextTarget !== null && model.destinations.has(nextTarget);

    if (hit) {
      if (isLegal) {
        // Subtle magnetic snap right over the legal square center!
        liveSquareWorld(nextTarget, _vA);
        entry.mesh.position.set(_vA.x, _vA.y + liftHeight, _vA.z);
        dragPlumb.position.set(_vA.x, _vA.y + 0.02, _vA.z);
        dragPlumb.scale.y = liftHeight - 0.02;
        dragPlumb.visible = true;
        dragDropRing.position.set(_vA.x, _vA.y + 0.032, _vA.z);
        dragDropRing.visible = true;
      } else {
        entry.mesh.position.set(hit.point.x, hit.point.y + liftHeight, hit.point.z);
        dragPlumb.position.set(hit.point.x, hit.point.y + 0.02, hit.point.z);
        dragPlumb.scale.y = liftHeight - 0.02;
        dragPlumb.visible = true;
        dragDropRing.visible = false;
      }
    } else if (updateNdc(clientX, clientY)) {
      // Glide smoothly in empty space at the height of the origin deck
      const originY = liveSquareWorld(pointerState.fromSquare, _vA).y;
      _plane.constant = -(originY + liftHeight);
      raycaster.setFromCamera(_ndc, camera);
      if (raycaster.ray.intersectPlane(_plane, _hitPt)) {
        entry.mesh.position.copy(_hitPt);
      }
      dragPlumb.visible = false;
      dragDropRing.visible = false;
    }

    if (nextTarget !== prevTarget) {
      if (isLegal) callbacks.onHoverLegal?.(nextTarget);
      setHover(nextTarget);
    }
    requestRender();
  }

  function cancelDrag() {
    if (!pointerState) return;
    const wasDragging = pointerState.dragging;
    const fromSq = pointerState.fromSquare;
    pointerState = null;
    controls.enabled = true;
    dragPlumb.visible = false;
    dragDropRing.visible = false;
    renderer.domElement.style.cursor = 'grab';
    if (wasDragging) {
      const entry = activePieces.get(fromSq);
      if (entry) entry.settleT = 0.6;
      callbacks.onCancelGrab?.();
      requestRender();
    }
  }

  // --- Pointer Event Listeners (Mouse & Touch Unified) ---
  const el = renderer.domElement;

  function onPointerDown(event) {
    if (isTitleMode) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    if (pointerState) return; // Multi-touch pinch/pan handled cleanly by OrbitControls

    const preferLegal = model?.selected !== null;
    const hit = pickSquareAt(event.clientX, event.clientY, { preferLegal });
    if (!hit) return;

    const sq = hit.square;
    const canGrab = Boolean(callbacks.canGrab?.(sq));
    pointerState = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      fromSquare: sq,
      deckId: hit.deckId,
      isTouch: event.pointerType === 'touch' || event.pointerType === 'pen',
      canGrab,
      dragging: false,
      tiltX: 0,
      tiltZ: 0,
      targetSquare: sq,
    };

    if (canGrab) {
      // Temporarily lock OrbitControls while we decide if this is a piece tap or physical piece drag
      controls.enabled = false;
      el.setPointerCapture?.(event.pointerId);
    }
  }

  function onPointerMove(event) {
    if (isTitleMode) return;
    if (!pointerState) {
      if (event.pointerType !== 'touch') {
        const hit = pickSquareAt(event.clientX, event.clientY, { preferLegal: model?.selected !== null });
        setHover(hit ? hit.square : null);
      }
      return;
    }
    if (event.pointerId !== pointerState.id) {
      // Second finger arrived -> cancel piece drag and hand over to OrbitControls pinch/pan
      if (pointerState.dragging) cancelDrag();
      else {
        pointerState = null;
        controls.enabled = true;
      }
      return;
    }

    const dist = Math.hypot(event.clientX - pointerState.startX, event.clientY - pointerState.startY);
    if (!pointerState.dragging) {
      if (!pointerState.canGrab) return;
      if (dist > 6) {
        pointerState.dragging = true;
        const ok = callbacks.onGrab?.(pointerState.fromSquare);
        if (ok === false) {
          pointerState = null;
          controls.enabled = true;
          return;
        }
        el.style.cursor = 'grabbing';
        positionDraggedPiece(event.clientX, event.clientY);
      }
      return;
    }

    const dx = event.clientX - pointerState.lastX;
    const dy = event.clientY - pointerState.lastY;
    pointerState.lastX = event.clientX;
    pointerState.lastY = event.clientY;
    // Velocity-based pendulum tilt (capped subtly for physical elegance)
    pointerState.tiltZ = THREE.MathUtils.clamp(-dx * 0.014, -0.32, 0.32);
    pointerState.tiltX = THREE.MathUtils.clamp(dy * 0.014, -0.32, 0.32);

    positionDraggedPiece(event.clientX, event.clientY);
  }

  function onPointerUp(event) {
    if (!pointerState || event.pointerId !== pointerState.id) return;
    const st = pointerState;
    pointerState = null;
    controls.enabled = true;
    if (el.hasPointerCapture?.(event.pointerId)) {
      el.releasePointerCapture(event.pointerId);
    }
    dragPlumb.visible = false;
    dragDropRing.visible = false;
    el.style.cursor = 'grab';

    if (st.dragging) {
      const hit = pickSquareAt(event.clientX, event.clientY, { preferLegal: true });
      const dest = hit ? hit.square : null;
      callbacks.onDrop?.(st.fromSquare, dest);
      requestRender();
      return;
    }

    const dist = Math.hypot(event.clientX - st.startX, event.clientY - st.startY);
    if (dist <= 7) {
      // Check for double-click on empty deck to smoothly glide-zoom into that tower/deck
      const now = performance.now();
      if (now - lastClickTime < 320 && lastClickDeck === st.deckId && model?.board[st.fromSquare] === 0 && model?.selected === null) {
        focusDeck(st.deckId);
        lastClickTime = 0;
        return;
      }
      lastClickTime = now;
      lastClickDeck = st.deckId;
      callbacks.onPick?.(st.fromSquare);
    }
  }

  function onPointerLeave() {
    if (!pointerState) setHover(null);
  }

  function onContextLost(e) {
    e.preventDefault();
  }

  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('pointercancel', cancelDrag);
  el.addEventListener('pointerleave', onPointerLeave);
  el.addEventListener('webglcontextlost', onContextLost, false);

  function focusDeck(deckId) {
    const deck = deckObjects[deckId];
    if (!deck) return;
    const p = deck.targetPos;
    camGoalTarget = new THREE.Vector3(p.x, p.y + 0.35, p.z);
    camGoalPos = new THREE.Vector3(p.x + 2.2, p.y + 7.2, p.z + 8.6);
    requestRender();
  }

  function focusSquare(square) {
    const sqInfo = layout.squares[square];
    if (!sqInfo) return;
    const p = liveSquareWorld(square, new THREE.Vector3());
    camGoalTarget = new THREE.Vector3(p.x, p.y + 0.35, p.z);
    camGoalPos = new THREE.Vector3(p.x + 1.8, p.y + 6.4, p.z + 7.6);
    requestRender();
  }

  function fitCamera(immediate = false) {
    const aspect = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
    const pose = defaultCameraPose(layout.architecture, aspect, isTitleMode);
    if (immediate || isSoftwareGl) {
      camGoalPos = null;
      camGoalTarget = null;
      camera.position.copy(pose.pos);
      controls.target.copy(pose.target);
      controls.update();
    } else {
      camGoalPos = pose.pos.clone();
      camGoalTarget = pose.target.clone();
    }
    requestRender();
  }

  function rotateCamera(deltaYaw) {
    camGoalPos = null;
    camGoalTarget = null;
    const offset = camera.position.clone().sub(controls.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), deltaYaw);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    requestRender();
  }

  function zoomCamera(factor) {
    camGoalPos = null;
    camGoalTarget = null;
    const offset = camera.position.clone().sub(controls.target);
    const dist = THREE.MathUtils.clamp(offset.length() / factor, controls.minDistance, controls.maxDistance);
    offset.setLength(dist);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    requestRender();
  }

  let lastAspect = initW / initH;
  function handleResize() {
    const w = Math.max(container.clientWidth || window.innerWidth, 1);
    const h = Math.max(container.clientHeight || window.innerHeight, 1);
    const nextAspect = w / h;
    camera.aspect = nextAspect;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    if (Math.abs(nextAspect - lastAspect) / Math.max(lastAspect, 0.1) > 0.22) {
      lastAspect = nextAspect;
      fitCamera(true);
      return;
    }
    lastAspect = nextAspect;
    requestRender();
  }

  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);

  return {
    isSoftwareGl,
    setTitleMode(active) {
      const changed = isTitleMode !== Boolean(active);
      isTitleMode = Boolean(active);
      controls.enabled = !isTitleMode;
      if (changed) fitCamera(isSoftwareGl);
      else requestRender();
    },
    update(nextModel) {
      const prevBoard = model?.board || null;
      const archChanged = prevArchitecture !== null && prevArchitecture !== nextModel.architecture;
      const axesKey = nextModel.axes.join(',');
      const geomChanged = archChanged || prevAxesKey !== axesKey || prevFlipped !== nextModel.flipped || layout.deckSpread !== nextModel.deckSpread;

      model = nextModel;
      layout = computeLayout3D({
        architecture: nextModel.architecture,
        axes: nextModel.axes,
        flipped: nextModel.flipped,
        deckSpread: nextModel.deckSpread,
      });

      if (geomChanged || prevArchitecture === null) {
        updateArchitectureFurniture();
      }
      if (archChanged) {
        fitCamera(false);
      }

      prevArchitecture = nextModel.architecture;
      prevAxesKey = axesKey;
      prevFlipped = nextModel.flipped;

      syncPiecesWithModel(prevBoard, nextModel.board, nextModel.lastMove, nextModel.captured);
      rebuildVisualOverlays();
      requestRender();
    },
    fitCamera,
    focusSquare,
    rotateCamera,
    zoomCamera,
    cancelDrag,
    getSquareScreenPoint(square) {
      if (!layout.squares[square]) return null;
      const p = liveSquareWorld(square, new THREE.Vector3());
      p.project(camera);
      if (p.z < -1 || p.z > 1) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      return {
        x: rect.left + ((p.x + 1) * 0.5) * rect.width,
        y: rect.top + ((-p.y + 1) * 0.5) * rect.height,
      };
    },
    destroy() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', cancelDrag);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      clearGroup(sightlinesGroup, true);
      clearGroup(checkRaysGroup, true);
      plaqueCache.forEach(({ tex, mat }) => { tex.dispose(); mat.dispose(); });
      edgeStripCache.forEach(({ tex, mat }) => { tex.dispose(); mat.dispose(); });
      floorTex.dispose();
      floorMat.dispose();
      floorGeo.dispose();
      pieceFactory.dispose();
      mats.dispose();
      envRT.dispose();
      renderer.dispose();
      if (el.parentNode === container) container.removeChild(el);
    },
  };
}
