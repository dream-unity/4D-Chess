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
 * Photorealistic Architectural Gallery PMREM Studio Environments:
 * - 'sunlit': Warm daylight architectural atrium with broad north skylight & soft plaster bounce.
 * - 'midnight': Intimate candlelit walnut & travertine evening salon with warm gallery spots.
 * Perfectly balanced left-to-right reflections so W1–W4 read identically with zero specular blowout.
 */
export function createGalleryEnvironments(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  function buildEnv(mode) {
    const envScene = new THREE.Scene();
    const isSunlit = mode === 'sunlit';
    envScene.background = new THREE.Color(isSunlit ? 0xeae4d9 : 0x1a1714);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(48, 24, 16),
      new THREE.MeshBasicMaterial({
        color: isSunlit ? 0xe0d8ca : 0x221d18,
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
      // Broad museum skylight overhead
      addPanel(0xfffdf8, 1.95, 34, 14, [0, 24, 2], [0, 0, 0]);
      // Warm morning sun window on left
      addPanel(0xfff0d8, 2.05, 18, 13, [-24, 13, 12], [0, 2, 0]);
      // Soft cool skylight bounce on right
      addPanel(0xedf3f9, 1.75, 18, 13, [24, 13, 12], [0, 2, 0]);
      // Soft architectural clerestory window behind
      addPanel(0xf5f0e8, 1.65, 34, 8, [0, 17, -24], [0, 2, 0]);
      // Warm limestone floor bounce
      addPanel(0xc4b8a6, 0.85, 44, 44, [0, -14, 0], [0, 0, 0]);
    } else {
      // Warm museum overhead track wash
      addPanel(0xffecd0, 1.85, 32, 6, [0, 24, 1], [0, 0, 0]);
      // Warm amber flank softboxes (symmetric left/right)
      addPanel(0xffe0b2, 1.55, 14, 11, [-24, 13, 14], [0, 2.5, 0]);
      addPanel(0xeae6df, 1.45, 14, 11, [24, 13, 14], [0, 2.5, 0]);
      // Soft neutral rear rim strip to define dark ebony silhouettes cleanly
      addPanel(0xe8e4dc, 1.60, 34, 5, [0, 18, -24], [0, 2, 0]);
      // Warm dark walnut floor bounce
      addPanel(0x28211b, 0.72, 44, 44, [0, -14, 0], [0, 0, 0]);
    }

    const rt = pmrem.fromScene(envScene, 0.036);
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

/**
 * Clean Architectural Daylight Atrium / Warm Evening Salon Sky Dome:
 * Smooth, photorealistic plaster & architectural daylight gradient —
 * ZERO stars, ZERO sparkles, ZERO procedural noise flicker!
 */
export function createStudioCycloramaMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uMidnight: { value: 0.0 },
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

        // Soft warm daylight architectural gallery plaster & sunlit clerestory glow
        vec3 dayFloor = vec3(0.76, 0.72, 0.66);
        vec3 dayHorizon = vec3(0.89, 0.86, 0.80);
        vec3 dayZenith = vec3(0.95, 0.93, 0.89);
        vec3 dayCol = mix(dayFloor, dayHorizon, smoothstep(0.32, 0.54, y));
        dayCol = mix(dayCol, dayZenith, smoothstep(0.54, 0.92, y));
        // Gentle architectural sunlit wash behind the centerpiece
        float sunWash = smoothstep(-0.3, 0.95, -d.z) * exp(-pow((d.y - 0.16) * 2.1, 2.0));
        dayCol += vec3(0.06, 0.05, 0.03) * sunWash;

        // Warm Evening Mahogany & Travertine Study Salon (calm, rich, zero sci-fi neon)
        vec3 nightFloor = vec3(0.075, 0.068, 0.062);
        vec3 nightHorizon = vec3(0.135, 0.120, 0.106);
        vec3 nightZenith = vec3(0.065, 0.060, 0.056);
        vec3 nightCol = mix(nightFloor, nightHorizon, smoothstep(0.30, 0.52, y));
        nightCol = mix(nightCol, nightZenith, smoothstep(0.52, 0.88, y));
        nightCol += vec3(0.055, 0.042, 0.026) * sunWash;

        gl_FragColor = vec4(mix(dayCol, nightCol, uMidnight), 1.0);
      }
    `,
  });
}

function makeEbonyWoodMaps(anisotropy) {
  const size = 256;
  const albedo = makeCanvasTexture(
    size,
    (ctx, s) => {
      const img = ctx.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const grain = fbm(x * 0.032, y * 0.19, 27);
          const streak = Math.sin(x * 0.08 + grain * 4.2) * 0.5 + 0.5;
          const t = Math.max(0, Math.min(1, grain * 0.65 + streak * 0.35));
          const off = (y * s + x) * 4;
          // Rich hand-turned Macassar Ebony / dark espresso charcoal wood with warm mineral sheen
          img.data[off] = Math.round(34 + t * 28);
          img.data[off + 1] = Math.round(30 + t * 24);
          img.data[off + 2] = Math.round(29 + t * 22);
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
          const n = fbm(x * 0.04, y * 0.24, 67);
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
        const rowBias = (hash2D(0, y, 88) - 0.5) * 32;
        for (let x = 0; x < s; x++) {
          const v = Math.max(0, Math.min(255, Math.round(128 + rowBias + (hash2D(x, y, 91) - 0.5) * 14)));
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
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 58);
  grad.addColorStop(0, 'rgba(20, 15, 10, 0.58)');
  grad.addColorStop(0.55, 'rgba(20, 15, 10, 0.22)');
  grad.addColorStop(1, 'rgba(20, 15, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Engraved Satin-Brass & Honed-Stone Architectural Plaque (W1–W4 / Z1–Z4)
 */
export function makeBrassMedallionTexture(text, anisotropy = 4, { compact = false, dark = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 160 : 256;
  canvas.height = compact ? 76 : 88;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  if (dark) {
    bg.addColorStop(0, '#2a241d');
    bg.addColorStop(0.5, '#1e1914');
    bg.addColorStop(1, '#16120e');
  } else {
    bg.addColorStop(0, '#ead8b1');
    bg.addColorStop(0.5, '#dcc38e');
    bg.addColorStop(1, '#c8ab72');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = dark ? 'rgba(218, 184, 118, 0.52)' : 'rgba(54, 40, 22, 0.32)';
  ctx.fillRect(14, 7, w - 28, 1.5);
  ctx.fillRect(14, h - 8.5, w - 28, 1.5);

  ctx.fillStyle = dark ? '#f2ddb0' : '#241c13';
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

export function makeEdgeStripTexture(labels, anisotropy = 4, { dark = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 64);

  ctx.fillStyle = dark ? 'rgba(236, 214, 168, 0.88)' : 'rgba(244, 232, 206, 0.92)';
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
 * Architectural Museum-Glass & Honed-Marble 4x4 Chess Deck Material:
 * - Towers Mode: Single ultra-clean low-iron architectural glass plate with frosted
 *   Calacatta-quartz light tiles, smoked architectural bronze-charcoal dark tiles,
 *   and solid inlaid satin-brass hairline dividers (ZERO double-glass sorting bugs, ZERO neon!).
 * - Grand Table Mode: 100% solid opaque honed Italian Calacatta Gold Marble vs
 *   Nero Marquina Basalt tiles with crisp inlaid brass grout lines.
 */
export function createPbrDeckMaterial(parityOffset, mats, sliceIndex = 0) {
  const uniforms = {
    uParity: { value: parityOffset },
    uSliceNorm: { value: sliceIndex / 3.0 },
    uMarbleMode: { value: 0.0 },
    uMidnight: { value: 0.0 },
    uHighlight: { value: 1.0 },
    uDarkMap: { value: mats.basaltTileTex },
    uHoverCell: { value: new THREE.Vector2(-10, -10) },
    uRipplePos: { value: new THREE.Vector2(-10, -10) },
    uRippleStrength: { value: 0.0 },
  };

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: mats.calacattaTex,
    roughness: 0.34,
    metalness: 0.04,
    envMapIntensity: 0.65,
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

        // Smooth, non-shimmering architectural brass inlay grid lines (wide enough to never alias!)
        vec2 distEdge = min(cellUv, 1.0 - cellUv);
        float minEdge = min(distEdge.x, distEdge.y);
        float aa = max(fwidth(minEdge) * 1.15, 0.008);
        float groove = 1.0 - smoothstep(0.015, 0.015 + aa, minEdge);

        // Soft physical beveled cushion shading across each individual stone/glass tile
        float tileBevel = smoothstep(0.018, 0.14, minEdge);

        // Subtle optical glass perimeter refraction edge where the glass meets the walnut-brass frame
        float outerDist = max(abs(p.x), abs(p.y));
        float frameEdge = smoothstep(1.90, 2.0, outerDist);

        vec3 calacatta = sampledDiffuseColor.rgb;
        float luma = dot(calacatta, vec3(0.299, 0.587, 0.114));

        // --- ARCHITECTURAL MUSEUM-GLASS MODE (Towers): Cool Frosted Quartz vs Rich Smoked Slate-Walnut ---
        // Cool pearl-quartz light squares give warm honey-ivory White pieces sculptural 3D contrast,
        // while smoked architectural slate dark squares give both armies crisp clarity with see-through visibility!
        vec3 glassLightSun = mix(vec3(0.86, 0.86, 0.85), calacatta * 0.90, 0.54) * (0.94 + 0.06 * tileBevel);
        vec3 glassDarkSun  = mix(vec3(0.24, 0.22, 0.20), basaltSample * 0.84 + vec3(0.03, 0.025, 0.02), 0.55) * (0.92 + 0.08 * tileBevel);

        vec3 glassLightMid = mix(vec3(0.60, 0.56, 0.50), calacatta * 0.72, 0.54) * (0.92 + 0.08 * tileBevel);
        vec3 glassDarkMid  = mix(vec3(0.11, 0.10, 0.095), basaltSample * 0.52, 0.52);

        vec3 colCrystal = mix(
          mix(glassDarkSun, glassDarkMid, uMidnight),
          mix(glassLightSun, glassLightMid, uMidnight),
          isLight
        );
        // Subtle green-clear low-iron museum glass edge tint at the outer bezel perimeter
        vec3 glassTint = mix(vec3(0.70, 0.76, 0.73), vec3(0.42, 0.36, 0.26), uMidnight);
        colCrystal = mix(colCrystal, glassTint, frameEdge * 0.34);

        float alphaCrystal = mix(
          mix(0.76, 0.78, uMidnight),
          mix(0.56, 0.60, uMidnight),
          isLight
        );
        alphaCrystal = max(alphaCrystal, frameEdge * 0.88);

        // --- GRAND TABLE MODE: 100% Solid Italian Calacatta Pearl Marble vs Nero Marquina Basalt ---
        vec3 marbleLight = mix(vec3(0.90, 0.90, 0.89), calacatta * mix(0.92, 0.82, uMidnight), 0.68) * (0.95 + 0.05 * tileBevel);
        vec3 marbleDark  = mix(basaltSample * 0.52, basaltSample * 0.76, luma * 0.28) * mix(1.0, 0.84, uMidnight);
        vec3 colMarble = mix(marbleDark, marbleLight, isLight);

        vec3 tileCol = mix(colCrystal, colMarble, uMarbleMode);
        float alpha = mix(alphaCrystal, 1.0, uMarbleMode);

        // Authentic brushed satin-brass tile divider lines (warm physical brass, never HDR neon)
        vec3 brassLine = mix(vec3(0.68, 0.55, 0.32), vec3(0.76, 0.62, 0.36), uMidnight);
        tileCol = mix(tileCol, brassLine, groove * mix(0.78, 0.85, uMarbleMode));
        alpha = max(alpha, groove * mix(0.92, 1.0, uMarbleMode));

        // Clean warm champagne-gold highlight on hovered square
        float isHover = step(length(cellIdx - uHoverCell), 0.25);
        if (isHover > 0.5) {
          float rim = 1.0 - smoothstep(0.02, 0.14, minEdge);
          vec3 hoverTint = mix(vec3(0.84, 0.64, 0.26), vec3(0.92, 0.76, 0.38), uMidnight);
          tileCol = mix(tileCol, hoverTint, 0.20 + rim * 0.48);
          alpha = max(alpha, 0.90);
        }

        // Subtle calm tactile target ring beneath a physically carried piece
        if (uRippleStrength > 0.01) {
          float d = length(p - uRipplePos);
          float ring = exp(-pow((d - 0.33) * 14.0, 2.0));
          vec3 ripCol = vec3(0.88, 0.68, 0.30);
          tileCol = mix(tileCol, ripCol, clamp(ring * 0.78 * uRippleStrength, 0.0, 0.90));
          alpha = max(alpha, ring * 0.88 * uRippleStrength);
        }

        // Calm focus dimming on non-participating decks when inspecting a selected piece's 4D paths
        tileCol *= mix(0.74, 1.0, uHighlight);
        alpha *= mix(0.80, 1.0, uHighlight);

        diffuseColor.rgb = tileCol;
        diffuseColor.a = clamp(alpha, 0.0, 1.0);
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        float pMod = mod(floor(clamp(vDeckLocal.x + 2.0, 0.0, 3.999)) + (3.0 - floor(clamp(vDeckLocal.z + 2.0, 0.0, 3.999))) + uParity, 2.0);
        float lightCell = 1.0 - pMod;
        roughnessFactor = mix(mix(0.26, 0.40, lightCell), mix(0.46, 0.34, lightCell), uMarbleMode);
        `,
      );
  };

  mat.customProgramCacheKey = () => 'pbr-architectural-deck-v9';
  return mat;
}

/**
 * Calm Architectural Translucent Filament Sightline Material:
 * Steady, jewel-clear, zero strobing sparkles, zero bloom noise.
 */
export function createSightlineShaderMaterial(dayHex, nightHex, { opacity = 0.84 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uDayColor: { value: new THREE.Color(dayHex) },
      uNightColor: { value: new THREE.Color(nightHex) },
      uMidnight: { value: 0.0 },
      uOpacity: { value: opacity },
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
      varying vec2 vUv;

      void main() {
        vec3 baseCol = mix(uDayColor, uNightColor, uMidnight);
        float endFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
        float core = 0.88 + 0.12 * sin(vUv.y * 3.14159);
        gl_FragColor = vec4(baseCol * core, clamp(uOpacity * (0.72 + 0.28 * endFade), 0.0, 1.0));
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

  // 5 Genuine High-Resolution Architectural PBR Textures
  const walnutTex = trackTex(loadPbrTexture(loader, walnutUrl, { repeatX: 2, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const walnutFrameTex = trackTex(loadPbrTexture(loader, walnutUrl, { repeatX: 1, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const calacattaTex = trackTex(loadPbrTexture(loader, calacattaUrl, { repeatX: 1, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const basaltTileTex = trackTex(loadPbrTexture(loader, basaltUrl, { repeatX: 1, repeatY: 1, anisotropy: maxAniso, onReady: onTextureReady }));
  const flutedOakTex = trackTex(loadPbrTexture(loader, flutedOakUrl, { repeatX: 14, repeatY: 1.5, anisotropy: maxAniso, onReady: onTextureReady }));
  const travertineFloorTex = trackTex(loadPbrTexture(loader, travertineUrl, { repeatX: 10, repeatY: 10, anisotropy: maxAniso, onReady: onTextureReady }));
  const travertinePlinthTex = trackTex(loadPbrTexture(loader, travertineUrl, { repeatX: 2, repeatY: 2, anisotropy: maxAniso, onReady: onTextureReady }));

  const walnutBump = trackTex(makeGrainBump(maxAniso, 0.035, 0.32, 73));
  const stoneBump = trackTex(makeGrainBump(maxAniso, 0.07, 0.07, 19));
  const brushedBump = trackTex(makeBrushedMetalBump(maxAniso));
  const ebonyMaps = makeEbonyWoodMaps(maxAniso);
  trackTex(ebonyMaps.albedo);
  trackTex(ebonyMaps.bump);
  const contactShadowTex = trackTex(makeContactShadowTexture());

  // --- MUSEUM-GRADE HAND-TURNED STAUNTON CHESSMEN ---
  // White Army: Warm Hand-Turned Honey Boxwood / Antique Cream Ivory + Satin 18k Brushed Brass
  const ivoryBody = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xe8d6b8,
    map: calacattaTex,
    bumpMap: stoneBump,
    bumpScale: 0.006,
    roughness: 0.28,
    metalness: 0.0,
    clearcoat: isSoftwareGl ? 0 : 0.42,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.78,
  }));

  // Black Army: Hand-Turned Satin-Polished Macassar Ebony / Smoked Obsidian + Warm Champagne Brass
  const obsidianBody = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xeae6e2,
    map: ebonyMaps.albedo,
    bumpMap: ebonyMaps.bump,
    bumpScale: 0.008,
    roughness: 0.22,
    metalness: 0.16,
    clearcoat: isSoftwareGl ? 0 : 0.80,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.32,
  }));

  // Warm Satin 18k Brushed Brass (White piece trim, deck inner lip, architectural columns & hardware)
  const brassTrim = trackMat(new THREE.MeshStandardMaterial({
    color: 0xc99c4e,
    bumpMap: brushedBump,
    bumpScale: 0.003,
    metalness: 0.88,
    roughness: 0.27,
    envMapIntensity: 1.12,
  }));

  // Warm Brushed Champagne-Gold / Antique Bronze (Black piece crowns, mane, collar & battlements)
  const bronzeAccent = trackMat(new THREE.MeshStandardMaterial({
    color: 0xd8b472,
    bumpMap: brushedBump,
    bumpScale: 0.003,
    metalness: 0.86,
    roughness: 0.24,
    envMapIntensity: 1.18,
  }));

  // Hand-Rubbed American Walnut (Deck frames, Heirloom Crescent Table, Grand Tabletop & Risers)
  const walnut = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0xc0a489,
    map: walnutTex,
    bumpMap: walnutBump,
    bumpScale: 0.012,
    roughness: 0.36,
    metalness: 0.02,
    clearcoat: isSoftwareGl ? 0 : 0.30,
    clearcoatRoughness: 0.26,
    envMapIntensity: 0.76,
  }));

  // Slightly deeper oiled walnut for deck perimeter bezels (crisp framing contrast around glass/marble)
  const deckWalnutFrame = trackMat(new THREE.MeshPhysicalMaterial({
    color: 0x8c7058,
    map: walnutFrameTex,
    bumpMap: walnutBump,
    bumpScale: 0.010,
    roughness: 0.34,
    metalness: 0.03,
    clearcoat: isSoftwareGl ? 0 : 0.32,
    clearcoatRoughness: 0.24,
    envMapIntensity: 0.80,
  }));

  // Patinated Architectural Espresso Bronze (Table leg bases, rear column footings & dark joinery)
  const patinatedBronze = trackMat(new THREE.MeshStandardMaterial({
    color: 0x3a3027,
    bumpMap: brushedBump,
    bumpScale: 0.004,
    metalness: 0.76,
    roughness: 0.34,
    envMapIntensity: 0.92,
  }));

  // Honed Roman Travertine Stone (Tower octagonal plinths & Grand Tabletop bed)
  const travertinePlinth = trackMat(new THREE.MeshStandardMaterial({
    color: 0xd4c8b6,
    map: travertinePlinthTex,
    bumpMap: stoneBump,
    bumpScale: 0.010,
    roughness: 0.58,
    metalness: 0.02,
    envMapIntensity: 0.56,
  }));

  // Sunlit Honed Limestone Architectural Gallery Floor (100% opaque, receives genuine soft shadows!)
  const galleryFloorMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xd9d1c4,
    map: travertineFloorTex,
    bumpMap: stoneBump,
    bumpScale: 0.008,
    roughness: 0.76,
    metalness: 0.02,
    envMapIntensity: 0.38,
  }));

  // Curved Architectural Pale Sandstone / Travertine Gallery Wainscot Wall (keeps Black & White pieces razor-clear!)
  const galleryWoodWallMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xdcd4c6,
    map: travertineFloorTex,
    bumpMap: stoneBump,
    bumpScale: 0.008,
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0.32,
  }));

  // Warm Limewash Architectural Gallery Upper Plaster Wall
  const galleryPlasterMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xebe5da,
    bumpMap: stoneBump,
    bumpScale: 0.004,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.22,
  }));

  // Authentic Billiard-Green & Deep Burgundy Baize Felt (Weighted Staunton piece foot pads & capture wells!)
  const feltGreen = trackMat(new THREE.MeshStandardMaterial({
    color: 0x1e4031,
    roughness: 0.98,
    metalness: 0.0,
    envMapIntensity: 0.08,
  }));

  const feltBurgundy = trackMat(new THREE.MeshStandardMaterial({
    color: 0x4e1e22,
    roughness: 0.98,
    metalness: 0.0,
    envMapIntensity: 0.08,
  }));

  const captureVelvet = trackMat(new THREE.MeshStandardMaterial({
    color: 0x1c3429,
    roughness: 0.98,
    metalness: 0.0,
    envMapIntensity: 0.08,
  }));

  const contactShadowMat = trackMat(new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.66,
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
    bronzeAccent,
    walnut,
    deckWalnutFrame,
    patinatedBronze,
    travertinePlinth,
    galleryFloorMat,
    galleryWoodWallMat,
    galleryPlasterMat,
    feltGreen,
    feltBurgundy,
    captureVelvet,
    contactShadowMat,
    studioDomeMat,
    setTheme(isMidnight) {
      studioDomeMat.uniforms.uMidnight.value = isMidnight ? 1.0 : 0.0;
      if (isMidnight) {
        // Evening Mahogany & Basalt Study Salon
        galleryFloorMat.color.setHex(0x3a342e);
        galleryWoodWallMat.color.setHex(0x342c25);
        galleryPlasterMat.color.setHex(0x241e19);
        travertinePlinth.color.setHex(0x5a5146);
        walnut.color.setHex(0x9a8068);
        deckWalnutFrame.color.setHex(0x705844);
        ivoryBody.color.setHex(0xebd9bc);
        captureVelvet.color.setHex(0x16241d);
        contactShadowMat.opacity = 0.76;
      } else {
        // Sunlit Architectural Limestone & Walnut Gallery
        galleryFloorMat.color.setHex(0xd9d1c4);
        galleryWoodWallMat.color.setHex(0xdcd4c6);
        galleryPlasterMat.color.setHex(0xebe5da);
        travertinePlinth.color.setHex(0xd4c8b6);
        walnut.color.setHex(0xc0a489);
        deckWalnutFrame.color.setHex(0x8c7058);
        ivoryBody.color.setHex(0xe8d6b8);
        captureVelvet.color.setHex(0x1c3429);
        contactShadowMat.opacity = 0.72;
      }
    },
    dispose() {
      materials.forEach(m => m.dispose());
      textures.forEach(t => t.dispose());
    },
  };
}
