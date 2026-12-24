import * as THREE from 'three';
import { math } from '@nitro/shared';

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

/** Arena floor tile covering 8 m: dark composite slabs with seams. Returns { map, emissive }. */
export function floorTextures() {
  return cached('floor', () => {
    const size = 512;
    const rand = math.seededRandom(11);
    const [c, ctx] = makeCanvas(size, size);
    ctx.fillStyle = '#0d1328';
    ctx.fillRect(0, 0, size, size);
    // Slight slab tone variation
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        ctx.fillStyle = `rgba(${20 + rand() * 10}, ${26 + rand() * 10}, ${54 + rand() * 14}, 0.5)`;
        ctx.fillRect(x * 256 + 3, y * 256 + 3, 250, 250);
      }
    }
    speckle(ctx, size, size, 2600, rand, ['#18203d', '#0a0f22', '#1d2647', '#0f1530']);
    ctx.strokeStyle = '#050816';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(256, 0); ctx.lineTo(256, size);
    ctx.moveTo(0, 256); ctx.lineTo(size, 256);
    ctx.stroke();
    ctx.strokeRect(0, 0, size, size);
    // Bolts at slab corners
    ctx.fillStyle = '#2a3560';
    for (const x of [14, 242, 270, 498]) for (const y of [14, 242, 270, 498]) ctx.fillRect(x - 3, y - 3, 6, 6);

    const [e, ectx] = makeCanvas(size, size);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, size, size);
    ectx.strokeStyle = 'rgba(25, 227, 255, 0.55)';
    ectx.lineWidth = 2;
    ectx.strokeRect(1, 1, size - 2, size - 2);
    ectx.fillStyle = 'rgba(25, 227, 255, 0.9)';
    for (const [x, y] of [[0, 0], [size, 0], [0, size], [size, size]]) ectx.fillRect(x - 6, y - 6, 12, 12);
    return { map: toTexture(c, { anisotropy: 8 }), emissive: toTexture(e, { anisotropy: 8 }) };
  });
}

/** Metal side panels for platforms and walls (4 m tile). */
export function panelTextures() {
  return cached('panel', () => {
    const size = 256;
    const rand = math.seededRandom(23);
    const [c, ctx] = makeCanvas(size, size);
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#1b2344');
    grad.addColorStop(1, '#0d1226');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    speckle(ctx, size, size, 700, rand, ['#222b52', '#10162e']);
    ctx.strokeStyle = '#070b1a';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 64, 0); ctx.lineTo(i * 64, size);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 128); ctx.lineTo(size, 128);
    ctx.stroke();
    // Vents
    ctx.fillStyle = '#080c1c';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) ctx.fillRect(i * 64 + 14, 150 + j * 9, 36, 4);

    const [e, ectx] = makeCanvas(size, size);
    ectx.fillStyle = '#000';
    ectx.fillRect(0, 0, size, size);
    ectx.fillStyle = 'rgba(255, 122, 26, 0.9)';
    for (let i = 0; i < 4; i++) ectx.fillRect(i * 64 + 26, 40, 12, 4);
    return { map: toTexture(c), emissive: toTexture(e) };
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
    return { map: toTexture(c), emissive: toTexture(e) };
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
    return { map: toTexture(c), emissive: toTexture(e) };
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
    return { map: toTexture(c), emissive: toTexture(e) };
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
