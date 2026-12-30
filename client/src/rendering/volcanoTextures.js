import * as THREE from 'three';
import { math } from '@nitro/shared';
import { cached, makeCanvas, speckle, toTexture } from './textures.js';
import {
  clamp01, crackPaths, detailMaps, hash2, noiseField, putField, smooth, strokePaths, worleyField, wrapped,
} from './procedural.js';

// Procedural textures for Volcano Core: basalt, steel, lava noise, crumbling tiles.
// Everything tiles seamlessly: noise is periodic and strokes are drawn wrapped.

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
      return [44 * k, 31 * k, 27 * k];
    });
    putField(ectx, size, (i) => {
      const gap = w.f2[i] - w.f1[i];
      if (gap > 4 || hash2(w.id1[i], w.id2[i]) > 0.22) return [0, 0, 0];
      const g = (1 - gap / 4) ** 1.6 * (0.55 + 0.45 * n[i]);
      return [255 * g, 92 * g, 18 * g];
    });
    speckle(ctx, size, size, 2400, rand, ['#3d2c25', '#140d0b', '#4a362c', '#0e0908']);
    const cracks = crackPaths(size, rand, 5, { steps: [8, 16], stride: [5, 10], branch: 0.08 });
    strokePaths(ctx, size, cracks, '#070403', 2.5);
    const glowing = cracks.filter(() => rand() < 0.4);
    ectx.globalCompositeOperation = 'lighter';
    strokePaths(ectx, size, glowing, 'rgba(255, 70, 10, 0.25)', 6);
    strokePaths(ectx, size, glowing, 'rgba(255, 150, 50, 0.8)', 1.3);
    const map = toTexture(c, { anisotropy: 8 });
    return {
      map,
      emissive: toTexture(e, { anisotropy: 8 }),
      detail: () => detailMaps('volcano-basalt', map, { strength: 3.4, roughness: [0.72, 0.97], variation: 0.08, occlusion: 0.8, seed: 301 }),
    };
  });
}

/** Weathered basalt for rock formations and the cliffs of the lava channels (4 m tile). */
export function rockTextures() {
  return cached('volcano-rock', () => {
    const size = 256;
    const rand = math.seededRandom(311);
    const n = noiseField(size, 312, [4, 8, 16, 32]);
    const grain = noiseField(size, 313, [32, 64]);
    const w = worleyField(size, 5, 314);
    const [c, ctx] = makeCanvas(size, size);
    putField(ctx, size, (i) => {
      const y = Math.floor(i / size);
      // Faint layers in the rock, and cracks between blocks.
      const strata = 0.88 + 0.12 * Math.sin((y / size) * Math.PI * 8 + n[i] * 5);
      const edge = smooth(clamp01((w.f2[i] - w.f1[i]) / 5));
      const k = (0.5 + n[i] * 0.6 + grain[i] * 0.2) * strata * (0.55 + 0.45 * edge);
      return [44 * k, 32 * k, 28 * k];
    });
    speckle(ctx, size, size, 900, rand, ['#4a372d', '#0f0a08', '#3a2a22']);
    const [e, ectx] = makeCanvas(size, size);
    putField(ectx, size, (i) => {
      // A few of the cracks between blocks glow.
      const gap = w.f2[i] - w.f1[i];
      if (gap > 3 || hash2(w.id1[i], w.id2[i]) > 0.22) return [0, 0, 0];
      const g = (1 - gap / 3) ** 2 * (0.5 + 0.5 * n[i]);
      return [255 * g, 84 * g, 16 * g];
    });
    const map = toTexture(c);
    return {
      map,
      emissive: toTexture(e),
      detail: () => detailMaps('volcano-rock', map, { strength: 3.2, roughness: [0.8, 0.98], variation: 0.06, occlusion: 0.8, seed: 311 }),
    };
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
    const map = toTexture(c);
    return {
      map,
      emissive: toTexture(e),
      detail: () => detailMaps('volcano-bank', map, { strength: 3, roughness: [0.78, 0.97], variation: 0.06, occlusion: 0.7, seed: 321 }),
    };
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
    const map = toTexture(c, { anisotropy: 8 });
    return {
      map,
      emissive: toTexture(e, { anisotropy: 8 }),
      detail: () => detailMaps('volcano-steel-floor', map, { strength: 2.6, roughness: [0.36, 0.82], variation: 0.14, occlusion: 0.7, seed: 341 }),
    };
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
    const map = toTexture(c);
    return {
      map,
      emissive: toTexture(e),
      detail: () => detailMaps('volcano-steel-panel', map, { strength: 2.4, roughness: [0.4, 0.82], variation: 0.12, occlusion: 0.65, seed: 351 }),
    };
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
    const map = toTexture(c);
    return {
      map,
      emissive: toTexture(e),
      detail: () => detailMaps(`volcano-ramp-${kind}`, map, { strength: 2, roughness: [0.5, 0.85], variation: 0.1, occlusion: 0.5, seed: 361 }),
    };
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
    const map = toTexture(c);
    return {
      map,
      detail: () => detailMaps('volcano-pavers', map, { strength: 2.8, roughness: [0.74, 0.96], variation: 0.08, occlusion: 0.75, seed: 371 }),
    };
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
        const a = clamp01(1 - d) ** 2 * (0.5 + 0.7 * n[i]);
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
