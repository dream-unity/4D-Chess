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
 * Dual Bespoke Architectural Studio PMREM Environments:
 * - 'midnight' (Geneva Atelier — DEFAULT): Luxury horology & gallery studio with crisp warm overhead
 *   softbox ribbons + cool sapphire-silver rim strip that carves sculptural highlights on Black & Gold pieces.
 * - 'sunlit' (Limestone Pavilion): Crisp museum daylight gallery with balanced neutral-warm chiaroscuro.
 */
export function createGalleryEnvironments(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  function buildEnv(mode) {
    const envScene = new THREE.Scene();
    const isSunlit = mode === 'sunlit';
    envScene.background = new THREE.Color(isSunlit ? 0xe4e0d8 : 0x0b1016);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(46, 24, 16),
      new THREE.MeshBasicMaterial({
        color: isSunlit ? 0xd8d3c9 : 0x101720,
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
      addPanel(0xfffaf2, 1.75, 26, 12, [0, 22, 2], [0, 0, 0]);
      addPanel(0xffecd0, 2.35, 14, 16, [-22, 12, 14], [0, 2, 0]);
      addPanel(0xd4e6f6, 1.45, 16, 10, [22, 14, 10], [0, 2, 0]);
      addPanel(0xb6d8f2, 2.1, 24, 9, [14, 14, -20], [0, 2, 0]);
      addPanel(0x9a9286, 0.72, 36, 36, [0, -14, 0], [0, 0, 0]);
    } else {
      // Geneva Atelier Studio Softboxes (luxury watch / architectural product photography lighting!)
      // 1. Wide overhead gallery skylight softbox bar (creates silky reflections across glass & brass)
      addPanel(0xfff1d6, 3.25, 28, 5.2, [0, 19, 3], [0, 0, 0]);
      // 2. Warm champagne key softbox front-left
      addPanel(0xffe1b0, 2.65, 14, 11, [-20, 12, 14], [0, 2, 0]);
      // 3. Crisp ice-azure sculptural rim ribbon rear-right (makes Black Hematite pieces gleam like jewels!)
      addPanel(0x88d4ee, 3.10, 24, 6.5, [18, 12, -17], [0, 2, 0]);
      // 4. Secondary crisp silver fill right-front (highlights W3/W4 faces)
      addPanel(0xdbe8f5, 1.55, 14, 8, [22, 10, 14], [0, 2, 0]);
      // 5. Warm burnished bronze back-left accent
      addPanel(0xe2ad62, 1.45, 12, 5, [-17, 6, -16], [0, 1.5, 0]);
      // 6. Subtle cool slate floor bounce
      addPanel(0x1e2833, 0.85, 34, 34, [0, -12, 0], [0, 0, 0]);
    }

    const rt = pmrem.fromScene(envScene, 0.028);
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

function makeDarkHematiteMaps(anisotropy) {
  const size = 256;
  const albedo = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n = fbm(x * 0.032, y * 0.032, 27);
          const wave = Math.sin(x * 0.052 + y * 0.036 + n * 5.6);
          const vein = Math.pow(Math.max(0, 1 - Math.abs(wave) * 4.8), 3.2);
          const grain = (hash2D(x, y, 31) - 0.5) * 0.028;
          const t = Math.max(0, Math.min(1, n + grain));
          const off = (y * s + x) * 4;
          // Rich sculpted gunmetal-hematite stone with fine warm champagne-silver mineral veins
          const baseR = 54 + t * 32;
          const baseG = 60 + t * 35;
          const baseB = 70 + t * 38;
          img.data[off] = Math.round(baseR * (1 - vein * 0.34) + 185 * vein * 0.34);
          img.data[off + 1] = Math.round(baseG * (1 - vein * 0.34) + 174 * vein * 0.34);
          img.data[off + 2] = Math.round(baseB * (1 - vein * 0.34) + 158 * vein * 0.34);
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
        const rowBias = (hash2D(0, y, 88) - 0.5) * 42;
        for (let x = 0; x < s; x++) {
          const v = Math.max(0, Math.min(255, Math.round(128 + rowBias + (hash2D(x, y, 91) - 0.5) * 20)));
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
  grad.addColorStop(0, 'rgba(6, 8, 12, 0.72)');
  grad.addColorStop(0.54, 'rgba(6, 8, 12, 0.28)');
  grad.addColorStop(1, 'rgba(6, 8, 12, 0)');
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
  grad.addColorStop(0, 'rgba(4, 6, 9, 0.78)');
  grad.addColorStop(0.48, 'rgba(4, 6, 9, 0.36)');
  grad.addColorStop(1, 'rgba(4, 6, 9, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Flush Swiss-watchmaker brushed-bronze micro-engraving plate (zero cheap black-outlined stickers!).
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
    bg.addColorStop(0, '#1e232a');
    bg.addColorStop(0.5, '#171b21');
    bg.addColorStop(1, '#12161b');
  } else {
    bg.addColorStop(0, '#d8c290');
    bg.addColorStop(0.5, '#c7ac73');
    bg.addColorStop(1, '#b49558');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Micro horizontal brushed grain
  ctx.fillStyle = dark ? 'rgba(255, 238, 198, 0.045)' : 'rgba(255, 255, 255, 0.11)';
  for (let y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }

  // Ultra-fine top/bottom champagne hairline rule (no thick black box!)
  ctx.fillStyle = dark ? 'rgba(228, 194, 126, 0.52)' : 'rgba(54, 40, 20, 0.34)';
  ctx.fillRect(14, 7, w - 28, 1.5);
  ctx.fillRect(14, h - 8.5, w - 28, 1.5);

  ctx.fillStyle = dark ? '#f3da9e' : '#1e1810';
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
  ctx.fillStyle = dark ? 'rgba(248, 232, 190, 0.92)' : 'rgba(38, 30, 18, 0.88)';
  ctx.font = '600 26px "IBM Plex Mono", ui-monospace, monospace';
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
 * REAL SHADOW-RECEIVING, IBL-REFLECTIVE DUAL-STONE & OPTICAL-CRYSTAL PBR DECK MATERIAL.
 * Samples BOTH photorealistic Calacatta Gold Marble (`map`) AND Nero Marquina Basalt (`uDarkMap`)
 * in ONE draw call per deck:
 * - Towers Mode: Frosted Etched Alabaster-Quartz vs Mirror-Polished Smoked Sapphire-Charcoal Optical Glass
 * - Grand Table Mode: Honed Italian Calacatta Gold Marble vs Deep Nero Marquina Basalt Stone
 * - Precision anti-aliased 18k champagne-gold hairline inlays, interactive hover glow & magnetic drop ripple.
 */
export function createPbrDeckMaterial(parityOffset, mats) {
  const uniforms = {
    uParity: { value: parityOffset },
    uMarbleMode: { value: 0.0 },
    uMidnight: { value: 1.0 }, // Default: Geneva Atelier Dark Gallery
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
    roughness: 0.16,
    metalness: 0.08,
    envMapIntensity: 1.35,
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

        // Map local XZ [-2, 2] -> [0, 4] squares
        vec2 p = vDeckLocal.xz;
        vec2 grid = p + 2.0;
        vec2 cellIdx = floor(clamp(grid, 0.0, 3.999));
        vec2 cellUv = fract(grid);

        float parity = mod(cellIdx.x + (3.0 - cellIdx.y) + uParity, 2.0);
        float isLight = 1.0 - parity;

        // Ultra-crisp fwidth()-antialiased recessed 18k gold hairline grid
        vec2 distEdge = min(cellUv, 1.0 - cellUv);
        float minEdge = min(distEdge.x, distEdge.y);
        float aa = max(fwidth(minEdge), 0.005);
        float groove = 1.0 - smoothstep(0.011, 0.011 + aa * 1.4, minEdge);

        // Subtle sapphire-crystal inner edge glint near outer perimeter of the 4x4 glass slab
        float outerDist = max(abs(p.x), abs(p.y));
        float crystalRim = smoothstep(1.88, 1.995, outerDist);

        vec3 calacatta = sampledDiffuseColor.rgb;
        float luma = dot(calacatta, vec3(0.299, 0.587, 0.114));

        // --- CRYSTAL MODE (Towers): Frosted Alabaster Quartz vs Mirror-Smoked Sapphire-Obsidian Glass ---
        vec3 glassLightMid = mix(vec3(0.42, 0.44, 0.46), calacatta * 0.58, 0.46);
        vec3 glassDarkMid  = mix(vec3(0.028, 0.044, 0.062), basaltSample * 0.72 + vec3(0.014, 0.028, 0.042), 0.55);

        vec3 glassLightSun = mix(vec3(0.58, 0.56, 0.52), calacatta * 0.70, 0.52);
        vec3 glassDarkSun  = mix(vec3(0.064, 0.078, 0.094), basaltSample * 0.85, 0.55);

        vec3 colCrystal = mix(
          mix(glassDarkSun, glassDarkMid, uMidnight),
          mix(glassLightSun, glassLightMid, uMidnight),
          isLight
        );
        // Crystal rim highlight makes the floating glass decks sparkle with architectural thickness
        colCrystal += mix(vec3(0.10, 0.12, 0.14), vec3(0.14, 0.22, 0.28), uMidnight) * crystalRim * 0.65;

        float alphaCrystal = mix(
          mix(0.52, 0.56, uMidnight),
          mix(0.34, 0.38, uMidnight),
          isLight
        );
        alphaCrystal = max(alphaCrystal, crystalRim * 0.72);

        // --- GRAND TABLE MODE: Real Honed Calacatta Gold Marble vs Real Nero Marquina Basalt Stone ---
        vec3 marbleLight = calacatta * mix(0.76, 0.74, uMidnight);
        vec3 marbleDark  = mix(basaltSample * 0.68, basaltSample * 0.92, luma * 0.35);
        vec3 colMarble = mix(marbleDark, marbleLight, isLight);

        vec3 tileCol = mix(colCrystal, colMarble, uMarbleMode);
        float alpha = mix(alphaCrystal, 1.0, uMarbleMode);

        // Satin 18k champagne-brass micro-inlay between squares
        vec3 brassLine = mix(vec3(0.58, 0.44, 0.22), vec3(0.76, 0.58, 0.30), uMidnight);
        tileCol = mix(tileCol, brassLine, groove * mix(0.74, 0.90, uMarbleMode));
        alpha = max(alpha, groove * mix(0.92, 1.0, uMarbleMode));

        // Subtle warm golden square highlight on pointer hover
        float isHover = step(length(cellIdx - uHoverCell), 0.25);
        if (isHover > 0.5) {
          float rimGlow = 1.0 - smoothstep(0.02, 0.16, minEdge);
          vec3 hoverTint = mix(vec3(0.86, 0.66, 0.28), vec3(0.98, 0.80, 0.40), uMidnight);
          tileCol = mix(tileCol, hoverTint, 0.20 + rimGlow * 0.42);
          alpha = max(alpha, 0.88);
        }

        // Tactile magnetic brass ripple ring directly beneath a carried piece
        if (uRippleStrength > 0.01) {
          float d = length(p - uRipplePos);
          float ring = exp(-pow((d - 0.34 - sin(uTime * 5.0) * 0.035) * 15.0, 2.0));
          float core = exp(-d * d * 18.0) * 0.32;
          vec3 ripCol = vec3(1.0, 0.82, 0.42);
          tileCol = mix(tileCol, ripCol, clamp((ring * 0.82 + core) * uRippleStrength, 0.0, 0.95));
          alpha = max(alpha, (ring * 0.90 + core * 0.55) * uRippleStrength);
        }

        // Gentle focus dimming on non-participating decks during move inspection
        tileCol *= mix(0.68, 1.0, uHighlight);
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
        // Smoked dark glass is razor-glossy (0.09); etched frosted light quartz is satin (0.30)
        roughnessFactor = mix(mix(0.09, 0.30, lightCell), mix(0.24, 0.18, lightCell), uMarbleMode);
        `,
      );
  };

  mat.customProgramCacheKey = () => 'pbr-atelier-crystal-deck-v4';
  return mat;
}

/**
 * Jewel-Luminous 4D Optical-Fiber Sightline Shader:
 * Crisp NormalBlending core with traveling luminous pulse so 4D trajectories read cleanly
 * in BOTH Geneva Atelier Dark Gallery AND Sunlit Limestone Gallery!
 */
export function createSightlineShaderMaterial(dayHex, nightHex, { opacity = 0.88, speed = 2.2, pulseBoost = 0.72 } = {}) {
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
        vec3 pulseHighlight = mix(vec3(1.0, 0.98, 0.90), baseCol * 1.55, 0.30);
        vec3 col = mix(baseCol, pulseHighlight, wave * uPulseBoost);
        float alpha = uOpacity * (0.68 + 0.32 * endFade) * (0.84 + 0.16 * wave);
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

  // 5 Photorealistic Local Architectural PBR Textures (with instant zero-flash color fallbacks on frame 0)
  const walnutTex = trackTex(loadPbrTexture(loader, walnutUrl, { repeatX: 2, repeatY: 1, anisotropy: maxAniso, fallback: '#4f3523', onReady: onTextureReady }));
  const calacattaTex = trackTex(loadPbrTexture(loader, calacattaUrl, { repeatX: 1, repeatY: 1, anisotropy: maxAniso, fallback: '#efeae0', onReady: onTextureReady }));
  const basaltTileTex = trackTex(loadPbrTexture(loader, basaltUrl, { repeatX: 1, repeatY: 1, anisotropy: maxAniso, fallback: '#22262c', onReady: onTextureReady }));
  const basaltFloorTex = trackTex(loadPbrTexture(loader, basaltUrl, { repeatX: 7, repeatY: 7, anisotropy: maxAniso, fallback: '#1c2128', onReady: onTextureReady }));
  const flutedOakTex = trackTex(loadPbrTexture(loader, flutedOakUrl, { repeatX: 10, repeatY: 1.5, anisotropy: maxAniso, fallback: '#2d231c', onReady: onTextureReady }));
  const travertineFloorTex = trackTex(loadPbrTexture(loader, travertineUrl, { repeatX: 6, repeatY: 6, anisotropy: maxAniso, fallback: '#d4cec2', onReady: onTextureReady }));
  const travertineWallTex = trackTex(loadPbrTexture(loader, travertineUrl, { repeatX: 4, repeatY: 2, anisotropy: maxAniso, fallback: '#d4cec2', onReady: onTextureReady }));

  const walnutBump = trackTex(makeGrainBump(maxAniso, 0.035, 0.32, 73));
  const stoneBump = trackTex(makeGrainBump(maxAniso, 0.07, 0.07, 19));
  const brushedBump = trackTex(makeBrushedMetalBump(maxAniso));
  const hematiteMaps = makeDarkHematiteMaps(maxAniso);
  trackTex(hematiteMaps.albedo);
  trackTex(hematiteMaps.bump);
  const contactShadowTex = trackTex(makeContactShadowTexture());

  // --- Master-Turned Sculptural Chessmen Materials (MeshPhysicalMaterial clearcoat sheen!) ---
  // White Army: Hand-Polished Italian Calacatta Alabaster Marble
  const ivoryBody = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xf4eee2,
    map: calacattaTex,
    bumpMap: stoneBump,
    bumpScale: 0.006,
    roughness: 0.24,
    metalness: 0.03,
    clearcoat: isSoftwareGl ? 0 : 0.42,
    clearcoatRoughness: 0.16,
    envMapIntensity: 0.96,
  }));

  // Black Army: Polished Gunmetal-Hematite Obsidian Stone (gleams like Swiss watchmaking metalwork!)
  const obsidianBody = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: hematiteMaps.albedo,
    bumpMap: hematiteMaps.bump,
    bumpScale: 0.007,
    roughness: 0.18,
    metalness: 0.46,
    clearcoat: isSoftwareGl ? 0 : 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.72,
  }));

  // 18k Satin Champagne Gold (Micro-Bezel Frames, White Piece Collars, Architectural Inlays)
  const brassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xe6c178,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.92,
    roughness: 0.20,
    envMapIntensity: 1.48,
  }));

  // Burnished 18k Warm Gold-Bronze (Black Piece Crowns/Collars/Mane, Cantilever Clamps)
  const darkBrassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xdda956,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.90,
    roughness: 0.22,
    envMapIntensity: 1.52,
  }));

  // Architectural Gunmetal Patinated Bronze (Rear Cantilever Spines & Pedestal Collars)
  const patinatedBronze = trackMat(new THREE.MeshStandardMaterial({
    color: 0x2a2d33,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.84,
    roughness: 0.28,
    envMapIntensity: 1.32,
  }));

  // Optical Sapphire-Crystal Beveled Glass Rim (gives each floating deck real 3D physical thickness!)
  const crystalEdgeMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xd0e2ea,
    roughness: 0.10,
    metalness: 0.12,
    transparent: true,
    opacity: 0.38,
    envMapIntensity: 1.65,
    depthWrite: false,
  }));

  // --- Heirloom Smoked American Walnut & Honed Architectural Basalt Pavilion Materials ---
  const walnut = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xd8c8b8,
    map: walnutTex,
    bumpMap: walnutBump,
    bumpScale: 0.012,
    roughness: 0.36,
    metalness: 0.05,
    clearcoat: isSoftwareGl ? 0 : 0.32,
    clearcoatRoughness: 0.26,
    envMapIntensity: 0.95,
  }));

  // Monolithic Honed Basalt Tower Plinths & Grand Table Recessed Bed
  const plinthStone = trackMat(new THREE.MeshStandardMaterial({
    color: 0x74787e,
    map: basaltTileTex,
    bumpMap: stoneBump,
    bumpScale: 0.012,
    roughness: 0.62,
    metalness: 0.06,
    envMapIntensity: 0.68,
  }));

  // Seamless Dark Honed Pietra Serena Architectural Studio Floor (matte-honed stone, zero harsh glare)
  const galleryFloorMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x5c626a,
    map: basaltFloorTex,
    bumpMap: stoneBump,
    bumpScale: 0.012,
    roughness: 0.78,
    metalness: 0.03,
    envMapIntensity: 0.42,
  }));

  // Sweeping Fluted Smoked-Oak Modernist Gallery Wall Backdrop (BackSide for inward concave normals)
  const galleryWallMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xb8a690,
    map: flutedOakTex,
    bumpMap: walnutBump,
    bumpScale: 0.018,
    roughness: 0.74,
    metalness: 0.04,
    envMapIntensity: 0.52,
    side: THREE.BackSide,
  }));

  // Recessed Saddle-Espresso Suede Valet Basin
  const captureVelvet = trackMat(new THREE.MeshStandardMaterial({
    color: 0x1d1714,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.28,
  }));

  const contactShadowMat = trackMat(new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.74,
  }));

  return {
    maxAniso,
    calacattaTex,
    basaltTileTex,
    walnutTex,
    ivoryBody,
    obsidianBody,
    brassTrim,
    darkBrassTrim,
    patinatedBronze,
    crystalEdgeMat,
    walnut,
    travertinePlinth: plinthStone,
    galleryFloorMat,
    galleryWallMat,
    captureVelvet,
    contactShadowMat,
    setTheme(isMidnight) {
      if (isMidnight) {
        // Geneva Atelier Dark Gallery (Default)
        galleryFloorMat.map = basaltFloorTex;
        galleryFloorMat.color.setHex(0x5c626a);
        galleryFloorMat.roughness = 0.78;
        galleryFloorMat.needsUpdate = true;

        galleryWallMat.map = flutedOakTex;
        galleryWallMat.color.setHex(0xb8a690);
        galleryWallMat.roughness = 0.74;
        galleryWallMat.needsUpdate = true;

        plinthStone.map = basaltTileTex;
        plinthStone.color.setHex(0x74787e);
        plinthStone.needsUpdate = true;

        walnut.color.setHex(0xd8c8b8);
        ivoryBody.color.setHex(0xf4eee2);
        crystalEdgeMat.color.setHex(0xc8e4f0);
        contactShadowMat.opacity = 0.74;
      } else {
        // Sunlit Architectural Limestone Gallery (Clean cool-warm museum daylight, zero muddy beige)
        galleryFloorMat.map = travertineFloorTex;
        galleryFloorMat.color.setHex(0xd8d3c9);
        galleryFloorMat.roughness = 0.80;
        galleryFloorMat.needsUpdate = true;

        galleryWallMat.map = travertineWallTex;
        galleryWallMat.color.setHex(0xd4cfc5);
        galleryWallMat.roughness = 0.86;
        galleryWallMat.needsUpdate = true;

        plinthStone.map = travertineWallTex;
        plinthStone.color.setHex(0xc4beb2);
        plinthStone.needsUpdate = true;

        walnut.color.setHex(0xe5d8c9);
        ivoryBody.color.setHex(0xe8dfd0);
        crystalEdgeMat.color.setHex(0xa8bcc6);
        contactShadowMat.opacity = 0.70;
      }
    },
    dispose() {
      materials.forEach(m => m.dispose());
      textures.forEach(t => t.dispose());
    },
  };
}
