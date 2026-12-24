import * as THREE from 'three';

// Boost trail colours from a trail cosmetic: the exhaust glow (material colours) and
// the flame particles (raw 0..1 values, the way the particle pools take them).

const raw = (hex) => {
  const c = new THREE.Color();
  c.setStyle(hex, THREE.LinearSRGBColorSpace);
  return { r: c.r, g: c.g, b: c.b };
};

export function trailColors(item) {
  return {
    rainbow: !!item.rainbow,
    boost: new THREE.Color(item.boost),
    nitro: new THREE.Color(item.nitro),
    boostRaw: raw(item.boost),
    nitroRaw: raw(item.nitro),
  };
}

const hsl = new THREE.Color();

/**
 * Flame particle colour for a trail: `out` gets r, g, b. Rainbow trails cycle hue
 * over time and scatter it per particle.
 */
export function flameColor(trail, nitro, time, jitter, out) {
  if (trail.rainbow) {
    hsl.setHSL((time * 0.45 + jitter * 0.35) % 1, 1, nitro ? 0.72 : 0.6, THREE.LinearSRGBColorSpace);
    out.r = hsl.r;
    out.g = hsl.g;
    out.b = hsl.b;
    return out;
  }
  const c = nitro ? trail.nitroRaw : trail.boostRaw;
  out.r = c.r;
  out.g = c.g;
  out.b = c.b;
  return out;
}

/** Exhaust glow colour (material colour) for a trail at a brightness. */
export function exhaustColor(trail, nitro, time, scale, out) {
  if (trail.rainbow) return out.setHSL((time * 0.45) % 1, 1, 0.6).multiplyScalar(scale);
  return out.copy(nitro ? trail.nitro : trail.boost).multiplyScalar(scale);
}
