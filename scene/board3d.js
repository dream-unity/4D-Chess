import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  AXES,
  axisValue,
  computeLayout3D,
  captureSlotPosition,
  classifyMove,
  moveWaypoints,
  findCheckRays,
} from '../geometry4d.js';
import {
  createStudioEnvironment,
  createMaterialLibrary,
  createDeckShaderMaterial,
  createSightlineShaderMaterial,
  makeMonolithPlaqueTexture,
  makeEdgeStripTexture,
  makeStudioFloorTexture,
} from './materials.js';
import { createPieceFactory } from './pieces3d.js';

// Scratch vectors/matrices outside render loop (zero per-frame GC).
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hitPt = new THREE.Vector3();
const _dummy = new THREE.Object3D();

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

/**
 * Chamfered optical crystal / honed stone deck slab geometry.
 * Top flat playing surface sits cleanly at y = 0.000; beveled perimeter spans [-2.12, 2.12].
 */
function createBeveledDeckGeometry() {
  const half = 2.09;
  const r = 0.08;
  const s = new THREE.Shape();
  s.moveTo(-half + r, -half);
  s.lineTo(half - r, -half);
  s.quadraticCurveTo(half, -half, half, -half + r);
  s.lineTo(half, half - r);
  s.quadraticCurveTo(half, half, half - r, half);
  s.lineTo(-half + r, half);
  s.quadraticCurveTo(-half, half, -half, half - r);
  s.lineTo(-half, -half + r);
  s.quadraticCurveTo(-half, -half, -half + r, -half);

  const depth = 0.056;
  const bevel = 0.026;
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  // Top face sits at z = depth + bevel before rotateX -> y = depth + bevel after rotateX
  geo.translate(0, -(depth + bevel), 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a genuinely recessed 3D mitered velvet capture coffer (4 beveled walnut/bronze walls + sunken velvet floor).
 */
function createRecessedCoffer(w, d, wallH, wallT, mats, receiveShadow) {
  const g = new THREE.Group();

  // Sunken emerald velvet basin floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(w - wallT * 1.4, 0.03, d - wallT * 1.4), mats.captureVelvet);
  floor.position.y = 0.015;
  floor.receiveShadow = receiveShadow;
  g.add(floor);

  // Subtle brass floor divider strip down the center
  const isWide = w >= d;
  const div = new THREE.Mesh(
    new THREE.BoxGeometry(isWide ? w - wallT * 2.4 : 0.024, 0.016, isWide ? 0.024 : d - wallT * 2.4),
    mats.darkBrassTrim,
  );
  div.position.y = 0.032;
  g.add(div);

  // 4 physical mitered dark-walnut walls with brushed-brass cap molding
  const walls = [
    [w, wallH, wallT, 0, wallH * 0.5, -d * 0.5 + wallT * 0.5],
    [w, wallH, wallT, 0, wallH * 0.5, d * 0.5 - wallT * 0.5],
    [wallT, wallH, d - wallT * 2, -w * 0.5 + wallT * 0.5, wallH * 0.5, 0],
    [wallT, wallH, d - wallT * 2, w * 0.5 - wallT * 0.5, wallH * 0.5, 0],
  ];
  for (const [bw, bh, bd, px, py, pz] of walls) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mats.walnut);
    wall.position.set(px, py, pz);
    wall.receiveShadow = receiveShadow;
    g.add(wall);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.014, 0.022, bd + 0.014), mats.brassTrim);
    cap.position.set(px, bh + 0.008, pz);
    g.add(cap);
  }
  return g;
}

function defaultCameraPose(architecture, aspect, isTitle = false, preset = 'gallery') {
  const safeAspect = Math.max(0.38, aspect || 1.6);
  const vFovRad = (36 * Math.PI) / 180;
  const tanHalfV = Math.tan(vFovRad / 2);
  const tanHalfH = tanHalfV * safeAspect;

  if (architecture === 'towers') {
    const halfSpanX = isTitle ? 15.8 : 13.6;
    const minDistForWidth = halfSpanX / tanHalfH + 4.8;
    if (isTitle && safeAspect >= 1.05) {
      const dist = Math.max(25.6, minDistForWidth);
      return {
        pos: new THREE.Vector3(4.2, dist * 0.43, dist * 0.94),
        target: new THREE.Vector3(-2.8, 2.55, 0.25),
      };
    }
    const dist = Math.max(24.0, minDistForWidth);
    if (preset === 'white') {
      return {
        pos: new THREE.Vector3(-dist * 0.34, dist * 0.42, dist * 0.88),
        target: new THREE.Vector3(0, 2.75, 0.2),
      };
    }
    if (preset === 'top') {
      return {
        pos: new THREE.Vector3(0, dist * 0.94, dist * 0.50),
        target: new THREE.Vector3(0, 1.9, 0.4),
      };
    }
    return {
      pos: new THREE.Vector3(0, dist * 0.53, dist * 0.93),
      target: new THREE.Vector3(0, 2.75, 0.3),
    };
  }

  // Grand Tabletop panoramic elevation (completely clear of bottom dock)
  const minDistForWidth = 14.5 / tanHalfH + 6.4;
  const dist = Math.max(32.8, minDistForWidth);
  if (preset === 'white') {
    return {
      pos: new THREE.Vector3(-dist * 0.28, dist * 0.68, dist * 0.72),
      target: new THREE.Vector3(0, 0.1, 1.4),
    };
  }
  if (preset === 'top') {
    return {
      pos: new THREE.Vector3(0, dist * 0.98, dist * 0.24),
      target: new THREE.Vector3(0, 0.1, 0.8),
    };
  }
  return {
    pos: new THREE.Vector3(0, dist * 0.77, dist * 0.69),
    target: new THREE.Vector3(0, 0.1, 1.85),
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
  renderer.toneMappingExposure = 1.08;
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
  scene.background = new THREE.Color(0x060c10);
  scene.fog = new THREE.FogExp2(0x060c10, 0.0082);

  // Bespoke Dark-Gallery Studio HDR Environment (zero washed-out white glare!)
  const envRT = createStudioEnvironment(renderer);
  scene.environment = envRT.texture;

  const initW = Math.max(container.clientWidth || window.innerWidth, 300);
  const initH = Math.max(container.clientHeight || window.innerHeight, 300);
  const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.2, 220);
  const initialPose = defaultCameraPose('towers', initW / initH, true);
  camera.position.copy(initialPose.pos);
  renderer.setSize(initW, initH, false);

  // GPU-only Selective Optical Bloom Pipeline (zero overhead on software GL)
  let composer = null;
  let bloomPass = null;
  if (!isSoftwareGl) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.24, 0.42, 0.86);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(initialPose.target);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.075;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.95;
  controls.panSpeed = 0.85;
  controls.minDistance = 6.2;
  controls.maxDistance = 88;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = Math.PI * 0.488;
  controls.update();

  // --- Sculptural 3-Point Gallery Lighting (No RectAreaLight shader tax!) ---
  const hemi = new THREE.HemisphereLight(0x9fc2d0, 0x1a130e, 0.56);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffebd0, 1.85);
  keyLight.position.set(-15, 27, 15);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 5;
    keyLight.shadow.camera.far = 68;
    const d = 17;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.024;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7ac6d8, 0.95);
  rimLight.position.set(16, 15, -18);
  scene.add(rimLight);

  const warmFill = new THREE.DirectionalLight(0xd9e8ee, 0.58);
  warmFill.position.set(16, 12, 18);
  scene.add(warmFill);

  // Seamless radial-faded dark studio floor spotlight (zero horizon cliff)
  const floorGeo = new THREE.PlaneGeometry(80, 80);
  floorGeo.rotateX(-Math.PI / 2);
  const floorTex = makeStudioFloorTexture();
  const floorMat = new THREE.MeshBasicMaterial({
    map: floorTex,
    transparent: true,
    depthWrite: false,
  });
  const studioFloor = new THREE.Mesh(floorGeo, floorMat);
  studioFloor.position.y = -0.84;
  scene.add(studioFloor);

  const mats = createMaterialLibrary(renderer, isSoftwareGl);
  const pieceFactory = createPieceFactory(mats, !isSoftwareGl);

  // --- Architectural Furniture Groups ---
  const towersFurniture = new THREE.Group();
  const tabletopFurniture = new THREE.Group();
  scene.add(towersFurniture);
  scene.add(tabletopFurniture);

  const plaqueCache = new Map();
  function getPlaqueMat(text, compact = false) {
    const key = `${text}|${compact ? 1 : 0}`;
    if (plaqueCache.has(key)) return plaqueCache.get(key);
    const tex = makeMonolithPlaqueTexture(text, mats.maxAniso, { compact });
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.32,
      metalness: 0.38,
      envMapIntensity: 1.1,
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
      opacity: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    edgeStripCache.set(key, { tex, mat });
    return edgeStripCache.get(key);
  }

  // =========================================================================
  // 1. SCULPTURAL CANTILEVERED TOWERS FURNITURE (Zero Front Corner Bars!)
  // =========================================================================
  // Stepped dark-basalt architectural sub-base
  const towerSubPlinth = new THREE.Mesh(new THREE.BoxGeometry(23.6, 0.34, 9.6), mats.basaltStone);
  towerSubPlinth.position.set(0, -0.66, 0.85);
  towersFurniture.add(towerSubPlinth);

  // Main ebonized dark walnut gallery monolith table (top surface cleanly at y = -0.02)
  const towerPlinth = new THREE.Mesh(new THREE.BoxGeometry(24.6, 0.50, 10.6), mats.walnut);
  towerPlinth.position.set(0, -0.27, 0.85);
  towerPlinth.receiveShadow = !isSoftwareGl;
  towersFurniture.add(towerPlinth);

  // Perimeter brushed-bronze architectural skirt band cleanly beneath top walnut face
  const towerPlinthBronze = new THREE.Mesh(new THREE.BoxGeometry(24.78, 0.055, 10.78), mats.brassTrim);
  towerPlinthBronze.position.set(0, -0.075, 0.85);
  towersFurniture.add(towerPlinthBronze);

  // Recessed satin-brass hairline inlay framing the walnut surface
  for (const zEdge of [0.85 - 5.04, 0.85 + 5.04]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(24.1, 0.008, 0.036), mats.darkBrassTrim);
    bar.position.set(0, -0.017, zEdge);
    towersFurniture.add(bar);
  }
  for (const xEdge of [-12.03, 12.03]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.008, 10.12), mats.darkBrassTrim);
    bar.position.set(xEdge, -0.017, 0.85);
    towersFurniture.add(bar);
  }

  // Two genuine 3D recessed mitered velvet capture coffers along the front apron
  for (const sideSign of [-1, 1]) {
    const coffer = createRecessedCoffer(8.05, 1.92, 0.145, 0.14, mats, !isSoftwareGl);
    coffer.position.set(sideSign * 5.9, -0.02, 4.72);
    towersFurniture.add(coffer);
  }

  // 4 Sculptural Rear-Cantilevered Tower Spines (100% unobstructed front & sides!)
  const towerPedestals = [];
  const towerSpines = [];
  const towerPlaques = [];
  const spineGeo = new THREE.BoxGeometry(0.14, 1, 0.22);
  const spineTrimGeo = new THREE.BoxGeometry(0.05, 1, 0.25);
  const bridgeGeo = new THREE.BoxGeometry(2.96, 0.11, 0.26);
  const armGeo = new THREE.BoxGeometry(0.095, 0.068, 2.55);
  const wPlaqueGeo = new THREE.PlaneGeometry(1.36, 0.50);

  for (let s = 0; s < 4; s++) {
    const pedGroup = new THREE.Group();

    // Sleek dark-basalt stepped monolith pedestal
    const pedBase = new THREE.Mesh(new THREE.BoxGeometry(4.56, 0.18, 4.62), mats.basaltStone);
    pedBase.position.y = 0.07;
    pedBase.receiveShadow = !isSoftwareGl;
    pedGroup.add(pedBase);

    const pedCollar = new THREE.Mesh(new THREE.BoxGeometry(4.64, 0.032, 4.70), mats.darkBrassTrim);
    pedCollar.position.y = 0.145;
    pedGroup.add(pedCollar);

    // Flush angled blackened-bronze W-monolith inlay set cleanly into front chamfer
    const plaqueBezel = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.56, 0.09), mats.blackenedBronze);
    plaqueBezel.position.set(0, 0.09, 2.46);
    plaqueBezel.rotation.x = -0.66;
    pedGroup.add(plaqueBezel);

    const plaqueFace = new THREE.Mesh(wPlaqueGeo, getPlaqueMat(`W${s + 1}`).mat);
    plaqueFace.position.set(0, 0.112, 2.502);
    plaqueFace.rotation.x = -0.66;
    pedGroup.add(plaqueFace);
    towerPlaques.push(plaqueFace);

    // Sculpted rear twin architectural spine (sits behind decks at z = -2.28 — ZERO front bars!)
    const spinePosts = [];
    for (const sx of [-1.34, 1.34]) {
      const post = new THREE.Mesh(spineGeo, mats.blackenedBronze);
      post.position.set(sx, 3.0, -2.28);
      pedGroup.add(post);

      const flute = new THREE.Mesh(spineTrimGeo, mats.brassTrim);
      flute.position.set(sx, 3.0, -2.24);
      pedGroup.add(flute);

      spinePosts.push({ post, flute });
    }

    const crownBridge = new THREE.Mesh(bridgeGeo, mats.blackenedBronze);
    crownBridge.position.set(0, 6.2, -2.28);
    pedGroup.add(crownBridge);

    const crownTrim = new THREE.Mesh(new THREE.BoxGeometry(3.04, 0.035, 0.29), mats.brassTrim);
    crownTrim.position.set(0, 6.26, -2.28);
    pedGroup.add(crownTrim);

    // 4 pairs of machined brass cantilever support arms that glide synchronously with Z1–Z4 decks (including Deck-Peek!)
    const deckArms = [];
    for (let l = 0; l < 4; l++) {
      const armPair = new THREE.Group();
      for (const sx of [-1.34, 1.34]) {
        const arm = new THREE.Mesh(armGeo, mats.darkBrassTrim);
        arm.position.set(sx, -0.118, -1.02);
        armPair.add(arm);

        const collar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.30), mats.brassTrim);
        collar.position.set(sx, -0.10, -2.28);
        armPair.add(collar);
      }
      pedGroup.add(armPair);
      deckArms.push(armPair);
    }

    towerSpines.push({ spinePosts, crownBridge, crownTrim, deckArms });
    towerPedestals.push(pedGroup);
    towersFurniture.add(pedGroup);
  }

  // =========================================================================
  // 2. GRAND TERRACED WALNUT & MARBLE TABLETOP FURNITURE
  // =========================================================================
  const grandSub = new THREE.Mesh(new THREE.BoxGeometry(24.4, 0.36, 21.8), mats.basaltStone);
  grandSub.position.set(0, -0.74, 0);
  tabletopFurniture.add(grandSub);

  const grandBase = new THREE.Mesh(new THREE.BoxGeometry(25.6, 0.62, 23.0), mats.walnut);
  grandBase.position.set(0, -0.33, 0);
  grandBase.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandBase);

  const grandBrass = new THREE.Mesh(new THREE.BoxGeometry(25.8, 0.06, 23.2), mats.brassTrim);
  grandBrass.position.set(0, -0.085, 0);
  tabletopFurniture.add(grandBrass);

  const grandField = new THREE.Mesh(new THREE.BoxGeometry(20.5, 0.04, 21.5), mats.basaltStone);
  grandField.position.set(0, -0.015, 0);
  grandField.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandField);

  // Genuine 3D recessed mitered velvet capture coffers on left & right wings
  for (const sideSign of [-1, 1]) {
    const coffer = createRecessedCoffer(1.96, 10.7, 0.145, 0.14, mats, !isSoftwareGl);
    coffer.position.set(sideSign * 11.6, -0.02, 0);
    tabletopFurniture.add(coffer);
  }

  const tabletopTrays = [];
  const tabletopPlaques = [];
  for (let s = 0; s < 4; s++) {
    const trayGroup = new THREE.Group();
    const trayBody = new THREE.Mesh(new THREE.BoxGeometry(9.45, 0.20, 9.85), mats.walnut);
    trayBody.position.y = 0.09;
    trayBody.receiveShadow = !isSoftwareGl;
    trayGroup.add(trayBody);

    const trayRim = new THREE.Mesh(new THREE.BoxGeometry(9.55, 0.04, 9.95), mats.darkBrassTrim);
    trayRim.position.y = 0.145;
    trayGroup.add(trayRim);

    const trayWell = new THREE.Mesh(new THREE.BoxGeometry(9.12, 0.03, 9.50), mats.basaltStone);
    trayWell.position.y = 0.186;
    trayGroup.add(trayWell);

    const tPlaque = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.56), getPlaqueMat(`W${s + 1}`).mat);
    tPlaque.position.set(0, 0.215, 4.86);
    tPlaque.rotation.x = -Math.PI / 2 + 0.12;
    trayGroup.add(tPlaque);
    tabletopPlaques.push(tPlaque);

    tabletopTrays.push(trayGroup);
    tabletopFurniture.add(trayGroup);
  }

  // =========================================================================
  // 3. 16 SHARED CUSTOM-SHADER BEVELED DECKS (1 Draw Call Each = 16 Total!)
  // =========================================================================
  const decksRoot = new THREE.Group();
  scene.add(decksRoot);

  const deckObjects = [];
  const beveledDeckGeo = createBeveledDeckGeometry();
  const zPlaqueGeo = new THREE.PlaneGeometry(0.62, 0.28);
  const edgeStripGeo = new THREE.PlaneGeometry(3.92, 0.36);
  edgeStripGeo.rotateX(-Math.PI / 2);

  for (let deckId = 0; deckId < 16; deckId++) {
    const slice = Math.floor(deckId / 4);
    const level = deckId % 4;
    const deckGroup = new THREE.Group();
    deckGroup.userData = { deckId, slice, level };

    const deckMat = createDeckShaderMaterial((slice + level) & 1);
    const slab = new THREE.Mesh(beveledDeckGeo, deckMat);
    slab.renderOrder = 0;
    deckGroup.add(slab);

    // Sculpted walnut terrace riser visible only in Grand Tabletop mode
    const riser = new THREE.Mesh(new THREE.BoxGeometry(4.06, 1.0, 4.06), mats.walnut);
    riser.position.y = -0.56;
    riser.visible = false;
    deckGroup.add(riser);

    // Sleek edge-mounted Z-level brushed-bronze medallion tucked BELOW top face (zero piece occlusion!)
    const zPlaque = new THREE.Mesh(zPlaqueGeo, getPlaqueMat(`Z${level + 1}`, true).mat);
    zPlaque.position.set(-1.76, -0.052, 2.17);
    zPlaque.rotation.x = -0.34;
    deckGroup.add(zPlaque);

    // Micro-engraved coordinate strips along the chamfered border
    const stripA = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['A', 'B', 'C', 'D']).mat);
    stripA.position.set(0, 0.004, 2.06);
    deckGroup.add(stripA);

    const stripB = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['4', '3', '2', '1']).mat);
    stripB.position.set(-2.06, 0.004, 0);
    stripB.rotation.y = Math.PI / 2;
    deckGroup.add(stripB);

    decksRoot.add(deckGroup);
    deckObjects.push({
      deckId,
      slice,
      level,
      group: deckGroup,
      slab,
      deckMat,
      riser,
      zPlaque,
      stripA,
      stripB,
      targetPos: new THREE.Vector3(),
      peekOffset: 0,
      targetPeek: 0,
      initialized: false,
    });
  }

  // =========================================================================
  // 4. ZERO-ALLOCATION INSTANCED MARKERS & CACHED GLSL 4D SIGHTLINE POOL
  // =========================================================================
  const sightlinesGroup = new THREE.Group();
  scene.add(sightlinesGroup);

  const checkRaysGroup = new THREE.Group();
  scene.add(checkRaysGroup);

  const piecesRoot = new THREE.Group();
  scene.add(piecesRoot);

  const capturesRoot = new THREE.Group();
  scene.add(capturesRoot);

  const ringLegalGeo = new THREE.RingGeometry(0.20, 0.30, 24);
  ringLegalGeo.rotateX(-Math.PI / 2);
  const dotLegalGeo = new THREE.CircleGeometry(0.125, 20);
  dotLegalGeo.rotateX(-Math.PI / 2);
  const ringCaptureGeo = new THREE.RingGeometry(0.32, 0.44, 28);
  ringCaptureGeo.rotateX(-Math.PI / 2);
  const squareFrameGeo = new THREE.RingGeometry(0.39, 0.48, 4);
  squareFrameGeo.rotateX(-Math.PI / 2);
  squareFrameGeo.rotateY(Math.PI / 4);

  const matSelected = new THREE.MeshBasicMaterial({ color: 0xfbe092, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matLastMove = new THREE.MeshBasicMaterial({ color: 0x6ce5d3, side: THREE.DoubleSide, transparent: true, opacity: 0.80, depthWrite: false });
  const matLegalDot = new THREE.MeshBasicMaterial({ color: 0xf6d884, side: THREE.DoubleSide, transparent: true, opacity: 0.94, depthWrite: false });
  const matCapture = new THREE.MeshBasicMaterial({ color: 0xff8d60, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matCheck = new THREE.MeshBasicMaterial({ color: 0xff5a45, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matHover = new THREE.MeshBasicMaterial({ color: 0xfff6d8, side: THREE.DoubleSide, transparent: true, opacity: 0.90, depthWrite: false });

  // Single InstancedMeshes for ALL legal & capture beacons (max 64 legal moves -> 2 draw calls total!)
  const legalDotInst = new THREE.InstancedMesh(dotLegalGeo, matLegalDot, 64);
  legalDotInst.count = 0;
  legalDotInst.renderOrder = 4;
  legalDotInst.frustumCulled = false;
  scene.add(legalDotInst);

  const legalRingInst = new THREE.InstancedMesh(ringLegalGeo, matLegalDot, 64);
  legalRingInst.count = 0;
  legalRingInst.renderOrder = 4;
  legalRingInst.frustumCulled = false;
  scene.add(legalRingInst);

  const captureRingInst = new THREE.InstancedMesh(ringCaptureGeo, matCapture, 32);
  captureRingInst.count = 0;
  captureRingInst.renderOrder = 5;
  captureRingInst.frustumCulled = false;
  scene.add(captureRingInst);

  // Reusable persistent frame meshes (zero GC!)
  const selectedFrame = new THREE.Mesh(squareFrameGeo, matSelected);
  selectedFrame.visible = false;
  selectedFrame.renderOrder = 5;
  scene.add(selectedFrame);

  const checkFrame = new THREE.Mesh(squareFrameGeo, matCheck);
  checkFrame.visible = false;
  checkFrame.renderOrder = 5;
  scene.add(checkFrame);

  const lastFromFrame = new THREE.Mesh(squareFrameGeo, matLastMove);
  lastFromFrame.visible = false;
  lastFromFrame.renderOrder = 3;
  scene.add(lastFromFrame);

  const lastToFrame = new THREE.Mesh(squareFrameGeo, matLastMove);
  lastToFrame.visible = false;
  lastToFrame.renderOrder = 3;
  scene.add(lastToFrame);

  const hoverReticle = new THREE.Mesh(squareFrameGeo, matHover);
  hoverReticle.visible = false;
  hoverReticle.renderOrder = 8;
  scene.add(hoverReticle);

  // Vertical golden drop-plumb laser shown while physically carrying a piece
  const plumbGeo = new THREE.CylinderGeometry(0.016, 0.016, 1, 8);
  plumbGeo.translate(0, 0.5, 0);
  const plumbMat = new THREE.MeshBasicMaterial({ color: 0xffe49a, transparent: true, opacity: 0.90, depthWrite: false });
  const dragPlumb = new THREE.Mesh(plumbGeo, plumbMat);
  dragPlumb.visible = false;
  dragPlumb.renderOrder = 9;
  scene.add(dragPlumb);

  const dragDropRing = new THREE.Mesh(ringCaptureGeo, matSelected);
  dragDropRing.visible = false;
  dragDropRing.renderOrder = 9;
  scene.add(dragDropRing);

  // Animated GLSL 4D Energy-Filament Materials
  const matRaySoft = createSightlineShaderMaterial(0xf2c972, { opacity: 0.56, speed: 1.8, pulseBoost: 0.45 });
  const matRayHyper = createSightlineShaderMaterial(0x63e8d8, { opacity: 0.66, speed: 2.3, pulseBoost: 0.55 });
  const matRayActive = createSightlineShaderMaterial(0xfff4c8, { opacity: 0.98, speed: 3.4, pulseBoost: 0.85 });
  const matRayCheck = createSightlineShaderMaterial(0xff5b42, { opacity: 0.94, speed: 3.2, pulseBoost: 0.78 });
  const waypointGeo = new THREE.SphereGeometry(0.085, 10, 8);

  // --- Scene State ---
  let model = null;
  let layout = computeLayout3D({ architecture: 'towers', axes: [0, 1, 2, 3], flipped: false, deckSpread: 1.85 });
  let prevArchitecture = null;
  let prevAxesKey = '';
  let prevFlipped = null;
  let hoveredSquare = null;
  let isTitleMode = true;
  let marbleBlend = 0; // smoothly interpolates 0 (Crystal Towers) <-> 1 (Marble Tabletop)
  let shaderTime = 0;

  // Cached sightline entries so hovering a legal square NEVER rebuilds TubeGeometries!
  let sightlineEntries = []; // [{ dest, mesh, baseMat }]
  let activeHighlightedDest = null;
  let lastOverlaySignature = '';
  let decksWereMorphing = false;

  // Track legal/capture square arrays so markers follow Deck-Peek without reallocating
  let legalQuietSquares = [];
  let legalCaptureSquares = [];

  // Live board pieces mapped by logical square
  const activePieces = new Map();
  const capturedMeshes = [];

  // Smooth camera transition state
  let camGoalPos = null;
  let camGoalTarget = null;

  // Physical drag + rAF-coalesced hover state
  let pointerState = null;
  let pendingHoverClient = null;
  let cachedRect = renderer.domElement.getBoundingClientRect();
  let lastClickTime = 0;
  let lastClickDeck = -1;

  // On-demand render & software-WebGL afterDraw scheduler
  let frameId = 0;
  let renderBusy = false;
  let renderDirty = false;
  let lastTickTime = performance.now();
  let disposed = false;

  const raycaster = new THREE.Raycaster();

  function emitCompassAngle() {
    if (!callbacks.onCameraChange) return;
    _vA.copy(camera.position).sub(controls.target);
    const yaw = Math.atan2(_vA.x, _vA.z);
    const pitch = Math.atan2(_vA.y, Math.hypot(_vA.x, _vA.z));
    callbacks.onCameraChange({ yaw, pitch });
  }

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
          frameId = window.setTimeout(cb, 70);
        }
      };
      frameId = window.setTimeout(poll, 5);
    } else {
      frameId = window.setTimeout(cb, 75);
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

      // Coalesced hover picking (at most once per frame, zero layout reflow!)
      if (pendingHoverClient && !pointerState && !isTitleMode) {
        const { x, y } = pendingHoverClient;
        pendingHoverClient = null;
        const hit = pickSquareAt(x, y, { preferLegal: model?.selected !== null });
        setHover(hit ? hit.square : null);
      }

      const stillMoving = stepSimulation(dt, now);
      controls.update();
      if (composer) composer.render();
      else renderer.render(scene, camera);

      const done = () => {
        renderBusy = false;
        if (renderDirty || stillMoving) requestRender();
      };
      if (isSoftwareGl) afterDraw(done);
      else done();
    });
  }

  controls.addEventListener('change', () => {
    emitCompassAngle();
    requestRender();
  });
  controls.addEventListener('start', () => {
    camGoalPos = null;
    camGoalTarget = null;
  });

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

  function updateInstancedMarkers() {
    let qCount = 0;
    for (let i = 0; i < legalQuietSquares.length && i < 64; i++) {
      liveSquareWorld(legalQuietSquares[i], _vA);
      _dummy.position.set(_vA.x, _vA.y + 0.018, _vA.z);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      legalDotInst.setMatrixAt(qCount, _dummy.matrix);
      _dummy.position.y = _vA.y + 0.016;
      _dummy.updateMatrix();
      legalRingInst.setMatrixAt(qCount, _dummy.matrix);
      qCount++;
    }
    legalDotInst.count = qCount;
    legalRingInst.count = qCount;
    legalDotInst.instanceMatrix.needsUpdate = true;
    legalRingInst.instanceMatrix.needsUpdate = true;

    let cCount = 0;
    for (let i = 0; i < legalCaptureSquares.length && i < 32; i++) {
      liveSquareWorld(legalCaptureSquares[i], _vA);
      _dummy.position.set(_vA.x, _vA.y + 0.020, _vA.z);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      captureRingInst.setMatrixAt(cCount, _dummy.matrix);
      cCount++;
    }
    captureRingInst.count = cCount;
    captureRingInst.instanceMatrix.needsUpdate = true;

    if (model?.selected != null) {
      liveSquareWorld(model.selected, selectedFrame.position);
      selectedFrame.position.y += 0.022;
      selectedFrame.visible = true;
    } else {
      selectedFrame.visible = false;
    }

    if (model?.checkSquare >= 0) {
      liveSquareWorld(model.checkSquare, checkFrame.position);
      checkFrame.position.y += 0.024;
      checkFrame.visible = true;
    } else {
      checkFrame.visible = false;
    }

    if (model?.lastMove) {
      liveSquareWorld(model.lastMove.from, lastFromFrame.position);
      lastFromFrame.position.y += 0.014;
      lastFromFrame.visible = true;
      liveSquareWorld(model.lastMove.to, lastToFrame.position);
      lastToFrame.position.y += 0.014;
      lastToFrame.visible = true;
    } else {
      lastFromFrame.visible = false;
      lastToFrame.visible = false;
    }
  }

  /**
   * Zero-allocation O(N) material swap when hovering a legal square (NEVER rebuilds TubeGeometry!).
   */
  function highlightActiveSightline(targetSquare) {
    if (activeHighlightedDest === targetSquare) return;
    activeHighlightedDest = targetSquare;
    for (const entry of sightlineEntries) {
      const isActive = targetSquare !== null && entry.dest === targetSquare;
      entry.mesh.material = isActive ? matRayActive : entry.baseMat;
    }
  }

  function addBeamCurve(targetGroup, squareSeq, isJump, material, radius, withWaypoints) {
    if (!squareSeq || squareSeq.length < 2) return null;
    const pts = squareSeq.map(sq => {
      const p = liveSquareWorld(sq, new THREE.Vector3());
      p.y += 0.14;
      return p;
    });
    let curve;
    let segs;
    if (isJump) {
      const mid = pts[0].clone().lerp(pts[1], 0.5);
      mid.y += Math.min(2.6, pts[0].distanceTo(pts[1]) * 0.34 + 0.9);
      curve = new THREE.QuadraticBezierCurve3(pts[0], mid, pts[1]);
      segs = 18;
    } else {
      curve = pts.length === 2
        ? new THREE.LineCurve3(pts[0], pts[1])
        : new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.15);
      segs = Math.max(8, (pts.length - 1) * 7);
    }
    const tubeGeo = new THREE.TubeGeometry(curve, segs, radius, 6, false);
    const mesh = new THREE.Mesh(tubeGeo, material);
    mesh.renderOrder = 6;
    targetGroup.add(mesh);

    if (withWaypoints && !isJump && pts.length > 2) {
      for (let i = 1; i < pts.length - 1; i++) {
        const node = new THREE.Mesh(waypointGeo.clone(), material);
        node.position.copy(pts[i]);
        node.renderOrder = 7;
        targetGroup.add(node);
      }
    }
    return mesh;
  }

  function rebuildVisualOverlays(force = false) {
    if (!model) return;
    const { board, selected, destinations, lastMove, checkSquare, hints, sightlines } = model;

    const sig = `${selected}|${destinations.size}|${lastMove ? `${lastMove.from}-${lastMove.to}` : ''}|${checkSquare}|${hints}|${sightlines}|${layout.architecture}|${layout.axes.join('')}|${layout.flipped}|${layout.deckSpread}`;
    if (!force && sig === lastOverlaySignature) {
      updateInstancedMarkers();
      return;
    }
    lastOverlaySignature = sig;

    legalQuietSquares = [];
    legalCaptureSquares = [];
    if (selected !== null && hints && destinations.size > 0) {
      for (const dest of destinations) {
        if (board[dest]) legalCaptureSquares.push(dest);
        else legalQuietSquares.push(dest);
      }
    }
    updateInstancedMarkers();

    // Rebuild sightlines & check beams ONLY when selection/position/layout truly changed
    clearGroup(sightlinesGroup, true);
    clearGroup(checkRaysGroup, true);
    sightlineEntries = [];
    activeHighlightedDest = null;

    if (checkSquare >= 0) {
      const checkRays = findCheckRays(model.state, model.state.turn);
      for (const ray of checkRays) {
        addBeamCurve(checkRaysGroup, ray.squares, ray.isJump, matRayCheck, 0.042, true);
      }
    }

    if (selected !== null && hints && sightlines && destinations.size > 0) {
      const movingPiece = board[selected];
      for (const dest of destinations) {
        const { squares: wps, isJump } = moveWaypoints(selected, dest, movingPiece);
        const info = classifyMove(selected, dest, movingPiece);
        const baseMat = info.kind === '3d' || info.kind === '4d' || info.kind === 'knight' ? matRayHyper : matRaySoft;
        const radius = info.kind === '3d' || info.kind === '4d' ? 0.025 : 0.020;
        const mesh = addBeamCurve(sightlinesGroup, wps, isJump, baseMat, radius, false);
        if (mesh) sightlineEntries.push({ dest, mesh, baseMat });
      }
      const activeTarget = pointerState?.dragging ? pointerState.targetSquare : hoveredSquare;
      highlightActiveSightline(activeTarget);
    } else if (selected === null && sightlines && lastMove) {
      const { squares: wps, isJump } = moveWaypoints(lastMove.from, lastMove.to, lastMove.piece);
      addBeamCurve(sightlinesGroup, wps, isJump, matRayHyper, 0.024, true);
    }

    // Highlight participating decks in Towers mode via shader uniform (zero material swaps!)
    const activeDeckIds = new Set();
    if (selected !== null && hints && layout.architecture === 'towers') {
      activeDeckIds.add(layout.squares[selected].deckId);
      for (const dest of destinations) activeDeckIds.add(layout.squares[dest].deckId);
    }
    for (const d of deckObjects) {
      const hl = activeDeckIds.size === 0 || activeDeckIds.has(d.deckId);
      d.deckMat.uniforms.uHighlight.value = hl ? 1.0 : 0.0;
    }
  }

  function updateArchitectureFurniture() {
    const isTowers = layout.architecture === 'towers';
    towersFurniture.visible = isTowers;
    tabletopFurniture.visible = !isTowers;

    const [aAxis, bAxis, cAxis] = layout.axes;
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
        const topDeckY = grp.decks[3].center[1] + 0.55; // headroom for cantilever Deck-Peek
        const colH = topDeckY - 0.14;
        const spine = towerSpines[s];
        for (const { post, flute } of spine.spinePosts) {
          post.scale.y = colH;
          post.position.y = 0.14 + colH * 0.5;
          flute.scale.y = colH;
          flute.position.y = 0.14 + colH * 0.5;
        }
        spine.crownBridge.position.y = topDeckY + 0.04;
        spine.crownTrim.position.y = topDeckY + 0.105;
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
        marbleBlend = isTowers ? 0 : 1;
      }
      obj.deckMat.uniforms.uParity.value = (d.slice + d.level) & 1;
      obj.zPlaque.material = getPlaqueMat(AXES[cAxis] + axisValue(cAxis, d.level), true).mat;
      obj.stripA.material = stripMatA;
      obj.stripB.material = stripMatB;
      obj.stripA.visible = Boolean(model?.coordinates);
      obj.stripB.visible = Boolean(model?.coordinates);

      obj.riser.visible = !isTowers;
      if (!isTowers) {
        const riserH = Math.max(0.14, d.center[1] - 0.19);
        obj.riser.scale.y = riserH;
        obj.riser.position.y = -0.10 - riserH * 0.5;
      }
    }
  }

  /**
   * Tactile Cantilever Deck-Peek:
   * When hovering or dragging a piece inside a lower deck (Z1..Z3) in Towers mode,
   * gently part the upper decks of that tower upward for effortless physical clearance.
   */
  function updateDeckPeekTargets() {
    const isTowers = layout.architecture === 'towers';
    const focusSq = pointerState?.dragging ? pointerState.targetSquare : hoveredSquare;
    let activeSlice = -1;
    let activeLevel = 3;

    if (isTowers && !isTitleMode && focusSq !== null && layout.squares[focusSq]) {
      const info = layout.squares[focusSq];
      activeSlice = info.slice;
      activeLevel = info.level;
    }

    for (const d of deckObjects) {
      if (isTowers && d.slice === activeSlice && d.level > activeLevel) {
        d.targetPeek = pointerState?.dragging ? 0.56 : 0.34;
      } else {
        d.targetPeek = 0;
      }
    }
  }

  function syncPiecesWithModel(prevBoard, nextBoard, lastMove, capturedLists) {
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

    if (animatedFrom >= 0 && animatedTo >= 0 && activePieces.has(animatedFrom)) {
      const movingEntry = activePieces.get(animatedFrom);
      activePieces.delete(animatedFrom);

      if (activePieces.has(animatedTo)) {
        const capEntry = activePieces.get(animatedTo);
        piecesRoot.remove(capEntry.mesh);
        activePieces.delete(animatedTo);
      }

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
          duration: isJump ? 0.42 : Math.min(0.44, 0.22 + (wps.length - 1) * 0.08),
        };
      } else {
        movingEntry.anim = null;
        liveSquareWorld(animatedTo, movingEntry.mesh.position);
        movingEntry.settleT = isSoftwareGl ? 0 : 1;
      }
      activePieces.set(animatedTo, movingEntry);
    }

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

    // Physical captured pieces nestled cleanly inside the 3D recessed velvet coffers
    while (capturedMeshes.length > 0) {
      capturesRoot.remove(capturedMeshes.pop());
    }
    if (capturedLists) {
      for (const side of [1, -1]) {
        const list = capturedLists[side] || [];
        list.forEach((pieceCode, idx) => {
          if (idx >= 16) return;
          const mesh = pieceFactory.buildPieceMesh(pieceCode);
          mesh.scale.setScalar(0.82);
          const [cx, cy, cz] = captureSlotPosition(layout.architecture, side, idx);
          mesh.position.set(cx, cy - 0.015, cz + (layout.architecture === 'towers' ? 0.20 : 0));
          capturesRoot.add(mesh);
          capturedMeshes.push(mesh);
        });
      }
    }
  }

  function stepSimulation(dt, now) {
    let active = false;
    const dampAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-10.5 * dt);
    const isTowers = layout.architecture === 'towers';

    // Advance animated GLSL sightlines & ripples smoothly on GPU when visible
    const hasAnimatedShaders =
      !isSoftwareGl &&
      (sightlinesGroup.children.length > 0 || checkRaysGroup.children.length > 0 || Boolean(pointerState?.dragging));
    if (hasAnimatedShaders) {
      shaderTime += dt;
      matRaySoft.uniforms.uTime.value = shaderTime;
      matRayHyper.uniforms.uTime.value = shaderTime;
      matRayActive.uniforms.uTime.value = shaderTime;
      matRayCheck.uniforms.uTime.value = shaderTime;
      active = true;
    }

    // Smooth crystal <-> marble shader morph
    const targetMarble = isTowers ? 0.0 : 1.0;
    if (Math.abs(marbleBlend - targetMarble) > 0.004) {
      marbleBlend += (targetMarble - marbleBlend) * dampAlpha;
      active = true;
    } else {
      marbleBlend = targetMarble;
    }

    // 1. Subtle gentle title showcase orbit on GPU
    if (isTitleMode && !isSoftwareGl && !camGoalPos) {
      const angle = Math.sin(now * 0.00020) * 0.22;
      const aspect = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
      const base = defaultCameraPose(layout.architecture, aspect, true);
      const radius = Math.hypot(base.pos.x, base.pos.z);
      camera.position.x = Math.sin(angle + 0.17) * radius;
      camera.position.z = Math.cos(angle + 0.17) * radius;
      camera.position.y = base.pos.y + Math.sin(now * 0.00042) * 0.28;
      controls.target.copy(base.target);
      emitCompassAngle();
      active = true;
    }

    // 2. Smooth camera glide transitions
    if (camGoalPos && camGoalTarget) {
      const camAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-8.0 * dt);
      camera.position.lerp(camGoalPos, camAlpha);
      controls.target.lerp(camGoalTarget, camAlpha);
      emitCompassAngle();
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

    // 3. Smooth 3D deck morphing + Tactile Cantilever Deck-Peek!
    let decksMoved = false;
    for (const d of deckObjects) {
      d.deckMat.uniforms.uMarbleMode.value = marbleBlend;
      d.deckMat.uniforms.uTime.value = shaderTime;

      if (Math.abs(d.peekOffset - d.targetPeek) > 0.002) {
        d.peekOffset += (d.targetPeek - d.peekOffset) * dampAlpha;
        decksMoved = true;
        active = true;
      } else {
        d.peekOffset = d.targetPeek;
      }

      _vA.set(d.targetPos.x, d.targetPos.y + d.peekOffset, d.targetPos.z);
      if (d.group.position.distanceToSquared(_vA) > 0.0001) {
        d.group.position.lerp(_vA, dampAlpha);
        decksMoved = true;
        active = true;
      } else {
        d.group.position.copy(_vA);
      }

      // Keep cantilever bronze support arm locked to its deck
      if (isTowers) {
        towerSpines[d.slice].deckArms[d.level].position.y = d.group.position.y;
      }
    }

    // 4. Piece trajectories, landing settle, and carried-piece spring pendulum physics
    for (const entry of activePieces.values()) {
      const isDragged = pointerState?.dragging && pointerState.fromSquare === entry.square;
      if (isDragged) {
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
          entry.settleT = Math.max(0, entry.settleT - dt * 6.0);
          _vC.y += Math.sin(entry.settleT * Math.PI) * 0.075;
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

    // Update instanced markers smoothly while decks glide/peek — ZERO TubeGeometry rebuilds during motion!
    if (decksMoved) {
      updateInstancedMarkers();
      if (hoveredSquare !== null && hoverReticle.visible) {
        liveSquareWorld(hoveredSquare, hoverReticle.position);
        hoverReticle.position.y += 0.028;
      }
      decksWereMorphing = true;
    } else if (decksWereMorphing) {
      decksWereMorphing = false;
      rebuildVisualOverlays(true);
    }

    return active;
  }

  // =========================================================================
  // 5. ANALYTIC PURE-MATH RAY PICKING (Zero Layout Reflows, Microseconds!)
  // =========================================================================
  function updateNdc(clientX, clientY) {
    if (!cachedRect.width || !cachedRect.height) return false;
    _ndc.x = ((clientX - cachedRect.left) / cachedRect.width) * 2 - 1;
    _ndc.y = -((clientY - cachedRect.top) / cachedRect.height) * 2 + 1;
    return true;
  }

  function pickSquareAt(clientX, clientY, { preferLegal = false } = {}) {
    if (!model || !updateNdc(clientX, clientY)) return null;
    raycaster.setFromCamera(_ndc, camera);
    const origin = raycaster.ray.origin;
    const dir = raycaster.ray.direction;
    if (Math.abs(dir.y) < 1e-5) return null;

    const candidates = [];
    const [aAxis, bAxis, cAxis, dAxis] = layout.axes;

    for (let i = 0; i < 16; i++) {
      const deckObj = deckObjects[i];
      const deckY = deckObj.group.position.y + 0.004;
      const t = (deckY - origin.y) / dir.y;
      if (t <= 0) continue;
      const hx = origin.x + dir.x * t;
      const hz = origin.z + dir.z * t;
      const localX = hx - deckObj.group.position.x;
      const localZ = hz - deckObj.group.position.z;
      if (localX < -2 || localX > 2 || localZ < -2 || localZ > 2) continue;

      const rawA = Math.min(3, Math.max(0, Math.floor(localX + 2)));
      const rawB = Math.min(3, Math.max(0, Math.floor(2 - localZ)));
      const a = layout.flipped ? 3 - rawA : rawA;
      const b = layout.flipped ? 3 - rawB : rawB;
      const pos4 = [0, 0, 0, 0];
      pos4[aAxis] = a;
      pos4[bAxis] = b;
      pos4[cAxis] = deckObj.level;
      pos4[dAxis] = deckObj.slice;
      const sq = pos4[0] + 4 * pos4[1] + 16 * pos4[2] + 64 * pos4[3];
      candidates.push({
        t,
        square: sq,
        deckId: i,
        localX,
        localZ,
        cellX: rawA,
        cellY: 3 - rawB,
        point: new THREE.Vector3(hx, deckY, hz),
      });
    }

    if (!candidates.length) return null;
    candidates.sort((u, v) => u.t - v.t);

    if (preferLegal && model.destinations.size > 0) {
      const legalHit = candidates.find(c => model.destinations.has(c.square));
      if (legalHit) return legalHit;
    }
    if (!preferLegal && model.selected === null) {
      const ownPieceHit = candidates.find(c => Math.sign(model.board[c.square]) === model.state.turn);
      if (ownPieceHit) return ownPieceHit;
      const anyPieceHit = candidates.find(c => model.board[c.square] !== 0);
      if (anyPieceHit) return anyPieceHit;
    }
    return candidates[0];
  }

  function clearDeckHoverUniforms() {
    for (const d of deckObjects) {
      d.deckMat.uniforms.uHoverCell.value.set(-10, -10);
      d.deckMat.uniforms.uRippleStrength.value = 0.0;
    }
  }

  function setHover(square) {
    if (hoveredSquare === square) return;
    hoveredSquare = square;
    clearDeckHoverUniforms();

    if (square !== null && !isTitleMode && layout.squares[square]) {
      liveSquareWorld(square, hoverReticle.position);
      hoverReticle.position.y += 0.028;
      hoverReticle.visible = true;

      const sqInfo = layout.squares[square];
      const deckObj = deckObjects[sqInfo.deckId];
      const cx = Math.round(sqInfo.localX + 1.5);
      const cy = Math.round(sqInfo.localZ + 1.5);
      deckObj.deckMat.uniforms.uHoverCell.value.set(cx, cy);
    } else {
      hoverReticle.visible = false;
    }

    renderer.domElement.style.cursor = pointerState?.dragging
      ? 'grabbing'
      : square !== null
        ? 'pointer'
        : 'grab';

    updateDeckPeekTargets();
    highlightActiveSightline(pointerState?.dragging ? pointerState.targetSquare : square);
    callbacks.onHover?.(square);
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

    for (const d of deckObjects) d.deckMat.uniforms.uRippleStrength.value = 0.0;

    if (hit) {
      const deckObj = deckObjects[hit.deckId];
      if (isLegal) {
        liveSquareWorld(nextTarget, _vA);
        entry.mesh.position.set(_vA.x, _vA.y + liftHeight, _vA.z);
        dragPlumb.position.set(_vA.x, _vA.y + 0.02, _vA.z);
        dragPlumb.scale.y = liftHeight - 0.02;
        dragPlumb.visible = true;
        dragDropRing.position.set(_vA.x, _vA.y + 0.030, _vA.z);
        dragDropRing.visible = true;

        const sqInfo = layout.squares[nextTarget];
        deckObj.deckMat.uniforms.uRipplePos.value.set(sqInfo.localX, sqInfo.localZ);
        deckObj.deckMat.uniforms.uRippleStrength.value = 1.0;
      } else {
        entry.mesh.position.set(hit.point.x, hit.point.y + liftHeight, hit.point.z);
        dragPlumb.position.set(hit.point.x, hit.point.y + 0.02, hit.point.z);
        dragPlumb.scale.y = liftHeight - 0.02;
        dragPlumb.visible = true;
        dragDropRing.visible = false;

        deckObj.deckMat.uniforms.uRipplePos.value.set(hit.localX, hit.localZ);
        deckObj.deckMat.uniforms.uRippleStrength.value = 0.45;
      }
    } else if (updateNdc(clientX, clientY)) {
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
    clearDeckHoverUniforms();
    updateDeckPeekTargets();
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
    if (pointerState) return;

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
      controls.enabled = false;
      el.setPointerCapture?.(event.pointerId);
    }
  }

  function onPointerMove(event) {
    if (isTitleMode) return;
    if (!pointerState) {
      if (event.pointerType !== 'touch') {
        pendingHoverClient = { x: event.clientX, y: event.clientY };
        requestRender();
      }
      return;
    }
    if (event.pointerId !== pointerState.id) {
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
    pointerState.tiltZ = THREE.MathUtils.clamp(-dx * 0.015, -0.34, 0.34);
    pointerState.tiltX = THREE.MathUtils.clamp(dy * 0.015, -0.34, 0.34);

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
    for (const d of deckObjects) d.deckMat.uniforms.uRippleStrength.value = 0.0;
    updateDeckPeekTargets();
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
    pendingHoverClient = null;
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
    camGoalPos = new THREE.Vector3(p.x + 2.0, p.y + 6.8, p.z + 8.4);
    requestRender();
  }

  function focusSquare(square) {
    const sqInfo = layout.squares[square];
    if (!sqInfo) return;
    const p = liveSquareWorld(square, new THREE.Vector3());
    camGoalTarget = new THREE.Vector3(p.x, p.y + 0.35, p.z);
    camGoalPos = new THREE.Vector3(p.x + 1.8, p.y + 6.2, p.z + 7.4);
    requestRender();
  }

  function setCameraPreset(preset = 'gallery', immediate = false) {
    const aspect = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
    const pose = defaultCameraPose(layout.architecture, aspect, isTitleMode, preset);
    if (immediate || isSoftwareGl) {
      camGoalPos = null;
      camGoalTarget = null;
      camera.position.copy(pose.pos);
      controls.target.copy(pose.target);
      controls.update();
      emitCompassAngle();
    } else {
      camGoalPos = pose.pos.clone();
      camGoalTarget = pose.target.clone();
    }
    requestRender();
  }

  function fitCamera(immediate = false) {
    setCameraPreset('gallery', immediate);
  }

  function rotateCamera(deltaYaw) {
    camGoalPos = null;
    camGoalTarget = null;
    const offset = camera.position.clone().sub(controls.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), deltaYaw);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    emitCompassAngle();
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
    if (composer) composer.setSize(w, h);
    if (bloomPass) bloomPass.resolution.set(w, h);
    cachedRect = renderer.domElement.getBoundingClientRect();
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
  emitCompassAngle();

  return {
    isSoftwareGl,
    setTitleMode(active) {
      const changed = isTitleMode !== Boolean(active);
      isTitleMode = Boolean(active);
      controls.enabled = !isTitleMode;
      if (isTitleMode) clearDeckHoverUniforms();
      if (changed) fitCamera(isSoftwareGl);
      else requestRender();
    },
    update(nextModel) {
      const prevBoard = model?.board || null;
      const archChanged = prevArchitecture !== null && prevArchitecture !== nextModel.architecture;
      const axesKey = nextModel.axes.join(',');
      const geomChanged =
        archChanged ||
        prevAxesKey !== axesKey ||
        prevFlipped !== nextModel.flipped ||
        layout.deckSpread !== nextModel.deckSpread;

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
      rebuildVisualOverlays(geomChanged);
      requestRender();
    },
    fitCamera,
    setCameraPreset,
    focusSquare,
    rotateCamera,
    zoomCamera,
    cancelDrag,
    getSquareScreenPoint(square) {
      if (!layout.squares[square]) return null;
      const p = liveSquareWorld(square, new THREE.Vector3());
      p.project(camera);
      if (p.z < -1 || p.z > 1) return null;
      return {
        x: cachedRect.left + ((p.x + 1) * 0.5) * cachedRect.width,
        y: cachedRect.top + ((-p.y + 1) * 0.5) * cachedRect.height,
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
      deckObjects.forEach(d => d.deckMat.dispose());
      beveledDeckGeo.dispose();
      matRaySoft.dispose();
      matRayHyper.dispose();
      matRayActive.dispose();
      matRayCheck.dispose();
      plaqueCache.forEach(({ tex, mat }) => { tex.dispose(); mat.dispose(); });
      edgeStripCache.forEach(({ tex, mat }) => { tex.dispose(); mat.dispose(); });
      floorTex.dispose();
      floorMat.dispose();
      floorGeo.dispose();
      pieceFactory.dispose();
      mats.dispose();
      envRT.dispose();
      composer?.dispose();
      renderer.dispose();
      if (el.parentNode === container) container.removeChild(el);
    },
  };
}
