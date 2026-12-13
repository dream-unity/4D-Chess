import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
  createGalleryEnvironments,
  createMaterialLibrary,
  createPbrDeckMaterial,
  createSightlineShaderMaterial,
  makeBrassMedallionTexture,
  makeEdgeStripTexture,
  makeFloorShadowPoolTexture,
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

const FLOOR_Y = -4.2;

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

function mergeStatic(rawList) {
  const normalized = rawList.map(raw => {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    raw.dispose();
    return g;
  });
  const merged = mergeGeometries(normalized, false);
  normalized.forEach(g => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Precision-machined 3D chamfered brushed-brass perimeter bezel framing each 4x4 deck.
 * Hollow interior aperture [-2.00, 2.00] cradles the real PBR optical-glass / marble playing field.
 */
function createDeckBezelGeometry() {
  const outer = 2.092;
  const r = 0.068;
  const shape = new THREE.Shape();
  shape.moveTo(-outer + r, -outer);
  shape.lineTo(outer - r, -outer);
  shape.quadraticCurveTo(outer, -outer, outer, -outer + r);
  shape.lineTo(outer, outer - r);
  shape.quadraticCurveTo(outer, outer, outer - r, outer);
  shape.lineTo(-outer + r, outer);
  shape.quadraticCurveTo(-outer, outer, -outer, outer - r);
  shape.lineTo(-outer, -outer + r);
  shape.quadraticCurveTo(-outer, -outer, -outer + r, -outer);

  const inner = 1.996;
  const hole = new THREE.Path();
  hole.moveTo(-inner, -inner);
  hole.lineTo(inner, -inner);
  hole.lineTo(inner, inner);
  hole.lineTo(-inner, inner);
  hole.closePath();
  shape.holes.push(hole);

  const depth = 0.056;
  const bevel = 0.018;
  const frame = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 5,
  });
  frame.rotateX(-Math.PI / 2);
  frame.translate(0, -(depth + bevel) + 0.005, 0);

  // 4 micro-machined watchmaker corner pins on the champagne-gold bezel
  const parts = [frame];
  const pinPos = 2.044;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pin = new THREE.CylinderGeometry(0.020, 0.024, 0.018, 10);
      pin.translate(sx * pinPos, 0.010, sz * pinPos);
      parts.push(pin);
    }
  }
  return mergeStatic(parts);
}

/**
 * Chamfered architectural table slab with smooth beveled waterfall perimeter.
 */
function createChamferedSlabGeometry(width, depth, height, cornerR = 0.32, bevel = 0.09) {
  const hw = width * 0.5 - bevel;
  const hd = depth * 0.5 - bevel;
  const r = Math.min(cornerR, hw * 0.4, hd * 0.4);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hd);
  s.lineTo(hw - r, -hd);
  s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r);
  s.quadraticCurveTo(hw, hd, hw - r, hd);
  s.lineTo(-hw + r, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - r);
  s.lineTo(-hw, -hd + r);
  s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const coreH = Math.max(0.05, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: coreH,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  // Scale UVs cleanly to world-space meters so walnut woodgrain tiles naturally without stretching
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.5) {
      uv.setXY(i, x / 13.0 + 0.5, z / 11.0 + 0.5);
    } else {
      uv.setXY(i, (x + z) / 12.0, y / 4.0);
    }
  }
  uv.needsUpdate = true;
  // Top face sits cleanly at y = 0
  geo.translate(0, -(coreH + bevel), 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Bespoke oval-ended stadium capture valet tray recessed seamlessly into the walnut table apron
 * (inspired by Hermès / Poltrona Frau valet trays — zero flat rectangles!).
 */
function createStadiumValetTray(length, width, mats, receiveShadow) {
  const g = new THREE.Group();
  const halfL = length * 0.5;
  const r = width * 0.5;
  const straight = Math.max(0.1, halfL - r);

  const makeStadiumShape = (st, rad) => {
    const sh = new THREE.Shape();
    sh.absarc(-st, 0, rad, Math.PI * 0.5, Math.PI * 1.5, false);
    sh.absarc(st, 0, rad, -Math.PI * 0.5, Math.PI * 0.5, false);
    sh.closePath();
    return sh;
  };

  // Outer brass lip collar
  const outerShape = makeStadiumShape(straight, r);
  const innerHole = makeStadiumShape(straight, r - 0.11);
  outerShape.holes.push(innerHole);

  const rimGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: 0.085,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 14,
  });
  rimGeo.rotateX(-Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeo, mats.brassTrim);
  rimMesh.position.y = 0.002;
  g.add(rimMesh);

  // Sunken warm saddle-espresso suede basin floor
  const floorShape = makeStadiumShape(straight, r - 0.09);
  const floorGeo = new THREE.ShapeGeometry(floorShape, 14);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, mats.captureVelvet);
  floorMesh.position.y = 0.018;
  floorMesh.receiveShadow = receiveShadow;
  g.add(floorMesh);

  return g;
}

/**
 * Builds the Geneva Atelier Modernist Architectural Gallery Pavilion in 3 merged draw calls:
 * - Seamless Dark Honed Pietra Serena Basalt Floor + Soft Under-Table AO Shadow Pool
 * - Sweeping Curved Fluted Smoked-Oak Architectural Backdrop Wall (strictly rear -Z arc!)
 * - Flush Satin-Gold Architectural Baseboard Reveal, Upper Frieze Band & Slim Vertical Pilaster Ribs
 * (Zero clunky primitive cylinders; zero camera clipping at any zoom or mobile portrait aspect!)
 */
function buildArchitecturalGallery(mats, receiveShadow) {
  const group = new THREE.Group();

  // 1. Honed Basalt Architectural Gallery Floor
  const floorGeo = new THREE.CircleGeometry(96, 48);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, mats.galleryFloorMat);
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = receiveShadow;
  group.add(floor);

  // Soft ambient occlusion shadow pool directly beneath the heirloom walnut table
  const poolGeo = new THREE.PlaneGeometry(38, 24);
  poolGeo.rotateX(-Math.PI / 2);
  const poolTex = makeFloorShadowPoolTexture();
  const poolMat = new THREE.MeshBasicMaterial({
    map: poolTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.90,
  });
  const shadowPool = new THREE.Mesh(poolGeo, poolMat);
  shadowPool.position.set(0, FLOOR_Y + 0.018, 0.5);
  group.add(shadowPool);

  // 2. Sweeping Curved Fluted Smoked-Oak Architectural Gallery Alcove (rear -Z arc only)
  const radius = 34;
  const wallH = 26;
  const arcSpan = 2.28; // covers rear -Z cleanly with graceful parallax, never wraps to +Z front!
  const wallGeo = new THREE.CylinderGeometry(
    radius,
    radius,
    wallH,
    44,
    1,
    true,
    Math.PI - arcSpan * 0.5,
    arcSpan,
  );
  // Rendered with side: THREE.BackSide so inner concave fluted smoked-oak normals face the gallery lights
  wallGeo.translate(0, FLOOR_Y + wallH * 0.5, 2.0);
  const wallMesh = new THREE.Mesh(wallGeo, mats.galleryWallMat);
  wallMesh.receiveShadow = false;
  group.add(wallMesh);

  // 3. Flush Architectural Satin-Gold Reveal Strips & Slim Vertical Fluted-Bay Dividers (1 draw call!)
  const brassParts = [];

  // Baseboard flush champagne-gold reveal strip along the curved rear wall
  const makeRearArc = (r, tube, y) => {
    const t = new THREE.TorusGeometry(r, tube, 8, 48, arcSpan);
    t.rotateZ(Math.PI * 0.5 - arcSpan * 0.5);
    t.rotateX(-Math.PI / 2);
    t.translate(0, y, 2.0);
    return t;
  };
  brassParts.push(makeRearArc(radius - 0.12, 0.075, FLOOR_Y + 0.14));
  brassParts.push(makeRearArc(radius - 0.12, 0.065, FLOOR_Y + 2.85));
  brassParts.push(makeRearArc(radius - 0.14, 0.090, FLOOR_Y + 18.8));

  // 5 razor-slim vertical brushed-gold bay-divider ribs integrated flush into the fluted oak wall
  const ribAngles = [-0.90, -0.45, 0.0, 0.45, 0.90];
  for (const ang of ribAngles) {
    const rx = Math.sin(ang) * (radius - 0.12);
    const rz = 2.0 - Math.cos(ang) * (radius - 0.12);
    const rib = new THREE.BoxGeometry(0.11, wallH - 0.8, 0.14);
    rib.rotateY(-ang);
    rib.translate(rx, FLOOR_Y + wallH * 0.5, rz);
    brassParts.push(rib);
  }

  const galleryBrassMesh = new THREE.Mesh(mergeStatic(brassParts), mats.brassTrim);
  group.add(galleryBrassMesh);

  return {
    group,
    dispose() {
      floorGeo.dispose();
      poolGeo.dispose();
      poolTex.dispose();
      poolMat.dispose();
      wallGeo.dispose();
      galleryBrassMesh.geometry.dispose();
    },
  };
}

function defaultCameraPose(architecture, aspect, isTitle = false, preset = 'gallery') {
  const safeAspect = Math.max(0.38, aspect || 1.6);
  const vFovRad = (35 * Math.PI) / 180;
  const tanHalfV = Math.tan(vFovRad / 2);
  const tanHalfH = tanHalfV * safeAspect;

  if (architecture === 'towers') {
    const halfSpanX = isTitle ? 14.4 : 13.8;
    const minDistForWidth = halfSpanX / tanHalfH + 4.8;
    if (isTitle && safeAspect >= 1.05) {
      const dist = Math.max(25.2, minDistForWidth);
      return {
        pos: new THREE.Vector3(-dist * 0.16, dist * 0.49, dist * 0.94),
        target: new THREE.Vector3(0.1, 2.85, 0.25),
      };
    }
    const dist = Math.max(23.8, minDistForWidth);
    if (preset === 'white') {
      return {
        pos: new THREE.Vector3(-dist * 0.36, dist * 0.42, dist * 0.87),
        target: new THREE.Vector3(0, 2.65, 0.15),
      };
    }
    if (preset === 'top') {
      return {
        pos: new THREE.Vector3(0, dist * 0.94, dist * 0.50),
        target: new THREE.Vector3(0, 1.9, 0.4),
      };
    }
    // Heroic architectural 3/4 gallery perspective
    return {
      pos: new THREE.Vector3(-dist * 0.17, dist * 0.52, dist * 0.91),
      target: new THREE.Vector3(0.2, 2.60, 0.25),
    };
  }

  // Grand Terraced Walnut & Calacatta Tabletop panoramic elevation
  const minDistForWidth = 14.8 / tanHalfH + 6.4;
  const dist = Math.max(32.5, minDistForWidth);
  if (preset === 'white') {
    return {
      pos: new THREE.Vector3(-dist * 0.30, dist * 0.66, dist * 0.72),
      target: new THREE.Vector3(0, 0.1, 1.2),
    };
  }
  if (preset === 'top') {
    return {
      pos: new THREE.Vector3(0, dist * 0.98, dist * 0.24),
      target: new THREE.Vector3(0, 0.1, 0.8),
    };
  }
  return {
    pos: new THREE.Vector3(-dist * 0.15, dist * 0.75, dist * 0.69),
    target: new THREE.Vector3(0.2, 0.1, 1.65),
  };
}

export function createBoard3D(container, callbacks = {}) {
  const isSoftwareGl = detectSoftwareGl();

  // Direct single-pass hardware-MSAA WebGL2 renderer (3x faster than EffectComposer/Bloom, razor-crisp edges!)
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  // Cap DPR at 1.5 for blazing-fast silky-smooth framerates on Retina & mobile with hardware MSAA
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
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
  const bgDay = new THREE.Color(0xddd8ce);
  const bgNight = new THREE.Color(0x0d1218);
  scene.background = bgNight.clone();
  scene.fog = new THREE.FogExp2(0x0d1218, 0.0088);

  // Dual bespoke PMREM architectural gallery environments (Geneva Atelier default)
  const galleryEnvs = createGalleryEnvironments(renderer);
  scene.environment = galleryEnvs.midnight.texture;

  const initW = Math.max(container.clientWidth || window.innerWidth, 300);
  const initH = Math.max(container.clientHeight || window.innerHeight, 300);
  const camera = new THREE.PerspectiveCamera(35, initW / initH, 0.25, 220);
  let cachedTitlePose = defaultCameraPose('towers', initW / initH, true);
  camera.position.copy(cachedTitlePose.pos);
  renderer.setSize(initW, initH, false);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(cachedTitlePose.target);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.075;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.95;
  controls.panSpeed = 0.85;
  controls.minDistance = 6.2;
  controls.maxDistance = 82;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = Math.PI * 0.482;
  controls.update();

  // --- Sculptural Architectural 3-Point Geneva Atelier Gallery Lighting ---
  const hemi = new THREE.HemisphereLight(0xb2d2e4, 0x241d16, 0.68);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffeed6, 2.15);
  keyLight.position.set(-16, 28, 16);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 6;
    keyLight.shadow.camera.far = 68;
    const d = 17.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.022;
  }
  scene.add(keyLight);

  // Refined high rear silver-pearl rim light: carves crisp silhouettes on Black pieces without floor/W4 glare
  const rimLight = new THREE.DirectionalLight(0xc4dcf0, 0.90);
  rimLight.position.set(10, 26, -24);
  scene.add(rimLight);

  // Warm museum front-right accent fill to reveal sculpted relief & gold collars on W3/W4 Black chessmen
  const fillLight = new THREE.DirectionalLight(0xf0e7db, 0.82);
  fillLight.position.set(15, 16, 17);
  scene.add(fillLight);

  // Schedule a clean render whenever photographic textures finish decoding
  let requestRender = () => {};
  const mats = createMaterialLibrary(renderer, isSoftwareGl, () => requestRender());
  const pieceFactory = createPieceFactory(mats, !isSoftwareGl);

  // --- Architectural Gallery Pavilion ---
  const galleryRoom = buildArchitecturalGallery(mats, !isSoftwareGl);
  scene.add(galleryRoom.group);

  // --- Architectural Furniture Groups ---
  const towersFurniture = new THREE.Group();
  const tabletopFurniture = new THREE.Group();
  scene.add(towersFurniture);
  scene.add(tabletopFurniture);

  let isMidnightTheme = true;

  const plaqueCache = new Map();
  function getPlaqueMat(text, compact = false, dark = false) {
    const key = `${text}|${compact ? 1 : 0}|${dark ? 1 : 0}`;
    if (plaqueCache.has(key)) return plaqueCache.get(key);
    const tex = makeBrassMedallionTexture(text, mats.maxAniso, { compact, dark });
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.28,
      metalness: dark ? 0.35 : 0.60,
      envMapIntensity: 1.15,
      emissive: dark ? new THREE.Color(0x4a3818) : new THREE.Color(0x000000),
      emissiveMap: dark ? tex : null,
      emissiveIntensity: dark ? 0.48 : 0.0,
    });
    plaqueCache.set(key, { tex, mat });
    return plaqueCache.get(key);
  }

  const edgeStripCache = new Map();
  function getEdgeStripMat(labels, dark = false) {
    const key = `${labels.join(',')}|${dark ? 1 : 0}`;
    if (edgeStripCache.has(key)) return edgeStripCache.get(key);
    const tex = makeEdgeStripTexture(labels, mats.maxAniso, { dark });
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    edgeStripCache.set(key, { tex, mat });
    return edgeStripCache.get(key);
  }

  // =========================================================================
  // 1. HEIRLOOM WALNUT & TRAVERTINE CANTILEVERED TOWERS TABLE
  // =========================================================================
  const towerSlabGeo = createChamferedSlabGeometry(25.4, 11.4, 0.64, 0.42, 0.11);
  const towerPlinth = new THREE.Mesh(towerSlabGeo, mats.walnut);
  towerPlinth.position.set(0, -0.02, 0.78);
  towerPlinth.receiveShadow = !isSoftwareGl;
  towerPlinth.castShadow = !isSoftwareGl;
  towersFurniture.add(towerPlinth);

  // Sculpted architectural trestle pedestals descending cleanly to the travertine floor (merged!)
  const trestleWoodParts = [];
  const trestleBrassParts = [];
  const legH = Math.abs(FLOOR_Y) - 0.62;
  for (const sx of [-8.2, 8.2]) {
    // Sweeping architectural rounded walnut pier
    const pier = new THREE.CylinderGeometry(1.15, 1.52, legH, 24);
    pier.scale(1.0, 1.0, 2.65);
    pier.translate(sx, FLOOR_Y + legH * 0.5, 0.75);
    trestleWoodParts.push(pier);

    // Brushed-brass sabot base collar resting flush on travertine floor
    const sabot = new THREE.CylinderGeometry(1.56, 1.62, 0.24, 24);
    sabot.scale(1.0, 1.0, 2.68);
    sabot.translate(sx, FLOOR_Y + 0.12, 0.75);
    trestleBrassParts.push(sabot);

    // Upper brass neck reveal beneath walnut slab
    const neck = new THREE.CylinderGeometry(1.22, 1.18, 0.14, 24);
    neck.scale(1.0, 1.0, 2.68);
    neck.translate(sx, -0.66, 0.75);
    trestleBrassParts.push(neck);
  }
  // Longitudinal architectural walnut stretcher beam linking both piers
  const stretcher = new THREE.BoxGeometry(15.8, 0.42, 0.85);
  stretcher.translate(0, FLOOR_Y + 1.35, 0.75);
  trestleWoodParts.push(stretcher);

  // Perimeter inlaid brushed-brass hairline rectangle on tabletop
  for (const zEdge of [0.78 - 5.26, 0.78 + 5.26]) {
    const bar = new THREE.BoxGeometry(24.5, 0.012, 0.042);
    bar.translate(0, -0.016, zEdge);
    trestleBrassParts.push(bar);
  }
  for (const xEdge of [-12.24, 12.24]) {
    const bar = new THREE.BoxGeometry(0.042, 0.012, 10.56);
    bar.translate(xEdge, -0.016, 0.78);
    trestleBrassParts.push(bar);
  }
  // Underside satin-brass gallery apron band
  const apronBand = new THREE.BoxGeometry(24.9, 0.055, 10.9);
  apronBand.translate(0, -0.42, 0.78);
  trestleBrassParts.push(apronBand);

  const trestleWoodMesh = new THREE.Mesh(mergeStatic(trestleWoodParts), mats.walnut);
  trestleWoodMesh.receiveShadow = !isSoftwareGl;
  towersFurniture.add(trestleWoodMesh);

  const trestleBrassMesh = new THREE.Mesh(mergeStatic(trestleBrassParts), mats.brassTrim);
  towersFurniture.add(trestleBrassMesh);

  // Two bespoke oval-ended stadium suede capture valet trays along front apron
  for (const sideSign of [-1, 1]) {
    const valet = createStadiumValetTray(8.2, 1.88, mats, !isSoftwareGl);
    valet.position.set(sideSign * 5.95, -0.018, 4.78);
    towersFurniture.add(valet);
  }

  // 4 Sculptural Rear-Cantilevered Tower Spines (100% open front & sides!)
  const towerPedestals = [];
  const towerSpines = [];
  const towerPlaques = [];
  const spineColGeo = new THREE.CylinderGeometry(0.088, 0.105, 1, 16);
  const spineFluteGeo = new THREE.CylinderGeometry(0.036, 0.042, 1, 10);
  const bridgeArchGeo = new THREE.BoxGeometry(2.92, 0.11, 0.22);
  const armBeamGeo = new THREE.BoxGeometry(0.088, 0.064, 2.38);
  const wPlaqueGeo = new THREE.PlaneGeometry(1.38, 0.50);

  for (let s = 0; s < 4; s++) {
    const pedGroup = new THREE.Group();

    // Stepped Roman travertine architectural plinth with chamfered brass collar
    const pedBase = new THREE.Mesh(new THREE.BoxGeometry(4.58, 0.18, 4.64), mats.travertinePlinth);
    pedBase.position.y = 0.07;
    pedBase.receiveShadow = !isSoftwareGl;
    pedGroup.add(pedBase);

    const pedCollar = new THREE.Mesh(new THREE.BoxGeometry(4.68, 0.036, 4.74), mats.brassTrim);
    pedCollar.position.y = 0.145;
    pedGroup.add(pedCollar);

    // Flush angled watchmaker W1–W4 engraved plate recessed neatly into front basalt plinth bevel
    const plaqueBezel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.44, 0.055), mats.brassTrim);
    plaqueBezel.position.set(0, 0.088, 2.40);
    plaqueBezel.rotation.x = -0.78;
    pedGroup.add(plaqueBezel);

    const plaqueFace = new THREE.Mesh(wPlaqueGeo, getPlaqueMat(`W${s + 1}`, false, true).mat);
    plaqueFace.position.set(0, 0.106, 2.425);
    plaqueFace.rotation.x = -0.78;
    pedGroup.add(plaqueFace);
    towerPlaques.push(plaqueFace);

    // Twin cylindrical fluted patinated-bronze rear columns (z = -2.26 — ZERO front obstruction!)
    const spinePosts = [];
    for (const sx of [-1.32, 1.32]) {
      const post = new THREE.Mesh(spineColGeo, mats.patinatedBronze);
      post.position.set(sx, 3.0, -2.26);
      post.castShadow = !isSoftwareGl;
      pedGroup.add(post);

      const flute = new THREE.Mesh(spineFluteGeo, mats.brassTrim);
      flute.position.set(sx, 3.0, -2.17);
      pedGroup.add(flute);

      // Machined brass foot ferrule
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.18, 16), mats.brassTrim);
      foot.position.set(sx, 0.24, -2.26);
      pedGroup.add(foot);

      spinePosts.push({ post, flute });
    }

    const crownBridge = new THREE.Mesh(bridgeArchGeo, mats.patinatedBronze);
    crownBridge.position.set(0, 6.2, -2.26);
    pedGroup.add(crownBridge);

    const crownTrim = new THREE.Mesh(new THREE.BoxGeometry(3.04, 0.04, 0.26), mats.brassTrim);
    crownTrim.position.set(0, 6.27, -2.26);
    pedGroup.add(crownTrim);

    // 4 pairs of machined brass cantilever cradle arms that glide synchronously with Z1–Z4 (including Deck-Peek!)
    const deckArms = [];
    for (let l = 0; l < 4; l++) {
      const armPair = new THREE.Group();
      for (const sx of [-1.32, 1.32]) {
        const arm = new THREE.Mesh(armBeamGeo, mats.darkBrassTrim);
        arm.position.set(sx, -0.098, -1.08);
        armPair.add(arm);

        const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.16, 14), mats.brassTrim);
        clamp.position.set(sx, -0.088, -2.26);
        armPair.add(clamp);

        const tipClamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.095, 0.14), mats.brassTrim);
        tipClamp.position.set(sx, -0.075, -2.02);
        armPair.add(tipClamp);
      }
      pedGroup.add(armPair);
      deckArms.push(armPair);
    }

    towerSpines.push({ spinePosts, crownBridge, crownTrim, deckArms });
    towerPedestals.push(pedGroup);
    towersFurniture.add(pedGroup);
  }

  // =========================================================================
  // 2. GRAND TERRACED HEIRLOOM WALNUT & CALACATTA MARBLE TABLETOP
  // =========================================================================
  const grandSlabGeo = createChamferedSlabGeometry(26.4, 23.6, 0.72, 0.48, 0.12);
  const grandBase = new THREE.Mesh(grandSlabGeo, mats.walnut);
  grandBase.position.set(0, -0.02, 0);
  grandBase.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandBase);

  // 4 sculpted fluted walnut & brass corner piers resting solidly on the travertine floor
  const grandWoodLegs = [];
  const grandBrassTrim = [];
  const gLegH = Math.abs(FLOOR_Y) - 0.70;
  for (const sx of [-10.4, 10.4]) {
    for (const sz of [-8.8, 8.8]) {
      const leg = new THREE.CylinderGeometry(0.75, 0.96, gLegH, 20);
      leg.translate(sx, FLOOR_Y + gLegH * 0.5, sz);
      grandWoodLegs.push(leg);

      const sabot = new THREE.CylinderGeometry(0.98, 1.04, 0.24, 20);
      sabot.translate(sx, FLOOR_Y + 0.12, sz);
      grandBrassTrim.push(sabot);
    }
  }
  const grandApron = new THREE.BoxGeometry(25.9, 0.06, 23.1);
  grandApron.translate(0, -0.44, 0);
  grandBrassTrim.push(grandApron);

  tabletopFurniture.add(new THREE.Mesh(mergeStatic(grandWoodLegs), mats.walnut));
  tabletopFurniture.add(new THREE.Mesh(mergeStatic(grandBrassTrim), mats.brassTrim));

  // Inlaid Roman travertine field on Grand Tabletop
  const grandField = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.036, 21.6), mats.travertinePlinth);
  grandField.position.set(0, -0.008, 0);
  grandField.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandField);

  // Two lateral oval-ended stadium suede capture valet trays
  for (const sideSign of [-1, 1]) {
    const valet = createStadiumValetTray(10.8, 1.88, mats, !isSoftwareGl);
    valet.rotation.y = Math.PI / 2;
    valet.position.set(sideSign * 11.72, -0.015, 0);
    tabletopFurniture.add(valet);
  }

  const tabletopTrays = [];
  const tabletopPlaques = [];
  for (let s = 0; s < 4; s++) {
    const trayGroup = new THREE.Group();
    const trayBody = new THREE.Mesh(new THREE.BoxGeometry(9.50, 0.20, 9.90), mats.walnut);
    trayBody.position.y = 0.09;
    trayBody.receiveShadow = !isSoftwareGl;
    trayGroup.add(trayBody);

    const trayRim = new THREE.Mesh(new THREE.BoxGeometry(9.62, 0.042, 10.02), mats.brassTrim);
    trayRim.position.y = 0.15;
    trayGroup.add(trayRim);

    const trayWell = new THREE.Mesh(new THREE.BoxGeometry(9.12, 0.03, 9.52), mats.travertinePlinth);
    trayWell.position.y = 0.188;
    trayGroup.add(trayWell);

    const tPlaque = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.56), getPlaqueMat(`W${s + 1}`, false, false).mat);
    tPlaque.position.set(0, 0.218, 4.86);
    tPlaque.rotation.x = -Math.PI / 2 + 0.10;
    trayGroup.add(tPlaque);
    tabletopPlaques.push(tPlaque);

    tabletopTrays.push(trayGroup);
    tabletopFurniture.add(trayGroup);
  }

  // =========================================================================
  // 3. 16 ARCHITECTURAL DECKS: REAL 3D BRASS BEZEL + SHADOW-RECEIVING PBR SURFACE
  // =========================================================================
  const decksRoot = new THREE.Group();
  scene.add(decksRoot);

  const deckObjects = [];
  const deckBezelGeo = createDeckBezelGeometry();
  const deckSurfaceGeo = new THREE.PlaneGeometry(4.0, 4.0);
  deckSurfaceGeo.rotateX(-Math.PI / 2);
  // Real 3D beveled optical crystal slab thickness beneath each floating deck!
  const deckCrystalSlabGeo = new THREE.BoxGeometry(4.04, 0.044, 4.04);

  const zPlaqueGeo = new THREE.PlaneGeometry(0.46, 0.21);
  const zPlaqueBackingGeo = new THREE.BoxGeometry(0.50, 0.24, 0.032);
  const edgeStripGeo = new THREE.PlaneGeometry(3.92, 0.28);
  edgeStripGeo.rotateX(-Math.PI / 2);

  for (let deckId = 0; deckId < 16; deckId++) {
    const slice = Math.floor(deckId / 4);
    const level = deckId % 4;
    const deckGroup = new THREE.Group();
    deckGroup.userData = { deckId, slice, level };

    // Sleek 18k champagne-gold micro-chamfered perimeter frame
    const bezelMesh = new THREE.Mesh(deckBezelGeo, mats.brassTrim);
    bezelMesh.castShadow = !isSoftwareGl;
    bezelMesh.receiveShadow = !isSoftwareGl;
    deckGroup.add(bezelMesh);

    // Physical translucent optical-crystal slab thickness beneath the playing plane
    const crystalSlab = new THREE.Mesh(deckCrystalSlabGeo, mats.crystalEdgeMat);
    crystalSlab.position.y = -0.028;
    crystalSlab.renderOrder = -1;
    deckGroup.add(crystalSlab);

    // Real Shadow-Receiving PBR Optical Glass / Dual-Stone Playing Surface (1 draw call!)
    const deckMat = createPbrDeckMaterial((slice + level) & 1, mats);
    const surface = new THREE.Mesh(deckSurfaceGeo, deckMat);
    surface.position.y = 0.000;
    surface.receiveShadow = !isSoftwareGl;
    surface.renderOrder = 0;
    deckGroup.add(surface);

    // Sculpted walnut terrace riser visible only in Grand Tabletop mode
    const riser = new THREE.Mesh(new THREE.BoxGeometry(4.12, 1.0, 4.12), mats.walnut);
    riser.position.y = -0.56;
    riser.visible = false;
    deckGroup.add(riser);

    // Sleek low-profile watchmaker Z1–Z4 corner engraving flush with the front-left brass bezel
    const zBack = new THREE.Mesh(zPlaqueBackingGeo, mats.brassTrim);
    zBack.position.set(-1.78, -0.038, 2.115);
    zBack.rotation.x = -0.30;
    deckGroup.add(zBack);

    const zPlaque = new THREE.Mesh(zPlaqueGeo, getPlaqueMat(`Z${level + 1}`, true, true).mat);
    zPlaque.position.set(-1.78, -0.032, 2.135);
    zPlaque.rotation.x = -0.30;
    deckGroup.add(zPlaque);

    // Crisp laser-engraved coordinate strips along the champagne-gold bezel border
    const stripA = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['A', 'B', 'C', 'D'], true).mat);
    stripA.position.set(0, 0.011, 2.044);
    deckGroup.add(stripA);

    const stripB = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['4', '3', '2', '1'], true).mat);
    stripB.position.set(-2.044, 0.011, 0);
    stripB.rotation.y = Math.PI / 2;
    deckGroup.add(stripB);

    decksRoot.add(deckGroup);
    deckObjects.push({
      deckId,
      slice,
      level,
      group: deckGroup,
      surface,
      crystalSlab,
      bezelMesh,
      deckMat,
      uniforms: deckMat.userData.uniforms,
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
  // 4. ZERO-ALLOCATION INSTANCED MARKERS & CACHED OPTICAL 4D SIGHTLINE POOL
  // =========================================================================
  const sightlinesGroup = new THREE.Group();
  scene.add(sightlinesGroup);

  const checkRaysGroup = new THREE.Group();
  scene.add(checkRaysGroup);

  const piecesRoot = new THREE.Group();
  scene.add(piecesRoot);

  const capturesRoot = new THREE.Group();
  scene.add(capturesRoot);

  const ringLegalGeo = new THREE.RingGeometry(0.21, 0.30, 24);
  ringLegalGeo.rotateX(-Math.PI / 2);
  const dotLegalGeo = new THREE.CircleGeometry(0.125, 20);
  dotLegalGeo.rotateX(-Math.PI / 2);
  const ringCaptureGeo = new THREE.RingGeometry(0.32, 0.44, 28);
  ringCaptureGeo.rotateX(-Math.PI / 2);
  const squareFrameGeo = new THREE.RingGeometry(0.39, 0.48, 4);
  squareFrameGeo.rotateX(-Math.PI / 2);
  squareFrameGeo.rotateY(Math.PI / 4);

  const matSelected = new THREE.MeshBasicMaterial({ color: 0xc98f22, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matLastMove = new THREE.MeshBasicMaterial({ color: 0x158a94, side: THREE.DoubleSide, transparent: true, opacity: 0.84, depthWrite: false });
  const matLegalDot = new THREE.MeshBasicMaterial({ color: 0xc5881c, side: THREE.DoubleSide, transparent: true, opacity: 0.94, depthWrite: false });
  const matCapture = new THREE.MeshBasicMaterial({ color: 0xd94b2b, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matCheck = new THREE.MeshBasicMaterial({ color: 0xcf2b22, side: THREE.DoubleSide, transparent: true, opacity: 0.96, depthWrite: false });
  const matHover = new THREE.MeshBasicMaterial({ color: 0x9b6d1f, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false });

  // Single InstancedMeshes for ALL legal & capture beacons (2 draw calls total!)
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

  // Vertical brass plumb-line laser shown while physically carrying a piece
  const plumbGeo = new THREE.CylinderGeometry(0.017, 0.017, 1, 8);
  plumbGeo.translate(0, 0.5, 0);
  const plumbMat = new THREE.MeshBasicMaterial({ color: 0xc98c20, transparent: true, opacity: 0.92, depthWrite: false });
  const dragPlumb = new THREE.Mesh(plumbGeo, plumbMat);
  dragPlumb.visible = false;
  dragPlumb.renderOrder = 9;
  scene.add(dragPlumb);

  const dragDropRing = new THREE.Mesh(ringCaptureGeo, matSelected);
  dragDropRing.visible = false;
  dragDropRing.renderOrder = 9;
  scene.add(dragDropRing);

  // Dual-Theme Optical-Fiber 4D Sightlines (jewel-sharp in Daylight AND luminous in Midnight!)
  const matRaySoft = createSightlineShaderMaterial(0xb97c18, 0xf2c972, { opacity: 0.72, speed: 1.8, pulseBoost: 0.55 });
  const matRayHyper = createSightlineShaderMaterial(0x0f7c8a, 0x5fe8d8, { opacity: 0.80, speed: 2.3, pulseBoost: 0.62 });
  const matRayActive = createSightlineShaderMaterial(0xe09618, 0xfff0b8, { opacity: 0.98, speed: 3.4, pulseBoost: 0.88 });
  const matRayCheck = createSightlineShaderMaterial(0xc82b20, 0xff5b42, { opacity: 0.95, speed: 3.2, pulseBoost: 0.82 });
  const waypointGeo = new THREE.SphereGeometry(0.088, 10, 8);

  // --- Scene State ---
  let model = null;
  let layout = computeLayout3D({ architecture: 'towers', axes: [0, 1, 2, 3], flipped: false, deckSpread: 1.95 });
  let prevArchitecture = null;
  let prevAxesKey = '';
  let prevFlipped = null;
  let hoveredSquare = null;
  let isTitleMode = true;
  let marbleBlend = 0;
  let shaderTime = 0;

  let sightlineEntries = [];
  let activeHighlightedDest = null;
  let lastOverlaySignature = '';
  let lastCapturedSig = '';
  let archMorphPending = false;
  let decksWereMorphing = false;

  // Pre-allocated hit pool for zero-GC analytic ray picking
  const pickPool = Array.from({ length: 16 }, () => ({
    t: 0,
    square: 0,
    deckId: 0,
    localX: 0,
    localZ: 0,
    point: new THREE.Vector3(),
  }));
  const pickHits = [];

  let legalQuietSquares = [];
  let legalCaptureSquares = [];

  const activePieces = new Map();
  const capturedMeshes = [];

  let camGoalPos = null;
  let camGoalTarget = null;

  let pointerState = null;
  let pendingHoverClient = null;
  let cachedRect = renderer.domElement.getBoundingClientRect();
  let lastClickTime = 0;
  let lastClickDeck = -1;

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

  requestRender = function scheduleRender() {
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

      if (pendingHoverClient && !pointerState && !isTitleMode) {
        const { x, y } = pendingHoverClient;
        pendingHoverClient = null;
        const hit = pickSquareAt(x, y, { preferLegal: model?.selected !== null });
        setHover(hit ? hit.square : null);
      }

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
  };

  controls.addEventListener('change', () => {
    emitCompassAngle();
    requestRender();
  });
  controls.addEventListener('start', () => {
    camGoalPos = null;
    camGoalTarget = null;
  });

  function applyTheme(mode) {
    isMidnightTheme = mode === 'midnight';
    const mid = isMidnightTheme ? 1.0 : 0.0;

    scene.background.copy(isMidnightTheme ? bgNight : bgDay);
    scene.fog.color.copy(isMidnightTheme ? bgNight : bgDay);
    scene.fog.density = isMidnightTheme ? 0.0088 : 0.0084;
    scene.environment = isMidnightTheme ? galleryEnvs.midnight.texture : galleryEnvs.sunlit.texture;
    renderer.toneMappingExposure = isMidnightTheme ? 1.12 : 0.96;

    hemi.color.setHex(isMidnightTheme ? 0xb2d2e4 : 0xfff7ec);
    hemi.groundColor.setHex(isMidnightTheme ? 0x241d16 : 0x787064);
    hemi.intensity = isMidnightTheme ? 0.68 : 0.64;

    keyLight.color.setHex(isMidnightTheme ? 0xffeed6 : 0xfff0d8);
    keyLight.intensity = isMidnightTheme ? 2.15 : 1.94;

    rimLight.color.setHex(isMidnightTheme ? 0xc4dcf0 : 0xb6d6ec);
    rimLight.intensity = isMidnightTheme ? 0.90 : 0.92;

    fillLight.color.setHex(isMidnightTheme ? 0xf0e7db : 0xf0eae0);
    fillLight.intensity = isMidnightTheme ? 0.82 : 0.48;

    mats.setTheme(isMidnightTheme);

    matSelected.color.setHex(isMidnightTheme ? 0xfbe092 : 0xc98f22);
    matLastMove.color.setHex(isMidnightTheme ? 0x6ce5d3 : 0x158a94);
    matLegalDot.color.setHex(isMidnightTheme ? 0xf6d884 : 0xc5881c);
    matCapture.color.setHex(isMidnightTheme ? 0xff8d60 : 0xd94b2b);
    matCheck.color.setHex(isMidnightTheme ? 0xff5a45 : 0xcf2b22);
    matHover.color.setHex(isMidnightTheme ? 0xfff2c2 : 0x9b6d1f);
    plumbMat.color.setHex(isMidnightTheme ? 0xffe49a : 0xc98c20);

    for (const d of deckObjects) {
      d.uniforms.uMidnight.value = mid;
    }
    matRaySoft.uniforms.uMidnight.value = mid;
    matRayHyper.uniforms.uMidnight.value = mid;
    matRayActive.uniforms.uMidnight.value = mid;
    matRayCheck.uniforms.uMidnight.value = mid;

    if (model) updateArchitectureFurniture();
    requestRender();
  }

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

    clearGroup(sightlinesGroup, true);
    clearGroup(checkRaysGroup, true);
    sightlineEntries = [];
    activeHighlightedDest = null;

    if (checkSquare >= 0) {
      const checkRays = findCheckRays(model.state, model.state.turn);
      for (const ray of checkRays) {
        addBeamCurve(checkRaysGroup, ray.squares, ray.isJump, matRayCheck, 0.044, true);
      }
    }

    if (selected !== null && hints && sightlines && destinations.size > 0) {
      const movingPiece = board[selected];
      for (const dest of destinations) {
        const { squares: wps, isJump } = moveWaypoints(selected, dest, movingPiece);
        const info = classifyMove(selected, dest, movingPiece);
        const baseMat = info.kind === '3d' || info.kind === '4d' || info.kind === 'knight' ? matRayHyper : matRaySoft;
        const radius = info.kind === '3d' || info.kind === '4d' ? 0.026 : 0.021;
        const mesh = addBeamCurve(sightlinesGroup, wps, isJump, baseMat, radius, false);
        if (mesh) sightlineEntries.push({ dest, mesh, baseMat });
      }
      const activeTarget = pointerState?.dragging ? pointerState.targetSquare : hoveredSquare;
      highlightActiveSightline(activeTarget);
    } else if (selected === null && sightlines && lastMove) {
      const { squares: wps, isJump } = moveWaypoints(lastMove.from, lastMove.to, lastMove.piece);
      addBeamCurve(sightlinesGroup, wps, isJump, matRayHyper, 0.025, true);
    }

    const activeDeckIds = new Set();
    if (selected !== null && hints && layout.architecture === 'towers') {
      activeDeckIds.add(layout.squares[selected].deckId);
      for (const dest of destinations) activeDeckIds.add(layout.squares[dest].deckId);
    }
    for (const d of deckObjects) {
      const hl = activeDeckIds.size === 0 || activeDeckIds.has(d.deckId);
      d.uniforms.uHighlight.value = hl ? 1.0 : 0.0;
    }
  }

  function updateArchitectureFurniture() {
    const isTowers = layout.architecture === 'towers';
    towersFurniture.visible = isTowers;
    tabletopFurniture.visible = !isTowers;

    const [aAxis, bAxis, cAxis] = layout.axes;
    const labelsA = [0, 1, 2, 3].map(i => axisValue(aAxis, layout.flipped ? 3 - i : i));
    const labelsB = [0, 1, 2, 3].map(i => axisValue(bAxis, layout.flipped ? i : 3 - i));
    const stripMatA = getEdgeStripMat(labelsA, isMidnightTheme).mat;
    const stripMatB = getEdgeStripMat(labelsB, isMidnightTheme).mat;

    for (let s = 0; s < 4; s++) {
      const grp = layout.groups[s];
      const plaqueMat = getPlaqueMat(grp.label, false, isMidnightTheme).mat;
      if (isTowers) {
        towerPedestals[s].position.set(grp.center[0], 0, grp.center[2]);
        towerPlaques[s].material = plaqueMat;
        const topDeckY = grp.decks[3].center[1] + 0.56;
        const colH = topDeckY - 0.16;
        const spine = towerSpines[s];
        for (const { post, flute } of spine.spinePosts) {
          post.scale.y = colH;
          post.position.y = 0.16 + colH * 0.5;
          flute.scale.y = colH;
          flute.position.y = 0.16 + colH * 0.5;
        }
        spine.crownBridge.position.y = topDeckY + 0.04;
        spine.crownTrim.position.y = topDeckY + 0.11;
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
      obj.uniforms.uParity.value = (d.slice + d.level) & 1;
      obj.deckMat.depthWrite = !isTowers;
      obj.crystalSlab.visible = isTowers;
      obj.zPlaque.material = getPlaqueMat(AXES[cAxis] + axisValue(cAxis, d.level), true, isMidnightTheme).mat;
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
    archMorphPending = true;
  }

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
          duration: isJump ? 0.40 : Math.min(0.42, 0.20 + (wps.length - 1) * 0.08),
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

    const nextCapSig = capturedLists
      ? `${layout.architecture}|${(capturedLists[1] || []).join(',')}|${(capturedLists[-1] || []).join(',')}`
      : '';
    if (nextCapSig !== lastCapturedSig) {
      lastCapturedSig = nextCapSig;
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
            mesh.position.set(cx, cy - 0.015, cz + (layout.architecture === 'towers' ? 0.24 : 0));
            capturesRoot.add(mesh);
            capturedMeshes.push(mesh);
          });
        }
      }
    }
  }

  function stepSimulation(dt, now) {
    let active = false;
    const dampAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-11.0 * dt);
    const isTowers = layout.architecture === 'towers';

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

    const targetMarble = isTowers ? 0.0 : 1.0;
    if (Math.abs(marbleBlend - targetMarble) > 0.004) {
      marbleBlend += (targetMarble - marbleBlend) * dampAlpha;
      active = true;
    } else {
      marbleBlend = targetMarble;
    }

    if (isTitleMode && !isSoftwareGl && !camGoalPos) {
      const angle = Math.sin(now * 0.00020) * 0.18;
      const base = cachedTitlePose;
      const radius = Math.hypot(base.pos.x, base.pos.z);
      const baseYaw = Math.atan2(base.pos.x, base.pos.z);
      camera.position.x = Math.sin(baseYaw + angle) * radius;
      camera.position.z = Math.cos(baseYaw + angle) * radius;
      camera.position.y = base.pos.y + Math.sin(now * 0.00042) * 0.20;
      controls.target.copy(base.target);
      emitCompassAngle();
      active = true;
    }

    if (camGoalPos && camGoalTarget) {
      const camAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-8.5 * dt);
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

    let decksMoved = false;
    for (const d of deckObjects) {
      d.uniforms.uMarbleMode.value = marbleBlend;
      d.uniforms.uTime.value = shaderTime;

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

      if (isTowers) {
        towerSpines[d.slice].deckArms[d.level].position.y = d.group.position.y;
      }
    }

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
        // Tactile physical hover levitation: hovering a playable piece gently lifts it toward your hand!
        const isPlayableHover =
          !isTitleMode &&
          !pointerState?.dragging &&
          hoveredSquare === entry.square &&
          (callbacks.canGrab ? callbacks.canGrab(entry.square) : false);
        const isSelectedStatic = !isTitleMode && !pointerState?.dragging && model?.selected === entry.square;
        if (isPlayableHover || isSelectedStatic) {
          _vC.y += isSelectedStatic ? 0.14 : 0.105;
        }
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

    if (decksMoved) {
      updateInstancedMarkers();
      if (hoveredSquare !== null && hoverReticle.visible) {
        liveSquareWorld(hoveredSquare, hoverReticle.position);
        hoverReticle.position.y += 0.028;
      }
      decksWereMorphing = true;
    } else if (decksWereMorphing) {
      decksWereMorphing = false;
      if (archMorphPending) {
        archMorphPending = false;
        rebuildVisualOverlays(true);
      }
    }

    return active;
  }

  // =========================================================================
  // 5. ANALYTIC PURE-MATH RAY PICKING (Zero Layout Reflows, Zero GC!)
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

    pickHits.length = 0;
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
      let p0 = 0, p1 = 0, p2 = 0, p3 = 0;
      if (aAxis === 0) p0 = a; else if (aAxis === 1) p1 = a; else if (aAxis === 2) p2 = a; else p3 = a;
      if (bAxis === 0) p0 = b; else if (bAxis === 1) p1 = b; else if (bAxis === 2) p2 = b; else p3 = b;
      if (cAxis === 0) p0 = deckObj.level; else if (cAxis === 1) p1 = deckObj.level; else if (cAxis === 2) p2 = deckObj.level; else p3 = deckObj.level;
      if (dAxis === 0) p0 = deckObj.slice; else if (dAxis === 1) p1 = deckObj.slice; else if (dAxis === 2) p2 = deckObj.slice; else p3 = deckObj.slice;
      const sq = p0 + 4 * p1 + 16 * p2 + 64 * p3;

      const slot = pickPool[pickHits.length];
      slot.t = t;
      slot.square = sq;
      slot.deckId = i;
      slot.localX = localX;
      slot.localZ = localZ;
      slot.point.set(hx, deckY, hz);
      pickHits.push(slot);
    }

    if (!pickHits.length) return null;
    pickHits.sort((u, v) => u.t - v.t);

    if (preferLegal && model.destinations.size > 0) {
      const legalHit = pickHits.find(c => model.destinations.has(c.square));
      if (legalHit) return legalHit;
    }
    if (!preferLegal && model.selected === null) {
      const ownPieceHit = pickHits.find(c => Math.sign(model.board[c.square]) === model.state.turn);
      if (ownPieceHit) return ownPieceHit;
      const anyPieceHit = pickHits.find(c => model.board[c.square] !== 0);
      if (anyPieceHit) return anyPieceHit;
    }
    return pickHits[0];
  }

  function clearDeckHoverUniforms() {
    for (const d of deckObjects) {
      d.uniforms.uHoverCell.value.set(-10, -10);
      d.uniforms.uRippleStrength.value = 0.0;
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
      deckObj.uniforms.uHoverCell.value.set(cx, cy);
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

    for (const d of deckObjects) d.uniforms.uRippleStrength.value = 0.0;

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
        deckObj.uniforms.uRipplePos.value.set(sqInfo.localX, sqInfo.localZ);
        deckObj.uniforms.uRippleStrength.value = 1.0;
      } else {
        entry.mesh.position.set(hit.point.x, hit.point.y + liftHeight, hit.point.z);
        dragPlumb.position.set(hit.point.x, hit.point.y + 0.02, hit.point.z);
        dragPlumb.scale.y = liftHeight - 0.02;
        dragPlumb.visible = true;
        dragDropRing.visible = false;

        deckObj.uniforms.uRipplePos.value.set(hit.localX, hit.localZ);
        deckObj.uniforms.uRippleStrength.value = 0.45;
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
    for (const d of deckObjects) d.uniforms.uRippleStrength.value = 0.0;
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
    camGoalPos = new THREE.Vector3(p.x - 1.8, p.y + 6.4, p.z + 8.0);
    requestRender();
  }

  function focusTower(sliceIdx) {
    const grp = layout.groups[sliceIdx];
    if (!grp) return;
    const [gx, , gz] = grp.center;
    if (layout.architecture === 'towers') {
      const midY = (grp.decks[0].center[1] + grp.decks[3].center[1]) * 0.5;
      camGoalTarget = new THREE.Vector3(gx, midY, gz);
      camGoalPos = new THREE.Vector3(gx - 2.6, midY + 5.6, gz + 11.2);
    } else {
      camGoalTarget = new THREE.Vector3(gx, 0.8, gz);
      camGoalPos = new THREE.Vector3(gx - 2.2, 11.5, gz + 10.6);
    }
    requestRender();
  }

  function focusSquare(square) {
    const sqInfo = layout.squares[square];
    if (!sqInfo) return;
    const p = liveSquareWorld(square, new THREE.Vector3());
    camGoalTarget = new THREE.Vector3(p.x, p.y + 0.35, p.z);
    camGoalPos = new THREE.Vector3(p.x - 1.6, p.y + 6.0, p.z + 7.2);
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
    cachedRect = renderer.domElement.getBoundingClientRect();
    cachedTitlePose = defaultCameraPose(layout.architecture, nextAspect, true);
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
  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  return {
    isSoftwareGl,
    setTheme: applyTheme,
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
    focusTower,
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
      deckBezelGeo.dispose();
      deckSurfaceGeo.dispose();
      deckCrystalSlabGeo.dispose();
      towerSlabGeo.dispose();
      grandSlabGeo.dispose();
      matRaySoft.dispose();
      matRayHyper.dispose();
      matRayActive.dispose();
      matRayCheck.dispose();
      plaqueCache.forEach(({ tex, mat }) => { tex.dispose(); mat.dispose(); });
      edgeStripCache.forEach(({ tex, mat }) => { tex.dispose(); mat.dispose(); });
      galleryRoom.dispose();
      pieceFactory.dispose();
      mats.dispose();
      galleryEnvs.dispose();
      renderer.dispose();
      if (el.parentNode === container) container.removeChild(el);
    },
  };
}
