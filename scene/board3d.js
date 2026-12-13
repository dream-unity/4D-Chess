import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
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
 * Real-life solid hand-milled American Walnut 3D beveled perimeter frame for every 4x4 deck.
 * Hollow interior aperture [-2.00, 2.00] cradles the architectural glass / marble playing field
 * with authentic cabinetmaker thickness (0.095 units) and zero transparency overlap.
 */
function createDeckBezelGeometry() {
  const outer = 2.135;
  const r = 0.085;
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

  const inner = 1.998;
  const hole = new THREE.Path();
  hole.moveTo(-inner, -inner);
  hole.lineTo(inner, -inner);
  hole.lineTo(inner, inner);
  hole.lineTo(-inner, inner);
  hole.closePath();
  shape.holes.push(hole);

  const depth = 0.064;
  const bevel = 0.018;
  const frame = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  });
  frame.rotateX(-Math.PI / 2);

  // Clean planar wood-grain UV projection on top/bottom & continuous miter wrap along outer edges
  const pos = frame.attributes.position;
  const norm = frame.attributes.normal;
  const uv = frame.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.abs(norm.getY(i)) > 0.5) {
      uv.setXY(i, x / 4.5 + 0.5, z / 4.5 + 0.5);
    } else {
      uv.setXY(i, (x + z) / 4.5, y / 1.5);
    }
  }
  uv.needsUpdate = true;

  frame.translate(0, -(depth + bevel) + 0.004, 0);
  return mergeStatic([frame]);
}

/**
 * Cabinetmaker inlaid satin brushed-brass inner lip collar & mitered corner spline keys
 * (merged into 1 draw call shared across all 16 decks).
 */
function createDeckBrassInlayGeometry() {
  const parts = [];
  const pinPos = 2.065;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const spline = new THREE.BoxGeometry(0.088, 0.024, 0.022);
      spline.rotateY((sx * sz > 0 ? 1 : -1) * Math.PI * 0.25);
      spline.translate(sx * pinPos, 0.008, sz * pinPos);
      parts.push(spline);
    }
  }
  // Flush inlaid satin-brass inner lip framing the glass/marble playing field
  const edge = 2.008;
  const thick = 0.018;
  const h = 0.014;
  for (const s of [-1, 1]) {
    const barX = new THREE.BoxGeometry(edge * 2 + thick, h, thick);
    barX.translate(0, 0.005, s * edge);
    parts.push(barX);
    const barZ = new THREE.BoxGeometry(thick, h, edge * 2 - thick);
    barZ.translate(s * edge, 0.005, 0);
    parts.push(barZ);
  }
  // Subtle lower brass trim shadow-line running around the outer walnut apron
  const outerRim = 2.142;
  for (const s of [-1, 1]) {
    const oX = new THREE.BoxGeometry(outerRim * 2 - 0.14, 0.016, 0.014);
    oX.translate(0, -0.056, s * outerRim);
    parts.push(oX);
    const oZ = new THREE.BoxGeometry(0.014, 0.016, outerRim * 2 - 0.14);
    oZ.translate(s * outerRim, -0.056, 0);
    parts.push(oZ);
  }
  return mergeStatic(parts);
}

/**
 * Heirloom Curved American Walnut Gallery Table cradling all 4 architectural towers.
 * Ergonomic crescent-arch sweep with soft bullnose waterfall bevels and natural wood grain UVs.
 */
function createCrescentTableGeometry(height = 0.48, bevel = 0.095) {
  const halfSpan = 11.55;
  const segs = 36;
  const frontZ = x => 3.96 + 0.0148 * x * x;
  const backZ = x => -3.54 + 0.0175 * x * x;

  const shape = new THREE.Shape();
  shape.moveTo(-halfSpan, -frontZ(-halfSpan) + 0.45);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = -halfSpan + t * halfSpan * 2;
    const tipInset = Math.pow(Math.abs(x) / halfSpan, 6.0) * 0.42;
    const z = frontZ(x) - tipInset;
    shape.lineTo(x, -z);
  }
  shape.quadraticCurveTo(halfSpan + 0.72, -(frontZ(halfSpan) + backZ(halfSpan)) * 0.5, halfSpan, -backZ(halfSpan) - 0.35);
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const x = -halfSpan + t * halfSpan * 2;
    const tipInset = Math.pow(Math.abs(x) / halfSpan, 6.0) * 0.34;
    const z = backZ(x) + tipInset;
    shape.lineTo(x, -z);
  }
  shape.quadraticCurveTo(-halfSpan - 0.72, -(frontZ(halfSpan) + backZ(halfSpan)) * 0.5, -halfSpan, -frontZ(-halfSpan) + 0.45);

  const coreH = Math.max(0.08, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreH,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.abs(norm.getY(i)) > 0.5) {
      uv.setXY(i, x / 13.0 + 0.5, z / 10.5 + 0.5);
    } else {
      uv.setXY(i, (x + z) / 11.0, y / 3.5);
    }
  }
  uv.needsUpdate = true;
  geo.translate(0, -(coreH + bevel), 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Precision inlaid solid satin-brass bead following the sweeping walnut table edge.
 */
function createCrescentRimTube(xStart, xEnd, zFn, yPos, radius = 0.024, segments = 32) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = xStart + (xEnd - xStart) * t;
    pts.push(new THREE.Vector3(x, yPos, zFn(x)));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, segments, radius, 8, false);
}

/**
 * Chamfered architectural walnut table slab with smooth beveled waterfall edge (Grand Table mode).
 */
function createChamferedSlabGeometry(width, depth, height, cornerR = 0.36, bevel = 0.095) {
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

  const coreH = Math.max(0.06, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: coreH,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.abs(norm.getY(i)) > 0.5) {
      uv.setXY(i, x / 13.0 + 0.5, z / 11.0 + 0.5);
    } else {
      uv.setXY(i, (x + z) / 12.0, y / 4.0);
    }
  }
  uv.needsUpdate = true;
  geo.translate(0, -(coreH + bevel), 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Recessed billiard-green baize capture gallery inlaid flush into the walnut apron.
 */
function createCaptureChannel(length, width, mats, receiveShadow) {
  const g = new THREE.Group();
  const hw = length * 0.5;
  const hd = width * 0.5;
  const rail = 0.036;

  const rimParts = [];
  for (const sz of [-1, 1]) {
    const bar = new THREE.BoxGeometry(length, 0.024, rail);
    bar.translate(0, 0.012, sz * (hd - rail * 0.5));
    rimParts.push(bar);
  }
  for (const sx of [-1, 1]) {
    const bar = new THREE.BoxGeometry(rail, 0.024, width);
    bar.translate(sx * (hw - rail * 0.5), 0.012, 0);
    rimParts.push(bar);
  }
  const rimMesh = new THREE.Mesh(mergeStatic(rimParts), mats.brassTrim);
  g.add(rimMesh);

  const floorGeo = new THREE.PlaneGeometry(length - rail * 2, width - rail * 2);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, mats.captureVelvet);
  floorMesh.position.y = 0.014;
  floorMesh.receiveShadow = receiveShadow;
  g.add(floorMesh);

  return g;
}

/**
 * Builds a photorealistic, 100% opaque Architectural Museum Gallery Room:
 * 1. Solid Honed Roman Travertine Floor receiving authentic soft sunlight shadows
 * 2. Flush Solid Satin-Brass Gallery Floor Medallion Ring (zero transparency sorting!)
 * 3. Curved Architectural Fluted Smoked-Oak Wainscot & Warm Limewash Plaster Gallery Alcove Wall
 * 4. Smooth Daylight Atrium / Evening Study Sky Dome (ZERO stars, ZERO particles, ZERO wireframe!)
 */
function buildArchitecturalGallery(mats, receiveShadow) {
  const group = new THREE.Group();

  // 1. Solid Honed Travertine Architectural Floor (opaque depth-writing, zero sorting pops)
  const floorGeo = new THREE.CircleGeometry(72, 64);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, mats.galleryFloorMat);
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = receiveShadow;
  group.add(floor);

  // 2. Subtle Flush Solid Brushed-Brass Architectural Gallery Floor Ring surrounding the chess table
  const floorRingGeo = new THREE.RingGeometry(19.0, 19.14, 72);
  floorRingGeo.rotateX(-Math.PI / 2);
  const floorRing = new THREE.Mesh(floorRingGeo, mats.brassTrim);
  floorRing.position.set(0, FLOOR_Y + 0.008, 0.4);
  group.add(floorRing);

  // 3. Curved Architectural Gallery Alcove Wall behind the chess table (pale travertine wainscot + brass dado + limewash plaster)
  const alcoveRadius = 40;
  const arcStart = Math.PI * 0.52;
  const arcLen = Math.PI * 0.96;

  const wainscotH = 4.6;
  const wainscotGeo = new THREE.CylinderGeometry(alcoveRadius, alcoveRadius, wainscotH, 48, 1, true, arcStart, arcLen);
  const wainscotMat = mats.galleryWoodWallMat;
  wainscotMat.side = THREE.BackSide;
  const wainscot = new THREE.Mesh(wainscotGeo, wainscotMat);
  wainscot.position.set(0, FLOOR_Y + wainscotH * 0.5, 2.0);
  group.add(wainscot);

  // Crisp brushed-brass architectural dado rail separating fluted oak paneling from plaster above
  const dadoGeo = new THREE.TorusGeometry(alcoveRadius - 0.08, 0.085, 8, 56, arcLen);
  dadoGeo.rotateX(Math.PI / 2);
  dadoGeo.rotateY(-Math.PI * 0.5 - arcStart);
  const dadoMesh = new THREE.Mesh(dadoGeo, mats.brassTrim);
  dadoMesh.position.set(0, FLOOR_Y + wainscotH, 2.0);
  group.add(dadoMesh);

  // Baseboard plinth along floor junction
  const baseboardGeo = new THREE.CylinderGeometry(alcoveRadius - 0.14, alcoveRadius - 0.14, 0.45, 48, 1, true, arcStart, arcLen);
  const baseboardMat = mats.patinatedBronze.clone();
  baseboardMat.side = THREE.BackSide;
  const baseboard = new THREE.Mesh(baseboardGeo, baseboardMat);
  baseboard.position.set(0, FLOOR_Y + 0.225, 2.0);
  group.add(baseboard);

  // Warm architectural limewash plaster upper gallery wall
  const upperH = 16.0;
  const upperWallGeo = new THREE.CylinderGeometry(alcoveRadius + 0.12, alcoveRadius + 0.12, upperH, 48, 1, true, arcStart, arcLen);
  const upperMat = mats.galleryPlasterMat;
  upperMat.side = THREE.BackSide;
  const upperWall = new THREE.Mesh(upperWallGeo, upperMat);
  upperWall.position.set(0, FLOOR_Y + wainscotH + upperH * 0.5, 2.0);
  group.add(upperWall);

  // 4. Clean Architectural Daylight / Study Cyclorama Sky Dome
  const domeGeo = new THREE.SphereGeometry(118, 28, 18);
  const domeMesh = new THREE.Mesh(domeGeo, mats.studioDomeMat);
  domeMesh.frustumCulled = false;
  group.add(domeMesh);

  return {
    group,
    dispose() {
      floorGeo.dispose();
      floorRingGeo.dispose();
      wainscotGeo.dispose();
      dadoGeo.dispose();
      baseboardGeo.dispose();
      baseboardMat.dispose();
      upperWallGeo.dispose();
      domeGeo.dispose();
    },
  };
}

function defaultCameraPose(architecture, aspect, isTitle = false, preset = 'gallery') {
  const safeAspect = Math.max(0.38, aspect || 1.6);
  const vFovRad = (34 * Math.PI) / 180;
  const tanHalfV = Math.tan(vFovRad / 2);
  const tanHalfH = tanHalfV * safeAspect;

  if (architecture === 'towers') {
    const halfSpanX = isTitle ? 12.6 : 11.9;
    const minDistForWidth = halfSpanX / tanHalfH + 3.2;
    if (isTitle && safeAspect >= 1.05) {
      const dist = Math.max(22.6, minDistForWidth);
      return {
        pos: new THREE.Vector3(-dist * 0.11, dist * 0.365, dist * 0.94),
        target: new THREE.Vector3(0.0, 3.35, 0.22),
      };
    }
    const dist = Math.max(21.8, minDistForWidth);
    if (preset === 'white') {
      return {
        pos: new THREE.Vector3(-dist * 0.34, dist * 0.36, dist * 0.89),
        target: new THREE.Vector3(0.0, 3.20, 0.18),
      };
    }
    if (preset === 'top') {
      return {
        pos: new THREE.Vector3(0, dist * 0.92, dist * 0.48),
        target: new THREE.Vector3(0, 2.35, 0.35),
      };
    }
    return {
      pos: new THREE.Vector3(-dist * 0.12, dist * 0.382, dist * 0.93),
      target: new THREE.Vector3(0.05, 3.22, 0.20),
    };
  }

  // Grand Walnut & Calacatta Marble Tabletop panoramic elevation
  const minDistForWidth = 14.2 / tanHalfH + 5.6;
  const dist = Math.max(30.5, minDistForWidth);
  if (preset === 'white') {
    return {
      pos: new THREE.Vector3(-dist * 0.28, dist * 0.65, dist * 0.72),
      target: new THREE.Vector3(0, 0.1, 1.1),
    };
  }
  if (preset === 'top') {
    return {
      pos: new THREE.Vector3(0, dist * 0.98, dist * 0.24),
      target: new THREE.Vector3(0, 0.1, 0.75),
    };
  }
  return {
    pos: new THREE.Vector3(-dist * 0.14, dist * 0.74, dist * 0.69),
    target: new THREE.Vector3(0.15, 0.1, 1.45),
  };
}

export function createBoard3D(container, callbacks = {}) {
  const isSoftwareGl = detectSoftwareGl();

  // Direct Native MSAA WebGL2 Renderer (ZERO post-process bloom flicker, 2x faster framerate, razor-sharp edges!)
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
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
  const bgDay = new THREE.Color(0xe5dfd4);
  const bgNight = new THREE.Color(0x181410);
  scene.background = bgDay.clone();
  scene.fog = new THREE.FogExp2(0xe5dfd4, 0.0046);

  const galleryEnvs = createGalleryEnvironments(renderer);
  scene.environment = galleryEnvs.sunlit.texture;

  const initW = Math.max(container.clientWidth || window.innerWidth, 300);
  const initH = Math.max(container.clientHeight || window.innerHeight, 300);
  const camera = new THREE.PerspectiveCamera(34, initW / initH, 0.25, 220);
  let cachedTitlePose = defaultCameraPose('towers', initW / initH, true);
  camera.position.copy(cachedTitlePose.pos);
  renderer.setSize(initW, initH, false);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(cachedTitlePose.target);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.085;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.95;
  controls.panSpeed = 0.85;
  controls.minDistance = 6.2;
  controls.maxDistance = 68;
  controls.minPolarAngle = 0.14;
  controls.maxPolarAngle = Math.PI * 0.478;
  controls.update();

  // --- Photorealistic Architectural Gallery Lighting (Real RectAreaLight Skylight + Crisp 2048 Shadows) ---
  const hemi = new THREE.HemisphereLight(0xfffaf0, 0x8b7e6d, 0.86);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff2dc, 2.05);
  keyLight.position.set(-14, 27, 17);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 6;
    keyLight.shadow.camera.far = 68;
    const d = 17.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.020;
  }
  scene.add(keyLight);

  // Soft balanced architectural window fill from the opposite gallery wall
  const fillLight = new THREE.DirectionalLight(0xf0f4fa, 0.88);
  fillLight.position.set(17, 21, 16);
  scene.add(fillLight);

  // Gentle rear gallery clerestory rim separating dark ebony pieces crisply from wood/stone
  const rimLight = new THREE.DirectionalLight(0xf6efe4, 0.96);
  rimLight.position.set(2, 20, -24);
  scene.add(rimLight);

  // True GPU Rectangular Architectural Skylight & Warm Gallery Side Window (photorealistic softbox reflections!)
  let skylightRect = null;
  let windowRect = null;
  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    skylightRect = new THREE.RectAreaLight(0xfffaf0, 2.2, 26, 9);
    skylightRect.position.set(0, 18.5, 2.5);
    skylightRect.lookAt(0, 2, 0);
    scene.add(skylightRect);

    windowRect = new THREE.RectAreaLight(0xfff0d4, 1.5, 14, 10);
    windowRect.position.set(-20, 10, 10);
    windowRect.lookAt(0, 2, 0);
    scene.add(windowRect);
  }

  let requestRender = () => {};
  const mats = createMaterialLibrary(renderer, isSoftwareGl, () => requestRender());
  const pieceFactory = createPieceFactory(mats, !isSoftwareGl);

  const galleryRoom = buildArchitecturalGallery(mats, !isSoftwareGl);
  scene.add(galleryRoom.group);

  const towersFurniture = new THREE.Group();
  const tabletopFurniture = new THREE.Group();
  scene.add(towersFurniture);
  scene.add(tabletopFurniture);

  let isMidnightTheme = false;

  const plaqueCache = new Map();
  function getPlaqueMat(text, compact = false, dark = false) {
    const key = `${text}|${compact ? 1 : 0}|${dark ? 1 : 0}`;
    if (plaqueCache.has(key)) return plaqueCache.get(key);
    const tex = makeBrassMedallionTexture(text, mats.maxAniso, { compact, dark });
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.30,
      metalness: dark ? 0.30 : 0.56,
      envMapIntensity: 0.95,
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
      opacity: 0.90,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    edgeStripCache.set(key, { tex, mat });
    return edgeStripCache.get(key);
  }

  // =========================================================================
  // 1. HEIRLOOM CURVED AMERICAN WALNUT GALLERY TABLE & 4 ARCHITECTURAL TOWERS
  // =========================================================================
  const crescentSlabGeo = createCrescentTableGeometry(0.48, 0.095);
  const towerPlinth = new THREE.Mesh(crescentSlabGeo, mats.walnut);
  towerPlinth.position.set(0, 0, 0);
  towerPlinth.receiveShadow = !isSoftwareGl;
  towerPlinth.castShadow = !isSoftwareGl;
  towersFurniture.add(towerPlinth);

  // Precision-inlaid solid satin brushed-brass gallery trim beads hugging the walnut crescent curve (ZERO neon!)
  const frontCurveZ = x => 3.99 + 0.0148 * x * x - Math.pow(Math.abs(x) / 11.55, 6.0) * 0.42;
  const topPerimeterArcGeo = createCrescentRimTube(-11.0, 11.0, x => 3.74 + 0.0148 * x * x - Math.pow(Math.abs(x) / 11.55, 6.0) * 0.38, 0.012, 0.022, 40);
  const lowerBrassBeadGeo = createCrescentRimTube(-11.2, 11.2, frontCurveZ, -0.24, 0.026, 40);
  towersFurniture.add(new THREE.Mesh(topPerimeterArcGeo, mats.brassTrim));
  towersFurniture.add(new THREE.Mesh(lowerBrassBeadGeo, mats.brassTrim));

  // Sleek recessed billiard-green baize capture galleries seated cleanly in the open central front walnut apron (zero plinth overlap!)
  const leftCaptureTray = createCaptureChannel(3.85, 0.84, mats, !isSoftwareGl);
  leftCaptureTray.position.set(-2.35, 0.003, 3.06);
  leftCaptureTray.rotation.y = 0.06;
  towersFurniture.add(leftCaptureTray);

  const rightCaptureTray = createCaptureChannel(3.85, 0.84, mats, !isSoftwareGl);
  rightCaptureTray.position.set(2.35, 0.003, 3.06);
  rightCaptureTray.rotation.y = -0.06;
  towersFurniture.add(rightCaptureTray);

  // Sculpted Architectural Solid-Walnut & Patinated-Bronze Trestle Pedestal Legs + Turned Brass Sabots
  const trestleWalnutParts = [];
  const trestleBronzeParts = [];
  const trestleBrassParts = [];
  const legH = Math.abs(FLOOR_Y) - 0.48;
  for (const side of [-1, 1]) {
    // Pair of gracefully splayed tapered architectural legs under each wing
    for (const sz of [-1.25, 1.65]) {
      const leg = new THREE.CylinderGeometry(0.24, 0.16, legH - 0.18, 16);
      leg.rotateZ(side * 0.06);
      leg.translate(side * 6.85, FLOOR_Y + 0.18 + (legH - 0.18) * 0.5, sz);
      trestleWalnutParts.push(leg);

      // Turned satin-brass floor ferrule (sabot) resting cleanly on the travertine gallery floor
      const sabot = new THREE.CylinderGeometry(0.168, 0.19, 0.22, 16);
      sabot.translate(side * 6.72, FLOOR_Y + 0.11, sz);
      trestleBrassParts.push(sabot);

      // Upper bronze mounting capital under the tabletop
      const cap = new THREE.CylinderGeometry(0.32, 0.25, 0.14, 16);
      cap.translate(side * 6.96, -0.52, sz);
      trestleBronzeParts.push(cap);
    }
    // Cross-rail uniting front & back legs on each wing
    const sideRail = new THREE.BoxGeometry(0.22, 0.24, 3.15);
    sideRail.translate(side * 6.82, FLOOR_Y + 1.35, 0.20);
    trestleWalnutParts.push(sideRail);
  }
  // Central architectural walnut stretcher beam uniting both trestles
  const stretcher = new THREE.BoxGeometry(13.6, 0.24, 0.28);
  stretcher.translate(0, FLOOR_Y + 1.35, 0.20);
  trestleWalnutParts.push(stretcher);

  // Subtle brass central tension bar beneath the walnut stretcher
  const brassTie = new THREE.CylinderGeometry(0.038, 0.038, 13.4, 12);
  brassTie.rotateZ(Math.PI / 2);
  brassTie.translate(0, FLOOR_Y + 1.05, 0.20);
  trestleBrassParts.push(brassTie);

  const trestleWalnutMesh = new THREE.Mesh(mergeStatic(trestleWalnutParts), mats.walnut);
  trestleWalnutMesh.castShadow = !isSoftwareGl;
  trestleWalnutMesh.receiveShadow = !isSoftwareGl;
  towersFurniture.add(trestleWalnutMesh);

  const trestleBronzeMesh = new THREE.Mesh(mergeStatic(trestleBronzeParts), mats.patinatedBronze);
  towersFurniture.add(trestleBronzeMesh);

  const trestleBrassMesh = new THREE.Mesh(mergeStatic(trestleBrassParts), mats.brassTrim);
  towersFurniture.add(trestleBrassMesh);

  // 4 Museum-Grade Architectural Tower Plinths (Honed Travertine + Turned Satin-Brass Columns + Sphere Finials!)
  const towerPedestals = [];
  const towerSpines = [];
  const towerPlaques = [];
  const octBaseGeo = new THREE.CylinderGeometry(2.38, 2.58, 0.21, 8);
  octBaseGeo.rotateY(Math.PI / 8);
  const octCollarGeo = new THREE.CylinderGeometry(2.43, 2.48, 0.038, 8);
  octCollarGeo.rotateY(Math.PI / 8);
  const brassColumnGeo = new THREE.CylinderGeometry(0.052, 0.068, 1, 14);
  const columnFootGeo = new THREE.CylinderGeometry(0.115, 0.165, 0.20, 14);
  const finialOrbGeo = new THREE.SphereGeometry(0.095, 16, 12);
  const finialNeckGeo = new THREE.CylinderGeometry(0.068, 0.088, 0.09, 14);
  const armBeamGeo = new THREE.BoxGeometry(0.068, 0.052, 2.26);
  const armClampGeo = new THREE.CylinderGeometry(0.092, 0.092, 0.14, 14);
  const wPlaqueGeo = new THREE.PlaneGeometry(1.24, 0.42);

  for (let s = 0; s < 4; s++) {
    const pedGroup = new THREE.Group();

    // Stepped Honed Roman Travertine Base Pedestal + Brushed-Brass Collar (ZERO glowing neon rings!)
    const pedBase = new THREE.Mesh(octBaseGeo, mats.travertinePlinth);
    pedBase.position.y = 0.105;
    pedBase.receiveShadow = !isSoftwareGl;
    pedBase.castShadow = !isSoftwareGl;
    pedGroup.add(pedBase);

    const pedCollar = new THREE.Mesh(octCollarGeo, mats.brassTrim);
    pedCollar.position.y = 0.22;
    pedGroup.add(pedCollar);

    // Beveled engraved satin-brass W1-W4 museum plaque angled neatly toward the player
    const plaqueBezel = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.44, 0.050), mats.patinatedBronze);
    plaqueBezel.position.set(0, 0.125, 2.25);
    plaqueBezel.rotation.x = -0.82;
    pedGroup.add(plaqueBezel);

    const plaqueFace = new THREE.Mesh(wPlaqueGeo, getPlaqueMat(`W${s + 1}`, false, false).mat);
    plaqueFace.position.set(0, 0.142, 2.275);
    plaqueFace.rotation.x = -0.82;
    pedGroup.add(plaqueFace);
    towerPlaques.push(plaqueFace);

    // Twin Tapered Turned Satin-Brass Rear Architectural Columns + Sphere Finials (100% open front/sides!)
    const spinePosts = [];
    for (const sx of [-1.42, 1.42]) {
      const post = new THREE.Mesh(brassColumnGeo, mats.brassTrim);
      post.position.set(sx, 3.0, -2.26);
      post.castShadow = !isSoftwareGl;
      pedGroup.add(post);

      const foot = new THREE.Mesh(columnFootGeo, mats.patinatedBronze);
      foot.position.set(sx, 0.30, -2.26);
      pedGroup.add(foot);

      const neck = new THREE.Mesh(finialNeckGeo, mats.patinatedBronze);
      neck.position.set(sx, 6.2, -2.26);
      pedGroup.add(neck);

      const finial = new THREE.Mesh(finialOrbGeo, mats.brassTrim);
      finial.position.set(sx, 6.32, -2.26);
      pedGroup.add(finial);

      spinePosts.push({ post, neck, finial });
    }

    // 4 pairs of machined brushed-brass cantilevered cradle arms gliding synchronously with Z1-Z4
    const deckArms = [];
    for (let l = 0; l < 4; l++) {
      const armPair = new THREE.Group();
      for (const sx of [-1.42, 1.42]) {
        const arm = new THREE.Mesh(armBeamGeo, mats.patinatedBronze);
        arm.position.set(sx, -0.095, -1.12);
        armPair.add(arm);

        const clamp = new THREE.Mesh(armClampGeo, mats.brassTrim);
        clamp.position.set(sx, -0.092, -2.26);
        armPair.add(clamp);
      }
      pedGroup.add(armPair);
      deckArms.push(armPair);
    }

    towerSpines.push({ spinePosts, deckArms });
    towerPedestals.push(pedGroup);
    towersFurniture.add(pedGroup);
  }

  // Subtle Physical Satin-Brass Rear Architectural Tie-Rods joining W1 <-> W2 <-> W3 <-> W4 cleanly at Z1 & Z2
  const tieRodGeo = new THREE.CylinderGeometry(0.024, 0.024, 1, 10);
  const architecturalTies = [];
  for (let pair = 0; pair < 3; pair++) {
    for (const level of [0, 1]) {
      const rod = new THREE.Mesh(tieRodGeo, mats.brassTrim);
      towersFurniture.add(rod);
      architecturalTies.push({ pair, level, mesh: rod });
    }
  }

  // =========================================================================
  // 2. GRAND TERRACED AMERICAN WALNUT & CALACATTA MARBLE GALLERY TABLETOP
  // =========================================================================
  const grandSlabGeo = createChamferedSlabGeometry(26.2, 23.4, 0.62, 0.44, 0.10);
  const grandBase = new THREE.Mesh(grandSlabGeo, mats.walnut);
  grandBase.position.set(0, -0.02, 0);
  grandBase.receiveShadow = !isSoftwareGl;
  grandBase.castShadow = !isSoftwareGl;
  tabletopFurniture.add(grandBase);

  // 4 sculpted solid walnut & brass-sabot corner legs resting cleanly on the travertine floor
  const grandWalnutLegs = [];
  const grandBrassTrim = [];
  const gLegH = Math.abs(FLOOR_Y) - 0.62;
  for (const sx of [-10.4, 10.4]) {
    for (const sz of [-8.8, 8.8]) {
      const leg = new THREE.BoxGeometry(0.88, gLegH, 0.88);
      leg.translate(sx, FLOOR_Y + gLegH * 0.5, sz);
      grandWalnutLegs.push(leg);

      const sabot = new THREE.BoxGeometry(0.98, 0.22, 0.98);
      sabot.translate(sx, FLOOR_Y + 0.11, sz);
      grandBrassTrim.push(sabot);
    }
  }
  const grandApron = new THREE.BoxGeometry(25.4, 0.06, 22.6);
  grandApron.translate(0, -0.54, 0);
  grandWalnutLegs.push(grandApron);

  const grandLegsMesh = new THREE.Mesh(mergeStatic(grandWalnutLegs), mats.walnut);
  grandLegsMesh.castShadow = !isSoftwareGl;
  grandLegsMesh.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandLegsMesh);
  tabletopFurniture.add(new THREE.Mesh(mergeStatic(grandBrassTrim), mats.brassTrim));

  // Inlaid honed Roman Travertine central gallery bed on Grand Tabletop
  const grandField = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.032, 21.6), mats.travertinePlinth);
  grandField.position.set(0, -0.008, 0);
  grandField.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandField);

  // Two recessed billiard-green baize capture galleries on the left & right flanks
  for (const sideSign of [-1, 1]) {
    const channel = createCaptureChannel(10.6, 1.56, mats, !isSoftwareGl);
    channel.rotation.y = Math.PI / 2;
    channel.position.set(sideSign * 11.72, -0.015, 0);
    tabletopFurniture.add(channel);
  }

  const tabletopTrays = [];
  const tabletopPlaques = [];
  for (let s = 0; s < 4; s++) {
    const trayGroup = new THREE.Group();
    const trayBody = new THREE.Mesh(new THREE.BoxGeometry(9.50, 0.20, 9.90), mats.walnut);
    trayBody.position.y = 0.09;
    trayBody.receiveShadow = !isSoftwareGl;
    trayGroup.add(trayBody);

    const trayRim = new THREE.Mesh(new THREE.BoxGeometry(9.60, 0.036, 10.00), mats.brassTrim);
    trayRim.position.y = 0.155;
    trayGroup.add(trayRim);

    const trayWell = new THREE.Mesh(new THREE.BoxGeometry(9.12, 0.03, 9.52), mats.travertinePlinth);
    trayWell.position.y = 0.188;
    trayWell.receiveShadow = !isSoftwareGl;
    trayGroup.add(trayWell);

    const tPlaque = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.54), getPlaqueMat(`W${s + 1}`, false, false).mat);
    tPlaque.position.set(0, 0.218, 4.84);
    tPlaque.rotation.x = -Math.PI / 2 + 0.10;
    trayGroup.add(tPlaque);
    tabletopPlaques.push(tPlaque);

    tabletopTrays.push(trayGroup);
    tabletopFurniture.add(trayGroup);
  }

  // =========================================================================
  // 3. 16 REAL PHYSICAL 3D CHESS DECKS (SOLID WALNUT & BRASS BEZEL + SINGLE CLEAN PLAYING PLATE!)
  // =========================================================================
  const decksRoot = new THREE.Group();
  scene.add(decksRoot);

  const deckObjects = [];
  const deckBezelGeo = createDeckBezelGeometry();
  const deckBrassInlayGeo = createDeckBrassInlayGeometry();
  const deckSurfaceGeo = new THREE.PlaneGeometry(4.0, 4.0);
  deckSurfaceGeo.rotateX(-Math.PI / 2);

  const zPlaqueGeo = new THREE.PlaneGeometry(0.48, 0.22);
  const zPlaqueBackingGeo = new THREE.BoxGeometry(0.52, 0.25, 0.034);
  const edgeStripGeo = new THREE.PlaneGeometry(3.92, 0.26);
  edgeStripGeo.rotateX(-Math.PI / 2);

  for (let deckId = 0; deckId < 16; deckId++) {
    const slice = Math.floor(deckId / 4);
    const level = deckId % 4;
    const deckGroup = new THREE.Group();
    deckGroup.userData = { deckId, slice, level };

    // Solid 3D chamfered American Walnut outer perimeter frame (authentic cabinetmaker thickness!)
    const bezelMesh = new THREE.Mesh(deckBezelGeo, mats.deckWalnutFrame);
    bezelMesh.castShadow = !isSoftwareGl;
    bezelMesh.receiveShadow = !isSoftwareGl;
    deckGroup.add(bezelMesh);

    // Satin brushed-brass mitered corner spline keys & inner playing-field lip
    const brassInlayMesh = new THREE.Mesh(deckBrassInlayGeo, mats.brassTrim);
    deckGroup.add(brassInlayMesh);

    // SINGLE ultra-clean playing surface (ZERO stacked transparent slab behind it = ZERO sorting glitches!)
    const deckMat = createPbrDeckMaterial((slice + level) & 1, mats, slice);
    const surface = new THREE.Mesh(deckSurfaceGeo, deckMat);
    surface.position.y = 0.000;
    surface.receiveShadow = !isSoftwareGl;
    // Deterministic level-ordered transparent rendering (Z1 always draws cleanly behind Z2, Z3, Z4!)
    surface.renderOrder = level * 2;
    deckGroup.add(surface);

    // Sculpted solid walnut terrace riser visible only in Grand Tabletop mode
    const riser = new THREE.Mesh(new THREE.BoxGeometry(4.18, 1.0, 4.18), mats.walnut);
    riser.position.y = -0.56;
    riser.visible = false;
    deckGroup.add(riser);

    // Flush engraved satin-brass Z1–Z4 corner index tab on the front-left walnut bezel
    const zBack = new THREE.Mesh(zPlaqueBackingGeo, mats.patinatedBronze);
    zBack.position.set(-1.76, -0.036, 2.150);
    zBack.rotation.x = -0.26;
    deckGroup.add(zBack);

    const zPlaque = new THREE.Mesh(zPlaqueGeo, getPlaqueMat(`Z${level + 1}`, true, false).mat);
    zPlaque.position.set(-1.76, -0.031, 2.170);
    zPlaque.rotation.x = -0.26;
    deckGroup.add(zPlaque);

    // Crisp engraved coordinate indices along the walnut bezel border
    const stripA = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['A', 'B', 'C', 'D'], false).mat);
    stripA.position.set(0, 0.011, 2.068);
    deckGroup.add(stripA);

    const stripB = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['4', '3', '2', '1'], false).mat);
    stripB.position.set(-2.068, 0.011, 0);
    stripB.rotation.y = Math.PI / 2;
    deckGroup.add(stripB);

    decksRoot.add(deckGroup);
    deckObjects.push({
      deckId,
      slice,
      level,
      group: deckGroup,
      surface,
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
  // 4. ZERO-ALLOCATION INSTANCED MARKERS & CALM ARCHITECTURAL 4D SIGHTLINES
  // =========================================================================
  const sightlinesGroup = new THREE.Group();
  scene.add(sightlinesGroup);

  const checkRaysGroup = new THREE.Group();
  scene.add(checkRaysGroup);

  const piecesRoot = new THREE.Group();
  scene.add(piecesRoot);

  const capturesRoot = new THREE.Group();
  scene.add(capturesRoot);

  const ringLegalGeo = new THREE.RingGeometry(0.21, 0.30, 28);
  ringLegalGeo.rotateX(-Math.PI / 2);
  const dotLegalGeo = new THREE.CircleGeometry(0.125, 24);
  dotLegalGeo.rotateX(-Math.PI / 2);
  const ringCaptureGeo = new THREE.RingGeometry(0.32, 0.44, 32);
  ringCaptureGeo.rotateX(-Math.PI / 2);
  const squareFrameGeo = new THREE.RingGeometry(0.40, 0.48, 4);
  squareFrameGeo.rotateX(-Math.PI / 2);
  squareFrameGeo.rotateY(Math.PI / 4);

  const matSelected = new THREE.MeshBasicMaterial({ color: 0xb8821c, side: THREE.DoubleSide, transparent: true, opacity: 0.94, depthWrite: false });
  const matLastMove = new THREE.MeshBasicMaterial({ color: 0x167a84, side: THREE.DoubleSide, transparent: true, opacity: 0.80, depthWrite: false });
  const matLegalDot = new THREE.MeshBasicMaterial({ color: 0xb67d18, side: THREE.DoubleSide, transparent: true, opacity: 0.92, depthWrite: false });
  const matCapture = new THREE.MeshBasicMaterial({ color: 0xc94226, side: THREE.DoubleSide, transparent: true, opacity: 0.94, depthWrite: false });
  const matCheck = new THREE.MeshBasicMaterial({ color: 0xc22720, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false });
  const matHover = new THREE.MeshBasicMaterial({ color: 0x8e6218, side: THREE.DoubleSide, transparent: true, opacity: 0.88, depthWrite: false });

  const legalDotInst = new THREE.InstancedMesh(dotLegalGeo, matLegalDot, 64);
  legalDotInst.count = 0;
  legalDotInst.renderOrder = 10;
  legalDotInst.frustumCulled = false;
  scene.add(legalDotInst);

  const legalRingInst = new THREE.InstancedMesh(ringLegalGeo, matLegalDot, 64);
  legalRingInst.count = 0;
  legalRingInst.renderOrder = 10;
  legalRingInst.frustumCulled = false;
  scene.add(legalRingInst);

  const captureRingInst = new THREE.InstancedMesh(ringCaptureGeo, matCapture, 32);
  captureRingInst.count = 0;
  captureRingInst.renderOrder = 11;
  captureRingInst.frustumCulled = false;
  scene.add(captureRingInst);

  const selectedFrame = new THREE.Mesh(squareFrameGeo, matSelected);
  selectedFrame.visible = false;
  selectedFrame.renderOrder = 11;
  scene.add(selectedFrame);

  const checkFrame = new THREE.Mesh(squareFrameGeo, matCheck);
  checkFrame.visible = false;
  checkFrame.renderOrder = 11;
  scene.add(checkFrame);

  const lastFromFrame = new THREE.Mesh(squareFrameGeo, matLastMove);
  lastFromFrame.visible = false;
  lastFromFrame.renderOrder = 9;
  scene.add(lastFromFrame);

  const lastToFrame = new THREE.Mesh(squareFrameGeo, matLastMove);
  lastToFrame.visible = false;
  lastToFrame.renderOrder = 9;
  scene.add(lastToFrame);

  const hoverReticle = new THREE.Mesh(squareFrameGeo, matHover);
  hoverReticle.visible = false;
  hoverReticle.renderOrder = 12;
  scene.add(hoverReticle);

  // Tactile vertical brass plumb-line dropping onto the exact target square while carrying a piece
  const plumbGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 10);
  plumbGeo.translate(0, 0.5, 0);
  const plumbMat = new THREE.MeshBasicMaterial({ color: 0xb8821c, transparent: true, opacity: 0.90, depthWrite: false });
  const dragPlumb = new THREE.Mesh(plumbGeo, plumbMat);
  dragPlumb.visible = false;
  dragPlumb.renderOrder = 14;
  scene.add(dragPlumb);

  const dragDropRing = new THREE.Mesh(ringCaptureGeo, matSelected);
  dragDropRing.visible = false;
  dragDropRing.renderOrder = 14;
  scene.add(dragDropRing);

  // Calm Architectural Translucent 4D Sightlines (zero strobing sparkle, zero idle GPU loop!)
  const matRaySoft = createSightlineShaderMaterial(0xb07818, 0xdcb464, { opacity: 0.72 });
  const matRayHyper = createSightlineShaderMaterial(0x147480, 0x52bfb8, { opacity: 0.80 });
  const matRayActive = createSightlineShaderMaterial(0xd68c14, 0xf6d884, { opacity: 0.96 });
  const matRayCheck = createSightlineShaderMaterial(0xc02920, 0xe85a46, { opacity: 0.94 });
  const waypointGeo = new THREE.SphereGeometry(0.082, 12, 10);

  // --- Scene State ---
  let model = null;
  let layout = computeLayout3D({ architecture: 'towers', axes: [0, 1, 2, 3], flipped: false, deckSpread: 2.20 });
  let prevArchitecture = null;
  let prevAxesKey = '';
  let prevFlipped = null;
  let hoveredSquare = null;
  let isTitleMode = true;
  let marbleBlend = 0;

  let sightlineEntries = [];
  let activeHighlightedDest = null;
  let lastOverlaySignature = '';
  let lastCapturedSig = '';
  let archMorphPending = false;
  let decksWereMorphing = false;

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
          frameId = window.setTimeout(cb, 55);
        }
      };
      frameId = window.setTimeout(poll, 5);
    } else {
      frameId = window.setTimeout(cb, 65);
    }
  }

  // True On-Demand Render Scheduler: 0% idle GPU/CPU drain, instant 60–120 FPS on interaction!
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

      const stillMoving = stepSimulation(dt);
      const dampingActive = controls.update();
      renderer.render(scene, camera);

      const done = () => {
        renderBusy = false;
        if (renderDirty || stillMoving || dampingActive) requestRender();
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
    scene.fog.density = isMidnightTheme ? 0.0052 : 0.0044;
    scene.environment = isMidnightTheme ? galleryEnvs.midnight.texture : galleryEnvs.sunlit.texture;
    renderer.toneMappingExposure = isMidnightTheme ? 1.06 : 1.02;

    hemi.color.setHex(isMidnightTheme ? 0xffebd2 : 0xfffaf0);
    hemi.groundColor.setHex(isMidnightTheme ? 0x261f18 : 0x8b7e6d);
    hemi.intensity = isMidnightTheme ? 0.62 : 0.86;

    keyLight.color.setHex(isMidnightTheme ? 0xffdfb4 : 0xfff2dc);
    keyLight.intensity = isMidnightTheme ? 1.92 : 2.05;

    fillLight.color.setHex(isMidnightTheme ? 0xe4dfd8 : 0xf0f4fa);
    fillLight.intensity = isMidnightTheme ? 0.82 : 0.88;

    rimLight.color.setHex(isMidnightTheme ? 0xf2e6d6 : 0xf6efe4);
    rimLight.intensity = isMidnightTheme ? 1.08 : 0.96;

    if (skylightRect) {
      skylightRect.color.setHex(isMidnightTheme ? 0xffe4bc : 0xfffaf0);
      skylightRect.intensity = isMidnightTheme ? 1.55 : 2.2;
    }
    if (windowRect) {
      windowRect.color.setHex(isMidnightTheme ? 0xffd7a0 : 0xfff0d4);
      windowRect.intensity = isMidnightTheme ? 1.15 : 1.5;
    }

    mats.setTheme(isMidnightTheme);

    matSelected.color.setHex(isMidnightTheme ? 0xecc46a : 0xb8821c);
    matLastMove.color.setHex(isMidnightTheme ? 0x5cc4bc : 0x167a84);
    matLegalDot.color.setHex(isMidnightTheme ? 0xe8bf62 : 0xb67d18);
    matCapture.color.setHex(isMidnightTheme ? 0xe8704c : 0xc94226);
    matCheck.color.setHex(isMidnightTheme ? 0xe84c3c : 0xc22720);
    matHover.color.setHex(isMidnightTheme ? 0xf2d68a : 0x8e6218);
    plumbMat.color.setHex(isMidnightTheme ? 0xefd080 : 0xb8821c);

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
      segs = 20;
    } else {
      curve = pts.length === 2
        ? new THREE.LineCurve3(pts[0], pts[1])
        : new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.15);
      segs = Math.max(8, (pts.length - 1) * 7);
    }
    const tubeGeo = new THREE.TubeGeometry(curve, segs, radius, 8, false);
    const mesh = new THREE.Mesh(tubeGeo, material);
    mesh.renderOrder = 12;
    targetGroup.add(mesh);

    if (withWaypoints && !isJump && pts.length > 2) {
      for (let i = 1; i < pts.length - 1; i++) {
        const node = new THREE.Mesh(waypointGeo.clone(), material);
        node.position.copy(pts[i]);
        node.renderOrder = 13;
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

  const _upAxis = new THREE.Vector3(0, 1, 0);
  const _tieDir = new THREE.Vector3();
  function updateArchitecturalTies() {
    if (layout.architecture !== 'towers') return;
    const ordered = layout.groups.slice().sort((a, b) => a.center[0] - b.center[0]);
    for (const t of architecturalTies) {
      const gA = ordered[t.pair];
      const gB = ordered[t.pair + 1];
      const deckA = deckObjects[gA.slice * 4 + t.level];
      const deckB = deckObjects[gB.slice * 4 + t.level];
      _vA.set(gA.center[0] + 1.42, deckA.group.position.y - 0.09, gA.center[2] - 2.26);
      _vB.set(gB.center[0] - 1.42, deckB.group.position.y - 0.09, gB.center[2] - 2.26);
      _tieDir.subVectors(_vB, _vA);
      const len = _tieDir.length();
      t.mesh.position.copy(_vA).add(_vB).multiplyScalar(0.5);
      t.mesh.scale.set(1, Math.max(0.01, len), 1);
      if (len > 1e-4) {
        t.mesh.quaternion.setFromUnitVectors(_upAxis, _tieDir.divideScalar(len));
      }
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
        const topDeckY = grp.decks[3].center[1] + 0.48;
        const colH = topDeckY - 0.30;
        const spine = towerSpines[s];
        for (const { post, neck, finial } of spine.spinePosts) {
          post.scale.y = colH;
          post.position.y = 0.30 + colH * 0.5;
          neck.position.y = topDeckY + 0.04;
          finial.position.y = topDeckY + 0.16;
        }
      } else {
        tabletopTrays[s].position.set(grp.center[0], 0, grp.center[2]);
        tabletopPlaques[s].material = plaqueMat;
      }
    }

    for (const d of layout.decks) {
      const obj = deckObjects[d.id];
      const visSlice = layout.flipped ? 3 - d.slice : d.slice;
      obj.targetPos.set(d.center[0], d.center[1], d.center[2]);
      if (!obj.initialized || isSoftwareGl) {
        obj.group.position.copy(obj.targetPos);
        obj.initialized = true;
        marbleBlend = isTowers ? 0 : 1;
      }
      obj.uniforms.uParity.value = (d.slice + d.level) & 1;
      obj.uniforms.uSliceNorm.value = visSlice / 3.0;
      obj.deckMat.transparent = isTowers;
      obj.deckMat.depthWrite = !isTowers;
      obj.deckMat.needsUpdate = true;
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
    updateArchitecturalTies();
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
          duration: isJump ? 0.38 : Math.min(0.40, 0.18 + (wps.length - 1) * 0.08),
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
            mesh.scale.setScalar(0.80);
            const [cx, cy, cz] = captureSlotPosition(layout.architecture, side, idx);
            mesh.position.set(cx, cy - 0.012, cz);
            capturesRoot.add(mesh);
            capturedMeshes.push(mesh);
          });
        }
      }
    }
  }

  function stepSimulation(dt) {
    let active = false;
    const dampAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-12.0 * dt);
    const isTowers = layout.architecture === 'towers';

    const targetMarble = isTowers ? 0.0 : 1.0;
    if (Math.abs(marbleBlend - targetMarble) > 0.004) {
      marbleBlend += (targetMarble - marbleBlend) * dampAlpha;
      active = true;
    } else {
      marbleBlend = targetMarble;
    }

    if (camGoalPos && camGoalTarget) {
      const camAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-9.0 * dt);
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
      if (Math.abs(entry.mesh.rotation.x) > 0.002 || Math.abs(entry.mesh.rotation.z) > 0.002) {
        entry.mesh.rotation.x = THREE.MathUtils.damp(entry.mesh.rotation.x, 0, 14, dt);
        entry.mesh.rotation.z = THREE.MathUtils.damp(entry.mesh.rotation.z, 0, 14, dt);
        active = true;
      } else {
        entry.mesh.rotation.x = 0;
        entry.mesh.rotation.z = 0;
      }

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
        const isPlayableHover =
          !isTitleMode &&
          !pointerState?.dragging &&
          hoveredSquare === entry.square &&
          (callbacks.canGrab ? callbacks.canGrab(entry.square) : false);
        const isSelectedStatic = !isTitleMode && !pointerState?.dragging && model?.selected === entry.square;
        if (isPlayableHover || isSelectedStatic) {
          _vC.y += isSelectedStatic ? 0.13 : 0.095;
        }
        if (entry.settleT > 0) {
          entry.settleT = Math.max(0, entry.settleT - dt * 6.5);
          _vC.y += Math.sin(entry.settleT * Math.PI) * 0.068;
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
      if (isTowers) updateArchitecturalTies();
      if (archMorphPending) {
        sightlinesGroup.visible = false;
        checkRaysGroup.visible = false;
      }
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
        sightlinesGroup.visible = !isTitleMode;
        checkRaysGroup.visible = !isTitleMode;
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

  const PIECE_PICK_HEIGHT = [0, 0.96, 1.18, 1.24, 1.16, 1.38, 1.52];
  const PIECE_PICK_RADIUS = 0.35;
  const piecePickSlot = { t: 0, square: 0, deckId: 0, localX: 0, localZ: 0, point: new THREE.Vector3() };

  function makePiecePickResult(sq, t, origin, dir) {
    const sqInfo = layout.squares[sq];
    if (!sqInfo) return null;
    piecePickSlot.t = t;
    piecePickSlot.square = sq;
    piecePickSlot.deckId = sqInfo.deckId;
    piecePickSlot.localX = sqInfo.localX;
    piecePickSlot.localZ = sqInfo.localZ;
    piecePickSlot.point.set(
      origin.x + dir.x * t,
      origin.y + dir.y * t,
      origin.z + dir.z * t
    );
    return piecePickSlot;
  }

  function pickSquareAt(clientX, clientY, { preferLegal = false } = {}) {
    if (!model || !updateNdc(clientX, clientY)) return null;
    raycaster.setFromCamera(_ndc, camera);
    const origin = raycaster.ray.origin;
    const dir = raycaster.ray.direction;

    // 1. Zero-GC analytic ray-vs-cylinder test against all live 3D chessmen so touching
    //    or clicking a piece's body, neck, or crown grabs/selects that exact piece!
    let bestLegalSq = -1, bestLegalT = Infinity;
    let bestOwnSq = -1, bestOwnT = Infinity;
    let bestAnySq = -1, bestAnyT = Infinity;
    const draggedSq = pointerState?.dragging ? pointerState.fromSquare : -1;
    const aXZ = dir.x * dir.x + dir.z * dir.z;
    const r2 = PIECE_PICK_RADIUS * PIECE_PICK_RADIUS;

    for (const [sq, entry] of activePieces) {
      if (sq === draggedSq) continue;
      const p = entry.mesh.position;
      const h = PIECE_PICK_HEIGHT[Math.abs(entry.piece)] || 1.1;
      const yMin = p.y - 0.04;
      const yMax = p.y + h;
      let hitT = Infinity;

      if (aXZ > 1e-6) {
        const ox = origin.x - p.x;
        const oz = origin.z - p.z;
        const bXZ = 2 * (ox * dir.x + oz * dir.z);
        const cXZ = ox * ox + oz * oz - r2;
        const disc = bXZ * bXZ - 4 * aXZ * cXZ;
        if (disc >= 0) {
          const sqrtD = Math.sqrt(disc);
          const t1 = (-bXZ - sqrtD) / (2 * aXZ);
          if (t1 > 0) {
            const hy = origin.y + dir.y * t1;
            if (hy >= yMin && hy <= yMax) hitT = t1;
          }
          if (hitT === Infinity) {
            const t2 = (-bXZ + sqrtD) / (2 * aXZ);
            if (t2 > 0) {
              const hy = origin.y + dir.y * t2;
              if (hy >= yMin && hy <= yMax) hitT = t2;
            }
          }
        }
      }
      // Also test the circular crown cap for overhead views
      if (hitT === Infinity && Math.abs(dir.y) > 1e-4) {
        const tCap = (yMax - origin.y) / dir.y;
        if (tCap > 0) {
          const dx = origin.x + dir.x * tCap - p.x;
          const dz = origin.z + dir.z * tCap - p.z;
          if (dx * dx + dz * dz <= r2) hitT = tCap;
        }
      }

      if (hitT < Infinity) {
        if (preferLegal && model.destinations.has(sq) && hitT < bestLegalT) {
          bestLegalT = hitT;
          bestLegalSq = sq;
        }
        if (Math.sign(entry.piece) === model.state.turn && hitT < bestOwnT) {
          bestOwnT = hitT;
          bestOwnSq = sq;
        }
        if (hitT < bestAnyT) {
          bestAnyT = hitT;
          bestAnySq = sq;
        }
      }
    }

    if (preferLegal && model.destinations.size > 0 && bestLegalSq !== -1) {
      return makePiecePickResult(bestLegalSq, bestLegalT, origin, dir);
    }
    if (!preferLegal) {
      if (model.selected !== null && model.destinations.size > 0 && bestAnySq !== -1 && model.destinations.has(bestAnySq)) {
        return makePiecePickResult(bestAnySq, bestAnyT, origin, dir);
      }
      if (bestOwnSq !== -1) {
        return makePiecePickResult(bestOwnSq, bestOwnT, origin, dir);
      }
      if (model.selected === null && bestAnySq !== -1) {
        return makePiecePickResult(bestAnySq, bestAnyT, origin, dir);
      }
    }

    // 2. Analytic ray-plane intersection across all 16 physical decks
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
        const hit = pickSquareAt(event.clientX, event.clientY, { preferLegal: model?.selected !== null });
        setHover(hit ? hit.square : null);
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
      // Allow smooth tactile orbit inspection even on the Start Screen!
      controls.enabled = true;
      const showOverlays = !isTitleMode;
      sightlinesGroup.visible = showOverlays;
      checkRaysGroup.visible = showOverlays;
      legalDotInst.visible = showOverlays;
      legalRingInst.visible = showOverlays;
      captureRingInst.visible = showOverlays;
      if (isTitleMode) {
        clearDeckHoverUniforms();
        hoverReticle.visible = false;
        selectedFrame.visible = false;
        checkFrame.visible = false;
        lastFromFrame.visible = false;
        lastToFrame.visible = false;
        for (const d of deckObjects) d.uniforms.uHighlight.value = 1.0;
      } else if (model) {
        updateInstancedMarkers();
        rebuildVisualOverlays(true);
      }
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
      deckBrassInlayGeo.dispose();
      deckSurfaceGeo.dispose();
      crescentSlabGeo.dispose();
      topPerimeterArcGeo.dispose();
      lowerBrassBeadGeo.dispose();
      octBaseGeo.dispose();
      octCollarGeo.dispose();
      brassColumnGeo.dispose();
      columnFootGeo.dispose();
      finialOrbGeo.dispose();
      finialNeckGeo.dispose();
      armBeamGeo.dispose();
      armClampGeo.dispose();
      tieRodGeo.dispose();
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
