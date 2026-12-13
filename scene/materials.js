import * as THREE from 'three';
import walnutUrl from '../src/assets/images/tex_walnut_wood_1797079608326.jpg';
import calacattaUrl from '../src/assets/images/tex_calacatta_marble_1797079610414.jpg';
import travertineUrl from '../src/assets/images/tex_roman_travertine_1797079609704.jpg';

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
 * Builds two bespoke architectural PMREM studio environments:
 * - 'sunlit': Warm sunlit Roman travertine architectural conservatory (default)
 * - 'midnight': Moody museum gallery with warm overhead track lights & crisp rim strip
 */
export function createGalleryEnvironments(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  function buildEnv(mode) {
    const envScene = new THREE.Scene();
    const isSunlit = mode === 'sunlit';
    envScene.background = new THREE.Color(isSunlit ? 0xe7dfd1 : 0x10161c);

    // Architectural room enclosure dome
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(46, 24, 16),
      new THREE.MeshBasicMaterial({
        color: isSunlit ? 0xd9cfc0 : 0x131a22,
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
      // Warm golden-hour museum atrium skylight (rich chiaroscuro, zero highlight clipping)
      addPanel(0xfff5e4, 1.55, 24, 14, [0, 22, 2], [0, 0, 0]);
      // Tall sunlit conservatory window on front-left (sculpts crisp specular ribbons on brass & obsidian)
      addPanel(0xffe9c6, 2.35, 14, 16, [-22, 12, 14], [0, 2, 0]);
      // Secondary cool clerestory fill right-front
      addPanel(0xdbe8f4, 1.15, 16, 10, [22, 14, 10], [0, 2, 0]);
      // Crisp cool architectural skylight rim from behind-right (carves black chessmen silhouettes)
      addPanel(0xbcd8eb, 1.85, 22, 10, [14, 14, -20], [0, 2, 0]);
      // Warm travertine floor bounce underneath
      addPanel(0xa8957c, 0.85, 36, 36, [0, -14, 0], [0, 0, 0]);
    } else {
      // Midnight museum gallery: warm overhead spotlight bar + crisp silver-blue rim
      addPanel(0xffeacc, 2.7, 22, 4.5, [0, 19, 4], [0, 0, 0]);
      addPanel(0xffdfb0, 2.1, 12, 9, [-18, 12, 12], [0, 2, 0]);
      addPanel(0x8fd0e0, 2.35, 18, 7, [18, 11, -16], [0, 2, 0]);
      addPanel(0xd4a664, 1.35, 12, 5, [-16, 5, -16], [0, 1, 0]);
      addPanel(0x1f2b34, 0.9, 30, 30, [0, -12, 0], [0, 0, 0]);
    }

    const rt = pmrem.fromScene(envScene, 0.032);
    envScene.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
    return rt;
  }

  const sunlit = buildEnv('sunlit');
  const midnight = buildEnv('midnight');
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

function makeDarkObsidianMaps(anisotropy) {
  const size = 256;
  const albedo = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n = fbm(x * 0.03, y * 0.03, 27);
          const wave = Math.sin(x * 0.05 + y * 0.034 + n * 5.2);
          const vein = Math.pow(Math.max(0, 1 - Math.abs(wave) * 4.5), 3.0);
          const grain = (hash2D(x, y, 31) - 0.5) * 0.03;
          const t = Math.max(0, Math.min(1, n + grain));
          const off = (y * s + x) * 4;
          // Rich architectural anthracite-graphite stone with delicate warm-bronze & slate veining
          const baseR = 46 + t * 28;
          const baseG = 51 + t * 30;
          const baseB = 58 + t * 32;
          img.data[off] = Math.round(baseR * (1 - vein * 0.28) + 148 * vein * 0.28);
          img.data[off + 1] = Math.round(baseG * (1 - vein * 0.28) + 138 * vein * 0.28);
          img.data[off + 2] = Math.round(baseB * (1 - vein * 0.28) + 126 * vein * 0.28);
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
        const rowBias = (hash2D(0, y, 88) - 0.5) * 44;
        for (let x = 0; x < s; x++) {
          const v = Math.max(0, Math.min(255, Math.round(128 + rowBias + (hash2D(x, y, 91) - 0.5) * 22)));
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
  grad.addColorStop(0, 'rgba(18, 14, 10, 0.56)');
  grad.addColorStop(0.54, 'rgba(18, 14, 10, 0.24)');
  grad.addColorStop(1, 'rgba(18, 14, 10, 0)');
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
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
  grad.addColorStop(0, 'rgba(26, 20, 14, 0.42)');
  grad.addColorStop(0.45, 'rgba(26, 20, 14, 0.18)');
  grad.addColorStop(1, 'rgba(26, 20, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Brushed satin-champagne-brass architectural medallion with deeply etched typography
 * (Cartier / Swiss watch-case engraving — zero cheap black stickers).
 */
export function makeBrassMedallionTexture(text, anisotropy = 4, { compact = false, dark = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 160 : 256;
  canvas.height = compact ? 84 : 96;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  if (dark) {
    bg.addColorStop(0, '#3a3022');
    bg.addColorStop(0.5, '#2b2318');
    bg.addColorStop(1, '#201a12');
  } else {
    bg.addColorStop(0, '#e0c893');
    bg.addColorStop(0.5, '#c9ab6b');
    bg.addColorStop(1, '#b18f4e');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal brushed-metal micro-sheen
  ctx.fillStyle = dark ? 'rgba(255,240,200,0.08)' : 'rgba(255,255,255,0.12)';
  for (let y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }

  // Engraved inner perimeter hairline
  ctx.strokeStyle = dark ? 'rgba(242, 212, 148, 0.72)' : 'rgba(52, 38, 18, 0.48)';
  ctx.lineWidth = compact ? 2.4 : 2.8;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = dark ? '#fce6b0' : '#1e160d';
  ctx.font = compact
    ? '700 42px "IBM Plex Mono", ui-monospace, monospace'
    : '700 48px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function makeEdgeStripTexture(labels, anisotropy = 4, { dark = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 64);
  ctx.fillStyle = dark ? 'rgba(244, 224, 178, 0.88)' : 'rgba(42, 32, 20, 0.88)';
  ctx.font = '600 28px "IBM Plex Mono", ui-monospace, monospace';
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
 * REAL SHADOW-RECEIVING, IBL-REFLECTIVE PBR PLAYING SURFACE (`MeshStandardMaterial` + `onBeforeCompile`).
 * Renders the 4x4 inlaid surface in ONE draw call with:
 * - Full Three.js directional sunlight shadows + real PMREM studio glass/marble reflections
 * - Smooth morph between Optical Frosted/Smoked Architectural Glass (Towers) and
 *   Photorealistic Calacatta Gold Marble + Honed Emperador Stone (Grand Table)
 * - Ultra-crisp fwidth()-antialiased recessed satin-brass hairline grout lines
 * - Interactive square hover highlight + magnetic drop-ripple ring
 * - ZERO ugly thick opaque yellow borders (framed instead by a REAL 3D chamfered brass bezel!)
 */
export function createPbrDeckMaterial(parityOffset, mats) {
  const uniforms = {
    uParity: { value: parityOffset },
    uMarbleMode: { value: 0.0 }, // 0 = optical architectural glass, 1 = Calacatta & Emperador stone
    uMidnight: { value: 0.0 },   // 0 = sunlit conservatory, 1 = midnight gallery
    uHighlight: { value: 1.0 },
    uHoverCell: { value: new THREE.Vector2(-10, -10) },
    uRipplePos: { value: new THREE.Vector2(-10, -10) },
    uRippleStrength: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.calacattaTex,
    roughness: 0.22,
    metalness: 0.06,
    envMapIntensity: 1.15,
    transparent: true,
    opacity: 1.0,
    depthWrite: true,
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
        uniform float uMarbleMode;
        uniform float uMidnight;
        uniform float uHighlight;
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

        // Map local XZ [-2, 2] -> [0, 4] cells
        vec2 p = vDeckLocal.xz;
        vec2 grid = p + 2.0;
        vec2 cellIdx = floor(clamp(grid, 0.0, 3.999));
        vec2 cellUv = fract(grid);

        float parity = mod(cellIdx.x + (3.0 - cellIdx.y) + uParity, 2.0);
        float isLight = 1.0 - parity;

        // Crisp anti-aliased micro-inlaid brass hairline grid
        vec2 distEdge = min(cellUv, 1.0 - cellUv);
        float minEdge = min(distEdge.x, distEdge.y);
        float aa = max(fwidth(minEdge), 0.006);
        float groove = 1.0 - smoothstep(0.013, 0.013 + aa * 1.4, minEdge);

        // Photographic Calacatta marble texture sample drives organic stone richness
        vec3 calacatta = sampledDiffuseColor.rgb;
        float luma = dot(calacatta, vec3(0.299, 0.587, 0.114));

        // --- CRYSTAL MODE (Towers): Clear Optical Frosted Quartz vs Smoked Architectural Bronze-Slate Glass ---
        // Linear-space calibrated so dark tiles are genuine smoked slate-bronze (never pale grey!)
        // and light tiles stay crystal-clear so pieces on lower Z-decks shine cleanly through!
        vec3 glassLightSun = mix(vec3(0.56, 0.52, 0.45), calacatta * 0.68, 0.52);
        vec3 glassDarkSun  = mix(vec3(0.068, 0.082, 0.094), vec3(0.115, 0.132, 0.145), luma * 0.55);

        vec3 glassLightMid = mix(vec3(0.40, 0.42, 0.40), calacatta * 0.54, 0.48);
        vec3 glassDarkMid  = mix(vec3(0.042, 0.064, 0.084), vec3(0.082, 0.115, 0.140), luma * 0.55);

        vec3 colCrystal = mix(
          mix(glassDarkSun, glassDarkMid, uMidnight),
          mix(glassLightSun, glassLightMid, uMidnight),
          isLight
        );
        float alphaCrystal = mix(
          mix(0.54, 0.48, uMidnight),
          mix(0.36, 0.40, uMidnight),
          isLight
        );

        // --- GRAND TABLE MODE: Honed Calacatta Gold Marble vs Deep Emperador Espresso-Slate ---
        vec3 marbleLight = calacatta * mix(0.74, 0.68, uMidnight);
        vec3 marbleDark  = mix(vec3(0.062, 0.052, 0.044), vec3(0.112, 0.096, 0.082), luma * 0.65);
        vec3 colMarble = mix(marbleDark, marbleLight, isLight);

        vec3 tileCol = mix(colCrystal, colMarble, uMarbleMode);
        float alpha = mix(alphaCrystal, 1.0, uMarbleMode);

        // Inlaid satin champagne-brass micro-grout lines between squares
        vec3 brassLine = mix(vec3(0.56, 0.43, 0.22), vec3(0.66, 0.52, 0.28), uMidnight);
        tileCol = mix(tileCol, brassLine, groove * mix(0.72, 0.88, uMarbleMode));
        alpha = max(alpha, groove * mix(0.92, 1.0, uMarbleMode));

        // Subtle warm highlight when hovering a specific square
        float isHover = step(length(cellIdx - uHoverCell), 0.25);
        if (isHover > 0.5) {
          float rimGlow = 1.0 - smoothstep(0.02, 0.15, minEdge);
          vec3 hoverTint = mix(vec3(0.88, 0.68, 0.28), vec3(0.98, 0.82, 0.44), uMidnight);
          tileCol = mix(tileCol, hoverTint, 0.22 + rimGlow * 0.38);
          alpha = max(alpha, 0.86);
        }

        // Tactile magnetic brass ripple ring directly beneath a carried piece
        if (uRippleStrength > 0.01) {
          float d = length(p - uRipplePos);
          float ring = exp(-pow((d - 0.34 - sin(uTime * 5.0) * 0.035) * 15.0, 2.0));
          float core = exp(-d * d * 18.0) * 0.28;
          vec3 ripCol = vec3(0.96, 0.78, 0.38);
          tileCol = mix(tileCol, ripCol, clamp((ring * 0.78 + core) * uRippleStrength, 0.0, 0.92));
          alpha = max(alpha, (ring * 0.85 + core * 0.5) * uRippleStrength);
        }

        // Gentle focus dimming on non-participating decks during move inspection
        tileCol *= mix(0.76, 1.0, uHighlight);
        alpha *= mix(0.78, 1.0, uHighlight);

        diffuseColor.rgb = tileCol;
        diffuseColor.a = clamp(alpha, 0.0, 1.0);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        // Frosted light tiles feel satin; smoked dark tiles feel crisper polished crystal
        float pMod = mod(floor(clamp(vDeckLocal.x + 2.0, 0.0, 3.999)) + (3.0 - floor(clamp(vDeckLocal.z + 2.0, 0.0, 3.999))) + uParity, 2.0);
        float lightCell = 1.0 - pMod;
        roughnessFactor = mix(mix(0.14, 0.34, lightCell), mix(0.28, 0.22, lightCell), uMarbleMode);
        `,
      );
  };

  mat.customProgramCacheKey = () => 'pbr-architectural-deck-v3';
  return mat;
}

/**
 * Optical-Fiber 4D Sightline Shader:
 * Uses NormalBlending with crisp jewel-toned pigment + traveling luminous specular pulse
 * so 4D move paths read with razor precision in BOTH Sunlit Conservatory AND Midnight Gallery!
 */
export function createSightlineShaderMaterial(dayHex, nightHex, { opacity = 0.84, speed = 2.1, pulseBoost = 0.65 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uDayColor: { value: new THREE.Color(dayHex) },
      uNightColor: { value: new THREE.Color(nightHex) },
      uMidnight: { value: 0.0 },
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
        float endFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        vec3 pulseHighlight = mix(vec3(1.0, 0.97, 0.88), baseCol * 1.45, 0.35);
        vec3 col = mix(baseCol, pulseHighlight, wave * uPulseBoost);
        float alpha = uOpacity * (0.62 + 0.38 * endFade) * (0.82 + 0.18 * wave);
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

  // 3 Photorealistic Architectural PBR Albedo Textures (zero external URLs, bundled locally)
  const walnutTex = trackTex(loadPbrTexture(loader, walnutUrl, { repeatX: 2, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const calacattaTex = trackTex(loadPbrTexture(loader, calacattaUrl, { repeatX: 1, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const travertineTex = trackTex(loadPbrTexture(loader, travertineUrl, { repeatX: 6, repeatY: 6, anisotropy: maxAniso, onReady: onTextureReady }));
  const travertineColTex = trackTex(loadPbrTexture(loader, travertineUrl, { repeatX: 1.5, repeatY: 3, anisotropy: maxAniso, onReady: onTextureReady }));

  const walnutBump = trackTex(makeGrainBump(maxAniso, 0.035, 0.32, 73));
  const stoneBump = trackTex(makeGrainBump(maxAniso, 0.07, 0.07, 19));
  const brushedBump = trackTex(makeBrushedMetalBump(maxAniso));
  const obsidianMaps = makeDarkObsidianMaps(maxAniso);
  trackTex(obsidianMaps.albedo);
  trackTex(obsidianMaps.bump);
  const contactShadowTex = trackTex(makeContactShadowTexture());

  // --- Sculptural Chessmen Materials ---
  // White: Warm Honed Italian Travertine-Alabaster (sculptural depth, zero sunlit highlight clipping!)
  const ivoryBody = trackMat(new THREE.MeshStandardMaterial({
    color: 0xe6dac6,
    map: calacattaTex,
    bumpMap: stoneBump,
    bumpScale: 0.008,
    roughness: 0.32,
    metalness: 0.04,
    envMapIntensity: 0.78,
  }));

  // Black: Honed Patinated Gunmetal-Ebony / Anthracite Stone (crisp highlights, NEVER vanishes!)
  const obsidianBody = trackMat(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: obsidianMaps.albedo,
    bumpMap: obsidianMaps.bump,
    bumpScale: 0.008,
    roughness: 0.24,
    metalness: 0.38,
    envMapIntensity: 1.48,
  }));

  // 18k Satin Champagne Brass (Bezels, White Piece Collars, Inlays)
  const brassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xd8ae62,
    bumpMap: brushedBump,
    bumpScale: 0.005,
    metalness: 0.88,
    roughness: 0.25,
    envMapIntensity: 1.20,
  }));

  // Burnished Antique Warm Gold-Bronze (Black Piece Finials & Collars, Cantilever Brackets)
  const darkBrassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xc99a4e,
    bumpMap: brushedBump,
    bumpScale: 0.005,
    metalness: 0.86,
    roughness: 0.26,
    envMapIntensity: 1.28,
  }));

  // Architectural Oil-Rubbed Patinated Bronze (Rear Cantilever Spines & Pedestal Collars)
  const patinatedBronze = trackMat(new THREE.MeshStandardMaterial({
    color: 0x3b332b,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.78,
    roughness: 0.34,
    envMapIntensity: 1.15,
  }));

  // --- Heirloom Furniture & Architectural Gallery Room Materials ---
  const walnut = trackMat(new THREE.MeshStandardMaterial({
    color: 0xe8ded2,
    map: walnutTex,
    bumpMap: walnutBump,
    bumpScale: 0.014,
    roughness: 0.48,
    metalness: 0.05,
    envMapIntensity: 0.76,
  }));

  const travertinePlinth = trackMat(new THREE.MeshStandardMaterial({
    color: 0xc8bca8,
    map: travertineColTex,
    bumpMap: stoneBump,
    bumpScale: 0.014,
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.48,
  }));

  const galleryFloorMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xdad0be,
    map: travertineTex,
    bumpMap: stoneBump,
    bumpScale: 0.012,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.38,
  }));

  const galleryWallMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xd6cbb8,
    map: travertineColTex,
    bumpMap: stoneBump,
    bumpScale: 0.01,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.34,
  }));

  // Warm Saddle-Espresso / Deep Terracotta Suede for Recessed Capture Wells
  const captureVelvet = trackMat(new THREE.MeshStandardMaterial({
    color: 0x2a1f1a,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.35,
  }));

  const contactShadowMat = trackMat(new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  }));

  return {
    maxAniso,
    calacattaTex,
    walnutTex,
    travertineTex,
    ivoryBody,
    obsidianBody,
    brassTrim,
    darkBrassTrim,
    patinatedBronze,
    walnut,
    travertinePlinth,
    galleryFloorMat,
    galleryWallMat,
    captureVelvet,
    contactShadowMat,
    setTheme(isMidnight) {
      // Harmonize room walls, stone, and ivory chessmen across Golden-Hour Sunlit & Midnight Gallery
      galleryFloorMat.color.setHex(isMidnight ? 0x262d34 : 0xdad0be);
      galleryWallMat.color.setHex(isMidnight ? 0x1e252c : 0xd6cbb8);
      travertinePlinth.color.setHex(isMidnight ? 0x4b4a48 : 0xc8bca8);
      walnut.color.setHex(isMidnight ? 0xb5a392 : 0xe8ded2);
      ivoryBody.color.setHex(isMidnight ? 0xf3ece0 : 0xe6dac6);
      contactShadowMat.opacity = isMidnight ? 0.68 : 0.72;
    },
    dispose() {
      materials.forEach(m => m.dispose());
      textures.forEach(t => t.dispose());
    },
  };
}
