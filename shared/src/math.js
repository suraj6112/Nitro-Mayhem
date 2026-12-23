// Small vector and quaternion helpers for plain {x, y, z} objects.
// Shared code avoids Three.js so the same rules can run on the server.

export const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });

export function set(out, x, y, z) {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

export function copy(out, a) {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
}

export function add(a, b, out = v3()) {
  return set(out, a.x + b.x, a.y + b.y, a.z + b.z);
}

export function sub(a, b, out = v3()) {
  return set(out, a.x - b.x, a.y - b.y, a.z - b.z);
}

export function scale(a, s, out = v3()) {
  return set(out, a.x * s, a.y * s, a.z * s);
}

/** out = a + b * s */
export function addScaled(a, b, s, out = v3()) {
  return set(out, a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
}

export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

export function cross(a, b, out = v3()) {
  return set(out, a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}

export const length = (a) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);

export function normalize(a, out = v3()) {
  const l = length(a);
  if (l < 1e-9) return set(out, 0, 0, 0);
  return scale(a, 1 / l, out);
}

/** Removes the component of `a` along unit vector `n`. */
export function projectOnPlane(a, n, out = v3()) {
  const d = dot(a, n);
  return set(out, a.x - n.x * d, a.y - n.y * d, a.z - n.z * d);
}

/** Rotates vector v by unit quaternion q. */
export function rotate(q, v, out = v3()) {
  const { x: qx, y: qy, z: qz, w: qw } = q;
  const { x, y, z } = v;
  const ix = qw * x + qy * z - qz * y;
  const iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x;
  const iw = -qx * x - qy * y - qz * z;
  return set(
    out,
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  );
}

export const quatFromYaw = (yaw) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

/** Yaw of a direction where yaw 0 faces -Z and positive yaw turns left (towards -X). */
export const yawFromDirection = (dx, dz) => Math.atan2(-dx, -dz);

/** Rotates (x, z) around the Y axis by yaw, matching quatFromYaw. */
export function rotateXZ(x, z, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);

/** Frame-rate independent exponential approach towards target. */
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));

export function moveTowards(current, target, maxDelta) {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

/** Deterministic seeded random generator (mulberry32). Returns a function giving [0, 1). */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Wraps an angle to (-PI, PI]. */
export function wrapAngle(a) {
  const TWO_PI = Math.PI * 2;
  let r = a % TWO_PI;
  if (r <= -Math.PI) r += TWO_PI;
  else if (r > Math.PI) r -= TWO_PI;
  return r;
}

/** Squared horizontal distance between two {x, z} points. */
export const distSqXZ = (a, b) => (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z);

/** Squared distance from point p to segment ab in the XZ plane, and the segment parameter. */
export function segmentDistSqXZ(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = dx * dx + dz * dz;
  let t = len > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / len : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + dx * t - px;
  const cz = az + dz * t - pz;
  return cx * cx + cz * cz;
}
