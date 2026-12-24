import * as THREE from 'three';
import { math } from '@nitro/shared';
import { cached, makeCanvas, speckle, toTexture } from './textures.js';

// Procedural textures for Volcano Core: basalt, steel, lava noise, crumbling tiles.
// Everything tiles seamlessly: noise is periodic and strokes are drawn wrapped.

const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Periodic value noise summed over octaves; returns a size*size field in [0, 1]. */
function noiseField(size, seed, cellsList = [4, 8, 16, 32], stretch = [1, 1]) {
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
function worleyField(size, cells, seed) {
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

const hash2 = (a, b) => {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const s = Math.sin(lo * 127.1 + hi * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Calls draw(dx, dy) at the nine wrapped offsets, so strokes near an edge tile. */
function wrapped(size, draw) {
  for (const dy of [-size, 0, size]) for (const dx of [-size, 0, size]) draw(dx, dy);
}

/** Random branching crack polylines inside a size*size tile. */
function crackPaths(size, rand, count, { steps = [10, 22], stride = [5, 11], branch = 0.12 } = {}) {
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

function strokePaths(ctx, size, paths, style, width) {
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

function putField(ctx, size, color) {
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

/** Basalt flagstones for the outer floor (8 m tile): dark plates, some seams and cracks glow. */
export function basaltTextures() {
  return cached('volcano-basalt', () => {
    const size = 512;
    const rand = math.seededRandom(301);
    const n = noiseField(size, 302, [4, 8, 16, 64]);
    const w = worleyField(size, 6, 303);
    const [c, ctx] = makeCanvas(size, size);
    const [e, ectx] = makeCanvas(size, size);
    const cellTone = Float32Array.from({ length: 36 }, () => 0.82 + rand() * 0.3);
    putField(ctx, size, (i) => {
      const edge = clamp01((w.f2[i] - w.f1[i]) / 7);
      const k = (0.62 + n[i] * 0.62) * cellTone[w.id1[i]] * (0.45 + 0.55 * smooth(edge));
      return [52 * k, 36 * k, 30 * k];
    });
    putField(ectx, size, (i) => {
      const gap = w.f2[i] - w.f1[i];
      if (gap > 4.5 || hash2(w.id1[i], w.id2[i]) > 0.3) return [0, 0, 0];
      const g = (1 - gap / 4.5) ** 1.6 * (0.55 + 0.45 * n[i]);
      return [255 * g, 92 * g, 18 * g];
    });
    speckle(ctx, size, size, 2400, rand, ['#3d2c25', '#140d0b', '#4a362c', '#0e0908']);
    const cracks = crackPaths(size, rand, 7);
    strokePaths(ctx, size, cracks, '#070403', 3);
    const glowing = cracks.filter(() => rand() < 0.6);
    ectx.globalCompositeOperation = 'lighter';
    strokePaths(ectx, size, glowing, 'rgba(255, 70, 10, 0.35)', 7);
    strokePaths(ectx, size, glowing, 'rgba(255, 170, 60, 0.95)', 1.6);
    return { map: toTexture(c, { anisotropy: 8 }), emissive: toTexture(e, { anisotropy: 8 }) };
  });
}

/** Columnar basalt for rock formations and the cliffs of the lava channels (4 m tile). */
export function rockTextures() {
  return cached('volcano-rock', () => {
    const size = 256;
    const rand = math.seededRandom(311);
    const streak = noiseField(size, 312, [8, 16, 32], [1, 0.12]);
    const grain = noiseField(size, 313, [16, 64]);
    const [c, ctx] = makeCanvas(size, size);
    putField(ctx, size, (i) => {
      const x = i % size;
      const col = Math.abs(Math.sin((x / size) * Math.PI * 5 + streak[i] * 2.4));
      const k = (0.5 + streak[i] * 0.55 + grain[i] * 0.25) * (0.55 + 0.45 * smooth(clamp01(col * 3)));
      return [46 * k, 33 * k, 28 * k];
    });
    // Horizontal joints in the columns
    ctx.strokeStyle = 'rgba(6, 3, 2, 0.8)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      const x = rand() * size;
      const y = rand() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 18 + rand() * 30, y + (rand() - 0.5) * 6);
      ctx.stroke();
    }
    speckle(ctx, size, size, 900, rand, ['#4a372d', '#0f0a08']);
    const [e, ectx] = makeCanvas(size, size);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, size, size);
    // Thin magma veins running up the rock
    const veins = crackPaths(size, rand, 4, { steps: [8, 14], stride: [6, 12], branch: 0.2 });
    for (const v of veins) {
      v.pts = v.pts.map(([x, y], i) => [v.pts[0][0] + (x - v.pts[0][0]) * 0.35, v.pts[0][1] - i * 11]);
    }
    strokePaths(ctx, size, veins, '#0a0504', 3);
    ectx.globalCompositeOperation = 'lighter';
    strokePaths(ectx, size, veins, 'rgba(255, 70, 10, 0.4)', 6);
    strokePaths(ectx, size, veins, 'rgba(255, 160, 50, 0.95)', 1.4);
    return { map: toTexture(c), emissive: toTexture(e) };
  });
}

/** Lava bank (u across, v up the slope): rock that glows hot towards the lava line. */
export function bankTextures() {
  return cached('volcano-bank', () => {
    const size = 256;
    const rand = math.seededRandom(321);
    const n = noiseField(size, 322, [4, 8, 16, 32]);
    const [c, ctx] = makeCanvas(size, size);
    putField(ctx, size, (i) => {
      const v = 1 - Math.floor(i / size) / size; // 0 at the bottom of the slope
      const scorch = 0.6 + 0.4 * smooth(clamp01((v - 0.3) / 0.6));
      const k = (0.55 + n[i] * 0.6) * scorch;
      return [50 * k, 34 * k, 28 * k];
    });
    speckle(ctx, size, size, 700, rand, ['#3d2c25', '#120b09']);
    const [e, ectx] = makeCanvas(size, size);
    putField(ectx, size, (i) => {
      const v = 1 - Math.floor(i / size) / size;
      // Molten crust just above the lava line (38 % up the bank), fading higher up.
      const heat = clamp01(1 - (v - 0.36) / 0.3) * (v > 0.3 ? 1 : 0.6);
      const g = heat ** 2 * (0.45 + 0.55 * n[i]) * (n[i] > 0.42 ? 1 : 0.35);
      return [255 * g, 80 * g, 14 * g];
    });
    return { map: toTexture(c), emissive: toTexture(e) };
  });
}

/**
 * Lava noise (data, not colour): R a smooth flow field, G a cell field (0 on the seams
 * between crust plates, 1 in their middle), B fine detail.
 */
export function lavaNoiseTexture() {
  return cached('volcano-lava-noise', () => {
    const size = 256;
    const flow = noiseField(size, 331, [3, 6, 12, 24]);
    const fine = noiseField(size, 332, [16, 32, 64]);
    const w = worleyField(size, 8, 333);
    const [c, ctx] = makeCanvas(size, size);
    putField(ctx, size, (i) => [flow[i] * 255, clamp01((w.f2[i] - w.f1[i]) / (w.step * 0.45)) * 255, fine[i] * 255]);
    const t = toTexture(c, { srgb: false, anisotropy: 2 });
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  });
}

/** Steel deck plates with tread (8 m tile at the Core, 4 m elsewhere): amber seam lights. */
export function steelFloorTextures() {
  return cached('volcano-steel-floor', () => {
    const size = 512;
    const rand = math.seededRandom(341);
    const n = noiseField(size, 342, [4, 16, 64]);
    const [c, ctx] = makeCanvas(size, size);
    putField(ctx, size, (i) => {
      const x = i % size;
      const y = Math.floor(i / size);
      // Diamond tread: raised bars alternating direction per 16 px cell.
      const cx = Math.floor(x / 16);
      const cy = Math.floor(y / 16);
      const lx = (x % 16) - 8;
      const ly = (y % 16) - 8;
      const along = (cx + cy) % 2 ? lx + ly : lx - ly;
      const across = (cx + cy) % 2 ? lx - ly : lx + ly;
      const tread = Math.abs(across) < 2.2 && Math.abs(along) < 8 ? 1.22 : 1;
      const k = (0.72 + n[i] * 0.4) * tread;
      return [58 * k, 58 * k, 64 * k];
    });
    // Soot and heat stains
    for (let i = 0; i < 14; i++) {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 60 + rand() * 90);
      g.addColorStop(0, 'rgba(20, 10, 6, 0.35)');
      g.addColorStop(1, 'rgba(20, 10, 6, 0)');
      const x = rand() * size;
      const y = rand() * size;
      wrapped(size, (dx, dy) => {
        ctx.save();
        ctx.translate(x + dx, y + dy);
        ctx.fillStyle = g;
        ctx.fillRect(-160, -160, 320, 320);
        ctx.restore();
      });
    }
    ctx.strokeStyle = '#08080a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(256, 0); ctx.lineTo(256, size);
    ctx.moveTo(0, 256); ctx.lineTo(size, 256);
    ctx.stroke();
    ctx.strokeRect(0, 0, size, size);
    ctx.fillStyle = '#6a6a72';
    for (const x of [12, 244, 268, 500]) for (const y of [12, 244, 268, 500]) ctx.fillRect(x - 3, y - 3, 6, 6);

    const [e, ectx] = makeCanvas(size, size);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, size, size);
    ectx.strokeStyle = 'rgba(255, 122, 26, 0.6)';
    ectx.lineWidth = 2;
    ectx.strokeRect(1, 1, size - 2, size - 2);
    ectx.fillStyle = 'rgba(255, 170, 40, 0.95)';
    for (const [x, y] of [[0, 0], [size, 0], [0, size], [size, size]]) ectx.fillRect(x - 7, y - 7, 14, 14);
    return { map: toTexture(c, { anisotropy: 8 }), emissive: toTexture(e, { anisotropy: 8 }) };
  });
}

/** Gunmetal wall and deck-side panels (4 m tile), sooty at the bottom, with amber lamps. */
export function steelPanelTextures() {
  return cached('volcano-steel-panel', () => {
    const size = 256;
    const rand = math.seededRandom(351);
    const [c, ctx] = makeCanvas(size, size);
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#3a3c44');
    grad.addColorStop(0.7, '#2a2b31');
    grad.addColorStop(1, '#1d1714');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, size, 800, rand, ['#45474f', '#1a1a1e', '#2b221d']);
    ctx.strokeStyle = '#101013';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 64, 0); ctx.lineTo(i * 64, size);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 128); ctx.lineTo(size, 128);
    ctx.stroke();
    ctx.fillStyle = '#5a5c64';
    for (let i = 0; i < 4; i++) for (const y of [8, 120, 136, 248]) for (const dx of [8, 56]) ctx.fillRect(i * 64 + dx - 2, y - 2, 4, 4);
    ctx.fillStyle = '#121215';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) ctx.fillRect(i * 64 + 14, 152 + j * 9, 36, 4);
    const [e, ectx] = makeCanvas(size, size);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, size, size);
    ectx.fillStyle = 'rgba(255, 150, 30, 0.95)';
    for (let i = 0; i < 4; i++) ectx.fillRect(i * 64 + 24, 40, 16, 5);
    return { map: toTexture(c), emissive: toTexture(e) };
  });
}

/** Steel ramp with hazard edges and chevrons up the slope (v runs up the slope). */
export function volcanoRampTextures(kind = 'ramp') {
  return cached(`volcano-ramp-${kind}`, () => {
    const w = 256;
    const h = 256;
    const accent = kind === 'kicker' ? '#ffd21a' : '#ff7a1a';
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = '#2c2e35';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 900, math.seededRandom(361), ['#3a3c44', '#1a1a1f', '#2a211c']);
    for (const x0 of [0, w - 28]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, 0, 28, h);
      ctx.clip();
      ctx.fillStyle = '#141215';
      ctx.fillRect(x0, 0, 28, h);
      for (let y = -40; y < h + 40; y += 32) {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(x0, y); ctx.lineTo(x0 + 28, y - 16); ctx.lineTo(x0 + 28, y); ctx.lineTo(x0, y + 16);
        ctx.fill();
      }
      ctx.restore();
    }
    const [e, ectx] = makeCanvas(w, h);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, w, h);
    for (const cy of [70, 170]) {
      ectx.strokeStyle = accent;
      ectx.lineWidth = 14;
      ectx.lineJoin = 'miter';
      ectx.beginPath();
      ectx.moveTo(70, cy + 30); ectx.lineTo(128, cy - 20); ectx.lineTo(186, cy + 30);
      ectx.stroke();
    }
    ctx.globalAlpha = 0.35;
    ctx.drawImage(e, 0, 0);
    return { map: toTexture(c), emissive: toTexture(e) };
  });
}

/** Stone pavers for the stream bridges (4 m tile). */
export function paverTextures() {
  return cached('volcano-pavers', () => {
    const size = 256;
    const rand = math.seededRandom(371);
    const n = noiseField(size, 372, [8, 32, 64]);
    const [c, ctx] = makeCanvas(size, size);
    putField(ctx, size, (i) => {
      const k = 0.7 + n[i] * 0.5;
      return [70 * k, 54 * k, 46 * k];
    });
    ctx.strokeStyle = '#120c0a';
    ctx.lineWidth = 4;
    for (let row = 0; row < 4; row++) {
      const y = row * 64;
      ctx.beginPath();
      ctx.moveTo(0, y); ctx.lineTo(size, y);
      ctx.stroke();
      for (let k = 0; k < 3; k++) {
        const x = (k * 96 + (row % 2) * 48) % size;
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(x, y + 64);
        ctx.stroke();
      }
    }
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.06 + rand() * 0.1})`;
      ctx.fillRect(Math.floor(rand() * 3) * 96 + (rand() < 0.5 ? 48 : 0), Math.floor(rand() * 4) * 64, 96, 64);
    }
    speckle(ctx, size, size, 600, rand, ['#5a463b', '#1a120f']);
    return { map: toTexture(c) };
  });
}

/** Crumbling tile top (u along x 7 m, v along z): stone with a crack web that glows when lit. */
export function tileTextures() {
  return cached('volcano-tile', () => {
    const w = 256;
    const h = 128;
    const rand = math.seededRandom(381);
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = '#4a3a31';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 1500, rand, ['#5c4a3e', '#2c211b', '#3e3029']);
    // Bevelled rim and hazard corners
    ctx.strokeStyle = '#1a120e';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.strokeStyle = '#6a5547';
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#ffc21a';
    for (const [x, y] of [[8, 8], [w - 24, 8], [8, h - 24], [w - 24, h - 24]]) ctx.fillRect(x, y, 16, 16);
    // Crack web from a point near the middle
    const paths = [];
    const ox = w / 2 + (rand() - 0.5) * 40;
    const oy = h / 2 + (rand() - 0.5) * 20;
    for (let i = 0; i < 7; i++) {
      let a = (i / 7) * Math.PI * 2 + rand() * 0.5;
      let x = ox;
      let y = oy;
      const pts = [[x, y]];
      for (let s = 0; s < 9; s++) {
        a += (rand() - 0.5) * 0.8;
        x += Math.cos(a) * 12;
        y += Math.sin(a) * 9;
        pts.push([x, y]);
      }
      paths.push({ pts, width: 1 });
    }
    const draw = (g, style, width) => {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.lineJoin = 'round';
      for (const p of paths) {
        g.beginPath();
        p.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
      }
    };
    draw(ctx, '#0c0706', 3);
    const [e, ectx] = makeCanvas(w, h);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, w, h);
    ectx.globalCompositeOperation = 'lighter';
    draw(ectx, 'rgba(255, 70, 10, 0.45)', 8);
    draw(ectx, 'rgba(255, 180, 70, 1)', 2);
    // The rim seam glows too, so a hot tile reads from far away.
    ectx.strokeStyle = 'rgba(255, 90, 20, 0.7)';
    ectx.lineWidth = 3;
    ectx.strokeRect(2, 2, w - 4, h - 4);
    return { map: toTexture(c, { repeat: false }), emissive: toTexture(e, { repeat: false }) };
  });
}

/** Yellow and black warning stripes (for the lift ends and vent lips). */
export function warningStripeTexture() {
  return cached('volcano-stripes', () => {
    const size = 128;
    const [c, ctx] = makeCanvas(size, size);
    ctx.fillStyle = '#16120f';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#ffc21a';
    for (let x = -size; x < size * 2; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x + 24, 0); ctx.lineTo(x + 24 + size, size); ctx.lineTo(x + size, size);
      ctx.fill();
    }
    return toTexture(c);
  });
}

/** A soft puff of smoke or steam: white, tinted per use; alpha falls off to the edge. */
export function puffTexture() {
  return cached('volcano-puff', () => {
    const size = 128;
    const n = noiseField(size, 391, [4, 8, 16]);
    const [c, ctx] = makeCanvas(size, size);
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const d = Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size / 2);
        const a = clamp01(1 - d) ** 1.5 * (0.45 + 0.75 * n[i]);
        img.data[i * 4] = 255;
        img.data[i * 4 + 1] = 255;
        img.data[i * 4 + 2] = 255;
        img.data[i * 4 + 3] = clamp01(a) * 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return toTexture(c, { repeat: false });
  });
}
