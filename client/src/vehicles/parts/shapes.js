import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bake, colorize, transform } from '../../rendering/geometry.js';

// Shape builders for the kart models. Every part ends up as plain triangles with a
// position and a vertex colour, so parts of one material merge into one mesh.
// Local frame: forward is -Z, right is +X, origin at the chassis centre.

export { bake, colorize, transform };

/** Points around a rounded rectangle in the XY plane, counter-clockwise from the right. */
function ringPoints(hw, bottom, top, round, seg) {
  const h = top - bottom;
  const r = Math.max(0.001, Math.min(hw, h / 2) * round);
  const corners = [
    [hw - r, top - r, 0],
    [-hw + r, top - r, Math.PI / 2],
    [-hw + r, bottom + r, Math.PI],
    [hw - r, bottom + r, Math.PI * 1.5],
  ];
  const pts = [];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return pts;
}

/**
 * Lofts a shell through cross-sections ordered along Z. Each section is
 * { z, hw, bottom, top, round } with an optional x offset. The ends are capped.
 * `shade(y)` returns a 0..1 colour factor per vertex (for two-tone paint).
 */
export function loft(sections, { seg = 3, x = 0, shade = null } = {}) {
  const rings = sections.map((s) => ringPoints(s.hw, s.bottom, s.top, s.round ?? 0.6, seg).map(([px, py]) => [px + x + (s.x ?? 0), py, s.z]));
  const n = rings[0].length;
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r];
    const B = rings[r + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // Rings run counter-clockwise seen from +Z and step towards +Z: this winding faces outwards.
      tri(A[i], B[j], B[i]);
      tri(A[i], A[j], B[j]);
    }
  }
  const cap = (ring, flip) => {
    const c = ring.reduce((acc, p) => [acc[0] + p[0] / n, acc[1] + p[1] / n, p[2]], [0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (flip) tri(c, ring[i], ring[j]);
      else tri(c, ring[j], ring[i]);
    }
  };
  cap(rings[0], false);
  cap(rings[rings.length - 1], true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const colors = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const f = shade ? shade(pos[i + 1]) : 1;
    colors[i] = f;
    colors[i + 1] = f;
    colors[i + 2] = f;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Extrudes a side profile (points are [z, y]) across `width`, centred on x. */
export function sideProfile(points, width, x = 0, bevel = 0.015) {
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => (i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y)));
  shape.closePath();
  const depth = Math.max(0.005, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1,
  });
  g.rotateY(-Math.PI / 2);
  g.translate(x + depth / 2, 0, 0);
  return g;
}

/** Extrudes a plan-view outline (points are [x, z]) upwards by `thickness`, bottom at y. */
export function planShape(points, thickness, y) {
  const shape = new THREE.Shape();
  points.forEach(([px, pz], i) => (i === 0 ? shape.moveTo(px, -pz) : shape.lineTo(px, -pz)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

export function box(w, h, l, x, y, z, { yaw = 0, pitch = 0, roll = 0 } = {}) {
  const g = new THREE.BoxGeometry(w, h, l);
  if (roll) g.rotateZ(roll);
  if (pitch) g.rotateX(pitch);
  return bake(g, transform(x, y, z, yaw));
}

/** Segment between two points as a thin prism (arms, struts, antenna). */
export function strut(a, b, r, sides = 5) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r, r, va.distanceTo(vb), sides);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Matrix4().lookAt(vb, va, new THREE.Vector3(0, 1, 0));
  m.setPosition(va.clone().add(vb).multiplyScalar(0.5));
  return bake(g, m);
}

export function ball(r, x, y, z, detail = 0, scale = [1, 1, 1]) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.scale(...scale);
  return bake(g, transform(x, y, z));
}

/** A disc facing along +X or -Z (axis 'x' or 'z'), for lights and lenses. */
export function disc(r, x, y, z, axis = 'z', sides = 12, depth = 0.02) {
  const g = new THREE.CylinderGeometry(r, r, depth, sides);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  else g.rotateZ(Math.PI / 2);
  return bake(g, transform(x, y, z));
}

/**
 * Collects coloured parts for one material. `add(g, color, intensity)` colours any
 * geometry; `paint(g)` keeps a loft's own shading or makes the part full paint colour.
 */
export class PartList {
  constructor() {
    this.list = [];
  }

  add(g, color, intensity = 1) {
    this.list.push(colorize(g, color, intensity));
    return this;
  }

  paint(g) {
    this.list.push(g.attributes.color && !g.attributes.normal ? g : colorize(g, '#ffffff'));
    return this;
  }

  push(g) {
    this.list.push(g);
    return this;
  }
}

/** Merges geometries without disposing them (they may be cached and merged again). */
export function mergeKeep(geometries) {
  const list = geometries.filter(Boolean);
  if (list.length === 0) return emptyGeometry();
  if (list.length === 1) return list[0].clone();
  return mergeGeometries(list, false);
}

/** Merges a fresh part list into one geometry and frees the pieces. */
export function build(parts) {
  const list = parts.list;
  if (list.length === 0) return emptyGeometry();
  const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
  if (list.length > 1) for (const g of list) g.dispose();
  return merged;
}

export function emptyGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute([], 3));
  return g;
}
