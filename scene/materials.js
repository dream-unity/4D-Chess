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

/**
 * Custom dark-gallery luxury studio HDR environment (replaces washed-out RoomEnvironment).
 * Narrow overhead warm softbox, cool architectural rim strip, warm side bounce, and deep dark gallery walls.
 */
export function createStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x05090c);

  // Dark matte gallery dome so glass & obsidian never wash out to milky white
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(42, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x070d11, side: THREE.BackSide }),
  );
  envScene.add(dome);

  const addPanel = (color, intensity, w, h, pos, lookAt) => {
    const c = new THREE.Color(color).multiplyScalar(intensity);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }),
    );
    mesh.position.set(...pos);
    mesh.lookAt(...lookAt);
    envScene.add(mesh);
  };

  // Primary overhead warm gallery light-bar (creates crisp luxury specular ribbons along pieces & brass)
  addPanel(0xfff0d4, 2.8, 22, 4.2, [0, 18, 4], [0, 0, 0]);
  // Secondary narrow key softbox from front-left (sculpts warm alabaster dimension without clipping)
  addPanel(0xffe1b5, 1.95, 11, 8, [-18, 12, 12], [0, 2, 0]);
  // Cool architectural ice-teal rim strip behind right (carves razor-sharp silhouettes on obsidian pieces)
  addPanel(0x7cc8d6, 2.15, 16, 6.5, [18, 10, -16], [0, 2, 0]);
  // Subtle warm bronze horizon accent far-left-back
  addPanel(0xd4a462, 1.25, 12, 4.5, [-16, 5, -16], [0, 1, 0]);
  // Subtle floor bounce to prevent dead black undersides
  addPanel(0x16242b, 0.75, 28, 28, [0, -12, 0], [0, 0, 0]);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  envScene.traverse(obj => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
  return rt;
}

function makeMarbleMaps(anisotropy, { baseA, baseB, veinColor, veinStrength = 0.36, seed }) {
  const size = 256;
  const albedo = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n = fbm(x * 0.028, y * 0.028, seed);
          const wave = Math.sin(x * 0.048 + y * 0.032 + n * 5.6);
          const vein = Math.pow(Math.max(0, 1 - Math.abs(wave) * 4.2), 2.8);
          const grain = (hash2D(x, y, seed + 7) - 0.5) * 0.035;
          const t = Math.max(0, Math.min(1, n + grain));
          const off = (y * s + x) * 4;
          for (let c = 0; c < 3; c++) {
            const base = baseA[c] + (baseB[c] - baseA[c]) * t;
            img.data[off + c] = Math.round(base * (1 - vein * veinStrength) + veinColor[c] * vein * veinStrength);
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
          const n = fbm(x * 0.055, y * 0.055, seed + 41);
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

/**
 * Rich, organic ebonized dark walnut woodgrain (low-frequency cathedral waves + fine dark pores, zero laminate stripes).
 */
function makeEbonizedWalnutMaps(anisotropy) {
  const size = 256;
  const albedo = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n1 = fbm(x * 0.012, y * 0.055, 7);
          const n2 = fbm(x * 0.035, y * 0.14, 23);
          const cathedral = Math.sin((y * 0.085 + n1 * 6.5) + Math.sin(x * 0.025) * 1.4) * 0.5 + 0.5;
          const pore = valueNoise(x * 0.06, y * 0.42, 41) < 0.22 ? 0.65 : 1.0;
          const t = (cathedral * 0.52 + n2 * 0.48) * pore;
          const off = (y * s + x) * 4;
          img.data[off] = Math.round(18 + t * 30);
          img.data[off + 1] = Math.round(11 + t * 18);
          img.data[off + 2] = Math.round(8 + t * 12);
          img.data[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: true, repeat: 1, anisotropy },
  );

  const bump = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const grain = valueNoise(x * 0.04, y * 0.36, 73);
          const val = Math.round(grain * 255);
          const off = (y * s + x) * 4;
          img.data[off] = img.data[off + 1] = img.data[off + 2] = val;
          img.data[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: false, repeat: 1, anisotropy },
  );
  return { albedo, bump };
}

function makeBrushedMetalBump(anisotropy) {
  return makeCanvasTexture(
    128,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        const rowBias = (hash2D(0, y, 88) - 0.5) * 52;
        for (let x = 0; x < s; x++) {
          const v = Math.max(0, Math.min(255, Math.round(128 + rowBias + (hash2D(x, y, 91) - 0.5) * 26)));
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
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(2, 5, 7, 0.78)');
  grad.addColorStop(0.52, 'rgba(2, 5, 7, 0.38)');
  grad.addColorStop(1, 'rgba(2, 5, 7, 0)');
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
  const grad = ctx.createRadialGradient(256, 256, 20, 256, 256, 250);
  grad.addColorStop(0, 'rgba(22, 37, 44, 0.82)');
  grad.addColorStop(0.34, 'rgba(13, 24, 30, 0.50)');
  grad.addColorStop(0.68, 'rgba(7, 13, 17, 0.14)');
  grad.addColorStop(1, 'rgba(5, 9, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Flush brushed-bronze architectural monolith medallion texture (zero grey stickers).
 */
export function makeMonolithPlaqueTexture(text, anisotropy = 4, { compact = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 160 : 256;
  canvas.height = compact ? 84 : 96;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  // Deep satin blackened-bronze field with subtle brushed vertical sheen
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#141c21');
  bg.addColorStop(0.5, '#0c1216');
  bg.addColorStop(1, '#090e12');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal metallic micro-hairline top & bottom
  ctx.fillStyle = 'rgba(222, 186, 118, 0.58)';
  ctx.fillRect(10, 8, w - 20, 2);
  ctx.fillStyle = 'rgba(222, 186, 118, 0.25)';
  ctx.fillRect(10, h - 10, w - 20, 1.5);

  ctx.fillStyle = '#ecd093';
  ctx.font = compact
    ? '600 40px "IBM Plex Mono", ui-monospace, monospace'
    : '600 46px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);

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
  ctx.fillStyle = 'rgba(232, 204, 146, 0.85)';
  ctx.font = '500 28px "IBM Plex Mono", ui-monospace, monospace';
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

/**
 * Custom GLSL Optical Crystal & Honed Marble Deck Shader!
 * Renders an entire 4x4 beveled chess deck in ONE draw call (replaces 16+ transparent MeshPhysicalMaterials).
 * Supports smooth morph between Optical Edge-Lit Crystal (Towers) and Honed Carrara/Verde Marble (Tabletop),
 * crisp fwidth()-antialiased micro-beveled tile grid, inlaid brass hairlines, Fresnel edge-lit glass rims,
 * interactive square hover glow, and active magnetic drop ripple!
 */
export function createDeckShaderMaterial(parityOffset = 0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    uniforms: {
      uParity: { value: parityOffset },
      uMarbleMode: { value: 0.0 }, // 0 = smoked optical crystal, 1 = honed Carrara & verde marble
      uHighlight: { value: 1.0 },  // dims non-participating decks gently during piece selection
      uHoverCell: { value: new THREE.Vector2(-10, -10) },
      uRipplePos: { value: new THREE.Vector2(-10, -10) },
      uRippleStrength: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uParity;
      uniform float uMarbleMode;
      uniform float uHighlight;
      uniform vec2 uHoverCell;
      uniform vec2 uRipplePos;
      uniform float uRippleStrength;
      uniform float uTime;

      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = max(dot(N, V), 0.0);
        float fresnel = pow(1.0 - ndv, 2.8);

        // Slab spans [-2.12, 2.12] in X and Z; active 4x4 grid spans [-2.0, 2.0]
        vec2 p = vLocalPos.xz;
        float absMax = max(abs(p.x), abs(p.y));
        bool isSideOrBevel = abs(N.y) < 0.72 || absMax > 2.0;

        // Key + Rim directional highlights
        vec3 Lkey = normalize(vec3(-0.45, 0.82, 0.36));
        vec3 Lrim = normalize(vec3(0.55, 0.48, -0.68));
        vec3 Hkey = normalize(Lkey + V);
        vec3 Hrim = normalize(Lrim + V);
        float diff = max(dot(N, Lkey), 0.0);
        float specKey = pow(max(dot(N, Hkey), 0.0), 42.0);
        float specRim = pow(max(dot(N, Hrim), 0.0), 28.0);

        if (isSideOrBevel) {
          // Edge-lit cut optical crystal rim (Towers) vs brushed satin bronze & honed stone edge (Tabletop)
          vec3 crystalEdge = mix(vec3(0.24, 0.44, 0.48), vec3(0.88, 0.75, 0.50), 0.38 + fresnel * 0.52);
          crystalEdge += vec3(0.95, 0.85, 0.62) * specKey * 0.65 + vec3(0.52, 0.88, 0.90) * specRim * 0.45;
          vec3 marbleEdge = vec3(0.54, 0.44, 0.27) * (0.45 + diff * 0.55) + vec3(1.0, 0.9, 0.68) * specKey * 0.55;
          vec3 edgeCol = mix(crystalEdge, marbleEdge, uMarbleMode);
          // Outer chamfer highlight
          float outerLine = smoothstep(2.05, 2.12, absMax);
          edgeCol += vec3(0.96, 0.84, 0.58) * outerLine * (0.32 + 0.22 * uHighlight);
          float alpha = mix(0.86, 1.0, uMarbleMode);
          gl_FragColor = vec4(edgeCol * mix(0.68, 1.0, uHighlight), alpha);
          return;
        }

        // Inside the 4x4 grid: map [-2, 2] -> [0, 4]
        vec2 grid = p + 2.0;
        vec2 cellIdx = floor(clamp(grid, 0.0, 3.999));
        vec2 cellUv = fract(grid);

        float parity = mod(cellIdx.x + (3.0 - cellIdx.y) + uParity, 2.0);
        float isLight = 1.0 - parity;

        // Crisp anti-aliased micro-beveled tile seam + brass hairline grid groove
        vec2 distEdge = min(cellUv, 1.0 - cellUv);
        float minEdge = min(distEdge.x, distEdge.y);
        float aa = max(fwidth(minEdge), 0.008);
        float groove = 1.0 - smoothstep(0.016, 0.016 + aa * 1.4, minEdge);
        float innerBevel = smoothstep(0.016, 0.048, minEdge) * (1.0 - smoothstep(0.048, 0.095, minEdge));

        // Subtle stone / frosted quartz micro-veining
        float n = noise2(p * 2.4 + cellIdx * 1.7);
        float vein = smoothstep(0.52, 0.78, sin(p.x * 2.1 + p.y * 1.5 + n * 4.2) * 0.5 + 0.5);

        // --- CRYSTAL MODE (Towers): Frosted champagne quartz vs deep smoked obsidian glass ---
        vec3 crystalLight = mix(vec3(0.46, 0.54, 0.52), vec3(0.60, 0.65, 0.60), n * 0.55 + vein * 0.25);
        vec3 crystalDark = mix(vec3(0.09, 0.16, 0.19), vec3(0.14, 0.23, 0.27), n * 0.65);
        vec3 colCrystal = mix(crystalDark, crystalLight, isLight);
        colCrystal *= (0.68 + diff * 0.34);
        colCrystal += vec3(0.84, 0.90, 0.88) * fresnel * mix(0.16, 0.26, isLight);
        colCrystal += vec3(1.0, 0.94, 0.82) * specKey * 0.22 + vec3(0.55, 0.88, 0.92) * specRim * 0.14;
        colCrystal += vec3(0.86, 0.74, 0.50) * innerBevel * 0.10;
        float alphaCrystal = mix(0.38, 0.58, isLight);

        // --- MARBLE MODE (Grand Tabletop): Honed Carrara pearl vs deep verde-basalt marble ---
        vec3 marbleLight = mix(vec3(0.62, 0.68, 0.64), vec3(0.76, 0.78, 0.72), n * 0.5 + vein * 0.35);
        vec3 marbleDark = mix(vec3(0.13, 0.24, 0.26), vec3(0.20, 0.33, 0.35), n * 0.5 + vein * 0.3);
        vec3 colMarble = mix(marbleDark, marbleLight, isLight);
        colMarble *= (0.64 + diff * 0.42);
        colMarble += vec3(1.0, 0.95, 0.84) * specKey * 0.28 + vec3(0.60, 0.85, 0.88) * specRim * 0.12;

        vec3 baseCol = mix(colCrystal, colMarble, uMarbleMode);
        float alpha = mix(alphaCrystal, 1.0, uMarbleMode);

        // Recessed brushed-brass hairline grid between every square
        vec3 brassGroove = vec3(0.72, 0.58, 0.34) * (0.55 + diff * 0.45);
        baseCol = mix(baseCol, brassGroove, groove * mix(0.62, 0.82, uMarbleMode));
        alpha = max(alpha, groove * mix(0.82, 1.0, uMarbleMode));

        // Interactive hovered square luminous inlay
        float isHover = step(length(cellIdx - uHoverCell), 0.25);
        if (isHover > 0.5) {
          float rimGlow = 1.0 - smoothstep(0.03, 0.16, minEdge);
          baseCol += vec3(0.95, 0.80, 0.45) * (0.14 + rimGlow * 0.35);
          alpha = max(alpha, 0.72);
        }

        // Tactile magnetic ripple ring directly beneath a dragged piece
        if (uRippleStrength > 0.01) {
          float d = length(p - uRipplePos);
          float ring = exp(-pow((d - 0.34 - sin(uTime * 5.0) * 0.04) * 14.0, 2.0));
          float core = exp(-d * d * 18.0) * 0.35;
          baseCol += vec3(1.0, 0.86, 0.52) * (ring * 0.85 + core) * uRippleStrength;
          alpha = max(alpha, (ring * 0.8 + core * 0.5) * uRippleStrength);
        }

        // Subtle dimming of inactive decks when inspecting a selected piece
        float dim = mix(0.66, 1.0, uHighlight);
        baseCol *= dim;
        alpha *= mix(0.76, 1.0, uHighlight);

        gl_FragColor = vec4(baseCol, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Animated GLSL 4D Energy-Filament Shader for sightlines & check beams.
 * Creates luminous tapered light threads with directional pulses traveling outward across 4D space.
 */
export function createSightlineShaderMaterial(colorHex, { opacity = 0.68, speed = 2.4, pulseBoost = 0.55 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0.0 },
      uSpeed: { value: speed },
      uPulseBoost: { value: pulseBoost },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uPulseBoost;
      varying vec2 vUv;

      void main() {
        // Directional energy pulse flowing along the 4D trajectory from origin (u=0) -> target (u=1)
        float wave = pow(0.5 + 0.5 * sin((vUv.x * 10.0 - uTime * uSpeed) * 3.14159), 4.0);
        float endFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.90, vUv.x);
        float core = 0.58 + wave * uPulseBoost;
        vec3 col = uColor * (1.0 + wave * 0.55);
        gl_FragColor = vec4(col, uOpacity * core * (0.45 + 0.55 * endFade));
      }
    `,
  });
}

export function createMaterialLibrary(renderer, isSoftwareGl) {
  const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures = [];
  const materials = [];
  const trackTex = t => { textures.push(t); return t; };
  const trackMat = m => { materials.push(m); return m; };

  // Warm honed Carrara alabaster (calibrated so it NEVER blows out to flat white)
  const ivoryMaps = makeMarbleMaps(maxAniso, {
    baseA: [212, 198, 170],
    baseB: [236, 224, 198],
    veinColor: [164, 144, 114],
    veinStrength: 0.34,
    seed: 11,
  });
  trackTex(ivoryMaps.albedo);
  trackTex(ivoryMaps.bump);

  // Deep honed gunmetal-obsidian with crisp slate-silver mineral veining (reads clearly on dark crystal)
  const obsidianMaps = makeMarbleMaps(maxAniso, {
    baseA: [42, 54, 65],
    baseB: [76, 93, 108],
    veinColor: [148, 174, 192],
    veinStrength: 0.30,
    seed: 27,
  });
  trackTex(obsidianMaps.albedo);
  trackTex(obsidianMaps.bump);

  const walnutMaps = makeEbonizedWalnutMaps(maxAniso);
  trackTex(walnutMaps.albedo);
  trackTex(walnutMaps.bump);

  const brushedBump = trackTex(makeBrushedMetalBump(maxAniso));
  const contactShadowTex = trackTex(makeContactShadowTexture());

  // Lean MeshStandardMaterial (5x faster fragment shader than MeshPhysicalMaterial + clearcoat, looks richer with dark-gallery PMREM!)
  const ivoryBody = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: ivoryMaps.albedo,
    bumpMap: ivoryMaps.bump,
    bumpScale: 0.007,
    roughness: 0.30,
    metalness: 0.05,
    envMapIntensity: 0.92,
  }));

  const obsidianBody = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: obsidianMaps.albedo,
    bumpMap: obsidianMaps.bump,
    bumpScale: 0.008,
    roughness: 0.24,
    metalness: 0.34,
    envMapIntensity: 1.55,
  }));

  const brassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xe0b972,
    bumpMap: brushedBump,
    bumpScale: 0.005,
    metalness: 0.90,
    roughness: 0.23,
    envMapIntensity: 1.35,
  }));

  const darkBrassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xd0a35c,
    bumpMap: brushedBump,
    bumpScale: 0.005,
    metalness: 0.88,
    roughness: 0.25,
    envMapIntensity: 1.35,
  }));

  const blackenedBronze = trackMat(new THREE.MeshStandardMaterial({
    color: 0x1c2429,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.72,
    roughness: 0.36,
    envMapIntensity: 1.15,
  }));

  const walnut = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: walnutMaps.albedo,
    bumpMap: walnutMaps.bump,
    bumpScale: 0.016,
    roughness: 0.66,
    metalness: 0.04,
    envMapIntensity: 0.52,
  }));

  const basaltStone = trackMat(new THREE.MeshStandardMaterial({
    color: 0x121c21,
    bumpMap: obsidianMaps.bump,
    bumpScale: 0.008,
    roughness: 0.62,
    metalness: 0.12,
    envMapIntensity: 0.85,
  }));

  const captureVelvet = trackMat(new THREE.MeshStandardMaterial({
    color: 0x0d2624,
    roughness: 0.95,
    metalness: 0.0,
    envMapIntensity: 0.45,
  }));

  const feltPad = trackMat(new THREE.MeshStandardMaterial({
    color: 0x102824,
    roughness: 0.94,
    metalness: 0.0,
  }));

  const contactShadowMat = trackMat(new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.64,
  }));

  return {
    maxAniso,
    ivoryBody,
    obsidianBody,
    brassTrim,
    darkBrassTrim,
    blackenedBronze,
    walnut,
    basaltStone,
    captureVelvet,
    feltPad,
    contactShadowMat,
    dispose() {
      materials.forEach(m => m.dispose());
      textures.forEach(t => t.dispose());
    },
  };
}
