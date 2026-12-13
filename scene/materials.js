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
 * Seamless Photographic Infinity Cyclorama Studio Dome Shader (Zero cheesy wireframe rings!):
 * Renders a museum-grade gradient studio cove with a soft architectural overhead spotlight halo
 * and deep obsidian-indigo periphery that frames the 4D crystal sculpture like a luxury product film.
 */
export function createStudioCycloramaMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uMidnight: { value: 1.0 },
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
      varying vec3 vWorldDir;

      void main() {
        vec3 d = normalize(vWorldDir);
        float y = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);

        // --- Midnight Obsidian Gallery Cyclorama ---
        vec3 nightBottom = vec3(0.032, 0.042, 0.058);
        vec3 nightHorizon = vec3(0.068, 0.090, 0.122);
        vec3 nightZenith = vec3(0.022, 0.030, 0.045);

        // Subtle soft architectural spotlight column directly behind & above the 4D table (-Z)
        float backFocus = smoothstep(-0.25, 0.96, -d.z);
        float archHeight = exp(-pow((d.y - 0.14) * 3.1, 2.0));
        float halo = backFocus * archHeight;

        vec3 nightCol = mix(nightBottom, nightHorizon, smoothstep(0.32, 0.54, y));
        nightCol = mix(nightCol, nightZenith, smoothstep(0.54, 0.88, y));
        nightCol += vec3(0.11, 0.14, 0.19) * halo * 0.85;
        nightCol += vec3(0.14, 0.10, 0.055) * pow(halo, 2.4) * 0.45;

        // --- Sunlit Architectural Limestone Cyclorama ---
        vec3 dayBottom = vec3(0.76, 0.74, 0.70);
        vec3 dayHorizon = vec3(0.89, 0.87, 0.83);
        vec3 dayZenith = vec3(0.82, 0.84, 0.87);
        vec3 dayCol = mix(dayBottom, dayHorizon, smoothstep(0.32, 0.54, y));
        dayCol = mix(dayCol, dayZenith, smoothstep(0.54, 0.88, y));
        dayCol += vec3(0.09, 0.08, 0.06) * halo;

        vec3 col = mix(dayCol, nightCol, uMidnight);
        gl_FragColor = vec4(col, 1.0);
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
 * Museum Edge-Lit Optical Crystal & Dual-Marble Deck Shader:
 * - Towers Mode: Crisp Frosted Pearl-Carrara Quartz vs Deep Mirror-Smoked Obsidian Glass
 *   with a jewel-like luminous optical crystal edge glow & razor-sharp champagne-platinum hairline grid.
 *   Guaranteed uniform, glare-free contrast across ALL four towers W1–W4!
 * - Grand Table Mode: Honed Italian Calacatta Gold Marble vs Deep Nero Marquina Basalt Stone.
 */
export function createPbrDeckMaterial(parityOffset, mats) {
  const uniforms = {
    uParity: { value: parityOffset },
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
    roughness: 0.28,
    metalness: 0.03,
    envMapIntensity: 0.64,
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

        vec2 p = vDeckLocal.xz;
        vec2 grid = p + 2.0;
        vec2 cellIdx = floor(clamp(grid, 0.0, 3.999));
        vec2 cellUv = fract(grid);

        float parity = mod(cellIdx.x + (3.0 - cellIdx.y) + uParity, 2.0);
        float isLight = 1.0 - parity;

        // Precision fwidth()-antialiased recessed champagne-gold micro-grid
        vec2 distEdge = min(cellUv, 1.0 - cellUv);
        float minEdge = min(distEdge.x, distEdge.y);
        float aa = max(fwidth(minEdge), 0.0045);
        float groove = 1.0 - smoothstep(0.010, 0.010 + aa * 1.4, minEdge);

        // Soft bevel sheen inside every square gives real physical tile depth
        float innerBevel = smoothstep(0.012, 0.09, minEdge);

        // Luminous edge-lit optical crystal perimeter refraction
        float outerDist = max(abs(p.x), abs(p.y));
        float crystalRim = smoothstep(1.86, 1.995, outerDist);

        vec3 calacatta = sampledDiffuseColor.rgb;
        float luma = dot(calacatta, vec3(0.299, 0.587, 0.114));

        // --- CRYSTAL MODE (Towers): Frosted Pearl-Carrara Quartz vs Deep Smoked Obsidian Glass ---
        vec3 glassLightMid = mix(vec3(0.58, 0.62, 0.68), calacatta * 0.72 + vec3(0.04, 0.06, 0.09), 0.54) * (0.94 + 0.06 * innerBevel);
        vec3 glassDarkMid  = mix(vec3(0.022, 0.032, 0.048), basaltSample * 0.55 + vec3(0.010, 0.018, 0.032), 0.50);

        vec3 glassLightSun = mix(vec3(0.76, 0.75, 0.72), calacatta * 0.84, 0.56);
        vec3 glassDarkSun  = mix(vec3(0.065, 0.080, 0.102), basaltSample * 0.78, 0.55);

        vec3 colCrystal = mix(
          mix(glassDarkSun, glassDarkMid, uMidnight),
          mix(glassLightSun, glassLightMid, uMidnight),
          isLight
        );
        // Subtle luminous edge-lit sapphire/champagne optical refraction around the crystal slab border
        vec3 rimTint = mix(vec3(0.18, 0.22, 0.26), vec3(0.30, 0.42, 0.52), uMidnight);
        colCrystal += rimTint * crystalRim * 0.72;

        float alphaCrystal = mix(
          mix(0.60, 0.64, uMidnight),
          mix(0.36, 0.38, uMidnight),
          isLight
        );
        alphaCrystal = max(alphaCrystal, crystalRim * 0.86);

        // --- GRAND TABLE MODE: Italian Calacatta Gold Marble vs Deep Nero Marquina Basalt ---
        vec3 marbleLight = calacatta * mix(0.84, 0.82, uMidnight);
        vec3 marbleDark  = mix(basaltSample * 0.62, basaltSample * 0.86, luma * 0.35);
        vec3 colMarble = mix(marbleDark, marbleLight, isLight);

        vec3 tileCol = mix(colCrystal, colMarble, uMarbleMode);
        float alpha = mix(alphaCrystal, 1.0, uMarbleMode);

        // Crisp satin champagne-gold / platinum micro-inlay between squares
        vec3 lineCol = mix(vec3(0.62, 0.50, 0.28), vec3(0.82, 0.68, 0.40), uMidnight);
        tileCol = mix(tileCol, lineCol, groove * mix(0.76, 0.88, uMarbleMode));
        alpha = max(alpha, groove * mix(0.94, 1.0, uMarbleMode));

        // Crisp luminous square reticle highlight on pointer hover
        float isHover = step(length(cellIdx - uHoverCell), 0.25);
        if (isHover > 0.5) {
          float rimGlow = 1.0 - smoothstep(0.02, 0.16, minEdge);
          vec3 hoverTint = mix(vec3(0.90, 0.70, 0.30), vec3(1.0, 0.84, 0.46), uMidnight);
          tileCol = mix(tileCol, hoverTint, 0.22 + rimGlow * 0.48);
          alpha = max(alpha, 0.90);
        }

        // Tactile magnetic golden ripple directly beneath a carried piece
        if (uRippleStrength > 0.01) {
          float d = length(p - uRipplePos);
          float ring = exp(-pow((d - 0.34 - sin(uTime * 5.0) * 0.035) * 15.0, 2.0));
          float core = exp(-d * d * 18.0) * 0.34;
          vec3 ripCol = vec3(1.0, 0.85, 0.48);
          tileCol = mix(tileCol, ripCol, clamp((ring * 0.86 + core) * uRippleStrength, 0.0, 0.96));
          alpha = max(alpha, (ring * 0.92 + core * 0.58) * uRippleStrength);
        }

        // Gentle focus dimming on non-participating decks during move inspection
        tileCol *= mix(0.70, 1.0, uHighlight);
        alpha *= mix(0.76, 1.0, uHighlight);

        diffuseColor.rgb = tileCol;
        diffuseColor.a = clamp(alpha, 0.0, 1.0);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        float pMod = mod(floor(clamp(vDeckLocal.x + 2.0, 0.0, 3.999)) + (3.0 - floor(clamp(vDeckLocal.z + 2.0, 0.0, 3.999))) + uParity, 2.0);
        float lightCell = 1.0 - pMod;
        // Satin-polished dark obsidian glass (0.22) vs frosted pearl quartz (0.38); honed stone in Grand Table mode (0.44 / 0.32) — zero glare washout!
        roughnessFactor = mix(mix(0.22, 0.38, lightCell), mix(0.44, 0.32, lightCell), uMarbleMode);
        `,
      );
  };

  mat.customProgramCacheKey = () => 'pbr-monolith-crystal-deck-v6';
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
    roughness: 0.16,
    metalness: 0.38,
    clearcoat: isSoftwareGl ? 0 : 0.88,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.55,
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

  // Edge-Lit Optical Sapphire-Crystal Slab Rim (real physical glass thickness with subtle luminous rim!)
  const crystalEdgeMat = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xcbe4f4,
    emissive: new THREE.Color(0x3a5a72),
    emissiveIntensity: 0.36,
    roughness: 0.12,
    metalness: 0.08,
    transparent: true,
    opacity: 0.56,
    envMapIntensity: 1.25,
    depthWrite: false,
  }));

  // Soft Warm Architectural Under-Glow Strip (recessed beneath the cantilevered monolith table!)
  const warmGlowStrip = trackMat(new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.25, 0.96, 0.52), // gentle >1.0 HDR value triggers subtle silk bloom on GPU
  }));

  // --- MONOLITHIC NERO MARQUINA OBSIDIAN CONSOLE & HEIRLOOM WALNUT INLAY ---
  const obsidianTable = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0x747c88,
    map: basaltTileTex,
    bumpMap: stoneBump,
    bumpScale: 0.010,
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: isSoftwareGl ? 0 : 0.45,
    clearcoatRoughness: 0.24,
    envMapIntensity: 0.88,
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
    color: 0x525864,
    map: basaltTileTex,
    bumpMap: stoneBump,
    bumpScale: 0.010,
    roughness: 0.54,
    metalness: 0.08,
    envMapIntensity: 0.62,
  }));

  // Seamless Satin-Honed Obsidian Studio Floor (clean dark stone, subtle warm sheen, zero glare blob!)
  const galleryFloorMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0x3c434e,
    map: basaltFloorTex,
    bumpMap: stoneBump,
    bumpScale: 0.010,
    roughness: 0.72,
    metalness: 0.06,
    envMapIntensity: 0.46,
  }));

  // Recessed Micro-Velvet Capture Gallery Basin (ultra-matte obsidian suede, identical left & right)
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
    opacity: 0.76,
  }));

  const studioDomeMat = trackMat(createStudioCycloramaMaterial());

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
    warmGlowStrip,
    obsidianTable,
    walnut,
    travertinePlinth: plinthStone,
    galleryFloorMat,
    studioDomeMat,
    captureVelvet,
    contactShadowMat,
    setTheme(isMidnight) {
      studioDomeMat.uniforms.uMidnight.value = isMidnight ? 1.0 : 0.0;
      if (isMidnight) {
        galleryFloorMat.map = basaltFloorTex;
        galleryFloorMat.color.setHex(0x3c434e);
        galleryFloorMat.roughness = 0.72;
        galleryFloorMat.needsUpdate = true;

        obsidianTable.map = basaltTileTex;
        obsidianTable.color.setHex(0x747c88);
        obsidianTable.needsUpdate = true;

        plinthStone.map = basaltTileTex;
        plinthStone.color.setHex(0x525864);
        plinthStone.needsUpdate = true;

        titaniumFrame.color.setHex(0x303642);
        crystalEdgeMat.color.setHex(0xcbe4f4);
        crystalEdgeMat.emissive.setHex(0x3a5a72);
        crystalEdgeMat.emissiveIntensity = 0.36;
        warmGlowStrip.color.setRGB(1.25, 0.96, 0.52);

        ivoryBody.color.setHex(0xf8f3e9);
        contactShadowMat.opacity = 0.76;
      } else {
        galleryFloorMat.map = travertineFloorTex;
        galleryFloorMat.color.setHex(0xdcd7cd);
        galleryFloorMat.roughness = 0.82;
        galleryFloorMat.needsUpdate = true;

        obsidianTable.map = walnutTex;
        obsidianTable.color.setHex(0xd6c4b0);
        obsidianTable.needsUpdate = true;

        plinthStone.map = travertineWallTex;
        plinthStone.color.setHex(0xc8c2b6);
        plinthStone.needsUpdate = true;

        titaniumFrame.color.setHex(0xb89658);
        crystalEdgeMat.color.setHex(0xb0c8d8);
        crystalEdgeMat.emissive.setHex(0x283640);
        crystalEdgeMat.emissiveIntensity = 0.14;
        warmGlowStrip.color.setRGB(0.88, 0.72, 0.44);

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
