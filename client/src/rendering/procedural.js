import * as THREE from 'three';
import { math } from '@nitro/shared';
import { cached } from './textures.js';

// Building blocks for procedural textures: periodic noise (so textures tile without a
// seam), cell noise, wrapped strokes, and detail maps (normal, roughness, occlusion)
// derived from a finished colour map.

export const smooth = (t) => t * t * (3 - 2 * t);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Periodic value noise summed over octaves; returns a size*size field in [0, 1]. */
export function noiseField(size, seed, cellsList = [4, 8, 16, 32], stretch = [1, 1]) {
  const rand = math.seededRandom(seed);
  const out = new Float32Array(size * size);
  let total = 0;
  cellsList.forEach((cells, k) => {
    const cx = Math.max(1, Math.round(cells * stretch[0]));
    const cy = Math.max(1, Math.round(cells * stretch[1]));
    const grid = Float32Array.from({ length: cx * cy }, () => rand());
    const amp = 0.5 ** k;
    total += amp;
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cy;
      const y0 = Math.floor(fy);
      const ty = smooth(fy - y0);
      const r0 = (y0 % cy) * cx;
      const r1 = ((y0 + 1) % cy) * cx;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cx;
        const x0 = Math.floor(fx);
        const tx = smooth(fx - x0);
        const c0 = x0 % cx;
        const c1 = (x0 + 1) % cx;
        const a = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * tx;
        const b = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * tx;
        out[y * size + x] += (a + (b - a) * ty) * amp;
      }
    }
  });
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/**
 * Periodic Worley (cell) noise: for each pixel the distances to the nearest two
 * feature points (in pixels) and the ids of their cells.
 */
export function worleyField(size, cells, seed) {
  const rand = math.seededRandom(seed);
  const step = size / cells;
  const pts = Array.from({ length: cells * cells }, () => [rand() * step, rand() * step]);
  const f1 = new Float32Array(size * size);
  const f2 = new Float32Array(size * size);
  const id1 = new Uint16Array(size * size);
  const id2 = new Uint16Array(size * size);
  for (let y = 0; y < size; y++) {
    const gy = Math.floor(y / step);
    for (let x = 0; x < size; x++) {
      const gx = Math.floor(x / step);
      let d1 = Infinity;
      let d2 = Infinity;
      let i1 = 0;
      let i2 = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cx = gx + ox;
          const cy = gy + oy;
          const id = ((cy + cells) % cells) * cells + ((cx + cells) % cells);
          const [px, py] = pts[id];
          const dx = cx * step + px - x;
          const dy = cy * step + py - y;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < d1) {
            d2 = d1; i2 = i1; d1 = d; i1 = id;
          } else if (d < d2) {
            d2 = d; i2 = id;
          }
        }
      }
      const i = y * size + x;
      f1[i] = d1; f2[i] = d2; id1[i] = i1; id2[i] = i2;
    }
  }
  return { f1, f2, id1, id2, step };
}

export const hash2 = (a, b) => {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const s = Math.sin(lo * 127.1 + hi * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Calls draw(dx, dy) at the nine wrapped offsets, so strokes near an edge tile. */
export function wrapped(size, draw) {
  for (const dy of [-size, 0, size]) for (const dx of [-size, 0, size]) draw(dx, dy);
}

/** Random branching crack polylines inside a size*size tile. */
export function crackPaths(size, rand, count, { steps = [10, 22], stride = [5, 11], branch = 0.12 } = {}) {
  const paths = [];
  const grow = (x, y, a, n, depth) => {
    const pts = [[x, y]];
    for (let i = 0; i < n; i++) {
      a += (rand() - 0.5) * 1.1;
      const s = stride[0] + rand() * (stride[1] - stride[0]);
      x += Math.cos(a) * s;
      y += Math.sin(a) * s;
      pts.push([x, y]);
      if (depth < 2 && rand() < branch) grow(x, y, a + (rand() < 0.5 ? 1 : -1) * (0.6 + rand() * 0.7), Math.floor(n * 0.5), depth + 1);
    }
    paths.push({ pts, width: depth === 0 ? 1 : 0.6 });
  };
  for (let i = 0; i < count; i++) {
    grow(rand() * size, rand() * size, rand() * Math.PI * 2, Math.floor(steps[0] + rand() * (steps[1] - steps[0])), 0);
  }
  return paths;
}

export function strokePaths(ctx, size, paths, style, width) {
  ctx.strokeStyle = style;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of paths) {
    ctx.lineWidth = width * p.width;
    wrapped(size, (dx, dy) => {
      ctx.beginPath();
      p.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)));
      ctx.stroke();
    });
  }
}

export function putField(ctx, size, color) {
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const [r, g, b] = color(i);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}


/** Luminance of a canvas as a size*size field in [0, 1]. */
function luminanceField(canvas) {
  const { width: w, height: h } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    out[i] = (data[i * 4] * 0.2126 + data[i * 4 + 1] * 0.7152 + data[i * 4 + 2] * 0.0722) / 255;
  }
  return out;
}

/** Wrapped box blur of a w*h field, `radius` pixels, one horizontal and one vertical pass. */
function boxBlur(field, w, h, radius) {
  if (radius < 1) return field;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const n = radius * 2 + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += field[y * w + ((k + w) % w)];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / n;
      sum += field[y * w + ((x + radius + 1) % w)] - field[y * w + ((x - radius + w) % w)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += tmp[((k + h) % h) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / n;
      sum += tmp[((y + radius + 1) % h) * w + x] - tmp[((y - radius + h) % h) * w + x];
    }
  }
  return out;
}

/**
 * Detail maps for a finished colour map (a canvas texture), cached by `key`:
 *  - normal: from the map's brightness read as height (dark seams sink, bright bolts
 *    stand out), plus optional extra `bumps` (a field in [0, 1] of the same size);
 *  - orm: R ambient occlusion (recesses), G roughness, B unused.
 * Roughness is `roughness[0]` on smooth areas, rising towards `roughness[1]` in recesses
 * and varying with a large, soft noise (smudges, wear) by `variation`.
 */
export function detailMaps(key, mapTexture, {
  strength = 2, blur = null, roughness = [0.5, 0.8], variation = 0.15, occlusion = 0.6, bumps = null, bumpStrength = 0, seed = 1,
} = {}) {
  return cached(`detail-${key}`, () => {
    const canvas = mapTexture.image;
    const w = canvas.width;
    const h = canvas.height;
    // Soften the height first: single bright flecks would otherwise turn into needles in
    // the normal map and sparkle in reflections.
    const radius = blur ?? Math.max(1, Math.round(w / 256));
    let height = boxBlur(boxBlur(luminanceField(canvas), w, h, radius), w, h, radius);
    // Normalise so dark and light textures get the same relief.
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of height) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const range = Math.max(1e-3, hi - lo);
    height = height.map((v) => (v - lo) / range);
    if (bumps) for (let i = 0; i < height.length; i++) height[i] += bumps[i] * bumpStrength;
    const wide = boxBlur(height, w, h, Math.max(2, Math.round(w / 96)));
    const smudge = noiseField(w, seed * 7 + 5, [2, 4, 8]);
    const nrm = new Uint8ClampedArray(w * h * 4);
    const orm = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const up = ((y - 1 + h) % h) * w;
      const down = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const left = height[y * w + ((x - 1 + w) % w)];
        const right = height[y * w + ((x + 1) % w)];
        // Canvas rows run down while v runs up (textures are flipped on upload). Slopes are
        // limited, so no texel tilts far enough to reflect the horizon.
        let nx = Math.max(-0.5, Math.min(0.5, -(right - left) * strength * radius));
        let ny = Math.max(-0.5, Math.min(0.5, (height[down + x] - height[up + x]) * strength * radius));
        const len = Math.hypot(nx, ny, 1);
        nx /= len;
        ny /= len;
        nrm[i * 4] = (nx * 0.5 + 0.5) * 255;
        nrm[i * 4 + 1] = (ny * 0.5 + 0.5) * 255;
        nrm[i * 4 + 2] = ((1 / len) * 0.5 + 0.5) * 255;
        nrm[i * 4 + 3] = 255;
        const cavity = clamp01((wide[i] - height[i]) * 3);
        const s = smudge[(y % w) * w + x];
        orm[i * 4] = (1 - cavity * occlusion) * 255;
        orm[i * 4 + 1] = clamp01(roughness[0] + (roughness[1] - roughness[0]) * cavity + (s - 0.5) * 2 * variation) * 255;
        orm[i * 4 + 2] = 0;
        orm[i * 4 + 3] = 255;
      }
    }
    const toData = (data) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = mapTexture.wrapS;
      t.wrapT = mapTexture.wrapT;
      t.colorSpace = THREE.NoColorSpace;
      t.anisotropy = mapTexture.anisotropy;
      return t;
    };
    return { normal: toData(nrm), orm: toData(orm) };
  });
}
