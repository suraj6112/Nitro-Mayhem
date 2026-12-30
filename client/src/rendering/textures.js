import * as THREE from 'three';
import { math } from '@nitro/shared';
import { detailMaps, noiseField, putField, wrapped } from './procedural.js';

// Procedural canvas textures: the whole look is generated in code, so the game
// ships no image files and has no third-party art.

const cache = new Map();

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

export function toTexture(canvas, { repeat = true, srgb = true, anisotropy = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

export function cached(key, build) {
  if (!cache.has(key)) cache.set(key, build());
  return cache.get(key);
}

export function speckle(ctx, w, h, count, rand, colors) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const s = rand() * 2 + 0.5;
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
}

/**
 * Arena floor tile covering 8 m: polished dark composite slabs, four per tile, with
 * mottling, aggregate, tyre scuffs, bevelled seams and corner bolts.
 * Returns { map, emissive, detail() } (detail: normal and roughness maps, made on demand).
 */
export function floorTextures() {
  return cached('floor', () => {
    const size = 1024;
    const half = size / 2;
    const rand = math.seededRandom(11);
    const mottle = noiseField(size, 12, [3, 6, 12, 24, 48]);
    const grain = noiseField(size, 13, [96, 192]);
    const slabTone = [0, 1, 2, 3].map(() => 0.9 + rand() * 0.2);
    const [c, ctx] = makeCanvas(size, size);
    putField(ctx, size, (i) => {
      const x = i % size;
      const y = (i / size) | 0;
      const k = (0.74 + mottle[i] * 0.42 + (grain[i] - 0.5) * 0.12) * slabTone[(x >= half ? 1 : 0) + (y >= half ? 2 : 0)];
      return [17 * k, 22 * k, 38 * k];
    });
    // Aggregate flecks in the composite.
    speckle(ctx, size, size, 9000, rand, ['#222b46', '#0b0f1d', '#283252', '#131a30']);
    // Tyre scuffs: long, faint, curved strokes.
    ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const a = rand() * Math.PI * 2;
      const len = 120 + rand() * 260;
      const bend = (rand() - 0.5) * 160;
      ctx.strokeStyle = `rgba(4, 6, 12, ${0.06 + rand() * 0.1})`;
      ctx.lineWidth = 8 + rand() * 14;
      wrapped(size, (dx, dy) => {
        ctx.beginPath();
        ctx.moveTo(x + dx, y + dy);
        ctx.quadraticCurveTo(
          x + dx + Math.cos(a) * len * 0.5 - Math.sin(a) * bend, y + dy + Math.sin(a) * len * 0.5 + Math.cos(a) * bend,
          x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len,
        );
        ctx.stroke();
      });
    }
    // Seams between slabs, with a lit bevel on one side.
    const seam = (x0, y0, x1, y1) => {
      ctx.strokeStyle = '#03050c';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.strokeStyle = 'rgba(70, 86, 130, 0.35)';
      ctx.lineWidth = 1.5;
      const ox = y0 === y1 ? 0 : 5;
      const oy = y0 === y1 ? 5 : 0;
      ctx.beginPath(); ctx.moveTo(x0 + ox, y0 + oy); ctx.lineTo(x1 + ox, y1 + oy); ctx.stroke();
    };
    for (const p of [0, half, size]) {
      seam(p, 0, p, size);
      seam(0, p, size, p);
    }
    // Bolts at slab corners: a dark ring with a bright head.
    for (const x of [24, half - 24, half + 24, size - 24]) {
      for (const y of [24, half - 24, half + 24, size - 24]) {
        ctx.fillStyle = '#05070f';
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#4a5578';
        ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill();
      }
    }

    const [e, ectx] = makeCanvas(size, size);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, size, size);
    ectx.strokeStyle = 'rgba(25, 227, 255, 0.5)';
    ectx.lineWidth = 3;
    ectx.strokeRect(1.5, 1.5, size - 3, size - 3);
    ectx.fillStyle = 'rgba(25, 227, 255, 0.9)';
    for (const [x, y] of [[0, 0], [size, 0], [0, size], [size, size]]) ectx.fillRect(x - 10, y - 10, 20, 20);
    const map = toTexture(c, { anisotropy: 8 });
    return {
      map,
      emissive: toTexture(e, { anisotropy: 8 }),
      detail: () => detailMaps('floor', map, { strength: 1.4, roughness: [0.32, 0.85], variation: 0.12, occlusion: 0.7, seed: 11 }),
    };
  });
}

/** Metal side panels for platforms and walls (4 m tile): brushed plates, seams, rivets, vents. */
export function panelTextures() {
  return cached('panel', () => {
    const size = 512;
    const rand = math.seededRandom(23);
    // Brushing: fine streaks along the plates.
    const brush = noiseField(size, 24, [8, 16, 32], [0.25, 6]);
    const mottle = noiseField(size, 25, [2, 4, 8]);
    const [c, ctx] = makeCanvas(size, size);
    putField(ctx, size, (i) => {
      const y = (i / size) | 0;
      const fall = 1 - (y / size) * 0.38;
      const k = (0.78 + brush[i] * 0.3 + mottle[i] * 0.2) * fall;
      return [27 * k, 34 * k, 62 * k];
    });
    speckle(ctx, size, size, 1400, rand, ['#26305a', '#0f152c']);
    // Plate seams with a highlight under each one.
    const seamLine = (x0, y0, x1, y1) => {
      ctx.strokeStyle = '#050813';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.strokeStyle = 'rgba(90, 110, 170, 0.3)';
      ctx.lineWidth = 1.5;
      const vertical = x0 === x1;
      ctx.beginPath(); ctx.moveTo(x0 + (vertical ? 3.5 : 0), y0 + (vertical ? 0 : 3.5)); ctx.lineTo(x1 + (vertical ? 3.5 : 0), y1 + (vertical ? 0 : 3.5)); ctx.stroke();
    };
    for (let i = 0; i <= 4; i++) seamLine(i * 128, 0, i * 128, size);
    seamLine(0, 256, size, 256);
    seamLine(0, 0, size, 0);
    // Rivets along every plate edge.
    for (let i = 0; i < 4; i++) {
      for (const y of [14, 242, 270, 498]) {
        for (const dx of [14, 64, 114]) {
          ctx.fillStyle = '#060912';
          ctx.beginPath(); ctx.arc(i * 128 + dx, y, 4.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#3d4a78';
          ctx.beginPath(); ctx.arc(i * 128 + dx - 0.6, y - 0.6, 3, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    // Vents
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        ctx.fillStyle = '#04060e';
        ctx.fillRect(i * 128 + 28, 300 + j * 18, 72, 8);
        ctx.fillStyle = 'rgba(80, 100, 160, 0.25)';
        ctx.fillRect(i * 128 + 28, 308 + j * 18, 72, 2);
      }
    }

    const [e, ectx] = makeCanvas(size, size);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, size, size);
    ectx.fillStyle = 'rgba(255, 122, 26, 0.9)';
    for (let i = 0; i < 4; i++) ectx.fillRect(i * 128 + 52, 80, 24, 7);
    // Lamp housings behind the amber lights.
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = '#05070f';
      ctx.fillRect(i * 128 + 46, 74, 36, 19);
      ctx.fillStyle = '#7a4a20';
      ctx.fillRect(i * 128 + 52, 80, 24, 7);
    }
    const map = toTexture(c, { anisotropy: 8 });
    return {
      map,
      emissive: toTexture(e, { anisotropy: 8 }),
      detail: () => detailMaps('panel', map, { strength: 2.6, roughness: [0.34, 0.75], variation: 0.1, occlusion: 0.65, seed: 23 }),
    };
  });
}

/** Ramp surface: arrows pointing up-slope with hazard edges. v runs up the slope. */
export function rampTextures(kind = 'ramp') {
  return cached(`ramp-${kind}`, () => {
    const w = 256;
    const h = 256;
    const accent = kind === 'kicker' ? '#ffb21a' : '#ff7a1a';
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = '#121933';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 900, math.seededRandom(31), ['#1b2448', '#0b1024']);
    // Anti-slip grip: a grid of raised studs.
    for (let y = 6; y < h; y += 12) {
      for (let x = 34 + ((y / 12) % 2) * 6; x < w - 34; x += 12) {
        ctx.fillStyle = '#1f2a50';
        ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Hazard stripes on both edges
    for (const x0 of [0, w - 28]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, 0, 28, h);
      ctx.clip();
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
    // Chevrons pointing towards v = 1 (canvas top)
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
      detail: () => detailMaps(`ramp-${kind}`, map, { strength: 2, roughness: [0.55, 0.85], variation: 0.08, occlusion: 0.5, seed: 31 }),
    };
  });
}

/** Scrolling chevrons for boost pads (additive, v points along the push direction). */
export function boostPadTexture(tint = '#19e3ff') {
  return cached(`boostPad-${tint}`, () => {
    const t = new THREE.Color(tint);
    const rgb = `${Math.round(t.r * 255)}, ${Math.round(t.g * 255)}, ${Math.round(t.b * 255)}`;
    const w = 128;
    const h = 256;
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2; i++) {
      const cy = 64 + i * 128;
      const g = ctx.createLinearGradient(0, cy - 40, 0, cy + 40);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.4, tint);
      g.addColorStop(1, `rgba(${rgb}, 0.05)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(10, cy + 26); ctx.lineTo(64, cy - 30); ctx.lineTo(118, cy + 26);
      ctx.lineTo(118, cy + 52); ctx.lineTo(64, cy - 4); ctx.lineTo(10, cy + 52);
      ctx.closePath();
      ctx.fill();
    }
    return toTexture(c);
  });
}

/** Diagonal hazard stripes for moving obstacles. */
export function hazardTextures() {
  return cached('hazard', () => {
    const size = 128;
    const [c, ctx] = makeCanvas(size, size);
    ctx.fillStyle = '#141a33';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#ff7a1a';
    for (let x = -size; x < size * 2; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x + 24, 0); ctx.lineTo(x + 24 + size, size); ctx.lineTo(x + size, size);
      ctx.fill();
    }
    const [e, ectx] = makeCanvas(size, size);
    ectx.drawImage(c, 0, 0);
    ectx.globalCompositeOperation = 'multiply';
    ectx.fillStyle = '#5a2a00';
    ectx.fillRect(0, 0, size, size);
    const map = toTexture(c);
    return {
      map,
      emissive: toTexture(e),
      detail: () => detailMaps('hazard', map, { strength: 0.6, roughness: [0.42, 0.7], variation: 0.12, occlusion: 0.3, seed: 41 }),
    };
  });
}

/** Energy cell crates used by destructible barriers. */
export function crateTextures() {
  return cached('crate', () => {
    const size = 128;
    const [c, ctx] = makeCanvas(size, size);
    ctx.fillStyle = '#1a2247';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#0b1026';
    ctx.fillRect(12, 12, size - 24, size - 24);
    ctx.strokeStyle = '#2f3b72';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, size - 12, size - 12);
    const [e, ectx] = makeCanvas(size, size);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, size, size);
    ectx.strokeStyle = '#19e3ff';
    ectx.lineWidth = 5;
    ectx.beginPath();
    ectx.moveTo(24, 24); ectx.lineTo(104, 104);
    ectx.moveTo(104, 24); ectx.lineTo(24, 104);
    ectx.stroke();
    ectx.strokeRect(20, 20, size - 40, size - 40);
    ctx.globalAlpha = 0.5;
    ctx.drawImage(e, 0, 0);
    const map = toTexture(c);
    return {
      map,
      emissive: toTexture(e),
      detail: () => detailMaps('crate', map, { strength: 3, roughness: [0.4, 0.8], variation: 0.1, occlusion: 0.6, seed: 47 }),
    };
  });
}

/** Building facades: dark glass with random lit windows. Returns { map, emissive }. */
export function facadeTextures() {
  return cached('facade', () => {
    const w = 256;
    const h = 512;
    const rand = math.seededRandom(97);
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = '#0a0e20';
    ctx.fillRect(0, 0, w, h);
    const [e, ectx] = makeCanvas(w, h);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, w, h);
    const lit = ['#ffcf8a', '#8ad8ff', '#ff9ae6', '#c9f2ff'];
    for (let y = 8; y < h; y += 16) {
      for (let x = 8; x < w; x += 16) {
        ctx.fillStyle = '#141a36';
        ctx.fillRect(x, y, 10, 10);
        if (rand() < 0.28) {
          ectx.fillStyle = lit[Math.floor(rand() * lit.length)];
          ectx.globalAlpha = 0.5 + rand() * 0.5;
          ectx.fillRect(x, y, 10, 10);
        }
      }
    }
    ectx.globalAlpha = 1;
    return { map: toTexture(c), emissive: toTexture(e) };
  });
}

/** Soft round sprite for particles and glows. */
export function glowTexture() {
  return cached('glow', () => {
    const size = 64;
    const [c, ctx] = makeCanvas(size, size);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return toTexture(c, { repeat: false });
  });
}

/** Hexagonal force-field pattern for the arena boundary (white lines when tinted by the material). */
export function forceFieldTexture(stroke = 'rgba(25, 227, 255, 0.9)') {
  return cached(`forcefield-${stroke}`, () => {
    const w = 256;
    const h = 222;
    const [c, ctx] = makeCanvas(w, h);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    const r = 32;
    const dx = r * 1.5;
    const dy = (r * Math.sqrt(3)) / 2;
    for (let col = -1; col < w / dx + 1; col++) {
      for (let row = -1; row < h / dy + 1; row++) {
        const cx = col * dx;
        const cy = row * dy * 2 + (col % 2 ? dy : 0);
        ctx.beginPath();
        for (let k = 0; k <= 6; k++) {
          const a = (Math.PI / 3) * k;
          const px = cx + Math.cos(a) * r * 0.92;
          const py = cy + Math.sin(a) * r * 0.92;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }
    return toTexture(c);
  });
}

const BILLBOARDS = {
  neon: [
    { bg: ['#1a0638', '#ff2bd6'], title: 'NITRO', sub: 'MAYHEM', color: '#19e3ff' },
    { bg: ['#03203a', '#19e3ff'], title: 'VOLTWAVE', sub: 'ENERGY CELLS', color: '#ffffff' },
    { bg: ['#2a0a00', '#ff7a1a'], title: 'DRIFT', sub: 'OR DIE TRYING', color: '#fff3d6' },
    { bg: ['#071a10', '#b6ff3b'], title: 'NEON', sub: 'CIRCUIT', color: '#eaffd0' },
  ],
  volcano: [
    { bg: ['#2a0602', '#ff5a14'], title: 'NITRO', sub: 'MAYHEM', color: '#ffe08a' },
    { bg: ['#1a0d06', '#ffb22a'], title: 'MAGMA', sub: 'GEOTHERMAL POWER', color: '#ffffff' },
    { bg: ['#120406', '#ff3d1a'], title: 'HOT LAP', sub: 'MIND THE LAVA', color: '#fff3d6' },
    { bg: ['#1c0a07', '#ff7a1a'], title: 'VOLCANO', sub: 'CORE', color: '#ffe8c0' },
  ],
};

/** Holographic billboard with fictional in-world brands; `set` picks the arena's set. */
export function billboardTexture(variant, set = 'neon') {
  return cached(`billboard-${set}-${variant}`, () => {
    const w = 512;
    const h = 256;
    const [c, ctx] = makeCanvas(w, h);
    const designs = BILLBOARDS[set] || BILLBOARDS.neon;
    const d = designs[variant % designs.length];
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, d.bg[0]);
    g.addColorStop(1, d.bg[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
    ctx.strokeStyle = d.color;
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.fillStyle = d.color;
    ctx.textAlign = 'center';
    ctx.font = 'italic 900 104px "Segoe UI", Arial, sans-serif';
    ctx.fillText(d.title, w / 2, 138);
    ctx.font = '800 38px "Segoe UI", Arial, sans-serif';
    ctx.fillText(d.sub, w / 2, 200);
    return toTexture(c, { repeat: false });
  });
}

/** Hanging team banner: white artwork, tinted per banner by its instance colour. */
export function bannerTexture() {
  return cached('banner', () => {
    const w = 128;
    const h = 320;
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.fillRect(0, 0, w, h);
    // Swallowtail cut at the bottom
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w / 2, h - 46);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, 14);
    ctx.fillRect(0, 0, 8, h - 40);
    ctx.fillRect(w - 8, 0, 8, h - 40);
    // Chevrons and a diamond emblem
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 9;
    for (const y of [70, 100, 130]) {
      ctx.beginPath();
      ctx.moveTo(24, y);
      ctx.lineTo(w / 2, y + 22);
      ctx.lineTo(w - 24, y);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(w / 2, 170);
    ctx.lineTo(w - 26, 214);
    ctx.lineTo(w / 2, 258);
    ctx.lineTo(26, 214);
    ctx.closePath();
    ctx.fill();
    return toTexture(c, { repeat: false });
  });
}

/** Scrolling news ticker under the billboards. Repeats horizontally. */
export function tickerTexture(set = 'neon') {
  return cached(`ticker-${set}`, () => {
    const w = 1024;
    const h = 64;
    const volcano = set === 'volcano';
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = volcano ? '#140604' : '#060a1c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = volcano ? '#ff7a1a' : '#19e3ff';
    ctx.fillRect(0, 0, w, 3);
    ctx.fillRect(0, h - 3, w, 3);
    ctx.font = 'italic 900 34px "Segoe UI", Arial, sans-serif';
    ctx.textBaseline = 'middle';
    const items = volcano
      ? [['NITRO MAYHEM', '#ffb22a'], ['FLOOR IS LAVA', '#ff5a14'], ['VENTS ERUPT', '#ffe08a'], ['CROSS FAST', '#ff7a1a']]
      : [['NITRO MAYHEM', '#ff7a1a'], ['DRIFT HARD', '#19e3ff'], ['BOOST HARDER', '#ff2bd6'], ['OWN THE ARENA', '#b6ff3b']];
    const gap = w / items.length;
    items.forEach(([text, color], i) => {
      const x = i * gap + 18;
      ctx.fillStyle = color;
      ctx.fillText(text, x, h / 2 + 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('◆', x + gap - 46, h / 2 + 2);
    });
    return toTexture(c);
  });
}

/** Flowing energy chevrons for the wall conduits. Repeats horizontally. */
export function conduitTexture(tint = '#19e3ff') {
  return cached(`conduit-${tint}`, () => {
    const w = 256;
    const h = 32;
    const t = new THREE.Color(tint);
    const rgb = `${Math.round(t.r * 255)},${Math.round(t.g * 255)},${Math.round(t.b * 255)}`;
    const [c, ctx] = makeCanvas(w, h);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      const x = i * 64;
      // Each chevron fades in from its tail to a white-hot tip.
      const g = ctx.createLinearGradient(x, 0, x + 52, 0);
      g.addColorStop(0, `rgba(${rgb},0)`);
      g.addColorStop(0.7, `rgba(${rgb},0.9)`);
      g.addColorStop(1, 'rgba(255,255,255,1)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x, 4);
      ctx.lineTo(x + 40, 4);
      ctx.lineTo(x + 52, h / 2);
      ctx.lineTo(x + 40, h - 4);
      ctx.lineTo(x, h - 4);
      ctx.lineTo(x + 12, h / 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = `rgba(${rgb},0.35)`;
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, h - 2, w, 2);
    return toTexture(c);
  });
}

/**
 * Painted arena markings for a whole arena floor, drawn in world space.
 * draw(ctx, toPx) receives a helper mapping world metres to canvas pixels.
 */
export function arenaMarkingsTexture(key, halfSize, draw) {
  return cached(`markings-${key}`, () => {
    const size = 2048;
    const [c, ctx] = makeCanvas(size, size);
    ctx.clearRect(0, 0, size, size);
    const scale = size / (halfSize * 2);
    const toPx = (x, z) => [(x + halfSize) * scale, (z + halfSize) * scale];
    draw(ctx, toPx, scale);
    return toTexture(c, { repeat: false, anisotropy: 8 });
  });
}

export function disposeTextures() {
  for (const value of cache.values()) {
    if (value.isTexture) value.dispose();
    else for (const t of Object.values(value)) t.dispose?.();
  }
  cache.clear();
}
