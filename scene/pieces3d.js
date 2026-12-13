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
    [0.0005, 0.008],
    [r * 0.96, 0.008],
    [r * 1.0, 0.028],
    [r * 1.0, 0.068],
    [r * 0.93, 0.088],
    [r * 0.82, 0.122],
    [r * 0.88, 0.148],
    [r * 0.84, 0.168],
    [r * 0.72, 0.194],
  ];
}

function ringTorus(radius, tube, y, radialSegs = 10, tubularSegs = 32) {
  const g = new THREE.TorusGeometry(radius, tube, radialSegs, tubularSegs);
  g.rotateX(Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/**
 * Creates a single curved annular arc battlement merlon for the Rook (zero boxy cubes).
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
 * Builds merged static BufferGeometries (1 body + 1 metallic trim per piece type)
 * for master-sculptor silhouettes at ~5x fewer WebGL draw calls.
 */
function createMergedPieceGeometries() {
  const specs = {};

  // --- 1. PAWN ---
  {
    const body = latheGeo([
      ...createFootProfile(0.246),
      [0.146, 0.245],
      [0.104, 0.345],
      [0.090, 0.435],
      [0.148, 0.462],
      [0.146, 0.484],
      [0.092, 0.506],
      [0.088, 0.534],
      [0.142, 0.570],
      [0.168, 0.632],
      [0.158, 0.696],
      [0.118, 0.748],
      [0.056, 0.780],
      [0.0005, 0.790],
    ]);
    const trim = mergeParts([
      ringTorus(0.242, 0.014, 0.080),
      ringTorus(0.144, 0.016, 0.472),
    ]);
    specs[1] = { body: normalizeForMerge(body), trim, shadowRadius: 0.36 };
  }

  // --- 2. KNIGHT (Volumetric 3D Sculpted Stallion) ---
  {
    const base = latheGeo([
      ...createFootProfile(0.288),
      [0.194, 0.240],
      [0.184, 0.272],
      [0.218, 0.298],
      [0.210, 0.324],
      [0.178, 0.336],
      [0.0005, 0.336],
    ]);

    // Primary arched neck & stallion silhouette
    const headShape = new THREE.Shape();
    headShape.moveTo(-0.145, 0.31);
    headShape.lineTo(0.155, 0.31);
    headShape.quadraticCurveTo(0.215, 0.48, 0.195, 0.67);
    headShape.quadraticCurveTo(0.162, 0.84, 0.068, 0.925);
    headShape.lineTo(0.015, 0.935);
    headShape.quadraticCurveTo(-0.075, 0.905, -0.158, 0.84);
    headShape.lineTo(-0.272, 0.748); // sculpted nasal bridge
    headShape.quadraticCurveTo(-0.308, 0.698, -0.262, 0.648); // tapered muzzle
    headShape.lineTo(-0.172, 0.646); // underside jaw
    headShape.quadraticCurveTo(-0.115, 0.678, -0.072, 0.718); // throat latch
    headShape.quadraticCurveTo(-0.025, 0.625, -0.088, 0.515); // proud curved chest
    headShape.quadraticCurveTo(-0.152, 0.415, -0.145, 0.31);

    const headMain = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.116,
      bevelEnabled: true,
      bevelThickness: 0.056,
      bevelSize: 0.044,
      bevelSegments: 5,
      curveSegments: 16,
    });
    headMain.translate(0, 0, -0.058);

    // Sculpted cheek & jowl volume relief on both sides (gives real 3D fullness instead of flat cutout)
    const cheekGeoL = new THREE.SphereGeometry(0.105, 16, 12);
    cheekGeoL.scale(1.18, 0.88, 0.52);
    cheekGeoL.translate(-0.045, 0.785, 0.064);

    const cheekGeoR = new THREE.SphereGeometry(0.105, 16, 12);
    cheekGeoR.scale(1.18, 0.88, 0.52);
    cheekGeoR.translate(-0.045, 0.785, -0.064);

    // Sculpted chest musculature swell
    const chest = new THREE.SphereGeometry(0.135, 16, 12);
    chest.scale(1.05, 1.32, 0.88);
    chest.translate(0.02, 0.49, 0);

    // Twin sculpted angled pointed stallion ears
    const earL = new THREE.ConeGeometry(0.036, 0.135, 10);
    earL.rotateZ(-0.24);
    earL.rotateX(0.22);
    earL.translate(0.038, 0.965, 0.042);

    const earR = new THREE.ConeGeometry(0.036, 0.135, 10);
    earR.rotateZ(-0.24);
    earR.rotateX(-0.22);
    earR.translate(0.038, 0.965, -0.042);

    // Tapered muzzle tip
    const snout = new THREE.SphereGeometry(0.064, 14, 10);
    snout.scale(1.18, 0.84, 0.78);
    snout.translate(-0.242, 0.692, 0);

    const body = mergeParts([base, headMain, cheekGeoL, cheekGeoR, chest, earL, earR, snout]);

    // Ribbed metallic bronze mane crest + collar + weighted base ferrule
    const trimParts = [
      ringTorus(0.280, 0.015, 0.082),
      ringTorus(0.214, 0.018, 0.305),
    ];
    const maneSpine = new THREE.TorusGeometry(0.225, 0.022, 10, 20, Math.PI * 0.66);
    maneSpine.rotateZ(-0.56);
    maneSpine.translate(0.008, 0.618, 0);
    trimParts.push(maneSpine);

    // Subtle bridle brow-band accent
    const bridle = new THREE.TorusGeometry(0.072, 0.010, 8, 18);
    bridle.rotateY(Math.PI / 2);
    bridle.rotateZ(0.45);
    bridle.translate(-0.185, 0.735, 0);
    trimParts.push(bridle);

    const trim = mergeParts(trimParts);
    specs[2] = { body, trim, shadowRadius: 0.40 };
  }

  // --- 3. BISHOP (Carved Mitre with Contoured Bronze Cleft) ---
  {
    const body = latheGeo([
      ...createFootProfile(0.272),
      [0.166, 0.248],
      [0.114, 0.388],
      [0.098, 0.525],
      [0.168, 0.568],
      [0.166, 0.594],
      [0.112, 0.626],
      [0.158, 0.678],
      [0.182, 0.748],
      [0.168, 0.822],
      [0.126, 0.888],
      [0.068, 0.942],
      [0.026, 0.976],
      [0.0005, 0.985],
    ]);

    // Contoured diagonal bronze inlay ring hugging the ovoid mitre (zero sticking-out box!)
    const cleftArc = new THREE.TorusGeometry(0.156, 0.014, 10, 24, Math.PI * 0.92);
    cleftArc.rotateX(Math.PI * 0.5);
    cleftArc.rotateZ(0.56);
    cleftArc.translate(0.022, 0.805, 0);

    const finial = new THREE.SphereGeometry(0.048, 18, 14);
    finial.scale(0.95, 1.12, 0.95);
    finial.translate(0, 1.022, 0);

    const trim = mergeParts([
      ringTorus(0.264, 0.014, 0.082),
      ringTorus(0.165, 0.017, 0.580),
      cleftArc,
      finial,
    ]);
    specs[3] = { body: normalizeForMerge(body), trim, shadowRadius: 0.38 };
  }

  // --- 4. ROOK (Fluted Turret + Curved Architectural Battlements) ---
  {
    const turret = latheGeo([
      ...createFootProfile(0.288),
      [0.194, 0.240],
      [0.168, 0.288],
      [0.154, 0.565],
      [0.180, 0.602],
      [0.228, 0.635],
      [0.244, 0.668],
      [0.248, 0.735],
      [0.168, 0.735],
      [0.158, 0.665],
      [0.0005, 0.665],
    ]);

    const bodyParts = [turret];
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI * 2) / 6;
      const merlon = createCurvedMerlon(0.172, 0.246, 0.58, 0.135);
      merlon.rotateY(ang);
      merlon.translate(0, 0.728, 0);
      bodyParts.push(merlon);
    }

    const trim = mergeParts([
      ringTorus(0.280, 0.015, 0.082),
      ringTorus(0.226, 0.018, 0.638),
      ringTorus(0.172, 0.011, 0.736),
    ]);
    specs[4] = { body: mergeParts(bodyParts), trim, shadowRadius: 0.40 };
  }

  // --- 5. QUEEN (Scalloped Coronet Crown + Pearl Prongs) ---
  {
    const body = latheGeo([
      ...createFootProfile(0.296),
      [0.180, 0.248],
      [0.124, 0.392],
      [0.106, 0.568],
      [0.178, 0.622],
      [0.176, 0.648],
      [0.120, 0.684],
      [0.184, 0.752],
      [0.196, 0.788],
      [0.176, 0.824],
      [0.222, 0.915],
      [0.164, 0.885],
      [0.124, 0.855],
      [0.092, 0.912],
      [0.044, 0.962],
      [0.0005, 0.982],
    ]);

    const trimParts = [
      ringTorus(0.288, 0.015, 0.084),
      ringTorus(0.176, 0.018, 0.635),
      ringTorus(0.194, 0.016, 0.782),
    ];

    const orb = new THREE.SphereGeometry(0.056, 18, 14);
    orb.translate(0, 1.032, 0);
    trimParts.push(orb);

    // 8 scalloped coronet prongs with petite pearl tips
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI * 2) / 8;
      const prong = new THREE.ConeGeometry(0.028, 0.115, 8);
      prong.rotateZ(-Math.cos(ang) * 0.24);
      prong.rotateX(Math.sin(ang) * 0.24);
      prong.translate(Math.cos(ang) * 0.198, 0.935, Math.sin(ang) * 0.198);
      trimParts.push(prong);

      const pearl = new THREE.SphereGeometry(0.022, 10, 8);
      pearl.translate(Math.cos(ang) * 0.214, 0.996, Math.sin(ang) * 0.214);
      trimParts.push(pearl);
    }

    specs[5] = { body: normalizeForMerge(body), trim: mergeParts(trimParts), shadowRadius: 0.41 };
  }

  // --- 6. KING (Commanding Architectural Silhouette + Flared Maltese Cross) ---
  {
    const body = latheGeo([
      ...createFootProfile(0.312),
      [0.190, 0.254],
      [0.130, 0.406],
      [0.114, 0.592],
      [0.192, 0.652],
      [0.190, 0.680],
      [0.130, 0.714],
      [0.194, 0.780],
      [0.210, 0.855],
      [0.178, 0.922],
      [0.114, 0.958],
      [0.082, 0.985],
      [0.0005, 0.992],
    ]);

    // Flared beveled Maltese-inspired royal cross finial
    const cs = new THREE.Shape();
    const w0 = 0.028, wTip = 0.048, arm = 0.132, y0 = 0.982, yMid = 1.112, yTop = 1.242;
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
      ringTorus(0.304, 0.016, 0.086),
      ringTorus(0.190, 0.018, 0.666),
      ringTorus(0.204, 0.016, 0.805),
      cross,
    ]);
    specs[6] = { body: normalizeForMerge(body), trim, shadowRadius: 0.43 };
  }

  const shadowDisc = new THREE.CircleGeometry(1, 24);
  shadowDisc.rotateX(-Math.PI / 2);

  // Precision recessed luminous spectral base halo inlaid into every chessman's weighted pedestal
  const baseGlowRing = new THREE.TorusGeometry(0.98, 0.045, 8, 28);
  baseGlowRing.rotateX(Math.PI / 2);

  return { specs, shadowDisc, baseGlowRing };
}

export function createPieceFactory(materials, castShadow = true) {
  const { specs, shadowDisc, baseGlowRing } = createMergedPieceGeometries();

  function buildPieceMesh(pieceCode) {
    const isWhite = pieceCode > 0;
    const type = Math.abs(pieceCode);
    const spec = specs[type];
    const bodyMat = isWhite ? materials.ivoryBody : materials.obsidianBody;
    const trimMat = isWhite ? materials.brassTrim : (materials.platinumTrim || materials.darkBrassTrim);
    const glowMat = isWhite ? materials.whiteEnergyRing : materials.blackEnergyRing;

    const group = new THREE.Group();
    group.userData.pieceCode = pieceCode;

    const shadow = new THREE.Mesh(shadowDisc, materials.contactShadowMat);
    shadow.scale.setScalar(spec.shadowRadius * 1.12);
    shadow.position.y = 0.008;
    shadow.renderOrder = 1;
    group.add(shadow);
    group.userData.shadowMesh = shadow;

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

    if (glowMat) {
      const baseR = (spec.shadowRadius * 0.72) * 1.12;
      const energyRing = new THREE.Mesh(baseGlowRing, glowMat);
      energyRing.scale.set(baseR, baseR, baseR);
      energyRing.position.y = 0.036;
      group.add(energyRing);
    }

    // Orient knights at a heroic 3/4 gallery stance so their sculpted stallion profile shines from any camera angle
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
      baseGlowRing.dispose();
    },
  };
}
