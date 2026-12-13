import * as THREE from 'three';
import walnutUrl from '../src/assets/images/tex_walnut_wood_1797079608326.jpg';
import calacattaUrl from '../src/assets/images/tex_calacatta_marble_1797079610414.jpg';
import travertineUrl from '../src/assets/images/tex_roman_travertine_1797079609704.jpg';
import basaltUrl from '../src/assets/images/tex_honed_basalt_slate_1797120199390.jpg';
import flutedOakUrl from '../src/assets/images/tex_fluted_smoked_oak_1797120200648.jpg';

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

function loadPbrTexture(loader, url, { repeatX = 1, repeatY = 1, anisotropy = 4, onReady } = {}) {
  const tex = loader.load(url, () => {
    tex.needsUpdate = true;
    onReady?.();
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Symmetric Luxury Horology Studio PMREM Environments (Leica / Patek Philippe / Bang & Olufsen):
 * Carefully balanced left-to-right symmetry ensures W1, W2, W3, and W4 all gleam with identical,
 * razor-crisp crystal clarity and zero directional specular blowout on any tower!
 */
export function createGalleryEnvironments(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  function buildEnv(mode) {
    const envScene = new THREE.Scene();
    const isSunlit = mode === 'sunlit';
    envScene.background = new THREE.Color(isSunlit ? 0xe7e3dc : 0x0a0e15);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(48, 24, 16),
      new THREE.MeshBasicMaterial({
        color: isSunlit ? 0xdbd6ce : 0x101622,
        side: THREE.BackSide,
      }),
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

    if (isSunlit) {
      addPanel(0xfffcf7, 1.85, 32, 10, [0, 24, 0], [0, 0, 0]);
      addPanel(0xfff1dc, 1.95, 16, 12, [-24, 14, 12], [0, 2, 0]);
      addPanel(0xeef5fc, 1.85, 16, 12, [24, 14, 12], [0, 2, 0]);
      addPanel(0xdce8f4, 1.70, 32, 7, [0, 16, -24], [0, 2, 0]);
      addPanel(0xaca496, 0.72, 40, 40, [0, -14, 0], [0, 0, 0]);
    } else {
      // 1. Wide symmetric overhead gallery skylight ribbon (even specular across all 4 towers)
      addPanel(0xfff3de, 2.35, 36, 4.8, [0, 24, 1], [0, 0, 0]);
      // 2. Balanced warm champagne flank softbox (left)
      addPanel(0xffe7c4, 1.95, 14, 11, [-24, 13, 14], [0, 2.5, 0]);
      // 3. Balanced crisp pearl-silver flank softbox (right — keeps W4 identical in beauty to W1!)
      addPanel(0xe2edf8, 1.95, 14, 11, [24, 13, 14], [0, 2.5, 0]);
      // 4. Symmetric high rear architectural halo strip (carves crisp platinum rims on Black chessmen)
      addPanel(0xd8e8fa, 2.20, 36, 4.5, [0, 18, -24], [0, 2, 0]);
      // 5. Low warm gold horizon grazing accent strips (left & right symmetric)
      addPanel(0xf0c77c, 1.35, 12, 3.2, [-20, 4, -18], [0, 2, 0]);
      addPanel(0x9ec9e6, 1.25, 12, 3.2, [20, 4, -18], [0, 2, 0]);
      // 6. Deep graphite floor bounce
      addPanel(0x161d28, 0.75, 40, 40, [0, -14, 0], [0, 0, 0]);
    }

    const rt = pmrem.fromScene(envScene, 0.032);
    envScene.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
    return rt;
  }

  const midnight = buildEnv('midnight');
  const sunlit = buildEnv('sunlit');
  pmrem.dispose();
  return {
    sunlit,
    midnight,
    dispose() {
      sunlit.dispose();
      midnight.dispose();
    },
  };
}

/**
 * Sovereign Tesseract Observatory Cosmic Sky Dome Shader:
 * Deep midnight cosmos with pinpoint stars and twin subtle spectral auroras
 * (warm Solar Gold flanking White's W1/W2 side, Astral Sapphire flanking Black's W3/W4 side).
 */
export function createStudioCycloramaMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uMidnight: { value: 1.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uMidnight;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float y = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);

        // --- Midnight Celestial Observatory ---
        vec3 abyss = vec3(0.010, 0.015, 0.028);
        vec3 horizon = vec3(0.028, 0.046, 0.084);
        vec3 zenith = vec3(0.008, 0.012, 0.024);

        vec3 nightCol = mix(abyss, horizon, smoothstep(0.32, 0.52, y));
        nightCol = mix(nightCol, zenith, smoothstep(0.52, 0.88, y));

        // Twin subtle celestial nebula clouds framing the 4D centerpiece (-Z vault)
        vec2 skyUv = vec2(atan(d.x, -d.z), d.y);
        float neb1 = vnoise(skyUv * 3.4 + vec2(0.0, uTime * 0.015));
        float neb2 = vnoise(skyUv * 7.2 - vec2(uTime * 0.01, 0.0));
        float wisp = pow(clamp(neb1 * 0.65 + neb2 * 0.35, 0.0, 1.0), 2.1);

        float backMask = smoothstep(-0.25, 0.92, -d.z) * exp(-pow((d.y - 0.10) * 2.25, 2.0));
        float leftBias = smoothstep(0.45, -0.55, d.x);
        float rightBias = smoothstep(-0.45, 0.55, d.x);

        // Solar amber-gold aura behind White (W1/W2) + Electric astral sapphire behind Black (W3/W4)
        vec3 goldNeb = vec3(0.24, 0.16, 0.06) * leftBias * backMask * (0.48 + 0.72 * wisp);
        vec3 cyanNeb = vec3(0.05, 0.18, 0.34) * rightBias * backMask * (0.52 + 0.72 * wisp);
        vec3 centerGlow = vec3(0.07, 0.12, 0.21) * pow(backMask, 1.55) * 0.85;
        nightCol += goldNeb + cyanNeb + centerGlow;

        // Crisp multi-layer distant pinpoint starfield in upper sky vault
        float starMask = smoothstep(-0.04, 0.18, d.y);
        if (starMask > 0.01) {
          vec2 sg1 = skyUv * 92.0;
          vec2 id1 = floor(sg1);
          vec2 gv1 = fract(sg1) - 0.5;
          float rnd1 = hash21(id1);
          if (rnd1 > 0.968) {
            float dist = length(gv1 - (vec2(hash21(id1 + 7.1), hash21(id1 + 19.3)) - 0.5) * 0.55);
            float twinkle = 0.75 + 0.25 * sin(uTime * 1.8 + rnd1 * 62.0);
            float star = smoothstep(0.11, 0.01, dist) * twinkle * starMask;
            vec3 sCol = mix(vec3(0.76, 0.88, 1.0), vec3(1.0, 0.88, 0.64), step(0.985, rnd1));
            nightCol += sCol * star * 0.92;
          }

          vec2 sg2 = skyUv * 185.0 + 31.7;
          vec2 id2 = floor(sg2);
          vec2 gv2 = fract(sg2) - 0.5;
          float rnd2 = hash21(id2);
          if (rnd2 > 0.976) {
            float dist2 = length(gv2);
            float star2 = smoothstep(0.14, 0.01, dist2) * starMask * 0.52;
            nightCol += vec3(0.72, 0.84, 1.0) * star2;
          }
        }

        // --- Sunlit Architectural Limestone Gallery ---
        vec3 dayBottom = vec3(0.76, 0.74, 0.70);
        vec3 dayHorizon = vec3(0.89, 0.87, 0.83);
        vec3 dayZenith = vec3(0.82, 0.84, 0.87);
        vec3 dayCol = mix(dayBottom, dayHorizon, smoothstep(0.32, 0.54, y));
        dayCol = mix(dayCol, dayZenith, smoothstep(0.54, 0.88, y));
        dayCol += vec3(0.09, 0.08, 0.06) * backMask;

        vec3 col = mix(dayCol, nightCol, uMidnight);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Etched Mirror-Obsidian Celestial Astrolabe Floor Shader:
 * Draws crisp glowing concentric precision astrolabe rings, subtle degree ticks,
 * and a soft reflected solar-gold / astral-cyan underglow directly beneath the floating 4D dais.
 */
export function createAstrolabeFloorMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMidnight: { value: 1.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uMidnight;
      uniform float uTime;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz - vec2(0.0, 0.35);
        float r = length(p);
        float ang = atan(p.y, p.x);

        // Silky seamless radial feathering so the astrolabe observatory melts invisibly into the cosmos
        float floorAlpha = mix(smoothstep(96.0, 32.0, r), smoothstep(46.0, 18.0, r), uMidnight);
        float fade = smoothstep(42.0, 11.5, r);

        // Base dark mirror-honed obsidian stone vs warm limestone in day mode
        vec3 nightBase = mix(vec3(0.012, 0.020, 0.036), vec3(0.026, 0.042, 0.070), smoothstep(32.0, 4.0, r));
        vec3 dayBase = mix(vec3(0.77, 0.75, 0.70), vec3(0.84, 0.81, 0.76), smoothstep(42.0, 6.0, r));

        // Concentric etched astrolabe rings
        float aa = max(fwidth(r), 0.035);
        float rings = 0.0;
        rings += smoothstep(aa * 1.8, 0.0, abs(r - 11.2));
        rings += smoothstep(aa * 2.2, 0.0, abs(r - 15.6)) * 0.92;
        rings += smoothstep(aa * 1.8, 0.0, abs(r - 21.4)) * 0.68;
        rings += smoothstep(aa * 1.8, 0.0, abs(r - 29.0)) * 0.44;

        // Subtle radial compass spokes every 15 degrees outside r=11.2
        float deg = fract(ang / 6.2831853 * 24.0);
        float spokeLine = smoothstep(0.014, 0.0, min(deg, 1.0 - deg));
        float spokeBand = smoothstep(11.0, 11.4, r) * smoothstep(29.2, 28.6, r);
        float ticks = spokeLine * spokeBand * 0.38;

        // Subtle animated orbital pulse sweeping along the primary astrolabe ring
        float pulse = 0.72 + 0.28 * sin(ang * 2.0 - uTime * 0.75);

        // Split solar-gold (White -X) & astral-cyan (Black +X) reflected under-monolith glow
        float sideBlend = smoothstep(-9.0, 9.0, p.x);
        vec3 specCol = mix(vec3(0.98, 0.74, 0.32), vec3(0.26, 0.78, 1.0), sideBlend);

        float centerPool = exp(-pow(r / 13.0, 2.0));
        float ringGlow = (rings * pulse + ticks) * fade;

        vec3 nightCol = nightBase
          + specCol * centerPool * 0.16
          + specCol * ringGlow * 0.52;

        // Subtle dark ambient shadow directly beneath the monolith piers
        float tableShadow = smoothstep(12.2, 4.5, length(vec2(p.x * 0.72, p.y * 1.45)));
        nightCol *= (1.0 - tableShadow * 0.38);

        vec3 dayCol = dayBase - vec3(0.10, 0.09, 0.07) * tableShadow * 0.55 + vec3(0.18, 0.13, 0.06) * ringGlow * 0.25;

        float finalAlpha = clamp(floorAlpha + ringGlow * 0.42 * uMidnight, 0.0, 1.0);
        if (finalAlpha < 0.005) discard;
        gl_FragColor = vec4(mix(dayCol, nightCol, uMidnight), finalAlpha);
      }
    `,
  });
}

/**
 * Expanding Crystalline Impact Shockwave Ring Shader (triggered on piece landing & capture!)
 */
export function createShockwaveMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 1.0 },
      uColor: { value: new THREE.Color(1.4, 1.05, 0.45) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float radius = mix(0.12, 0.96, uProgress);
        float ring = exp(-pow((d - radius) * 14.0, 2.0));
        float alpha = ring * (1.0 - uProgress) * (1.0 - uProgress);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * 1.25, alpha);
      }
    `,
  });
}

function makePianoObsidianMaps(anisotropy) {
  const size = 256;
  const albedo = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n = fbm(x * 0.035, y * 0.035, 27);
          const wave = Math.sin(x * 0.048 + y * 0.032 + n * 5.2);
          const vein = Math.pow(Math.max(0, 1 - Math.abs(wave) * 5.4), 3.6);
          const t = Math.max(0, Math.min(1, n));
          const off = (y * s + x) * 4;
          // Deep piano-black basalt obsidian with subtle luminous silver-mineral veins
          const baseR = 30 + t * 20;
          const baseG = 34 + t * 22;
          const baseB = 42 + t * 26;
          img.data[off] = Math.round(baseR * (1 - vein * 0.30) + 175 * vein * 0.30);
          img.data[off + 1] = Math.round(baseG * (1 - vein * 0.30) + 188 * vein * 0.30);
          img.data[off + 2] = Math.round(baseB * (1 - vein * 0.30) + 205 * vein * 0.30);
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
          const n = fbm(x * 0.055, y * 0.055, 67);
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

function makeGrainBump(anisotropy, scaleX = 0.04, scaleY = 0.34, seed = 73) {
  return makeCanvasTexture(
    256,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const v = Math.round(valueNoise(x * scaleX, y * scaleY, seed) * 255);
          const off = (y * s + x) * 4;
          img.data[off] = img.data[off + 1] = img.data[off + 2] = v;
          img.data[off + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { srgb: false, repeat: 1, anisotropy },
  );
}

function makeBrushedMetalBump(anisotropy) {
  return makeCanvasTexture(
    128,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        const rowBias = (hash2D(0, y, 88) - 0.5) * 38;
        for (let x = 0; x < s; x++) {
          const v = Math.max(0, Math.min(255, Math.round(128 + rowBias + (hash2D(x, y, 91) - 0.5) * 18)));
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
  const grad = ctx.createRadialGradient(64, 64, 5, 64, 64, 60);
  grad.addColorStop(0, 'rgba(4, 6, 10, 0.78)');
  grad.addColorStop(0.54, 'rgba(4, 6, 10, 0.30)');
  grad.addColorStop(1, 'rgba(4, 6, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function makeFloorShadowPoolTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 22, 128, 128, 124);
  grad.addColorStop(0, 'rgba(2, 4, 8, 0.84)');
  grad.addColorStop(0.50, 'rgba(2, 4, 8, 0.42)');
  grad.addColorStop(1, 'rgba(2, 4, 8, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Flush Precision-Milled Obsidian & Champagne-Gold Architectural Plaque (W1–W4 / Z1–Z4)
 */
export function makeBrassMedallionTexture(text, anisotropy = 4, { compact = false, dark = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 160 : 256;
  canvas.height = compact ? 76 : 88;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  if (dark) {
    bg.addColorStop(0, '#161b24');
    bg.addColorStop(0.5, '#10141c');
    bg.addColorStop(1, '#0b0e14');
  } else {
    bg.addColorStop(0, '#efeae0');
    bg.addColorStop(0.5, '#e4ddd0');
    bg.addColorStop(1, '#d6cebe');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = dark ? 'rgba(240, 206, 138, 0.58)' : 'rgba(64, 52, 34, 0.36)';
  ctx.fillRect(14, 7, w - 28, 1.5);
  ctx.fillRect(14, h - 8.5, w - 28, 1.5);

  ctx.fillStyle = dark ? '#f8e2ae' : '#1b1a17';
  ctx.font = compact
    ? '600 38px "IBM Plex Mono", ui-monospace, monospace'
    : '600 44px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function makeEdgeStripTexture(labels, anisotropy = 4, { dark = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 64);

  ctx.fillStyle = dark ? 'rgba(245, 224, 178, 0.86)' : 'rgba(38, 32, 24, 0.78)';
  ctx.font = '600 28px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    ctx.fillText(labels[i], (i + 0.5) * 128, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Spectral 4D Prismatic Crystal & Mirror-Obsidian Deck Shader:
 * - Towers Mode: Luminous Frosted Starlight-Quartz vs Deep Volcanic Obsidian Glass
 *   with a laser-etched 4D spectral hairline grid & edge-lit prismatic border that shifts
 *   smoothly across the 4th dimension W (W1 Solar Gold -> W2 Champagne -> W3 Ice Cyan -> W4 Astral Sapphire).
 * - Grand Table Mode: Honed Italian Calacatta Gold Marble vs Deep Nero Marquina Basalt Stone.
 */
export function createPbrDeckMaterial(parityOffset, mats, sliceIndex = 0) {
  const uniforms = {
    uParity: { value: parityOffset },
    uSliceNorm: { value: sliceIndex / 3.0 },
    uMarbleMode: { value: 0.0 },
    uMidnight: { value: 1.0 },
    uHighlight: { value: 1.0 },
    uDarkMap: { value: mats.basaltTileTex },
    uHoverCell: { value: new THREE.Vector2(-10, -10) },
    uRipplePos: { value: new THREE.Vector2(-10, -10) },
    uRippleStrength: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.calacattaTex,
    roughness: 0.26,
    metalness: 0.05,
    envMapIntensity: 0.68,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  mat.userData.uniforms = uniforms;

  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vDeckLocal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vDeckLocal = position;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uParity;
        uniform float uSliceNorm;
        uniform float uMarbleMode;
        uniform float uMidnight;
        uniform float uHighlight;
        uniform sampler2D uDarkMap;
        uniform vec2 uHoverCell;
        uniform vec2 uRipplePos;
        uniform float uRippleStrength;
        uniform float uTime;
        varying vec3 vDeckLocal;`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        #else
          vec4 sampledDiffuseColor = vec4(1.0);
        #endif
        vec3 basaltSample = texture2D( uDarkMap, vMapUv ).rgb;

        vec2 p = vDeckLocal.xz;
        vec2 grid = p + 2.0;
        vec2 cellIdx = floor(clamp(grid, 0.0, 3.999));
        vec2 cellUv = fract(grid);

        float parity = mod(cellIdx.x + (3.0 - cellIdx.y) + uParity, 2.0);
        float isLight = 1.0 - parity;

        // 4D W-Axis Spectral Signature: Solar Gold (W1) -> Champagne Pearl (W2) -> Ice Cyan (W3) -> Astral Sapphire (W4)
        vec3 wColWhite = vec3(1.0, 0.78, 0.34);
        vec3 wColMid   = vec3(0.70, 0.88, 0.98);
        vec3 wColBlack = vec3(0.24, 0.78, 1.0);
        vec3 wSpectrum = uSliceNorm < 0.5
          ? mix(wColWhite, wColMid, uSliceNorm * 2.0)
          : mix(wColMid, wColBlack, (uSliceNorm - 0.5) * 2.0);

        // Precision fwidth()-antialiased laser-etched hairline grid + corner crosshair ticks
        vec2 distEdge = min(cellUv, 1.0 - cellUv);
        float minEdge = min(distEdge.x, distEdge.y);
        float maxEdge = max(distEdge.x, distEdge.y);
        float aa = max(fwidth(minEdge), 0.0045);
        float groove = 1.0 - smoothstep(0.011, 0.011 + aa * 1.4, minEdge);
        float cornerTick = (1.0 - smoothstep(0.055, 0.068, maxEdge)) * (1.0 - smoothstep(0.016, 0.024, minEdge));

        // Subtle beveled crystal tile relief inside every square
        float innerBevel = smoothstep(0.014, 0.11, minEdge);
        float cellCenterGlow = exp(-dot(cellUv - 0.5, cellUv - 0.5) * 6.5);

        // Radiant edge-lit prismatic border around the floating optical crystal slab
        float outerDist = max(abs(p.x), abs(p.y));
        float crystalRim = smoothstep(1.82, 1.995, outerDist);
        float rimHairline = smoothstep(1.94, 1.995, outerDist);

        vec3 calacatta = sampledDiffuseColor.rgb;
        float luma = dot(calacatta, vec3(0.299, 0.587, 0.114));

        // --- CRYSTAL MODE (Towers): Frosted Starlight-Quartz vs Deep Mirror-Obsidian Glass ---
        vec3 glassLightMid = mix(vec3(0.38, 0.44, 0.54), calacatta * 0.58 + wSpectrum * 0.14, 0.58)
          * (0.90 + 0.10 * innerBevel)
          + wSpectrum * cellCenterGlow * 0.06;
        vec3 glassDarkMid  = mix(vec3(0.014, 0.022, 0.038), basaltSample * 0.36 + wSpectrum * 0.035, 0.48);

        vec3 glassLightSun = mix(vec3(0.76, 0.75, 0.72), calacatta * 0.84, 0.56);
        vec3 glassDarkSun  = mix(vec3(0.065, 0.080, 0.102), basaltSample * 0.78, 0.55);

        vec3 colCrystal = mix(
          mix(glassDarkSun, glassDarkMid, uMidnight),
          mix(glassLightSun, glassLightMid, uMidnight),
          isLight
        );

        // Prismatic laser-cut crystal edge energy glow
        vec3 prismTint = mix(vec3(0.22, 0.28, 0.34), wSpectrum, uMidnight);
        colCrystal += prismTint * (crystalRim * 0.42 + rimHairline * 0.65);

        float alphaCrystal = mix(
          mix(0.60, 0.68, uMidnight),
          mix(0.36, 0.46, uMidnight),
          isLight
        );
        alphaCrystal = max(alphaCrystal, crystalRim * 0.90);

        // --- GRAND TABLE MODE: Italian Calacatta Gold Marble vs Deep Nero Marquina Basalt ---
        vec3 marbleLight = calacatta * mix(0.84, 0.80, uMidnight);
        vec3 marbleDark  = mix(basaltSample * 0.54, basaltSample * 0.78, luma * 0.35);
        vec3 colMarble = mix(marbleDark, marbleLight, isLight);
        colMarble += wSpectrum * rimHairline * 0.34 * uMidnight;

        vec3 tileCol = mix(colCrystal, colMarble, uMarbleMode);
        float alpha = mix(alphaCrystal, 1.0, uMarbleMode);

        // Luminous laser-etched spectral hairline grid & corner jewel ticks
        vec3 lineCol = mix(vec3(0.62, 0.50, 0.28), mix(vec3(0.86, 0.72, 0.42), wSpectrum, 0.62), uMidnight);
        tileCol = mix(tileCol, lineCol * 1.15, groove * mix(0.82, 0.86, uMarbleMode));
        tileCol += wSpectrum * cornerTick * 0.48 * uMidnight;
        alpha = max(alpha, groove * mix(0.95, 1.0, uMarbleMode));

        // Crisp luminous square reticle highlight on pointer hover
        float isHover = step(length(cellIdx - uHoverCell), 0.25);
        if (isHover > 0.5) {
          float rimGlow = 1.0 - smoothstep(0.02, 0.16, minEdge);
          vec3 hoverTint = mix(vec3(0.90, 0.70, 0.30), vec3(1.0, 0.88, 0.52), uMidnight);
          tileCol = mix(tileCol, hoverTint, 0.25 + rimGlow * 0.55);
          alpha = max(alpha, 0.94);
        }

        // Tactile magnetic golden-cyan energy ripple directly beneath a carried piece
        if (uRippleStrength > 0.01) {
          float d = length(p - uRipplePos);
          float ring = exp(-pow((d - 0.34 - sin(uTime * 5.0) * 0.035) * 15.0, 2.0));
          float core = exp(-d * d * 18.0) * 0.36;
          vec3 ripCol = mix(vec3(1.0, 0.86, 0.48), wSpectrum * 1.25, 0.32);
          tileCol = mix(tileCol, ripCol, clamp((ring * 0.90 + core) * uRippleStrength, 0.0, 0.98));
          alpha = max(alpha, (ring * 0.94 + core * 0.62) * uRippleStrength);
        }

        // Gentle focus dimming on non-participating decks during move inspection
        tileCol *= mix(0.62, 1.0, uHighlight);
        alpha *= mix(0.72, 1.0, uHighlight);

        diffuseColor.rgb = tileCol;
        diffuseColor.a = clamp(alpha, 0.0, 1.0);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        float pMod = mod(floor(clamp(vDeckLocal.x + 2.0, 0.0, 3.999)) + (3.0 - floor(clamp(vDeckLocal.z + 2.0, 0.0, 3.999))) + uParity, 2.0);
        float lightCell = 1.0 - pMod;
        // Satin-polished dark obsidian glass (0.20) vs frosted crystal quartz (0.36); honed stone in Grand Table mode (0.44 / 0.32)
        roughnessFactor = mix(mix(0.20, 0.36, lightCell), mix(0.44, 0.32, lightCell), uMarbleMode);
        `,
      );
  };

  mat.customProgramCacheKey = () => 'pbr-tesseract-prism-deck-v7';
  return mat;
}

/**
 * Radiant 4D Optical-Fiber Sightline Shader (triggers gentle GPU studio bloom on bright pulses!)
 */
export function createSightlineShaderMaterial(dayHex, nightHex, { opacity = 0.90, speed = 2.4, pulseBoost = 0.80 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uDayColor: { value: new THREE.Color(dayHex) },
      uNightColor: { value: new THREE.Color(nightHex) },
      uMidnight: { value: 1.0 },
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
      uniform vec3 uDayColor;
      uniform vec3 uNightColor;
      uniform float uMidnight;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uPulseBoost;
      varying vec2 vUv;

      void main() {
        vec3 baseCol = mix(uDayColor, uNightColor, uMidnight);
        float wave = pow(0.5 + 0.5 * sin((vUv.x * 10.0 - uTime * uSpeed) * 3.14159), 4.0);
        float endFade = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.93, vUv.x);
        vec3 pulseHighlight = mix(vec3(1.18, 1.14, 1.02), baseCol * 1.65, 0.28);
        vec3 col = mix(baseCol, pulseHighlight, wave * uPulseBoost);
        float alpha = uOpacity * (0.72 + 0.28 * endFade) * (0.86 + 0.14 * wave);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

export function createMaterialLibrary(renderer, isSoftwareGl, onTextureReady) {
  const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loader = new THREE.TextureLoader();
  const textures = [];
  const materials = [];
  const trackTex = t => { textures.push(t); return t; };
  const trackMat = m => { materials.push(m); return m; };

  // 5 Photorealistic Architectural PBR Textures
  const walnutTex = trackTex(loadPbrTexture(loader, walnutUrl, { repeatX: 2, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const calacattaTex = trackTex(loadPbrTexture(loader, calacattaUrl, { repeatX: 1, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const basaltTileTex = trackTex(loadPbrTexture(loader, basaltUrl, { repeatX: 1, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const basaltFloorTex = trackTex(loadPbrTexture(loader, basaltUrl, { repeatX: 8, repeatY: 8, anisotropy: maxAniso, onReady: onTextureReady }));
  const flutedOakTex = trackTex(loadPbrTexture(loader, flutedOakUrl, { repeatX: 10, repeatY: 1.5, anisotropy: maxAniso, onReady: onTextureReady }));
  const travertineFloorTex = trackTex(loadPbrTexture(loader, travertineUrl, { repeatX: 6, repeatY: 6, anisotropy: maxAniso, onReady: onTextureReady }));
  const travertineWallTex = trackTex(loadPbrTexture(loader, travertineUrl, { repeatX: 4, repeatY: 2, anisotropy: maxAniso, onReady: onTextureReady }));

  const walnutBump = trackTex(makeGrainBump(maxAniso, 0.035, 0.32, 73));
  const stoneBump = trackTex(makeGrainBump(maxAniso, 0.07, 0.07, 19));
  const brushedBump = trackTex(makeBrushedMetalBump(maxAniso));
  const obsidianMaps = makePianoObsidianMaps(maxAniso);
  trackTex(obsidianMaps.albedo);
  trackTex(obsidianMaps.bump);
  const contactShadowTex = trackTex(makeContactShadowTexture());

  // --- MASTER-TURNED SCULPTURAL CHESSMEN (2-TONE PRECIOUS METALS!) ---
  // White Army: Luminous Italian Calacatta Alabaster + Satin 18k Champagne Gold
  const ivoryBody = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xf8f3e9,
    map: calacattaTex,
    bumpMap: stoneBump,
    bumpScale: 0.005,
    roughness: 0.22,
    metalness: 0.02,
    clearcoat: isSoftwareGl ? 0 : 0.48,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.92,
  }));

  // Black Army: Mirror-Polished Piano-Black Basalt Obsidian + Radiant Brushed Liquid-Platinum
  const obsidianBody = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: obsidianMaps.albedo,
    bumpMap: obsidianMaps.bump,
    bumpScale: 0.006,
    roughness: 0.15,
    metalness: 0.44,
    clearcoat: isSoftwareGl ? 0 : 0.92,
    clearcoatRoughness: 0.07,
    envMapIntensity: 1.85,
  }));

  // 18k Satin Champagne Gold (White Piece Crowns/Collars, Architectural Inlays & Corner Jewel Pins)
  const brassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xeac67e,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.90,
    roughness: 0.22,
    envMapIntensity: 1.25,
  }));

  // Radiant Brushed Liquid-Platinum / Sterling Silver (Black Piece Crowns, Mane, Battlements & Cross!)
  const platinumTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xe6eef8,
    bumpMap: brushedBump,
    bumpScale: 0.003,
    metalness: 0.94,
    roughness: 0.16,
    envMapIntensity: 1.55,
  }));

  // Sleek Anodized Space-Titanium Gunmetal (Deck Micro-Bezels & Cantilevered Blade Spines)
  const titaniumFrame = trackMat(new THREE.MeshStandardMaterial({
    color: 0x303642,
    bumpMap: brushedBump,
    bumpScale: 0.003,
    metalness: 0.86,
    roughness: 0.24,
    envMapIntensity: 1.15,
  }));

  // Burnished Bronze-Gold Accent (Cantilever Clamps & Finials)
  const darkBrassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xdab062,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.88,
    roughness: 0.24,
    envMapIntensity: 1.20,
  }));

  // Architectural Blackened Titanium (Pedestal Legs & Spine Structural Blades)
  const patinatedBronze = trackMat(new THREE.MeshStandardMaterial({
    color: 0x20252f,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.82,
    roughness: 0.28,
    envMapIntensity: 1.10,
  }));

  // 4-Slice Spectral Edge-Lit Prismatic Crystal Slab Materials (W1 Solar Gold -> W4 Astral Sapphire!)
  const spectralHexes = [
    { base: 0xf6d48a, emissive: 0xc88824, hdr: [1.42, 1.04, 0.42] },
    { base: 0xe6e0d2, emissive: 0x8e96a6, hdr: [1.18, 1.12, 0.96] },
    { base: 0x9cdcf4, emissive: 0x2688b8, hdr: [0.46, 1.06, 1.44] },
    { base: 0x70c0ff, emissive: 0x1866c8, hdr: [0.32, 0.88, 1.56] },
  ];
  const crystalEdgeMats = spectralHexes.map(sp =>
    trackMat(new THREE.MeshPhysicalMaterial({
      color: sp.base,
      emissive: new THREE.Color(sp.emissive),
      emissiveIntensity: 0.72,
      roughness: 0.10,
      metalness: 0.12,
      transparent: true,
      opacity: 0.74,
      envMapIntensity: 1.35,
      depthWrite: false,
    })),
  );
  const crystalEdgeMat = crystalEdgeMats[1];

  const spectralGlowMats = spectralHexes.map(sp =>
    trackMat(new THREE.MeshBasicMaterial({
      color: new THREE.Color(...sp.hdr),
    })),
  );

  // Subtle horizontal 4D optical-bridge filaments linking W1 <-> W2 <-> W3 <-> W4
  const latticeBeamMat = trackMat(new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.52, 0.82, 1.15),
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  }));

  // Sculpted Piece Base Luminous Spectral Energy Rings (Solar Gold for White, Astral Cyan for Black!)
  const whiteEnergyRing = trackMat(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.48, 1.12, 0.48),
  }));
  const blackEnergyRing = trackMat(new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.36, 1.16, 1.58),
  }));

  // Radiant Warm Architectural Under-Glow Strip (recessed beneath the curved floating monolith dais!)
  const warmGlowStrip = trackMat(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.42, 1.02, 0.44),
  }));
  const cyanGlowStrip = trackMat(new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.34, 1.04, 1.52),
  }));

  // --- MONOLITHIC NERO MARQUINA OBSIDIAN CONSOLE & HEIRLOOM WALNUT INLAY ---
  const obsidianTable = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0x4c5464,
    map: basaltTileTex,
    bumpMap: stoneBump,
    bumpScale: 0.010,
    roughness: 0.28,
    metalness: 0.14,
    clearcoat: isSoftwareGl ? 0 : 0.62,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.05,
  }));

  const walnut = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xc8b4a0,
    map: walnutTex,
    bumpMap: walnutBump,
    bumpScale: 0.012,
    roughness: 0.38,
    metalness: 0.04,
    clearcoat: isSoftwareGl ? 0 : 0.30,
    clearcoatRoughness: 0.26,
    envMapIntensity: 0.85,
  }));

  // Monolithic Honed Basalt Tower Plinths & Grand Table Recessed Bed
  const plinthStone = trackMat(new THREE.MeshStandardMaterial({
    color: 0x3b4250,
    map: basaltTileTex,
    bumpMap: stoneBump,
    bumpScale: 0.010,
    roughness: 0.44,
    metalness: 0.16,
    envMapIntensity: 0.82,
  }));

  // Etched Mirror-Obsidian Celestial Astrolabe Floor Shader
  const astrolabeFloorMat = trackMat(createAstrolabeFloorMaterial());

  // Legacy floor mat kept for clean fallback
  const galleryFloorMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x3c434e,
    map: basaltFloorTex,
    bumpMap: stoneBump,
    bumpScale: 0.010,
    roughness: 0.72,
    metalness: 0.06,
    envMapIntensity: 0.46,
  }));

  // Recessed Micro-Velvet Capture Gallery Basin (ultra-matte obsidian suede)
  const captureVelvet = trackMat(new THREE.MeshStandardMaterial({
    color: 0x0b0e14,
    roughness: 0.98,
    metalness: 0.0,
    envMapIntensity: 0.10,
  }));

  const contactShadowMat = trackMat(new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  }));

  const studioDomeMat = trackMat(createStudioCycloramaMaterial());
  const shockwaveMat = trackMat(createShockwaveMaterial());

  return {
    maxAniso,
    calacattaTex,
    basaltTileTex,
    walnutTex,
    flutedOakTex,
    ivoryBody,
    obsidianBody,
    brassTrim,
    platinumTrim,
    titaniumFrame,
    darkBrassTrim,
    patinatedBronze,
    crystalEdgeMat,
    crystalEdgeMats,
    spectralGlowMats,
    latticeBeamMat,
    whiteEnergyRing,
    blackEnergyRing,
    warmGlowStrip,
    cyanGlowStrip,
    obsidianTable,
    walnut,
    travertinePlinth: plinthStone,
    astrolabeFloorMat,
    galleryFloorMat,
    studioDomeMat,
    shockwaveMat,
    captureVelvet,
    contactShadowMat,
    setTheme(isMidnight) {
      studioDomeMat.uniforms.uMidnight.value = isMidnight ? 1.0 : 0.0;
      astrolabeFloorMat.uniforms.uMidnight.value = isMidnight ? 1.0 : 0.0;
      if (isMidnight) {
        obsidianTable.map = basaltTileTex;
        obsidianTable.color.setHex(0x4c5464);
        obsidianTable.needsUpdate = true;

        plinthStone.map = basaltTileTex;
        plinthStone.color.setHex(0x3b4250);
        plinthStone.needsUpdate = true;

        titaniumFrame.color.setHex(0x28303e);
        crystalEdgeMats.forEach((m, i) => {
          m.color.setHex(spectralHexes[i].base);
          m.emissive.setHex(spectralHexes[i].emissive);
          m.emissiveIntensity = 0.72;
        });
        spectralGlowMats.forEach((m, i) => m.color.setRGB(...spectralHexes[i].hdr));
        latticeBeamMat.opacity = 0.34;
        warmGlowStrip.color.setRGB(1.42, 1.02, 0.44);
        cyanGlowStrip.color.setRGB(0.34, 1.04, 1.52);
        whiteEnergyRing.color.setRGB(1.48, 1.12, 0.48);
        blackEnergyRing.color.setRGB(0.36, 1.16, 1.58);

        ivoryBody.color.setHex(0xf8f3e9);
        contactShadowMat.opacity = 0.78;
      } else {
        obsidianTable.map = walnutTex;
        obsidianTable.color.setHex(0xd6c4b0);
        obsidianTable.needsUpdate = true;

        plinthStone.map = travertineWallTex;
        plinthStone.color.setHex(0xc8c2b6);
        plinthStone.needsUpdate = true;

        titaniumFrame.color.setHex(0xb89658);
        crystalEdgeMats.forEach(m => {
          m.color.setHex(0xb0c8d8);
          m.emissive.setHex(0x283640);
          m.emissiveIntensity = 0.16;
        });
        spectralGlowMats.forEach(m => m.color.setRGB(0.84, 0.68, 0.38));
        latticeBeamMat.opacity = 0.16;
        warmGlowStrip.color.setRGB(0.88, 0.72, 0.44);
        cyanGlowStrip.color.setRGB(0.45, 0.68, 0.78);
        whiteEnergyRing.color.setRGB(0.95, 0.75, 0.38);
        blackEnergyRing.color.setRGB(0.28, 0.66, 0.86);

        ivoryBody.color.setHex(0xeee6d8);
        contactShadowMat.opacity = 0.70;
      }
    },
    dispose() {
      materials.forEach(m => m.dispose());
      textures.forEach(t => t.dispose());
    },
  };
}
