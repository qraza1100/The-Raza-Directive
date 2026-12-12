import * as THREE from "three";
import { SimplexNoise } from "three/addons/math/SimplexNoise.js";

/* Procedural PBR surface textures (albedo + roughness + normal) generated at
   runtime via canvas + simplex noise. No texture image assets ship with this
   project, so every procedural surface (floor, runway, walls, crates) used
   flat single-color materials — this gives them real shading detail (grain,
   seams, stains, rivets, brushed streaks) with zero network cost. All maps
   use MirroredRepeatWrapping so any repeat count tiles seamlessly regardless
   of the underlying noise not being periodic. */

const NOISE_SIZE = 256;  // height-field resolution (perf budget for startup)
const CANVAS_SIZE = 512; // albedo/roughness canvas resolution

function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fbm(n, x, y, octaves, lac, gain) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += n.noise(x * freq, y * freq) * amp;
    norm += amp;
    amp *= gain; freq *= lac;
  }
  return sum / norm; // -1..1
}

/** Grayscale fbm height field, values 0..1, sampled on a torus-agnostic grid
    (seams are hidden later via mirrored tiling, not periodic noise). */
function heightField(seed, { octaves = 4, lac = 2.1, gain = 0.5, scale = 5, stretch = 1 } = {}) {
  const n = new SimplexNoise({ random: mulberry32(seed) });
  const size = NOISE_SIZE;
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * scale, v = (y / size) * scale * stretch;
      h[y * size + x] = fbm(n, u, v, octaves, lac, gain) * 0.5 + 0.5;
    }
  }
  return h;
}

function sampleH(h, size, u, v) {
  const x = Math.min(size - 1, Math.max(0, (u * size) | 0));
  const y = Math.min(size - 1, Math.max(0, (v * size) | 0));
  return h[y * size + x];
}

function canvasFromField(fillFn, size = CANVAS_SIZE) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.round(THREE.MathUtils.clamp(fillFn(x / size, y / size), 0, 1) * 255);
      const i = (y * size + x) * 4;
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Derive a tangent-space normal map from a height field (wrapped sampling,
    so it stays consistent with MirroredRepeatWrapping at the edges). */
function normalMapFromHeight(h, size, strength = 1.3) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(size, size);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

function toTexture(canvas, { srgb = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Clone a {map,roughnessMap,normalMap} set and set its real-world tiling
    density (unitsX/unitsY = surface size, tileSize = world units per tile
    repeat). Cloning keeps the source canvases shared while letting every
    surface have its own correctly-scaled repeat. */
export function tileSet(set, unitsX, unitsY, tileSize = 4, anisotropy = 4) {
  const out = {};
  for (const k of Object.keys(set)) {
    const t = set[k].clone();
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
    t.repeat.set(Math.max(unitsX / tileSize, 0.25), Math.max(unitsY / tileSize, 0.25));
    t.anisotropy = anisotropy;
    t.colorSpace = set[k].colorSpace;
    t.needsUpdate = true;
    out[k] = t;
  }
  return out;
}

// ---- Concrete (hangar floor, apron) ----------------------------------------
export function concreteTextures(seed = 1) {
  const h = heightField(seed, { octaves: 4, lac: 2.1, gain: 0.5, scale: 5 });
  const size = NOISE_SIZE;
  const grid = 6; // expansion-joint panel count per tile

  const albedoCanvas = canvasFromField((u, v) => {
    let g = 0.6 + (sampleH(h, size, u, v) - 0.5) * 0.16;
    const gx = Math.abs(((u * grid) % 1) - 0.5), gy = Math.abs(((v * grid) % 1) - 0.5);
    if (gx < 0.008 || gy < 0.008) g -= 0.22;
    return g;
  });
  const actx = albedoCanvas.getContext("2d");
  const rnd = mulberry32(seed + 7);
  actx.globalCompositeOperation = "multiply";
  for (let i = 0; i < 9; i++) {
    const x = rnd() * CANVAS_SIZE, y = rnd() * CANVAS_SIZE, r = 28 + rnd() * 90;
    const grad = actx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(18,20,18,${0.10 + rnd() * 0.14})`);
    grad.addColorStop(1, "rgba(18,20,18,0)");
    actx.fillStyle = grad;
    actx.beginPath(); actx.arc(x, y, r, 0, Math.PI * 2); actx.fill();
  }
  actx.globalCompositeOperation = "source-over";

  const roughCanvas = canvasFromField((u, v) => {
    let g = 0.82 + (sampleH(h, size, u, v) - 0.5) * 0.18;
    const gx = Math.abs(((u * grid) % 1) - 0.5), gy = Math.abs(((v * grid) % 1) - 0.5);
    if (gx < 0.008 || gy < 0.008) g = 0.5;
    return g;
  });

  const hGrid = new Float32Array(h);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const gx = Math.abs(((u * grid) % 1) - 0.5), gy = Math.abs(((v * grid) % 1) - 0.5);
      if (gx < 0.01 || gy < 0.01) hGrid[y * size + x] -= 0.35;
    }
  }

  return {
    map: toTexture(albedoCanvas, { srgb: true }),
    roughnessMap: toTexture(roughCanvas),
    normalMap: normalMapFromHeight(hGrid, size, 1.5),
  };
}

// ---- Asphalt (runway strip) -------------------------------------------------
export function asphaltTextures(seed = 5) {
  const h = heightField(seed, { octaves: 5, lac: 2.4, gain: 0.55, scale: 10 });
  const size = NOISE_SIZE;

  const albedoCanvas = canvasFromField((u, v) => 0.13 + (sampleH(h, size, u, v) - 0.5) * 0.10);
  const actx = albedoCanvas.getContext("2d");
  const rnd = mulberry32(seed + 11);
  actx.globalCompositeOperation = "overlay";
  for (let i = 0; i < 6; i++) {
    const x = rnd() * CANVAS_SIZE, y = rnd() * CANVAS_SIZE, w = 60 + rnd() * 160, hh = 40 + rnd() * 100;
    actx.fillStyle = `rgba(95,95,95,${0.04 + rnd() * 0.05})`;
    actx.beginPath(); actx.ellipse(x, y, w, hh, rnd() * Math.PI, 0, Math.PI * 2); actx.fill();
  }
  actx.globalCompositeOperation = "source-over";

  const roughCanvas = canvasFromField((u, v) => 0.86 + (sampleH(h, size, u, v) - 0.5) * 0.12);
  return {
    map: toTexture(albedoCanvas, { srgb: true }),
    roughnessMap: toTexture(roughCanvas),
    normalMap: normalMapFromHeight(h, size, 0.7),
  };
}

// ---- Brushed/riveted metal panel (walls, roof, doors, jet skin) -----------
export function metalPanelTextures(seed = 2) {
  const h = heightField(seed, { octaves: 3, lac: 2.3, gain: 0.5, scale: 8 });
  const size = NOISE_SIZE;
  const panelsX = 4, panelsY = 3;

  const albedoCanvas = canvasFromField((u, v) => {
    let g = 0.5 + (sampleH(h, size, u, v) - 0.5) * 0.10;
    g += Math.sin(u * 900 + Math.sin(v * 37) * 3) * 0.012; // brushed streaks
    const px = (u * panelsX) % 1, py = (v * panelsY) % 1;
    if (px < 0.01 || py < 0.01) g -= 0.26; // panel seam
    return g;
  });
  const actx = albedoCanvas.getContext("2d");
  actx.fillStyle = "rgba(12,12,12,0.5)";
  for (let py = 0; py < panelsY; py++) {
    for (let px = 0; px < panelsX; px++) {
      const cx = (px / panelsX) * CANVAS_SIZE, cy = (py / panelsY) * CANVAS_SIZE;
      const pw = CANVAS_SIZE / panelsX, ph = CANVAS_SIZE / panelsY;
      [[8, 8], [pw - 8, 8], [8, ph - 8], [pw - 8, ph - 8]].forEach(([dx, dy]) => {
        actx.beginPath(); actx.arc(cx + dx, cy + dy, 2.6, 0, Math.PI * 2); actx.fill();
      });
    }
  }
  const rnd = mulberry32(seed + 3);
  actx.strokeStyle = "rgba(225,225,225,0.05)";
  for (let i = 0; i < 14; i++) {
    actx.lineWidth = 1 + rnd() * 1.5;
    const x0 = rnd() * CANVAS_SIZE, y0 = rnd() * CANVAS_SIZE, ang = rnd() * Math.PI, len = 40 + rnd() * 120;
    actx.beginPath(); actx.moveTo(x0, y0); actx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len); actx.stroke();
  }

  const roughCanvas = canvasFromField((u, v) => {
    let g = 0.4 + (sampleH(h, size, u, v) - 0.5) * 0.22;
    const px = (u * panelsX) % 1, py = (v * panelsY) % 1;
    if (px < 0.012 || py < 0.012) g = 0.7;
    return g;
  });

  const hGrid = new Float32Array(h);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const px = (u * panelsX) % 1, py = (v * panelsY) % 1;
      if (px < 0.014 || py < 0.014) hGrid[y * size + x] -= 0.4;
    }
  }

  return {
    map: toTexture(albedoCanvas, { srgb: true }),
    roughnessMap: toTexture(roughCanvas),
    normalMap: normalMapFromHeight(hGrid, size, 1.3),
  };
}

// ---- Wood plank (crates) ----------------------------------------------------
export function woodTextures(seed = 9) {
  const h = heightField(seed, { octaves: 4, lac: 2.0, gain: 0.5, scale: 2, stretch: 11 });
  const size = NOISE_SIZE;

  const albedoCanvas = canvasFromField((u, v) => {
    let g = 0.4 + (sampleH(h, size, u, v) - 0.5) * 0.3;
    const plank = Math.abs(((u * 3) % 1) - 0.5);
    if (plank < 0.012) g -= 0.2;
    return g;
  });
  const roughCanvas = canvasFromField((u, v) => 0.72 + (sampleH(h, size, u, v) - 0.5) * 0.2);

  return {
    map: toTexture(albedoCanvas, { srgb: true }),
    roughnessMap: toTexture(roughCanvas),
    normalMap: normalMapFromHeight(h, size, 1.1),
  };
}
