import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
 * Precision-machined 3D chamfered anodized-titanium perimeter bezel framing each 4x4 deck.
 * Hollow interior aperture [-2.00, 2.00] cradles the real PBR optical-crystal / marble playing field.
 */
function createDeckBezelGeometry() {
  const outer = 2.084;
  const r = 0.062;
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

  const depth = 0.048;
  const bevel = 0.015;
  const frame = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 5,
  });
  frame.rotateX(-Math.PI / 2);
  frame.translate(0, -(depth + bevel) + 0.004, 0);
  return mergeStatic([frame]);
}

/**
 * Watchmaker 18k champagne-gold micro-corner jewel pins & ultra-fine inner bezel hairline
 * (merged into 1 geometry shared across all 16 decks).
 */
function createDeckGoldAccentsGeometry() {
  const parts = [];
  const pinPos = 2.040;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pin = new THREE.CylinderGeometry(0.022, 0.026, 0.018, 10);
      pin.translate(sx * pinPos, 0.010, sz * pinPos);
      parts.push(pin);
    }
  }
  // Razor-thin gold inner hairline collar kissing the optical crystal perimeter
  const edge = 2.008;
  const thick = 0.014;
  const h = 0.010;
  for (const s of [-1, 1]) {
    const barX = new THREE.BoxGeometry(edge * 2 + thick, h, thick);
    barX.translate(0, 0.005, s * edge);
    parts.push(barX);
    const barZ = new THREE.BoxGeometry(thick, h, edge * 2 - thick);
    barZ.translate(s * edge, 0.005, 0);
    parts.push(barZ);
  }
  return mergeStatic(parts);
}

/**
 * Sweeping sculptural amphitheater crescent wing monolith cradling all 4 curved W-towers.
 * Replaces boxy rectangular slabs with a seamless beveled luxury hyper-instrument dais.
 */
function createCrescentMonolithGeometry(height = 0.44, bevel = 0.085) {
  const halfSpan = 11.45;
  const segs = 36;
  const frontZ = x => 3.92 + 0.0148 * x * x;
  const backZ = x => -3.56 + 0.0175 * x * x;

  const shape = new THREE.Shape();
  // Note: rotateX(-PI/2) maps shape (x, y) -> world (x, z = -y).
  // Wind CCW in shape space: left->right along bottom (y = -frontZ), then right->left along top (y = -backZ).
  shape.moveTo(-halfSpan, -frontZ(-halfSpan) + 0.45);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = -halfSpan + t * halfSpan * 2;
    const tipInset = Math.pow(Math.abs(x) / halfSpan, 6.0) * 0.42;
    const z = frontZ(x) - tipInset;
    shape.lineTo(x, -z);
  }
  // Smooth swept right wing tip
  shape.quadraticCurveTo(halfSpan + 0.72, -(frontZ(halfSpan) + backZ(halfSpan)) * 0.5, halfSpan, -backZ(halfSpan) - 0.35);
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const x = -halfSpan + t * halfSpan * 2;
    const tipInset = Math.pow(Math.abs(x) / halfSpan, 6.0) * 0.34;
    const z = backZ(x) + tipInset;
    shape.lineTo(x, -z);
  }
  // Smooth swept left wing tip
  shape.quadraticCurveTo(-halfSpan - 0.72, -(frontZ(halfSpan) + backZ(halfSpan)) * 0.5, -halfSpan, -frontZ(-halfSpan) + 0.45);

  const coreH = Math.max(0.06, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreH,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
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
 * Curved glowing light ribbon hugging the underside contour of the crescent monolith wing.
 */
function createCrescentRimTube(xStart, xEnd, zFn, yPos, radius = 0.042, segments = 28) {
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
 * Chamfered architectural table slab with smooth beveled waterfall perimeter (Grand Table mode).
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
  geo.translate(0, -(coreH + bevel), 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Recessed architectural capture channel inlaid flush into the Grand Tabletop apron.
 */
function createCaptureChannel(length, width, mats, receiveShadow) {
  const g = new THREE.Group();
  const hw = length * 0.5;
  const hd = width * 0.5;
  const rail = 0.032;

  const rimParts = [];
  for (const sz of [-1, 1]) {
    const bar = new THREE.BoxGeometry(length, 0.022, rail);
    bar.translate(0, 0.011, sz * (hd - rail * 0.5));
    rimParts.push(bar);
  }
  for (const sx of [-1, 1]) {
    const bar = new THREE.BoxGeometry(rail, 0.022, width);
    bar.translate(sx * (hw - rail * 0.5), 0.011, 0);
    rimParts.push(bar);
  }
  const rimMesh = new THREE.Mesh(mergeStatic(rimParts), mats.brassTrim);
  g.add(rimMesh);

  const floorGeo = new THREE.PlaneGeometry(length - rail * 2, width - rail * 2);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, mats.captureVelvet);
  floorMesh.position.y = 0.015;
  floorMesh.receiveShadow = receiveShadow;
  g.add(floorMesh);

  return g;
}

/**
 * Soft radial sprite texture for drifting cosmic observatory light motes.
 */
function makeMoteSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0.0, 'rgba(255, 248, 228, 1.0)');
  g.addColorStop(0.32, 'rgba(180, 224, 255, 0.58)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the Sovereign Tesseract Observatory in 5 ultra-fast GPU draw calls:
 * 1. Etched Mirror-Obsidian Celestial Astrolabe Floor
 * 2. Starlit Abyssal Nebula Sky Dome
 * 3. Live 4D-Rotating Stereographic Tesseract (Hypercube) Sculpture (32 edges + 16 star-nodes)
 * 4. Drifting Celestial Observatory Light Motes
 */
function buildArchitecturalGallery(mats, receiveShadow) {
  const group = new THREE.Group();

  // 1. Etched Mirror-Obsidian Celestial Astrolabe Floor
  const floorGeo = new THREE.CircleGeometry(128, 64);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, mats.astrolabeFloorMat);
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = receiveShadow;
  group.add(floor);

  // 2. Deep Celestial Starlit Observatory Sky Dome
  const domeGeo = new THREE.SphereGeometry(132, 32, 20);
  const domeMesh = new THREE.Mesh(domeGeo, mats.studioDomeMat);
  domeMesh.frustumCulled = false;
  group.add(domeMesh);

  // 3. Monumental Live 4D-Rotating Stereographic Hypercube (Tesseract) Vault Sculpture
  const tesseractGroup = new THREE.Group();
  tesseractGroup.position.set(1.15, 8.25, -16.6);
  group.add(tesseractGroup);

  const verts4 = [];
  for (let i = 0; i < 16; i++) {
    verts4.push([
      (i & 1) ? 1 : -1,
      (i & 2) ? 1 : -1,
      (i & 4) ? 1 : -1,
      (i & 8) ? 1 : -1,
    ]);
  }
  const edges = [];
  for (let i = 0; i < 16; i++) {
    for (let bit = 0; bit < 4; bit++) {
      const j = i ^ (1 << bit);
      if (j > i) edges.push([i, j]);
    }
  }

  const linePositions = new Float32Array(edges.length * 2 * 3);
  const lineColors = new Float32Array(edges.length * 2 * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(lineColors, 3));
  const lineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tesseractLines = new THREE.LineSegments(lineGeo, lineMat);
  tesseractLines.frustumCulled = false;
  tesseractGroup.add(tesseractLines);

  const nodeGeo = new THREE.OctahedronGeometry(0.115, 0);
  const nodeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const nodeInst = new THREE.InstancedMesh(nodeGeo, nodeMat, 16);
  nodeInst.frustumCulled = false;
  const cGold = new THREE.Color(1.42, 1.06, 0.44);
  const cCyan = new THREE.Color(0.32, 0.96, 1.56);
  const cTmp = new THREE.Color();
  tesseractGroup.add(nodeInst);

  const projPts = Array.from({ length: 16 }, () => new THREE.Vector3());
  const nodeDummy = new THREE.Object3D();

  function updateTesseract(t) {
    const aXW = t * 0.24 + 0.58;
    const aYZ = t * 0.17 + 0.36;
    const aXZ = t * 0.11 + 0.42;
    const cXW = Math.cos(aXW), sXW = Math.sin(aXW);
    const cYZ = Math.cos(aYZ), sYZ = Math.sin(aYZ);
    const cXZ = Math.cos(aXZ), sXZ = Math.sin(aXZ);

    for (let i = 0; i < 16; i++) {
      let [x, y, z, w] = verts4[i];
      // 4D rotation in XW plane (true 4th-dimension inside-out hypercube turn!)
      const nx = x * cXW - w * sXW;
      const nw = x * sXW + w * cXW;
      x = nx;
      w = nw;
      // 4D rotation in YZ plane
      const ny = y * cYZ - z * sYZ;
      const nz = y * sYZ + z * cYZ;
      y = ny;
      z = nz;
      // Gentle 3D XZ rotation
      const rx = x * cXZ - z * sXZ;
      const rz = x * sXZ + z * cXZ;
      x = rx;
      z = rz;

      const scale = 4.55 / (3.15 - w * 0.85);
      const px = x * scale;
      const py = y * scale * 0.86;
      const pz = z * scale * 0.72;
      projPts[i].set(px, py, pz);

      const nodeScale = 0.72 + (w + 1) * 0.28;
      nodeDummy.position.set(px, py, pz);
      nodeDummy.rotation.set(t * 0.6 + i, t * 0.4 + i, 0);
      nodeDummy.scale.setScalar(nodeScale);
      nodeDummy.updateMatrix();
      nodeInst.setMatrixAt(i, nodeDummy.matrix);

      const mixT = THREE.MathUtils.clamp(px / 7.5 + 0.5, 0, 1);
      cTmp.copy(cGold).lerp(cCyan, mixT);
      nodeInst.setColorAt(i, cTmp);
    }
    nodeInst.instanceMatrix.needsUpdate = true;
    if (nodeInst.instanceColor) nodeInst.instanceColor.needsUpdate = true;

    for (let e = 0; e < edges.length; e++) {
      const a = projPts[edges[e][0]];
      const b = projPts[edges[e][1]];
      const base = e * 6;
      linePositions[base] = a.x;
      linePositions[base + 1] = a.y;
      linePositions[base + 2] = a.z;
      linePositions[base + 3] = b.x;
      linePositions[base + 4] = b.y;
      linePositions[base + 5] = b.z;

      const tA = THREE.MathUtils.clamp(a.x / 7.5 + 0.5, 0, 1);
      cTmp.copy(cGold).lerp(cCyan, tA);
      lineColors[base] = cTmp.r;
      lineColors[base + 1] = cTmp.g;
      lineColors[base + 2] = cTmp.b;

      const tB = THREE.MathUtils.clamp(b.x / 7.5 + 0.5, 0, 1);
      cTmp.copy(cGold).lerp(cCyan, tB);
      lineColors[base + 3] = cTmp.r;
      lineColors[base + 4] = cTmp.g;
      lineColors[base + 5] = cTmp.b;
    }
    lineGeo.attributes.position.needsUpdate = true;
    lineGeo.attributes.color.needsUpdate = true;
  }
  updateTesseract(0.0);

  // 4. Drifting Celestial Observatory Light Motes (110 soft bokeh particles, 1 draw call)
  const moteCount = 110;
  const motePos = new Float32Array(moteCount * 3);
  const moteCol = new Float32Array(moteCount * 3);
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < moteCount; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = 11.5 + rand() * 24.0;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad - 4.0;
    const y = -1.5 + rand() * 16.5;
    motePos[i * 3] = x;
    motePos[i * 3 + 1] = y;
    motePos[i * 3 + 2] = z;
    const mixT = THREE.MathUtils.clamp(x / 24.0 + 0.5, 0, 1);
    cTmp.copy(cGold).lerp(cCyan, mixT);
    moteCol[i * 3] = cTmp.r;
    moteCol[i * 3 + 1] = cTmp.g;
    moteCol[i * 3 + 2] = cTmp.b;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCol, 3));
  const moteTex = makeMoteSpriteTexture();
  const moteMat = new THREE.PointsMaterial({
    size: 0.34,
    map: moteTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  group.add(motePoints);

  return {
    group,
    update(timeSec) {
      updateTesseract(timeSec);
      motePoints.rotation.y = timeSec * 0.014;
      motePoints.position.y = Math.sin(timeSec * 0.35) * 0.22;
    },
    setTheme(isMidnight) {
      tesseractGroup.visible = isMidnight;
      motePoints.visible = isMidnight;
    },
    dispose() {
      floorGeo.dispose();
      domeGeo.dispose();
      lineGeo.dispose();
      lineMat.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      moteGeo.dispose();
      moteTex.dispose();
      moteMat.dispose();
    },
  };
}

function defaultCameraPose(architecture, aspect, isTitle = false, preset = 'gallery') {
  const safeAspect = Math.max(0.38, aspect || 1.6);
  const vFovRad = (35 * Math.PI) / 180;
  const tanHalfV = Math.tan(vFovRad / 2);
  const tanHalfH = tanHalfV * safeAspect;

  if (architecture === 'towers') {
    const halfSpanX = isTitle ? 13.0 : 12.2;
    const minDistForWidth = halfSpanX / tanHalfH + 3.4;
    if (isTitle && safeAspect >= 1.05) {
      const dist = Math.max(23.2, minDistForWidth);
      return {
        pos: new THREE.Vector3(-dist * 0.11, dist * 0.365, dist * 0.94),
        target: new THREE.Vector3(0.0, 3.38, 0.22),
      };
    }
    const dist = Math.max(22.2, minDistForWidth);
    if (preset === 'white') {
      return {
        pos: new THREE.Vector3(-dist * 0.34, dist * 0.36, dist * 0.89),
        target: new THREE.Vector3(0.0, 3.20, 0.18),
      };
    }
    if (preset === 'top') {
      return {
        pos: new THREE.Vector3(0, dist * 0.94, dist * 0.48),
        target: new THREE.Vector3(0, 2.35, 0.35),
      };
    }
    // Heroic architectural 3/4 observatory perspective with 100% unobstructed view of all Z1-Z4 pieces
    return {
      pos: new THREE.Vector3(-dist * 0.12, dist * 0.385, dist * 0.93),
      target: new THREE.Vector3(0.06, 3.22, 0.20),
    };
  }

  // Grand Monolith Obsidian & Calacatta Tabletop panoramic elevation
  const minDistForWidth = 14.4 / tanHalfH + 5.8;
  const dist = Math.max(31.0, minDistForWidth);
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

  // High-performance WebGL2 renderer (GPU uses MSAA half-res selective HDR bloom; software GL renders direct)
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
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
  const bgDay = new THREE.Color(0xe0dbd2);
  const bgNight = new THREE.Color(0x050810);
  scene.background = bgNight.clone();
  scene.fog = new THREE.FogExp2(0x050810, 0.0036);

  // Dual symmetric luxury horology studio PMREM environments
  const galleryEnvs = createGalleryEnvironments(renderer);
  scene.environment = galleryEnvs.midnight.texture;

  const initW = Math.max(container.clientWidth || window.innerWidth, 300);
  const initH = Math.max(container.clientHeight || window.innerHeight, 300);
  const camera = new THREE.PerspectiveCamera(35, initW / initH, 0.25, 260);
  let cachedTitlePose = defaultCameraPose('towers', initW / initH, true);
  camera.position.copy(cachedTitlePose.pos);
  renderer.setSize(initW, initH, false);

  // GPU-only MSAA half-res selective HDR bloom (cinema-grade optical radiance on spectral crystal & sightlines at 60fps)
  let composer = null;
  let bloomPass = null;
  let composerRt = null;
  if (!isSoftwareGl) {
    const pr = renderer.getPixelRatio();
    composerRt = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(initW * pr)),
      Math.max(1, Math.floor(initH * pr)),
      { samples: 4, type: THREE.HalfFloatType },
    );
    composer = new EffectComposer(renderer, composerRt);
    composer.setPixelRatio(pr);
    composer.setSize(initW, initH);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(initW * 0.5)), Math.max(1, Math.floor(initH * 0.5))),
      0.34,
      0.48,
      0.80,
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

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

  // --- Symmetric Glare-Free Horology Studio 3-Point Lighting (W1–W4 equally luminous!) ---
  const hemi = new THREE.HemisphereLight(0xd2e4f4, 0x1b1f28, 0.72);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff2dc, 1.88);
  keyLight.position.set(-14, 28, 18);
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

  // Symmetric front-right pearl fill balancing W3/W4 equally with W1/W2
  const fillLight = new THREE.DirectionalLight(0xe8f1fc, 1.12);
  fillLight.position.set(16, 22, 18);
  scene.add(fillLight);

  // Centered high rear halo rim light: carves crisp liquid-platinum silhouettes on Black pieces with ZERO W4 glare!
  const rimLight = new THREE.DirectionalLight(0xdceaff, 1.48);
  rimLight.position.set(2, 22, -26);
  scene.add(rimLight);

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
  // 1. SOVEREIGN TESSERACT OBSERVATORY: SCULPTURAL CRESCENT MONOLITH & CRYSTAL TOWERS
  // =========================================================================
  const crescentSlabGeo = createCrescentMonolithGeometry(0.44, 0.085);
  const towerPlinth = new THREE.Mesh(crescentSlabGeo, mats.obsidianTable);
  towerPlinth.position.set(0, 0, 0);
  towerPlinth.receiveShadow = !isSoftwareGl;
  towerPlinth.castShadow = !isSoftwareGl;
  towersFurniture.add(towerPlinth);

  // Split-Spectrum Curved Front Chamfer & Under-Rim Energy Ribbon: Solar Gold (White -X) <-> Astral Sapphire (Black +X)
  const frontCurveZ = x => 3.98 + 0.0148 * x * x - Math.pow(Math.abs(x) / 11.45, 6.0) * 0.42;
  const backCurveZ = x => -3.50 + 0.0175 * x * x + Math.pow(Math.abs(x) / 11.45, 6.0) * 0.32;
  const leftUnderGeo = createCrescentRimTube(-11.2, -0.14, frontCurveZ, -0.22, 0.040, 24);
  const rightUnderGeo = createCrescentRimTube(0.14, 11.2, frontCurveZ, -0.22, 0.040, 24);
  const rearLeftUnderGeo = createCrescentRimTube(-10.8, -0.18, backCurveZ, -0.34, 0.036, 20);
  const rearRightUnderGeo = createCrescentRimTube(0.18, 10.8, backCurveZ, -0.34, 0.036, 20);
  towersFurniture.add(new THREE.Mesh(leftUnderGeo, mats.warmGlowStrip));
  towersFurniture.add(new THREE.Mesh(rightUnderGeo, mats.cyanGlowStrip));
  towersFurniture.add(new THREE.Mesh(rearLeftUnderGeo, mats.warmGlowStrip));
  towersFurniture.add(new THREE.Mesh(rearRightUnderGeo, mats.cyanGlowStrip));

  // Whisper-thin curved 18k champagne-gold & astral hairline gallery arcs inlaid along the crescent rim
  const leftCaptureArcGeo = createCrescentRimTube(-9.4, -1.9, x => 3.56 + 0.0152 * x * x, 0.014, 0.020, 22);
  const rightCaptureArcGeo = createCrescentRimTube(1.9, 9.4, x => 3.56 + 0.0152 * x * x, 0.014, 0.020, 22);
  const topPerimeterArcGeo = createCrescentRimTube(-11.0, 11.0, x => 3.74 + 0.0148 * x * x - Math.pow(Math.abs(x) / 11.45, 6.0) * 0.38, 0.012, 0.018, 36);
  towersFurniture.add(new THREE.Mesh(leftCaptureArcGeo, mats.brassTrim));
  towersFurniture.add(new THREE.Mesh(rightCaptureArcGeo, mats.platinumTrim));
  towersFurniture.add(new THREE.Mesh(topPerimeterArcGeo, mats.brassTrim));

  // Sculpted Angled Aerospace Wing-Fin Levitation Pylons + Glowing Quantum Levitation Rings (ZERO boxy desk legs!)
  const wingMetalParts = [];
  const wingTrimParts = [];
  const legH = Math.abs(FLOOR_Y) - 0.56;
  for (const side of [-1, 1]) {
    // Swept tapered blade fin angled gracefully inward beneath each wing
    const fin = new THREE.BoxGeometry(0.32, legH * 0.88, 3.6);
    fin.rotateZ(side * 0.24);
    fin.translate(side * 6.5, FLOOR_Y + legH * 0.54, 0.45);
    wingMetalParts.push(fin);

    // Sculpted hexagonal base thruster pedestal resting on the astrolabe floor
    const baseHub = new THREE.CylinderGeometry(1.18, 1.54, 0.22, 6);
    baseHub.translate(side * 6.05, FLOOR_Y + 0.11, 0.45);
    wingMetalParts.push(baseHub);

    const upperCollar = new THREE.CylinderGeometry(1.12, 0.96, 0.16, 6);
    upperCollar.translate(side * 6.88, -0.50, 0.45);
    wingTrimParts.push(upperCollar);

    // Radiant concentric Quantum Levitation Core Rings hovering around each thruster hub
    const levRingOuter = new THREE.TorusGeometry(1.62, 0.036, 10, 48);
    levRingOuter.rotateX(Math.PI / 2);
    const levOuterMesh = new THREE.Mesh(levRingOuter, side < 0 ? mats.warmGlowStrip : mats.cyanGlowStrip);
    levOuterMesh.position.set(side * 6.05, FLOOR_Y + 0.24, 0.45);
    towersFurniture.add(levOuterMesh);

    const levRingMid = new THREE.TorusGeometry(1.16, 0.028, 8, 40);
    levRingMid.rotateX(Math.PI / 2);
    const levMidMesh = new THREE.Mesh(levRingMid, side < 0 ? mats.warmGlowStrip : mats.cyanGlowStrip);
    levMidMesh.position.set(side * 6.32, FLOOR_Y + 1.15, 0.45);
    towersFurniture.add(levMidMesh);
  }
  // Swept horizontal titanium spine keel connecting the two wing-fin pylons
  const keel = new THREE.BoxGeometry(11.4, 0.18, 0.42);
  keel.translate(0, FLOOR_Y + 1.55, 0.30);
  wingMetalParts.push(keel);

  const centralRingGeo = new THREE.TorusGeometry(2.15, 0.026, 8, 56);
  centralRingGeo.rotateX(Math.PI / 2);
  const centralCoreRing = new THREE.Mesh(centralRingGeo, mats.latticeBeamMat);
  centralCoreRing.position.set(0, FLOOR_Y + 0.08, 0.35);
  towersFurniture.add(centralCoreRing);

  const trestleMetalMesh = new THREE.Mesh(mergeStatic(wingMetalParts), mats.patinatedBronze);
  trestleMetalMesh.receiveShadow = !isSoftwareGl;
  towersFurniture.add(trestleMetalMesh);

  const trestleBrassMesh = new THREE.Mesh(mergeStatic(wingTrimParts), mats.brassTrim);
  towersFurniture.add(trestleBrassMesh);

  // 4 Sculptural Quantum Tower Plinths + Swept Aerospace Blade Spines + Spectral Energy Cores + Prism Finials!
  const towerPedestals = [];
  const towerSpines = [];
  const towerPlaques = [];
  const octBaseGeo = new THREE.CylinderGeometry(2.68, 2.94, 0.24, 8);
  octBaseGeo.rotateY(Math.PI / 8);
  const octCollarGeo = new THREE.CylinderGeometry(2.74, 2.78, 0.036, 8);
  octCollarGeo.rotateY(Math.PI / 8);
  const spectralRingGeo = new THREE.TorusGeometry(2.44, 0.032, 8, 48);
  spectralRingGeo.rotateX(Math.PI / 2);
  const spineBladeGeo = new THREE.BoxGeometry(0.082, 1, 0.24);
  const spineCoreGeo = new THREE.BoxGeometry(0.026, 1, 0.052);
  const prismFinialGeo = new THREE.OctahedronGeometry(0.145, 0);
  const armBeamGeo = new THREE.BoxGeometry(0.066, 0.050, 2.30);
  const wPlaqueGeo = new THREE.PlaneGeometry(1.32, 0.46);

  for (let s = 0; s < 4; s++) {
    const pedGroup = new THREE.Group();

    // Chamfered octagonal obsidian monolith plinth + glowing 4D spectral compass ring
    const pedBase = new THREE.Mesh(octBaseGeo, mats.travertinePlinth);
    pedBase.position.y = 0.11;
    pedBase.receiveShadow = !isSoftwareGl;
    pedGroup.add(pedBase);

    const pedCollar = new THREE.Mesh(octCollarGeo, mats.titaniumFrame);
    pedCollar.position.y = 0.22;
    pedGroup.add(pedCollar);

    const spectralRing = new THREE.Mesh(spectralRingGeo, mats.spectralGlowMats[s]);
    spectralRing.position.y = 0.248;
    pedGroup.add(spectralRing);

    // Flush angled watchmaker W1-W4 engraved plate recessed neatly into front octagonal bevel
    const plaqueBezel = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.44, 0.048), mats.brassTrim);
    plaqueBezel.position.set(0, 0.135, 2.54);
    plaqueBezel.rotation.x = -0.82;
    pedGroup.add(plaqueBezel);

    const plaqueFace = new THREE.Mesh(wPlaqueGeo, getPlaqueMat(`W${s + 1}`, false, true).mat);
    plaqueFace.position.set(0, 0.152, 2.564);
    plaqueFace.rotation.x = -0.82;
    pedGroup.add(plaqueFace);
    towerPlaques.push(plaqueFace);

    // Twin sleek blackened-titanium aerospace rear blade spines + vertical HDR spectral cores + glowing diamond finials (ZERO towel bar!)
    const spinePosts = [];
    for (const sx of [-1.36, 1.36]) {
      const post = new THREE.Mesh(spineBladeGeo, mats.patinatedBronze);
      post.position.set(sx, 3.0, -2.24);
      post.castShadow = !isSoftwareGl;
      pedGroup.add(post);

      const core = new THREE.Mesh(spineCoreGeo, mats.spectralGlowMats[s]);
      core.position.set(sx, 3.0, -2.11);
      pedGroup.add(core);

      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.18, 6), mats.titaniumFrame);
      foot.position.set(sx, 0.29, -2.24);
      pedGroup.add(foot);

      const finial = new THREE.Mesh(prismFinialGeo, mats.spectralGlowMats[s]);
      finial.position.set(sx, 6.4, -2.24);
      finial.scale.set(0.85, 1.45, 0.85);
      pedGroup.add(finial);

      spinePosts.push({ post, core, finial });
    }

    // 4 pairs of anodized-titanium cantilevered cradle arms gliding synchronously with Z1-Z4
    const deckArms = [];
    for (let l = 0; l < 4; l++) {
      const armPair = new THREE.Group();
      for (const sx of [-1.36, 1.36]) {
        const arm = new THREE.Mesh(armBeamGeo, mats.titaniumFrame);
        arm.position.set(sx, -0.090, -1.08);
        armPair.add(arm);

        const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.12, 0.28), mats.brassTrim);
        clamp.position.set(sx, -0.082, -2.24);
        armPair.add(clamp);

        const glowNode = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.08), mats.spectralGlowMats[s]);
        glowNode.position.set(sx, -0.082, -2.06);
        armPair.add(glowNode);
      }
      pedGroup.add(armPair);
      deckArms.push(armPair);
    }

    towerSpines.push({ spinePosts, spectralRing, deckArms });
    towerPedestals.push(pedGroup);
    towersFurniture.add(pedGroup);
  }

  // 12 Horizontal 4D Tesseract Optical-Bridge Filaments linking W1 <-> W2 <-> W3 <-> W4 across every Z-level!
  const bridgeRodGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 6);
  const opticalBridges = [];
  for (let pair = 0; pair < 3; pair++) {
    for (let level = 0; level < 4; level++) {
      const rod = new THREE.Mesh(bridgeRodGeo, mats.latticeBeamMat);
      rod.renderOrder = -1;
      towersFurniture.add(rod);
      opticalBridges.push({ pair, level, mesh: rod });
    }
  }

  // =========================================================================
  // 2. GRAND TERRACED OBSIDIAN, WALNUT & CALACATTA MARBLE TABLETOP
  // =========================================================================
  const grandSlabGeo = createChamferedSlabGeometry(26.2, 23.4, 0.62, 0.44, 0.10);
  const grandBase = new THREE.Mesh(grandSlabGeo, mats.obsidianTable);
  grandBase.position.set(0, -0.02, 0);
  grandBase.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandBase);

  const grandGlow = new THREE.Mesh(new THREE.BoxGeometry(24.8, 0.048, 22.0), mats.warmGlowStrip);
  grandGlow.position.set(0, -0.65, 0);
  tabletopFurniture.add(grandGlow);

  // 4 sculpted blackened-titanium & brushed-gold corner piers resting solidly on the astrolabe floor
  const grandMetalLegs = [];
  const grandBrassTrim = [];
  const gLegH = Math.abs(FLOOR_Y) - 0.62;
  for (const sx of [-10.4, 10.4]) {
    for (const sz of [-8.8, 8.8]) {
      const leg = new THREE.BoxGeometry(0.92, gLegH, 0.92);
      leg.translate(sx, FLOOR_Y + gLegH * 0.5, sz);
      grandMetalLegs.push(leg);

      const sabot = new THREE.BoxGeometry(1.04, 0.18, 1.04);
      sabot.translate(sx, FLOOR_Y + 0.09, sz);
      grandBrassTrim.push(sabot);
    }
  }
  const grandApron = new THREE.BoxGeometry(25.4, 0.055, 22.6);
  grandApron.translate(0, -0.54, 0);
  grandMetalLegs.push(grandApron);

  tabletopFurniture.add(new THREE.Mesh(mergeStatic(grandMetalLegs), mats.patinatedBronze));
  tabletopFurniture.add(new THREE.Mesh(mergeStatic(grandBrassTrim), mats.brassTrim));

  // Inlaid honed-basalt central field on Grand Tabletop
  const grandField = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.032, 21.6), mats.travertinePlinth);
  grandField.position.set(0, -0.008, 0);
  grandField.receiveShadow = !isSoftwareGl;
  tabletopFurniture.add(grandField);

  // Two sleek lateral capture channels
  for (const sideSign of [-1, 1]) {
    const channel = createCaptureChannel(10.6, 1.56, mats, !isSoftwareGl);
    channel.rotation.y = Math.PI / 2;
    channel.position.set(sideSign * 11.72, -0.015, 0);
    tabletopFurniture.add(channel);
  }

  const tabletopTrays = [];
  const tabletopPlaques = [];
  const tabletopGlowRims = [];
  for (let s = 0; s < 4; s++) {
    const trayGroup = new THREE.Group();
    const trayBody = new THREE.Mesh(new THREE.BoxGeometry(9.50, 0.20, 9.90), mats.walnut);
    trayBody.position.y = 0.09;
    trayBody.receiveShadow = !isSoftwareGl;
    trayGroup.add(trayBody);

    const trayRim = new THREE.Mesh(new THREE.BoxGeometry(9.62, 0.038, 10.02), mats.brassTrim);
    trayRim.position.y = 0.15;
    trayGroup.add(trayRim);

    const trayGlow = new THREE.Mesh(new THREE.BoxGeometry(9.68, 0.022, 10.08), mats.spectralGlowMats[s]);
    trayGlow.position.y = 0.045;
    trayGroup.add(trayGlow);
    tabletopGlowRims.push(trayGlow);

    const trayWell = new THREE.Mesh(new THREE.BoxGeometry(9.12, 0.03, 9.52), mats.travertinePlinth);
    trayWell.position.y = 0.188;
    trayGroup.add(trayWell);

    const tPlaque = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.56), getPlaqueMat(`W${s + 1}`, false, true).mat);
    tPlaque.position.set(0, 0.218, 4.86);
    tPlaque.rotation.x = -Math.PI / 2 + 0.10;
    trayGroup.add(tPlaque);
    tabletopPlaques.push(tPlaque);

    tabletopTrays.push(trayGroup);
    tabletopFurniture.add(trayGroup);
  }

  // =========================================================================
  // 3. 16 ARCHITECTURAL DECKS: ANODIZED-TITANIUM BEZEL + 4D SPECTRAL PRISM CRYSTAL
  // =========================================================================
  const decksRoot = new THREE.Group();
  scene.add(decksRoot);

  const deckObjects = [];
  const deckBezelGeo = createDeckBezelGeometry();
  const deckGoldAccentsGeo = createDeckGoldAccentsGeometry();
  const deckSurfaceGeo = new THREE.PlaneGeometry(4.0, 4.0);
  deckSurfaceGeo.rotateX(-Math.PI / 2);
  // Real 3D beveled edge-lit prismatic crystal slab thickness beneath each floating deck!
  const deckCrystalSlabGeo = new THREE.BoxGeometry(4.08, 0.062, 4.08);

  const zPlaqueGeo = new THREE.PlaneGeometry(0.46, 0.21);
  const zPlaqueBackingGeo = new THREE.BoxGeometry(0.50, 0.24, 0.030);
  const edgeStripGeo = new THREE.PlaneGeometry(3.92, 0.28);
  edgeStripGeo.rotateX(-Math.PI / 2);

  for (let deckId = 0; deckId < 16; deckId++) {
    const slice = Math.floor(deckId / 4);
    const level = deckId % 4;
    const deckGroup = new THREE.Group();
    deckGroup.userData = { deckId, slice, level };

    // Sleek watchmaker anodized-titanium outer bezel
    const bezelMesh = new THREE.Mesh(deckBezelGeo, mats.titaniumFrame);
    bezelMesh.castShadow = !isSoftwareGl;
    bezelMesh.receiveShadow = !isSoftwareGl;
    deckGroup.add(bezelMesh);

    // 18k champagne-gold corner jewel pins & razor inner hairline
    const goldAccentMesh = new THREE.Mesh(deckGoldAccentsGeo, mats.brassTrim);
    deckGroup.add(goldAccentMesh);

    // Physical translucent 4D spectral edge-lit prismatic crystal slab beneath the playing plane
    const crystalSlab = new THREE.Mesh(deckCrystalSlabGeo, mats.crystalEdgeMats[slice]);
    crystalSlab.position.y = -0.034;
    crystalSlab.renderOrder = -1;
    deckGroup.add(crystalSlab);

    // Real Shadow-Receiving PBR Prismatic Optical Crystal / Dual-Stone Playing Surface (1 draw call!)
    const deckMat = createPbrDeckMaterial((slice + level) & 1, mats, slice);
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

    // Sleek low-profile watchmaker Z1–Z4 corner engraving flush with the front-left bezel
    const zBack = new THREE.Mesh(zPlaqueBackingGeo, mats.brassTrim);
    zBack.position.set(-1.78, -0.036, 2.105);
    zBack.rotation.x = -0.30;
    deckGroup.add(zBack);

    const zPlaque = new THREE.Mesh(zPlaqueGeo, getPlaqueMat(`Z${level + 1}`, true, true).mat);
    zPlaque.position.set(-1.78, -0.030, 2.125);
    zPlaque.rotation.x = -0.30;
    deckGroup.add(zPlaque);

    // Crisp laser-engraved coordinate strips along the bezel border
    const stripA = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['A', 'B', 'C', 'D'], true).mat);
    stripA.position.set(0, 0.011, 2.040);
    deckGroup.add(stripA);

    const stripB = new THREE.Mesh(edgeStripGeo, getEdgeStripMat(['4', '3', '2', '1'], true).mat);
    stripB.position.set(-2.040, 0.011, 0);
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

  // Pooled kinetic crystalline landing/capture shockwave pulse (1 draw call, zero GC)
  const shockwaveGeo = new THREE.PlaneGeometry(2.6, 2.6);
  shockwaveGeo.rotateX(-Math.PI / 2);
  const shockwaveMesh = new THREE.Mesh(shockwaveGeo, mats.shockwaveMat);
  shockwaveMesh.visible = false;
  shockwaveMesh.renderOrder = 7;
  scene.add(shockwaveMesh);
  let shockwaveState = { active: false, progress: 1, square: -1 };

  // Dual-Theme Optical-Fiber 4D Sightlines (jewel-sharp in Daylight AND luminous in Midnight!)
  const matRaySoft = createSightlineShaderMaterial(0xb97c18, 0xf2c972, { opacity: 0.72, speed: 1.8, pulseBoost: 0.55 });
  const matRayHyper = createSightlineShaderMaterial(0x0f7c8a, 0x5fe8d8, { opacity: 0.80, speed: 2.3, pulseBoost: 0.62 });
  const matRayActive = createSightlineShaderMaterial(0xe09618, 0xfff0b8, { opacity: 0.98, speed: 3.4, pulseBoost: 0.88 });
  const matRayCheck = createSightlineShaderMaterial(0xc82b20, 0xff5b42, { opacity: 0.95, speed: 3.2, pulseBoost: 0.82 });
  const waypointGeo = new THREE.SphereGeometry(0.088, 10, 8);

  // --- Scene State ---
  let model = null;
  let layout = computeLayout3D({ architecture: 'towers', axes: [0, 1, 2, 3], flipped: false, deckSpread: 2.20 });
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
      if (composer) composer.render();
      else renderer.render(scene, camera);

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
    scene.fog.density = isMidnightTheme ? 0.0036 : 0.0058;
    scene.environment = isMidnightTheme ? galleryEnvs.midnight.texture : galleryEnvs.sunlit.texture;
    renderer.toneMappingExposure = isMidnightTheme ? 1.08 : 0.96;
    if (bloomPass) bloomPass.strength = isMidnightTheme ? 0.34 : 0.08;

    hemi.color.setHex(isMidnightTheme ? 0xd2e4f4 : 0xfff8ef);
    hemi.groundColor.setHex(isMidnightTheme ? 0x1b1f28 : 0x7a7266);
    hemi.intensity = isMidnightTheme ? 0.72 : 0.68;

    keyLight.color.setHex(isMidnightTheme ? 0xfff2dc : 0xfff1da);
    keyLight.intensity = isMidnightTheme ? 1.88 : 1.82;

    fillLight.color.setHex(isMidnightTheme ? 0xe8f1fc : 0xf4eee4);
    fillLight.intensity = isMidnightTheme ? 1.12 : 0.72;

    rimLight.color.setHex(isMidnightTheme ? 0xdceaff : 0xc0daf0);
    rimLight.intensity = isMidnightTheme ? 1.48 : 0.88;

    mats.setTheme(isMidnightTheme);
    galleryRoom.setTheme(isMidnightTheme);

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

  const _upAxis = new THREE.Vector3(0, 1, 0);
  const _bridgeDir = new THREE.Vector3();
  function updateOpticalBridges() {
    if (layout.architecture !== 'towers') return;
    // Sort towers left-to-right visually so bridges always link adjacent neighbors cleanly
    const ordered = layout.groups.slice().sort((a, b) => a.center[0] - b.center[0]);
    for (const b of opticalBridges) {
      const gA = ordered[b.pair];
      const gB = ordered[b.pair + 1];
      const deckA = deckObjects[gA.slice * 4 + b.level];
      const deckB = deckObjects[gB.slice * 4 + b.level];
      _vA.set(gA.center[0] + 1.36, deckA.group.position.y - 0.08, gA.center[2] - 2.24);
      _vB.set(gB.center[0] - 1.36, deckB.group.position.y - 0.08, gB.center[2] - 2.24);
      _bridgeDir.subVectors(_vB, _vA);
      const len = _bridgeDir.length();
      b.mesh.position.copy(_vA).add(_vB).multiplyScalar(0.5);
      b.mesh.scale.set(1, Math.max(0.01, len), 1);
      if (len > 1e-4) {
        b.mesh.quaternion.setFromUnitVectors(_upAxis, _bridgeDir.divideScalar(len));
      }
    }
  }

  function triggerShockwave(square, pieceCode, wasCapture = false) {
    if (isSoftwareGl || !layout.squares[square]) return;
    shockwaveState.active = true;
    shockwaveState.progress = 0;
    shockwaveState.square = square;
    if (wasCapture) {
      mats.shockwaveMat.uniforms.uColor.value.setRGB(1.55, 0.52, 0.28);
    } else if (pieceCode > 0) {
      mats.shockwaveMat.uniforms.uColor.value.setRGB(1.48, 1.12, 0.44);
    } else {
      mats.shockwaveMat.uniforms.uColor.value.setRGB(0.32, 1.06, 1.56);
    }
    liveSquareWorld(square, shockwaveMesh.position);
    shockwaveMesh.position.y += 0.032;
    mats.shockwaveMat.uniforms.uProgress.value = 0;
    shockwaveMesh.visible = true;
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
      const visSlice = layout.flipped ? 3 - s : s;
      const plaqueMat = getPlaqueMat(grp.label, false, isMidnightTheme).mat;
      if (isTowers) {
        towerPedestals[s].position.set(grp.center[0], 0, grp.center[2]);
        towerPlaques[s].material = plaqueMat;
        const topDeckY = grp.decks[3].center[1] + 0.56;
        const colH = topDeckY - 0.28;
        const spine = towerSpines[s];
        spine.spectralRing.material = mats.spectralGlowMats[visSlice];
        for (const { post, core, finial } of spine.spinePosts) {
          post.scale.y = colH;
          post.position.y = 0.28 + colH * 0.5;
          core.scale.y = colH;
          core.position.y = 0.28 + colH * 0.5;
          core.material = mats.spectralGlowMats[visSlice];
          finial.position.y = topDeckY + 0.22;
          finial.material = mats.spectralGlowMats[visSlice];
        }
      } else {
        tabletopTrays[s].position.set(grp.center[0], 0, grp.center[2]);
        tabletopPlaques[s].material = plaqueMat;
        tabletopGlowRims[s].material = mats.spectralGlowMats[visSlice];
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
      obj.crystalSlab.material = mats.crystalEdgeMats[visSlice];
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
    updateOpticalBridges();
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

      const wasCapture = activePieces.has(animatedTo);
      if (wasCapture) {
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
          wasCapture,
          elapsed: 0,
          duration: isJump ? 0.40 : Math.min(0.42, 0.20 + (wps.length - 1) * 0.08),
        };
      } else {
        movingEntry.anim = null;
        liveSquareWorld(animatedTo, movingEntry.mesh.position);
        movingEntry.settleT = isSoftwareGl ? 0 : 1;
        triggerShockwave(animatedTo, newPieceCode, wasCapture);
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
            mesh.position.set(cx, cy - 0.014, cz);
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
      (isMidnightTheme || sightlinesGroup.children.length > 0 || checkRaysGroup.children.length > 0 || Boolean(pointerState?.dragging) || shockwaveState.active);
    if (hasAnimatedShaders) {
      shaderTime += dt;
      matRaySoft.uniforms.uTime.value = shaderTime;
      matRayHyper.uniforms.uTime.value = shaderTime;
      matRayActive.uniforms.uTime.value = shaderTime;
      matRayCheck.uniforms.uTime.value = shaderTime;
      mats.studioDomeMat.uniforms.uTime.value = shaderTime;
      mats.astrolabeFloorMat.uniforms.uTime.value = shaderTime;
      if (isMidnightTheme) galleryRoom.update(shaderTime);
      active = true;
    }

    if (shockwaveState.active) {
      shockwaveState.progress += dt * 1.95;
      if (shockwaveState.progress >= 1.0) {
        shockwaveState.active = false;
        shockwaveMesh.visible = false;
      } else {
        mats.shockwaveMat.uniforms.uProgress.value = shockwaveState.progress;
        if (shockwaveState.square >= 0) {
          liveSquareWorld(shockwaveState.square, shockwaveMesh.position);
          shockwaveMesh.position.y += 0.032;
        }
        active = true;
      }
    }

    const targetMarble = isTowers ? 0.0 : 1.0;
    if (Math.abs(marbleBlend - targetMarble) > 0.004) {
      marbleBlend += (targetMarble - marbleBlend) * dampAlpha;
      active = true;
    } else {
      marbleBlend = targetMarble;
    }

    if (isTitleMode && !isSoftwareGl && !camGoalPos) {
      const angle = Math.sin(now * 0.00020) * 0.16;
      const base = cachedTitlePose;
      const radius = Math.hypot(base.pos.x, base.pos.z);
      const baseYaw = Math.atan2(base.pos.x, base.pos.z);
      camera.position.x = Math.sin(baseYaw + angle) * radius;
      camera.position.z = Math.cos(baseYaw + angle) * radius;
      camera.position.y = base.pos.y + Math.sin(now * 0.00042) * 0.18;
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
          const wasCap = entry.anim.wasCapture;
          entry.anim = null;
          entry.settleT = 1;
          liveSquareWorld(entry.square, entry.mesh.position);
          triggerShockwave(entry.square, entry.piece, wasCap);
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
      if (isTowers) updateOpticalBridges();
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
    if (composer) {
      composer.setSize(w, h);
      bloomPass?.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    }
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
      deckGoldAccentsGeo.dispose();
      deckSurfaceGeo.dispose();
      deckCrystalSlabGeo.dispose();
      crescentSlabGeo.dispose();
      leftUnderGeo.dispose();
      rightUnderGeo.dispose();
      rearLeftUnderGeo.dispose();
      rearRightUnderGeo.dispose();
      leftCaptureArcGeo.dispose();
      rightCaptureArcGeo.dispose();
      topPerimeterArcGeo.dispose();
      centralRingGeo.dispose();
      octBaseGeo.dispose();
      octCollarGeo.dispose();
      spectralRingGeo.dispose();
      spineBladeGeo.dispose();
      spineCoreGeo.dispose();
      prismFinialGeo.dispose();
      bridgeRodGeo.dispose();
      shockwaveGeo.dispose();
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
      bloomPass?.dispose();
      composer?.dispose();
      composerRt?.dispose();
      renderer.dispose();
      if (el.parentNode === container) container.removeChild(el);
    },
  };
}
