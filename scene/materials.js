import * as THREE from 'three';

function hash2D(x, y, seed = 0) {
  let h = Math.imul(x + seed * 37, 374761393) ^ Math.imul(y + seed * 101, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, y, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2D(xi, yi, seed);
  const b = hash2D(xi + 1, yi, seed);
  const c = hash2D(xi, yi + 1, seed);
  const d = hash2D(xi + 1, yi + 1, seed);
  return (1 - v) * (a + (b - a) * u) + v * (c + (d - c) * u);
}

function fbm(x, y, seed = 0) {
  return (
    0.55 * valueNoise(x, y, seed) +
    0.28 * valueNoise(x * 2.1, y * 2.1, seed + 13) +
    0.17 * valueNoise(x * 4.3, y * 4.3, seed + 29)
  );
}

function makeCanvasTexture(size, drawFn, { srgb = true, repeat = 1, anisotropy = 4 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeMarbleMaps(anisotropy, { baseA, baseB, veinColor, seed }) {
  const size = 256;
  const albedo = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n = fbm(x * 0.032, y * 0.032, seed);
          const wave = Math.sin(x * 0.055 + y * 0.038 + n * 5.2);
          const vein = Math.pow(Math.max(0, 1 - Math.abs(wave) * 3.8), 2.4);
          const grain = (hash2D(x, y, seed + 7) - 0.5) * 0.04;
          const t = Math.max(0, Math.min(1, n + grain));
          const off = (y * s + x) * 4;
          for (let c = 0; c < 3; c++) {
            const base = baseA[c] + (baseB[c] - baseA[c]) * t;
            img.data[off + c] = Math.round(base * (1 - vein * 0.42) + veinColor[c] * vein * 0.42);
          }
          img.data[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: true, anisotropy },
  );

  const bump = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n = fbm(x * 0.06, y * 0.06, seed + 41);
          const val = Math.round(Math.max(0, Math.min(255, n * 255)));
          const off = (y * s + x) * 4;
          img.data[off] = img.data[off + 1] = img.data[off + 2] = val;
          img.data[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: false, anisotropy },
  );
  return { albedo, bump };
}

function makeWalnutMaps(anisotropy) {
  const size = 256;
  const albedo = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const warp = fbm(x * 0.018, y * 0.09, 5) * 4.2;
          const rings = Math.sin(y * 0.26 + warp) * 0.5 + 0.5;
          const pore = Math.pow(valueNoise(x * 0.05, y * 0.52, 19), 1.8);
          const t = rings * 0.62 + pore * 0.38;
          const off = (y * s + x) * 4;
          img.data[off] = Math.round(24 + t * 44);
          img.data[off + 1] = Math.round(14 + t * 26);
          img.data[off + 2] = Math.round(10 + t * 17);
          img.data[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: true, repeat: 2, anisotropy },
  );

  const bump = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const streak = valueNoise(x * 0.04, y * 0.45, 73);
          const val = Math.round(streak * 255);
          const off = (y * s + x) * 4;
          img.data[off] = img.data[off + 1] = img.data[off + 2] = val;
          img.data[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: false, repeat: 2, anisotropy },
  );

  return { albedo, bump };
}

function makeBrushedMetalBump(anisotropy) {
  return makeCanvasTexture(
    128,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        const rowBias = (hash2D(0, y, 88) - 0.5) * 60;
        for (let x = 0; x < s; x++) {
          const v = Math.max(0, Math.min(255, Math.round(128 + rowBias + (hash2D(x, y, 91) - 0.5) * 32)));
          const off = (y * s + x) * 4;
          img.data[off] = img.data[off + 1] = img.data[off + 2] = v;
          img.data[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: false, repeat: 2, anisotropy },
  );
}

function makeContactShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(3, 8, 10, 0.72)');
  grad.addColorStop(0.55, 'rgba(3, 8, 10, 0.34)');
  grad.addColorStop(1, 'rgba(3, 8, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function makeStudioFloorTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(256, 256, 28, 256, 256, 252);
  grad.addColorStop(0, 'rgba(26, 46, 52, 0.72)');
  grad.addColorStop(0.36, 'rgba(17, 32, 38, 0.44)');
  grad.addColorStop(0.68, 'rgba(10, 20, 24, 0.14)');
  grad.addColorStop(1, 'rgba(8, 17, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an engraved brass-on-obsidian coordinate plaque CanvasTexture
 * (e.g. "W1", "Z3", "A B C D") sharp at grazing viewing angles.
 */
export function makePlaqueTexture(text, anisotropy = 4, { accent = '#f3d89c', bg = '#121f22', border = '#b9975a' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 112);

  // Engraved brass double hairline frame
  ctx.strokeStyle = border;
  ctx.lineWidth = 6;
  ctx.strokeRect(7, 7, 242, 98);
  ctx.strokeStyle = 'rgba(243, 216, 156, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(15, 15, 226, 82);

  // Corner rivets
  ctx.fillStyle = border;
  for (const x of [24, 232]) {
    for (const y of [24, 88]) {
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = accent;
  ctx.font = '600 54px "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 59);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function makeEdgeStripTexture(labels, anisotropy = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 64);
  ctx.fillStyle = '#e7cf98';
  ctx.font = '600 30px "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    ctx.fillText(String(labels[i]), (i + 0.5) * 128, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createMaterialLibrary(renderer, isSoftwareGl) {
  const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures = [];
  const materials = [];
  const trackTex = t => { textures.push(t); return t; };
  const trackMat = m => { materials.push(m); return m; };

  const ivoryMaps = makeMarbleMaps(maxAniso, {
    baseA: [236, 225, 198],
    baseB: [252, 245, 224],
    veinColor: [186, 168, 134],
    seed: 11,
  });
  trackTex(ivoryMaps.albedo);
  trackTex(ivoryMaps.bump);

  const obsidianMaps = makeMarbleMaps(maxAniso, {
    baseA: [24, 34, 44],
    baseB: [56, 72, 86],
    veinColor: [115, 136, 152],
    seed: 27,
  });
  trackTex(obsidianMaps.albedo);
  trackTex(obsidianMaps.bump);

  const walnutMaps = makeWalnutMaps(maxAniso);
  trackTex(walnutMaps.albedo);
  trackTex(walnutMaps.bump);

  const slateLightMaps = makeMarbleMaps(maxAniso, {
    baseA: [122, 147, 136],
    baseB: [152, 174, 158],
    veinColor: [192, 206, 186],
    seed: 43,
  });
  trackTex(slateLightMaps.albedo);
  trackTex(slateLightMaps.bump);

  const slateDarkMaps = makeMarbleMaps(maxAniso, {
    baseA: [36, 63, 68],
    baseB: [54, 86, 89],
    veinColor: [88, 122, 120],
    seed: 61,
  });
  trackTex(slateDarkMaps.albedo);
  trackTex(slateDarkMaps.bump);

  const brushedBump = trackTex(makeBrushedMetalBump(maxAniso));
  const contactShadowTex = trackTex(makeContactShadowTexture());

  const ivoryBody = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: ivoryMaps.albedo,
    bumpMap: ivoryMaps.bump,
    bumpScale: 0.008,
    roughness: 0.25,
    metalness: 0.03,
    clearcoat: 0.35,
    clearcoatRoughness: 0.22,
  }));

  const obsidianBody = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: obsidianMaps.albedo,
    bumpMap: obsidianMaps.bump,
    bumpScale: 0.009,
    roughness: 0.22,
    metalness: 0.14,
    clearcoat: 0.55,
    clearcoatRoughness: 0.18,
  }));

  const brassTrim = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xdfb972,
    bumpMap: brushedBump,
    bumpScale: 0.006,
    metalness: 0.88,
    roughness: 0.24,
    clearcoat: 0.2,
  }));

  const darkBrassTrim = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xc29754,
    bumpMap: brushedBump,
    bumpScale: 0.006,
    metalness: 0.86,
    roughness: 0.28,
  }));

  const feltPad = trackMat(new THREE.MeshStandardMaterial({
    color: 0x162f2a,
    roughness: 0.92,
    metalness: 0.0,
  }));

  const darkAccent = trackMat(new THREE.MeshStandardMaterial({
    color: 0x20272d,
    roughness: 0.55,
    metalness: 0.1,
  }));

  const walnut = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: walnutMaps.albedo,
    bumpMap: walnutMaps.bump,
    bumpScale: 0.018,
    roughness: 0.52,
    metalness: 0.04,
  }));

  const lacquerFrame = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0x183034,
    roughness: 0.32,
    metalness: 0.12,
    clearcoat: 0.45,
    clearcoatRoughness: 0.25,
  }));

  const towerGlassFrame = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0x274c52,
    roughness: 0.14,
    metalness: 0.15,
    transparent: true,
    opacity: 0.78,
    clearcoat: 0.8,
  }));

  // Tile materials for Grand Tabletop (opaque honed stone)
  const tileLightOpaque = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: slateLightMaps.albedo,
    bumpMap: slateLightMaps.bump,
    bumpScale: 0.006,
    roughness: 0.36,
    metalness: 0.05,
  }));

  const tileDarkOpaque = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: slateDarkMaps.albedo,
    bumpMap: slateDarkMaps.bump,
    bumpScale: 0.006,
    roughness: 0.38,
    metalness: 0.07,
  }));

  // Tile materials for Crystal Towers (luminous translucent smoked crystal + frosted celadon)
  const tileLightGlass = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xc2d8cc,
    map: slateLightMaps.albedo,
    roughness: 0.22,
    metalness: 0.06,
    transparent: true,
    opacity: 0.72,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16,
  }));

  const tileDarkGlass = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0x3b656b,
    map: slateDarkMaps.albedo,
    roughness: 0.24,
    metalness: 0.1,
    transparent: true,
    opacity: 0.62,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
  }));

  const captureVelvet = trackMat(new THREE.MeshStandardMaterial({
    color: 0x112726,
    roughness: 0.94,
    metalness: 0.02,
  }));

  const contactShadowMat = trackMat(new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  }));

  return {
    maxAniso,
    ivoryBody,
    obsidianBody,
    brassTrim,
    darkBrassTrim,
    feltPad,
    darkAccent,
    walnut,
    lacquerFrame,
    towerGlassFrame,
    tileLightOpaque,
    tileDarkOpaque,
    tileLightGlass,
    tileDarkGlass,
    captureVelvet,
    contactShadowMat,
    dispose() {
      materials.forEach(m => m.dispose());
      textures.forEach(t => t.dispose());
    },
  };
}
