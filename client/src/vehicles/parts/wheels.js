import * as THREE from 'three';
import { PartList, build, strut } from './shapes.js';

// Wheels. The tyre size comes from the vehicle config and never changes; the rim
// style and colours come from the equipped wheels item. Geometry is built for the
// right-hand side (outer face towards +X); left wheels are mirrored by the model.

const TIRE = '#14161c';
const TREAD = '#1c1f28';
const BRAKE = '#6c7590';

function tyre(parts, r, width, deep) {
  const hw = width / 2;
  const profile = [
    [r * 0.6, -hw], [r * 0.86, -hw], [r * 0.97, -hw * 0.78], [r, -hw * 0.4], [r, hw * 0.4], [r * 0.97, hw * 0.78], [r * 0.86, hw], [r * 0.6, hw],
  ].map(([px, py]) => new THREE.Vector2(px, py));
  const lathe = new THREE.LatheGeometry(profile, 18);
  lathe.rotateZ(Math.PI / 2);
  parts.add(lathe, TIRE);
  // Chunky tread blocks make the spin readable; deep tread staggers taller lugs.
  const blocks = deep ? 12 : 16;
  for (let i = 0; i < blocks; i++) {
    const a = (i / blocks) * Math.PI * 2;
    if (deep) {
      for (const s of [-1, 1]) {
        const g = new THREE.BoxGeometry(width * 0.42, 0.06, 0.1);
        g.translate(s * width * 0.24, r + 0.012, (i % 2 ? 0.03 : -0.03) * s);
        g.rotateX(a);
        parts.add(g, TREAD);
      }
    } else {
      const g = new THREE.BoxGeometry(width * 0.78, 0.035, 0.075);
      g.translate(0, r + 0.004, 0);
      g.rotateX(a);
      parts.add(g, TREAD);
    }
  }
}

/** A blade or spoke on the outer face, from the hub out to `len`, at angle a around X. */
function blade(parts, color, x, a, { w, len, from, twist = 0, thick = 0.04 }) {
  const g = new THREE.BoxGeometry(thick, len, w);
  if (twist) g.rotateY(twist);
  g.translate(x, from + len / 2, 0);
  g.rotateX(a);
  parts.add(g, color);
}

const RIMS = {
  spokes(parts, glow, item, r, width) {
    for (let i = 0; i < 5; i++) blade(parts, item.spokes, width * 0.37, (i / 5) * Math.PI * 2, { w: 0.07, len: r * 0.48, from: r * 0.06 });
  },
  turbine(parts, glow, item, r, width) {
    for (let i = 0; i < 9; i++) {
      blade(parts, item.spokes, width * 0.36, (i / 9) * Math.PI * 2, { w: 0.1, len: r * 0.44, from: r * 0.12, twist: 0.7, thick: 0.02 });
    }
  },
  mesh(parts, glow, item, r, width) {
    const x = width * 0.37;
    const n = 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (const d of [-0.55, 0.55]) {
        const inner = [x, Math.cos(a) * r * 0.16, Math.sin(a) * r * 0.16];
        const outer = [x, Math.cos(a + d) * r * 0.56, Math.sin(a + d) * r * 0.56];
        parts.add(strut(inner, outer, 0.011, 4), item.spokes);
      }
    }
  },
  tri(parts, glow, item, r, width) {
    for (let i = 0; i < 3; i++) blade(parts, item.spokes, width * 0.37, (i / 3) * Math.PI * 2, { w: 0.17, len: r * 0.46, from: r * 0.08 });
  },
  disc(parts, glow, item, r, width) {
    const face = new THREE.CylinderGeometry(r * 0.57, r * 0.57, 0.02, 14);
    face.rotateZ(Math.PI / 2);
    face.translate(width * 0.36, 0, 0);
    parts.add(face, item.spokes);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bolt = new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6);
      bolt.rotateZ(Math.PI / 2);
      bolt.translate(width * 0.38, Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36);
      parts.add(bolt, item.rim);
    }
  },
  ring(parts, glow, item, r, width) {
    for (let i = 0; i < 4; i++) blade(parts, '#2c3346', width * 0.36, (i / 4) * Math.PI * 2 + Math.PI / 4, { w: 0.035, len: r * 0.44, from: r * 0.1, thick: 0.03 });
    const ring = new THREE.TorusGeometry(r * 0.46, 0.022, 4, 20);
    ring.rotateY(Math.PI / 2);
    ring.translate(width * 0.39, 0, 0);
    glow.add(ring, item.spokes, 2.2);
  },
};

/**
 * Builds wheel geometry for a wheels item.
 * Returns { geometry, glow } where glow is null unless the rim has glowing parts.
 */
export function buildWheel(item, radius, width) {
  const r = radius;
  const parts = new PartList();
  const glow = new PartList();
  tyre(parts, r, width, item.tread === 'deep');
  // Rim dish, chrome lip, hub and brake disc are common to every style.
  const dish = new THREE.CylinderGeometry(r * 0.6, r * 0.6, width * 0.7, 12);
  dish.rotateZ(Math.PI / 2);
  parts.add(dish, item.rim);
  const lip = new THREE.TorusGeometry(r * 0.6, 0.022, 4, 16);
  lip.rotateY(Math.PI / 2);
  lip.translate(width * 0.36, 0, 0);
  parts.add(lip, item.style === 'mesh' ? item.spokes : '#b4bfd6');
  (RIMS[item.style] ?? RIMS.spokes)(parts, glow, item, r, width);
  const hub = new THREE.CylinderGeometry(r * 0.17, r * 0.2, width * 0.84, 6);
  hub.rotateZ(Math.PI / 2);
  parts.add(hub, item.hub, 1.3);
  const disc = new THREE.CylinderGeometry(r * 0.46, r * 0.46, 0.03, 14);
  disc.rotateZ(Math.PI / 2);
  disc.translate(-width * 0.3, 0, 0);
  parts.add(disc, BRAKE);
  return { geometry: build(parts), glow: glow.list.length ? build(glow) : null };
}
