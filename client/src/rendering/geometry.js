import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Geometry builders for arena pieces. Faces get world-scale UVs so tiled
// textures line up across pieces of different sizes.

function build(positions, uvs) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

/** Pushes a quad (a, b, c, d counter-clockwise seen from outside) as two triangles. */
function quad(pos, uv, a, b, c, d, ua, ub, uc, ud) {
  pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  uv.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud);
}

/**
 * Faces of a box centred on the origin (no bottom face).
 * offset: world position of the centre, used so tiling continues across pieces.
 */
export function boxFaces(w, h, l, { tile = 4, offset = [0, 0, 0] } = {}) {
  const x = w / 2;
  const y = h / 2;
  const z = l / 2;
  const [ox, oy, oz] = offset;
  const t = 1 / tile;
  const topPos = [];
  const topUv = [];
  const uvTop = (px, pz) => [(px + ox) * t, -(pz + oz) * t];
  quad(topPos, topUv, [-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z],
    uvTop(-x, z), uvTop(x, z), uvTop(x, -z), uvTop(-x, -z));

  const sidePos = [];
  const sideUv = [];
  const v0 = (-y + oy) * t;
  const v1 = (y + oy) * t;
  // +X
  quad(sidePos, sideUv, [x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z],
    [-z * t, v0], [z * t, v0], [z * t, v1], [-z * t, v1]);
  // -X
  quad(sidePos, sideUv, [-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z],
    [-z * t, v0], [z * t, v0], [z * t, v1], [-z * t, v1]);
  // +Z
  quad(sidePos, sideUv, [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z],
    [-x * t, v0], [x * t, v0], [x * t, v1], [-x * t, v1]);
  // -Z
  quad(sidePos, sideUv, [x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z],
    [-x * t, v0], [x * t, v0], [x * t, v1], [-x * t, v1]);

  return { top: build(topPos, topUv), sides: build(sidePos, sideUv) };
}

/** Faces of a ramp wedge climbing towards -Z, base centred on the origin. */
export function wedgeFaces(w, h, l, { tile = 4 } = {}) {
  const hw = w / 2;
  const hl = l / 2;
  const p0 = [-hw, 0, hl];
  const p1 = [hw, 0, hl];
  const p2 = [-hw, 0, -hl];
  const p3 = [hw, 0, -hl];
  const p4 = [-hw, h, -hl];
  const p5 = [hw, h, -hl];
  const slope = Math.hypot(h, l);
  const reps = Math.max(1, Math.round(slope / 6));
  const topPos = [];
  const topUv = [];
  quad(topPos, topUv, p0, p1, p5, p4, [0, 0], [1, 0], [1, reps], [0, reps]);

  const sidePos = [];
  const sideUv = [];
  const t = 1 / tile;
  quad(sidePos, sideUv, p3, p2, p4, p5, [hw * t, 0], [-hw * t, 0], [-hw * t, h * t], [hw * t, h * t]);
  sidePos.push(...p0, ...p4, ...p2);
  sideUv.push(hl * t, 0, -hl * t, h * t, -hl * t, 0);
  sidePos.push(...p1, ...p3, ...p5);
  sideUv.push(hl * t, 0, -hl * t, 0, -hl * t, h * t);
  return { top: build(topPos, topUv), sides: build(sidePos, sideUv) };
}

/** Converts to non-indexed and bakes a transform, ready for merging. */
export function bake(geometry, matrix) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (matrix) g.applyMatrix4(matrix);
  return g;
}

/** Strips a geometry down to position plus a flat vertex colour (for neon meshes). */
export function colorize(geometry, color, intensity = 1) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
  const c = new THREE.Color(color).multiplyScalar(intensity);
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export function merge(geometries) {
  if (geometries.length === 0) return null;
  const merged = mergeGeometries(geometries, false);
  for (const g of geometries) g.dispose();
  return merged;
}

export function transform(x, y, z, yaw = 0) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(1, 1, 1),
  );
}

/** A thin bar from a to b (world points), used for glowing edge trims. */
export function bar(a, b, thickness) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const g = new THREE.BoxGeometry(thickness, thickness, len);
  const m = new THREE.Matrix4().lookAt(vb, va, new THREE.Vector3(0, 1, 0));
  if (Math.abs(vb.y - va.y) > len * 0.999) m.lookAt(vb, va, new THREE.Vector3(1, 0, 0));
  m.setPosition(va.clone().add(vb).multiplyScalar(0.5));
  return bake(g, m);
}

/** Glowing trims along the four top edges of a box (in box-local space, then transformed). */
export function boxTopTrims(w, h, l, matrix, thickness = 0.14, inset = 0.02) {
  const x = w / 2 + inset;
  const y = h / 2;
  const z = l / 2 + inset;
  const corners = [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]].map((p) => new THREE.Vector3(...p).applyMatrix4(matrix).toArray());
  return [0, 1, 2, 3].map((i) => bar(corners[i], corners[(i + 1) % 4], thickness));
}

/** A horizontal band of trims around a box at height yLocal (box-local, centre origin). */
export function boxBandTrims(w, l, yLocal, matrix, thickness = 0.1) {
  const x = w / 2 + 0.03;
  const z = l / 2 + 0.03;
  const corners = [[-x, yLocal, -z], [x, yLocal, -z], [x, yLocal, z], [-x, yLocal, z]].map((p) => new THREE.Vector3(...p).applyMatrix4(matrix).toArray());
  return [0, 1, 2, 3].map((i) => bar(corners[i], corners[(i + 1) % 4], thickness));
}
