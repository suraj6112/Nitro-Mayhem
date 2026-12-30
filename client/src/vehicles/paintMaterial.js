import * as THREE from 'three';
import { getQuality } from '../rendering/quality.js';

// The kart paint: a physical material with a finish (gloss, metallic, matte, chrome,
// neon) and a decal pattern drawn in the shader from the model's own coordinates, so
// decals need no textures or UVs and follow every body's shape. Gloss, metallic and neon
// paint carry a clear lacquer coat on presets that allow it. All paint materials share
// one shader program; the decal is a uniform.

export const FINISHES = {
  gloss: { roughness: 0.36, metalness: 0.05, envMapIntensity: 1, emissive: 0.05, clearcoat: 1, clearcoatRoughness: 0.05 },
  metallic: { roughness: 0.3, metalness: 0.7, envMapIntensity: 1.1, emissive: 0.04, clearcoat: 1, clearcoatRoughness: 0.08 },
  matte: { roughness: 0.78, metalness: 0.02, envMapIntensity: 0.6, emissive: 0.04, clearcoat: 0, clearcoatRoughness: 0 },
  chrome: { roughness: 0.08, metalness: 1, envMapIntensity: 1.1, emissive: 0, clearcoat: 0, clearcoatRoughness: 0 },
  neon: { roughness: 0.42, metalness: 0.05, envMapIntensity: 0.8, emissive: 0.6, clearcoat: 0.6, clearcoatRoughness: 0.12 },
};

export const DECAL_PATTERNS = { none: 0, stripes: 1, checker: 2, bolt: 3, flames: 4, claws: 5, circuit: 6 };

const VERTEX_HEAD = /* glsl */ `
varying vec3 vObj;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vObj;
uniform int uDecal;
uniform vec3 uDecalColor;
uniform float uDecalGlow;

float kdLine(float d, float halfWidth) {
  float w = fwidth(d) + 0.002;
  return 1.0 - smoothstep(halfWidth - w, halfWidth + w, abs(d));
}

float kdHash(vec2 c) {
  return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453);
}

// Returns the decal colour (rgb) and coverage (a) at object-space point p with face normal n.
vec4 kartDecal(vec3 p, vec3 n) {
  float top = step(0.35, n.y);
  float side = step(0.55, abs(n.x));
  if (uDecal == 1) {
    // Twin racing stripes over every upward face.
    return vec4(uDecalColor, kdLine(abs(p.x) - 0.1, 0.04) * top);
  }
  if (uDecal == 2) {
    // A chequered band across the engine cover.
    vec2 cell = floor(p.xz / 0.11);
    float odd = mod(cell.x + cell.y, 2.0);
    float band = step(0.42, p.z) * step(p.z, 1.32);
    return vec4(uDecalColor, odd * band * top);
  }
  if (uDecal == 3) {
    // A lightning bolt down each flank, thick at the nose and thin at the tail.
    float t = clamp((p.z + 1.3) / 2.6, 0.0, 1.0);
    float zig = abs(fract(p.z * 1.25) - 0.5) * 2.0;
    float y0 = 0.02 + (zig - 0.5) * 0.16;
    float inside = step(-1.3, p.z) * step(p.z, 1.3);
    return vec4(uDecalColor, kdLine(p.y - y0, mix(0.045, 0.012, t)) * side * inside);
  }
  if (uDecal == 4) {
    // Flames licking back from the nose: yellow core, red tips.
    float across = top > 0.5 ? p.x : p.y * 1.6 + sign(p.x) * 0.2;
    float len = 0.42 + 0.26 * abs(sin(across * 11.0)) + 0.1 * sin(across * 29.0);
    float u = (p.z + 1.85) / 1.7;
    float cover = 1.0 - smoothstep(len - 0.01, len + 0.01, u);
    float edge = smoothstep(len - 0.16, len - 0.02, u);
    return vec4(mix(uDecalColor, vec3(1.0, 0.16, 0.04), edge), cover * max(top, side));
  }
  if (uDecal == 5) {
    // Three slashes torn along each side.
    float m = 0.0;
    for (int k = 0; k < 3; k++) {
      float t = (p.z + 0.75 - float(k) * 0.12) / 1.25;
      float y0 = 0.18 - t * 0.3 - float(k) * 0.035;
      float taper = sin(clamp(t, 0.0, 1.0) * 3.14159);
      m = max(m, kdLine(p.y - y0, 0.024 * taper) * step(0.0, t) * step(t, 1.0));
    }
    return vec4(uDecalColor, m * side);
  }
  if (uDecal == 6) {
    // Circuit traces: a grid of runs and pads, picked per cell.
    vec2 uv = top > 0.5 ? p.xz : (side > 0.5 ? p.zy : p.xy);
    vec2 g = uv / 0.2;
    vec2 cell = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = kdHash(cell);
    float m = 0.0;
    if (h > 0.35) m = max(m, kdLine(f.y, 0.05));
    if (fract(h * 7.31) > 0.6) m = max(m, kdLine(f.x, 0.05));
    if (h > 0.82) m = max(m, 1.0 - smoothstep(0.12, 0.16, length(f)));
    return vec4(uDecalColor, m);
  }
  return vec4(0.0);
}
`;

function onBeforeCompile(shader) {
  Object.assign(shader.uniforms, this.userData.decal);
  shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace(
    '#include <begin_vertex>',
    '#include <begin_vertex>\n  vObj = transformed;',
  );
  shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader
    .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
  vec3 kdNormal = normalize(cross(dFdx(vObj), dFdy(vObj)));
  vec4 kd = uDecal == 0 ? vec4(0.0) : kartDecal(vObj, kdNormal);
  diffuseColor.rgb = mix(diffuseColor.rgb, kd.rgb * vColor.rgb, kd.a);`)
    .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
  totalEmissiveRadiance += kd.rgb * kd.a * uDecalGlow;`);
}

/** The lacquer coat for a finish on the current preset (none where the preset saves it). */
function applyClearcoat(mat, f, preset = getQuality()) {
  const on = !preset || preset.clearcoat;
  mat.clearcoat = on ? f.clearcoat : 0;
  mat.clearcoatRoughness = f.clearcoatRoughness;
}

/** A new paint material. Each kart owns one; dispose it with the kart. */
export function createPaintMaterial({ color = '#ff6a1a', finish = 'gloss', decal = null, envMap = null } = {}) {
  const mat = new THREE.MeshPhysicalMaterial({ color, emissive: color, vertexColors: true });
  mat.envMap = envMap;
  mat.userData.decal = {
    uDecal: { value: 0 },
    uDecalColor: { value: new THREE.Color('#ffffff') },
    uDecalGlow: { value: 0 },
  };
  // The renderer calls this when the graphics preset changes.
  mat.userData.applyQuality = (preset) => applyClearcoat(mat, FINISHES[mat.userData.finish] ?? FINISHES.gloss, preset);
  mat.onBeforeCompile = onBeforeCompile;
  mat.customProgramCacheKey = () => 'kart-paint-2';
  setPaint(mat, { color, finish, decal });
  return mat;
}

/**
 * Changes a paint material's colour, finish and decal in place (no shader rebuild).
 * Returns the finish's base emissive intensity.
 */
export function setPaint(mat, { color, finish, decal }) {
  const f = FINISHES[finish] ?? FINISHES.gloss;
  if (color) {
    mat.color.set(color);
    mat.emissive.set(color);
  }
  mat.roughness = f.roughness;
  mat.metalness = f.metalness;
  mat.envMapIntensity = f.envMapIntensity;
  mat.emissiveIntensity = f.emissive;
  mat.userData.baseEmissive = f.emissive;
  mat.userData.finish = FINISHES[finish] ? finish : 'gloss';
  applyClearcoat(mat, f);
  const u = mat.userData.decal;
  u.uDecal.value = DECAL_PATTERNS[decal?.pattern] ?? 0;
  u.uDecalColor.value.set(decal?.color ?? '#ffffff');
  u.uDecalGlow.value = decal?.glow ? 1.6 : 0;
  return f.emissive;
}
