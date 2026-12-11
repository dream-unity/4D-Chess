import * as THREE from 'three';

const SEGMENTS = 24;

function latheGeo(profile, segments = SEGMENTS) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.computeVertexNormals();
  return geo;
}

function createFootProfile(r) {
  return [
    [0.001, 0.012],
    [r * 0.96, 0.012],
    [r * 1.0, 0.036],
    [r * 1.0, 0.072],
    [r * 0.92, 0.095],
    [r * 0.80, 0.132],
    [r * 0.86, 0.155],
    [r * 0.78, 0.182],
  ];
}

function createPieceGeometries() {
  const geos = {};

  // Shared felt base pads (radius tuned per piece)
  geos.padSmall = new THREE.CylinderGeometry(0.245, 0.25, 0.014, 20);
  geos.padSmall.translate(0, 0.007, 0);
  geos.padMed = new THREE.CylinderGeometry(0.285, 0.29, 0.014, 20);
  geos.padMed.translate(0, 0.007, 0);
  geos.padLarge = new THREE.CylinderGeometry(0.31, 0.316, 0.014, 22);
  geos.padLarge.translate(0, 0.007, 0);

  // --- PAWN (1) ---
  geos.pawnBody = latheGeo([
    ...createFootProfile(0.252),
    [0.145, 0.235],
    [0.096, 0.375],
    [0.092, 0.435],
    [0.148, 0.458],
    [0.148, 0.482],
    [0.095, 0.502],
    [0.088, 0.528],
    [0.145, 0.562],
    [0.168, 0.625],
    [0.158, 0.688],
    [0.115, 0.738],
    [0.052, 0.768],
    [0.001, 0.778],
  ]);
  geos.pawnCollar = new THREE.TorusGeometry(0.142, 0.017, 10, 24);
  geos.pawnCollar.rotateX(Math.PI / 2);
  geos.pawnCollar.translate(0, 0.468, 0);
  geos.pawnBaseRing = new THREE.TorusGeometry(0.246, 0.014, 10, 24);
  geos.pawnBaseRing.rotateX(Math.PI / 2);
  geos.pawnBaseRing.translate(0, 0.084, 0);

  // --- ROOK (4) ---
  geos.rookBody = latheGeo([
    ...createFootProfile(0.292),
    [0.195, 0.228],
    [0.168, 0.275],
    [0.156, 0.555],
    [0.182, 0.592],
    [0.225, 0.622],
    [0.242, 0.652],
    [0.248, 0.722],
    [0.165, 0.722],
    [0.165, 0.665],
    [0.001, 0.665],
  ]);
  geos.rookCollar = new THREE.TorusGeometry(0.224, 0.018, 10, 24);
  geos.rookCollar.rotateX(Math.PI / 2);
  geos.rookCollar.translate(0, 0.626, 0);
  geos.rookBaseRing = new THREE.TorusGeometry(0.282, 0.015, 10, 24);
  geos.rookBaseRing.rotateX(Math.PI / 2);
  geos.rookBaseRing.translate(0, 0.086, 0);
  geos.rookMerlon = new THREE.BoxGeometry(0.105, 0.145, 0.075);

  // --- KNIGHT (2) ---
  geos.knightBase = latheGeo([
    ...createFootProfile(0.292),
    [0.198, 0.228],
    [0.188, 0.258],
    [0.222, 0.285],
    [0.214, 0.312],
    [0.182, 0.325],
    [0.001, 0.325],
  ]);
  geos.knightCollar = new THREE.TorusGeometry(0.218, 0.018, 10, 24);
  geos.knightCollar.rotateX(Math.PI / 2);
  geos.knightCollar.translate(0, 0.292, 0);
  geos.knightBaseRing = new THREE.TorusGeometry(0.282, 0.015, 10, 24);
  geos.knightBaseRing.rotateX(Math.PI / 2);
  geos.knightBaseRing.translate(0, 0.086, 0);

  // Sculpted beveled Staunton horse crest
  const horseShape = new THREE.Shape();
  horseShape.moveTo(-0.15, 0.30);
  horseShape.lineTo(0.155, 0.30);
  horseShape.quadraticCurveTo(0.205, 0.46, 0.185, 0.65);
  horseShape.quadraticCurveTo(0.155, 0.81, 0.055, 0.90);
  horseShape.lineTo(0.025, 0.985); // sculpted ear peak
  horseShape.lineTo(-0.042, 0.90);
  horseShape.quadraticCurveTo(-0.10, 0.87, -0.175, 0.815);
  horseShape.lineTo(-0.268, 0.745); // muzzle bridge
  horseShape.quadraticCurveTo(-0.295, 0.70, -0.255, 0.66); // nose & nostril
  horseShape.lineTo(-0.175, 0.665); // jaw underside
  horseShape.lineTo(-0.085, 0.715); // throat notch
  horseShape.quadraticCurveTo(-0.035, 0.63, -0.095, 0.52); // arched chest
  horseShape.quadraticCurveTo(-0.155, 0.42, -0.15, 0.30);

  geos.knightHead = new THREE.ExtrudeGeometry(horseShape, {
    depth: 0.13,
    bevelEnabled: true,
    bevelThickness: 0.048,
    bevelSize: 0.038,
    bevelSegments: 4,
    curveSegments: 14,
  });
  geos.knightHead.translate(0, 0, -0.065);
  geos.knightHead.computeVertexNormals();

  // Secondary sculpted cheek relief & brass bridle crest
  geos.knightManeCrest = new THREE.TorusGeometry(0.22, 0.024, 8, 16, Math.PI * 0.68);
  geos.knightManeCrest.rotateZ(-0.55);
  geos.knightManeCrest.translate(-0.005, 0.62, 0);

  // --- BISHOP (3) ---
  geos.bishopBody = latheGeo([
    ...createFootProfile(0.275),
    [0.168, 0.236],
    [0.112, 0.38],
    [0.098, 0.515],
    [0.168, 0.562],
    [0.168, 0.588],
    [0.114, 0.618],
    [0.158, 0.665],
    [0.184, 0.735],
    [0.172, 0.805],
    [0.132, 0.868],
    [0.072, 0.922],
    [0.028, 0.955],
    [0.001, 0.962],
  ]);
  geos.bishopCollar = new THREE.TorusGeometry(0.164, 0.017, 10, 24);
  geos.bishopCollar.rotateX(Math.PI / 2);
  geos.bishopCollar.translate(0, 0.575, 0);
  geos.bishopBaseRing = new THREE.TorusGeometry(0.266, 0.014, 10, 24);
  geos.bishopBaseRing.rotateX(Math.PI / 2);
  geos.bishopBaseRing.translate(0, 0.084, 0);
  geos.bishopFinial = new THREE.SphereGeometry(0.048, 16, 12);
  geos.bishopFinial.translate(0, 0.998, 0);
  // Diagonal dark cleft sash across the mitre
  geos.bishopCleft = new THREE.BoxGeometry(0.37, 0.036, 0.14);
  geos.bishopCleft.rotateZ(0.68);
  geos.bishopCleft.translate(0.025, 0.81, 0);

  // --- QUEEN (5) ---
  geos.queenBody = latheGeo([
    ...createFootProfile(0.296),
    [0.182, 0.236],
    [0.125, 0.378],
    [0.106, 0.555],
    [0.176, 0.612],
    [0.176, 0.638],
    [0.122, 0.672],
    [0.186, 0.738],
    [0.194, 0.772],
    [0.178, 0.808],
    [0.218, 0.892],
    [0.165, 0.868],
    [0.125, 0.835],
    [0.088, 0.895],
    [0.042, 0.945],
    [0.001, 0.965],
  ]);
  geos.queenCollarLow = new THREE.TorusGeometry(0.174, 0.018, 10, 24);
  geos.queenCollarLow.rotateX(Math.PI / 2);
  geos.queenCollarLow.translate(0, 0.625, 0);
  geos.queenCollarHigh = new THREE.TorusGeometry(0.192, 0.017, 10, 24);
  geos.queenCollarHigh.rotateX(Math.PI / 2);
  geos.queenCollarHigh.translate(0, 0.768, 0);
  geos.queenBaseRing = new THREE.TorusGeometry(0.286, 0.015, 10, 24);
  geos.queenBaseRing.rotateX(Math.PI / 2);
  geos.queenBaseRing.translate(0, 0.086, 0);
  geos.queenPeak = new THREE.ConeGeometry(0.034, 0.12, 8);
  geos.queenOrb = new THREE.SphereGeometry(0.056, 16, 12);
  geos.queenOrb.translate(0, 1.015, 0);

  // --- KING (6) ---
  geos.kingBody = latheGeo([
    ...createFootProfile(0.312),
    [0.192, 0.242],
    [0.132, 0.392],
    [0.116, 0.578],
    [0.192, 0.638],
    [0.192, 0.666],
    [0.132, 0.698],
    [0.195, 0.765],
    [0.205, 0.832],
    [0.168, 0.895],
    [0.105, 0.928],
    [0.082, 0.955],
    [0.001, 0.962],
  ]);
  geos.kingCollarLow = new THREE.TorusGeometry(0.188, 0.019, 10, 24);
  geos.kingCollarLow.rotateX(Math.PI / 2);
  geos.kingCollarLow.translate(0, 0.652, 0);
  geos.kingCollarHigh = new THREE.TorusGeometry(0.198, 0.017, 10, 24);
  geos.kingCollarHigh.rotateX(Math.PI / 2);
  geos.kingCollarHigh.translate(0, 0.785, 0);
  geos.kingBaseRing = new THREE.TorusGeometry(0.302, 0.016, 10, 24);
  geos.kingBaseRing.rotateX(Math.PI / 2);
  geos.kingBaseRing.translate(0, 0.088, 0);

  // Sculpted beveled royal cross finial
  const crossShape = new THREE.Shape();
  const w = 0.036, arm = 0.125, y0 = 0.955, yMid = 1.08, yTop = 1.205;
  crossShape.moveTo(-w, y0);
  crossShape.lineTo(w, y0);
  crossShape.lineTo(w, yMid - w);
  crossShape.lineTo(arm, yMid - w);
  crossShape.lineTo(arm, yMid + w);
  crossShape.lineTo(w, yMid + w);
  crossShape.lineTo(w, yTop);
  crossShape.lineTo(-w, yTop);
  crossShape.lineTo(-w, yMid + w);
  crossShape.lineTo(-arm, yMid + w);
  crossShape.lineTo(-arm, yMid - w);
  crossShape.lineTo(-w, yMid - w);
  crossShape.closePath();

  geos.kingCross = new THREE.ExtrudeGeometry(crossShape, {
    depth: 0.052,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geos.kingCross.translate(0, 0, -0.026);
  geos.kingCross.computeVertexNormals();

  // Contact shadow disc
  geos.shadowDisc = new THREE.CircleGeometry(0.41, 20);
  geos.shadowDisc.rotateX(-Math.PI / 2);

  return geos;
}

export function createPieceFactory(materials, castShadow = true) {
  const geos = createPieceGeometries();

  function addPart(group, geometry, material, { shadow = castShadow } = {}) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    group.add(mesh);
    return mesh;
  }

  function buildPieceMesh(pieceCode) {
    const isWhite = pieceCode > 0;
    const type = Math.abs(pieceCode);
    const bodyMat = isWhite ? materials.ivoryBody : materials.obsidianBody;
    const trimMat = isWhite ? materials.brassTrim : materials.darkBrassTrim;
    const group = new THREE.Group();
    group.userData.pieceCode = pieceCode;

    // Soft radial contact shadow directly beneath piece base (y = 0.008)
    const shadow = new THREE.Mesh(geos.shadowDisc, materials.contactShadowMat);
    shadow.position.y = 0.008;
    shadow.renderOrder = 1;
    group.add(shadow);
    group.userData.shadowMesh = shadow;

    if (type === 1) {
      addPart(group, geos.padSmall, materials.feltPad, { shadow: false });
      addPart(group, geos.pawnBody, bodyMat);
      addPart(group, geos.pawnBaseRing, trimMat);
      addPart(group, geos.pawnCollar, trimMat);
    } else if (type === 2) {
      addPart(group, geos.padMed, materials.feltPad, { shadow: false });
      addPart(group, geos.knightBase, bodyMat);
      addPart(group, geos.knightBaseRing, trimMat);
      addPart(group, geos.knightCollar, trimMat);
      const head = addPart(group, geos.knightHead, bodyMat);
      const mane = addPart(group, geos.knightManeCrest, trimMat);
      // Orient White knights forward (+Z -> -Z facing Black), Black knights opposite
      const yaw = isWhite ? Math.PI * 0.5 : -Math.PI * 0.5;
      head.rotation.y = yaw;
      mane.rotation.y = yaw;
    } else if (type === 3) {
      addPart(group, geos.padMed, materials.feltPad, { shadow: false });
      addPart(group, geos.bishopBody, bodyMat);
      addPart(group, geos.bishopBaseRing, trimMat);
      addPart(group, geos.bishopCollar, trimMat);
      addPart(group, geos.bishopCleft, materials.darkAccent, { shadow: false });
      addPart(group, geos.bishopFinial, trimMat);
    } else if (type === 4) {
      addPart(group, geos.padMed, materials.feltPad, { shadow: false });
      addPart(group, geos.rookBody, bodyMat);
      addPart(group, geos.rookBaseRing, trimMat);
      addPart(group, geos.rookCollar, trimMat);
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI * 2) / 6;
        const merlon = addPart(group, geos.rookMerlon, bodyMat);
        merlon.position.set(Math.cos(ang) * 0.205, 0.79, Math.sin(ang) * 0.205);
        merlon.rotation.y = -ang + Math.PI / 2;
      }
    } else if (type === 5) {
      addPart(group, geos.padMed, materials.feltPad, { shadow: false });
      addPart(group, geos.queenBody, bodyMat);
      addPart(group, geos.queenBaseRing, trimMat);
      addPart(group, geos.queenCollarLow, trimMat);
      addPart(group, geos.queenCollarHigh, trimMat);
      addPart(group, geos.queenOrb, trimMat);
      for (let i = 0; i < 7; i++) {
        const ang = (i * Math.PI * 2) / 7;
        const peak = addPart(group, geos.queenPeak, trimMat);
        peak.position.set(Math.cos(ang) * 0.195, 0.915, Math.sin(ang) * 0.195);
        peak.rotation.z = -Math.cos(ang) * 0.24;
        peak.rotation.x = Math.sin(ang) * 0.24;
      }
    } else if (type === 6) {
      addPart(group, geos.padLarge, materials.feltPad, { shadow: false });
      addPart(group, geos.kingBody, bodyMat);
      addPart(group, geos.kingBaseRing, trimMat);
      addPart(group, geos.kingCollarLow, trimMat);
      addPart(group, geos.kingCollarHigh, trimMat);
      addPart(group, geos.kingCross, trimMat);
    }

    return group;
  }

  return {
    buildPieceMesh,
    dispose() {
      Object.values(geos).forEach(g => g.dispose());
    },
  };
}
