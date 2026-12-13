import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SEGMENTS = 36;

function normalizeForMerge(rawGeo) {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    const count = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const key of Object.keys(geo.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      geo.deleteAttribute(key);
    }
  }
  rawGeo.dispose();
  return geo;
}

function mergeParts(list) {
  const normalized = list.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  normalized.forEach(g => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

function latheGeo(profile, segments = SEGMENTS) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

function createFootProfile(r) {
  return [
    [0.0005, 0.014],
    [r * 0.96, 0.014],
    [r * 1.0, 0.032],
    [r * 1.0, 0.072],
    [r * 0.93, 0.092],
    [r * 0.82, 0.126],
    [r * 0.88, 0.152],
    [r * 0.84, 0.172],
    [r * 0.72, 0.198],
  ];
}

function ringTorus(radius, tube, y, radialSegs = 10, tubularSegs = 32) {
  const g = new THREE.TorusGeometry(radius, tube, radialSegs, tubularSegs);
  g.rotateX(Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/**
 * Curved annular arc battlement merlon for the Rook (real turned architectural crown).
 */
function createCurvedMerlon(rInner, rOuter, arcSpan, height) {
  const shape = new THREE.Shape();
  const half = arcSpan * 0.5;
  shape.absarc(0, 0, rOuter, -half, half, false);
  shape.absarc(0, 0, rInner, half, -half, true);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.009,
    bevelSegments: 2,
    curveSegments: 6,
  });
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Builds merged static BufferGeometries (1 turned body + 1 satin-brass/bronze trim + 1 weighted baize felt foot pad)
 * for authentic museum Staunton silhouettes at ultra-low WebGL draw calls (ZERO neon glow rings!).
 */
function createMergedPieceGeometries() {
  const specs = {};

  // --- 1. PAWN ---
  {
    const body = latheGeo([
      ...createFootProfile(0.246),
      [0.146, 0.248],
      [0.104, 0.348],
      [0.090, 0.438],
      [0.148, 0.466],
      [0.146, 0.488],
      [0.092, 0.510],
      [0.088, 0.538],
      [0.142, 0.574],
      [0.168, 0.636],
      [0.158, 0.700],
      [0.118, 0.752],
      [0.056, 0.784],
      [0.0005, 0.794],
    ]);
    const trim = mergeParts([
      ringTorus(0.244, 0.015, 0.078),
      ringTorus(0.145, 0.016, 0.476),
    ]);
    specs[1] = { body: normalizeForMerge(body), trim, footR: 0.236, shadowRadius: 0.35 };
  }

  // --- 2. KNIGHT (Volumetric 3D Sculpted Stallion) ---
  {
    const base = latheGeo([
      ...createFootProfile(0.288),
      [0.194, 0.244],
      [0.184, 0.276],
      [0.218, 0.302],
      [0.210, 0.328],
      [0.178, 0.340],
      [0.0005, 0.340],
    ]);

    const headShape = new THREE.Shape();
    headShape.moveTo(-0.145, 0.314);
    headShape.lineTo(0.155, 0.314);
    headShape.quadraticCurveTo(0.215, 0.484, 0.195, 0.674);
    headShape.quadraticCurveTo(0.162, 0.844, 0.068, 0.929);
    headShape.lineTo(0.015, 0.939);
    headShape.quadraticCurveTo(-0.075, 0.909, -0.158, 0.844);
    headShape.lineTo(-0.272, 0.752);
    headShape.quadraticCurveTo(-0.308, 0.702, -0.262, 0.652);
    headShape.lineTo(-0.172, 0.650);
    headShape.quadraticCurveTo(-0.115, 0.682, -0.072, 0.722);
    headShape.quadraticCurveTo(-0.025, 0.629, -0.088, 0.519);
    headShape.quadraticCurveTo(-0.152, 0.419, -0.145, 0.314);

    const headMain = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.116,
      bevelEnabled: true,
      bevelThickness: 0.056,
      bevelSize: 0.044,
      bevelSegments: 5,
      curveSegments: 16,
    });
    headMain.translate(0, 0, -0.058);

    const cheekGeoL = new THREE.SphereGeometry(0.105, 16, 12);
    cheekGeoL.scale(1.18, 0.88, 0.52);
    cheekGeoL.translate(-0.045, 0.789, 0.064);

    const cheekGeoR = new THREE.SphereGeometry(0.105, 16, 12);
    cheekGeoR.scale(1.18, 0.88, 0.52);
    cheekGeoR.translate(-0.045, 0.789, -0.064);

    const chest = new THREE.SphereGeometry(0.135, 16, 12);
    chest.scale(1.05, 1.32, 0.88);
    chest.translate(0.02, 0.494, 0);

    const earL = new THREE.ConeGeometry(0.036, 0.135, 10);
    earL.rotateZ(-0.24);
    earL.rotateX(0.22);
    earL.translate(0.038, 0.969, 0.042);

    const earR = new THREE.ConeGeometry(0.036, 0.135, 10);
    earR.rotateZ(-0.24);
    earR.rotateX(-0.22);
    earR.translate(0.038, 0.969, -0.042);

    const snout = new THREE.SphereGeometry(0.064, 14, 10);
    snout.scale(1.18, 0.84, 0.78);
    snout.translate(-0.242, 0.696, 0);

    const body = mergeParts([base, headMain, cheekGeoL, cheekGeoR, chest, earL, earR, snout]);

    const trimParts = [
      ringTorus(0.284, 0.016, 0.080),
      ringTorus(0.214, 0.018, 0.309),
    ];
    const maneSpine = new THREE.TorusGeometry(0.225, 0.022, 10, 20, Math.PI * 0.66);
    maneSpine.rotateZ(-0.56);
    maneSpine.translate(0.008, 0.622, 0);
    trimParts.push(maneSpine);

    const bridle = new THREE.TorusGeometry(0.072, 0.010, 8, 18);
    bridle.rotateY(Math.PI / 2);
    bridle.rotateZ(0.45);
    bridle.translate(-0.185, 0.739, 0);
    trimParts.push(bridle);

    const trim = mergeParts(trimParts);
    specs[2] = { body, trim, footR: 0.278, shadowRadius: 0.39 };
  }

  // --- 3. BISHOP (Carved Mitre with Contoured Brass Cleft) ---
  {
    const body = latheGeo([
      ...createFootProfile(0.272),
      [0.166, 0.252],
      [0.114, 0.392],
      [0.098, 0.529],
      [0.168, 0.572],
      [0.166, 0.598],
      [0.112, 0.630],
      [0.158, 0.682],
      [0.182, 0.752],
      [0.168, 0.826],
      [0.126, 0.892],
      [0.068, 0.946],
      [0.026, 0.980],
      [0.0005, 0.989],
    ]);

    const cleftArc = new THREE.TorusGeometry(0.156, 0.014, 10, 24, Math.PI * 0.92);
    cleftArc.rotateX(Math.PI * 0.5);
    cleftArc.rotateZ(0.56);
    cleftArc.translate(0.022, 0.809, 0);

    const finial = new THREE.SphereGeometry(0.048, 18, 14);
    finial.scale(0.95, 1.12, 0.95);
    finial.translate(0, 1.026, 0);

    const trim = mergeParts([
      ringTorus(0.268, 0.015, 0.080),
      ringTorus(0.165, 0.017, 0.584),
      cleftArc,
      finial,
    ]);
    specs[3] = { body: normalizeForMerge(body), trim, footR: 0.262, shadowRadius: 0.37 };
  }

  // --- 4. ROOK (Turned Turret + Curved Architectural Battlements) ---
  {
    const turret = latheGeo([
      ...createFootProfile(0.288),
      [0.194, 0.244],
      [0.168, 0.292],
      [0.154, 0.569],
      [0.180, 0.606],
      [0.228, 0.639],
      [0.244, 0.672],
      [0.248, 0.739],
      [0.168, 0.739],
      [0.158, 0.669],
      [0.0005, 0.669],
    ]);

    const bodyParts = [turret];
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI * 2) / 6;
      const merlon = createCurvedMerlon(0.172, 0.246, 0.58, 0.135);
      merlon.rotateY(ang);
      merlon.translate(0, 0.732, 0);
      bodyParts.push(merlon);
    }

    const trim = mergeParts([
      ringTorus(0.284, 0.016, 0.080),
      ringTorus(0.226, 0.018, 0.642),
      ringTorus(0.172, 0.012, 0.740),
    ]);
    specs[4] = { body: mergeParts(bodyParts), trim, footR: 0.278, shadowRadius: 0.39 };
  }

  // --- 5. QUEEN (Scalloped Coronet Crown + Pearl Prongs) ---
  {
    const body = latheGeo([
      ...createFootProfile(0.296),
      [0.180, 0.252],
      [0.124, 0.396],
      [0.106, 0.572],
      [0.178, 0.626],
      [0.176, 0.652],
      [0.120, 0.688],
      [0.184, 0.756],
      [0.196, 0.792],
      [0.176, 0.828],
      [0.222, 0.919],
      [0.164, 0.889],
      [0.124, 0.859],
      [0.092, 0.916],
      [0.044, 0.966],
      [0.0005, 0.986],
    ]);

    const trimParts = [
      ringTorus(0.292, 0.016, 0.082),
      ringTorus(0.176, 0.018, 0.639),
      ringTorus(0.194, 0.016, 0.786),
    ];

    const orb = new THREE.SphereGeometry(0.056, 18, 14);
    orb.translate(0, 1.036, 0);
    trimParts.push(orb);

    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI * 2) / 8;
      const prong = new THREE.ConeGeometry(0.028, 0.115, 8);
      prong.rotateZ(-Math.cos(ang) * 0.24);
      prong.rotateX(Math.sin(ang) * 0.24);
      prong.translate(Math.cos(ang) * 0.198, 0.939, Math.sin(ang) * 0.198);
      trimParts.push(prong);

      const pearl = new THREE.SphereGeometry(0.022, 10, 8);
      pearl.translate(Math.cos(ang) * 0.214, 1.000, Math.sin(ang) * 0.214);
      trimParts.push(pearl);
    }

    specs[5] = { body: normalizeForMerge(body), trim: mergeParts(trimParts), footR: 0.286, shadowRadius: 0.40 };
  }

  // --- 6. KING (Commanding Architectural Silhouette + Flared Maltese Cross) ---
  {
    const body = latheGeo([
      ...createFootProfile(0.312),
      [0.190, 0.258],
      [0.130, 0.410],
      [0.114, 0.596],
      [0.192, 0.656],
      [0.190, 0.684],
      [0.130, 0.718],
      [0.194, 0.784],
      [0.210, 0.859],
      [0.178, 0.926],
      [0.114, 0.962],
      [0.082, 0.989],
      [0.0005, 0.996],
    ]);

    const cs = new THREE.Shape();
    const w0 = 0.028, wTip = 0.048, arm = 0.132, y0 = 0.986, yMid = 1.116, yTop = 1.246;
    cs.moveTo(-w0, y0);
    cs.lineTo(w0, y0);
    cs.lineTo(w0, yMid - w0);
    cs.lineTo(arm, yMid - wTip);
    cs.lineTo(arm, yMid + wTip);
    cs.lineTo(w0, yMid + w0);
    cs.lineTo(wTip, yTop);
    cs.lineTo(-wTip, yTop);
    cs.lineTo(-w0, yMid + w0);
    cs.lineTo(-arm, yMid + wTip);
    cs.lineTo(-arm, yMid - wTip);
    cs.lineTo(-w0, yMid - w0);
    cs.closePath();

    const cross = new THREE.ExtrudeGeometry(cs, {
      depth: 0.052,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.011,
      bevelSegments: 3,
    });
    cross.translate(0, 0, -0.026);

    const trim = mergeParts([
      ringTorus(0.308, 0.017, 0.084),
      ringTorus(0.190, 0.018, 0.670),
      ringTorus(0.204, 0.016, 0.809),
      cross,
    ]);
    specs[6] = { body: normalizeForMerge(body), trim, footR: 0.302, shadowRadius: 0.42 };
  }

  const shadowDisc = new THREE.CircleGeometry(1, 24);
  shadowDisc.rotateX(-Math.PI / 2);

  // Authentic Tournament Baize Felt Foot Pad beneath every chessman's weighted pedestal
  const feltPadGeo = new THREE.CylinderGeometry(1.0, 0.98, 0.016, 28);
  feltPadGeo.translate(0, 0.008, 0);

  return { specs, shadowDisc, feltPadGeo };
}

export function createPieceFactory(materials, castShadow = true) {
  const { specs, shadowDisc, feltPadGeo } = createMergedPieceGeometries();

  function buildPieceMesh(pieceCode) {
    const isWhite = pieceCode > 0;
    const type = Math.abs(pieceCode);
    const spec = specs[type];
    const bodyMat = isWhite ? materials.ivoryBody : materials.obsidianBody;
    const trimMat = isWhite ? materials.brassTrim : (materials.bronzeAccent || materials.brassTrim);
    const feltMat = isWhite ? materials.feltGreen : materials.feltBurgundy;

    const group = new THREE.Group();
    group.userData.pieceCode = pieceCode;

    const shadow = new THREE.Mesh(shadowDisc, materials.contactShadowMat);
    shadow.scale.setScalar(spec.shadowRadius * 1.12);
    shadow.position.y = 0.005;
    shadow.renderOrder = 1;
    group.add(shadow);
    group.userData.shadowMesh = shadow;

    const feltMesh = new THREE.Mesh(feltPadGeo, feltMat);
    feltMesh.scale.set(spec.footR * 1.12, 1.12, spec.footR * 1.12);
    group.add(feltMesh);

    const bodyMesh = new THREE.Mesh(spec.body, bodyMat);
    bodyMesh.scale.setScalar(1.12);
    bodyMesh.castShadow = castShadow;
    bodyMesh.receiveShadow = castShadow;
    group.add(bodyMesh);

    const trimMesh = new THREE.Mesh(spec.trim, trimMat);
    trimMesh.scale.setScalar(1.12);
    trimMesh.castShadow = castShadow;
    trimMesh.receiveShadow = castShadow;
    group.add(trimMesh);

    if (type === 2) {
      const yaw = isWhite ? -Math.PI * 0.22 : Math.PI * 0.78;
      bodyMesh.rotation.y = yaw;
      trimMesh.rotation.y = yaw;
    }

    return group;
  }

  return {
    buildPieceMesh,
    dispose() {
      Object.values(specs).forEach(s => {
        s.body.dispose();
        s.trim.dispose();
      });
      shadowDisc.dispose();
      feltPadGeo.dispose();
    },
  };
}
