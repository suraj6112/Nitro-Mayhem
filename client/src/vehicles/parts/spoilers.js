import * as THREE from 'three';
import { PartList, box, build, disc, planShape, sideProfile, strut } from './shapes.js';
import { KART_COLORS as C } from './bodies.js';

// Rear wings. Each is drawn on the Phantom's engine cover; the body's `mount`
// ({ y, z, w }) moves it up or down, back or forward and scales its width to fit.

function twinDeck(paint, trim, glow) {
  paint.paint(sideProfile([[1.1, 0.88], [1.46, 0.95], [1.62, 0.9], [1.6, 0.86], [1.16, 0.82]], 1.62));
  trim.add(sideProfile([[1.3, 0.76], [1.6, 0.8], [1.66, 0.75], [1.34, 0.72]], 1.6), C.accent);
  for (const s of [-1, 1]) {
    trim.add(sideProfile([[1.02, 0.6], [1.7, 0.64], [1.74, 1.0], [1.12, 0.98]], 0.035, s * 0.82), C.carbon);
    trim.add(strut([s * 0.18, 0.38, 1.02], [s * 0.18, 0.9, 1.36], 0.03), C.carbon);
    glow.add(box(0.012, 0.3, 0.025, s * 0.84, 0.8, 1.73), C.accent, 1.8);
  }
}

function ducktail(paint, trim, glow) {
  // A wedge rising out of the deck, ending in a sharp lip.
  paint.paint(sideProfile([[0.96, 0.3], [1.1, 0.4], [1.4, 0.46], [1.5, 0.56], [1.46, 0.3]], 0.86));
  trim.add(box(0.84, 0.03, 0.03, 0, 0.555, 1.495), C.carbon);
  glow.add(box(0.7, 0.02, 0.02, 0, 0.545, 1.515), C.accent, 1.8);
}

function swanNeck(paint, trim, glow) {
  // One wide blade hung from goose-neck struts that loop over it.
  paint.paint(sideProfile([[1.18, 0.98], [1.5, 1.04], [1.72, 1.0], [1.7, 0.95], [1.24, 0.93]], 1.5));
  for (const s of [-1, 1]) {
    const x = s * 0.24;
    trim.add(strut([x, 0.38, 0.98], [x, 1.14, 1.2], 0.028), C.carbon);
    trim.add(strut([x, 1.14, 1.2], [x, 1.04, 1.44], 0.028), C.carbon);
    trim.add(sideProfile([[1.16, 0.88], [1.74, 0.9], [1.76, 1.08], [1.22, 1.06]], 0.03, s * 0.76), C.carbon);
    glow.add(box(0.01, 0.16, 0.022, s * 0.78, 0.98, 1.76), C.accent, 1.8);
  }
  glow.add(box(1.4, 0.015, 0.02, 0, 0.99, 1.715), C.accent, 1.6);
}

function finBlade(paint, trim, glow) {
  // A towering central fin with a low winglet through it.
  paint.paint(sideProfile([[0.62, 0.36], [1.42, 1.08], [1.66, 1.08], [1.6, 0.34]], 0.05));
  trim.add(planShape([[-0.62, 1.34], [0.62, 1.34], [0.66, 1.62], [-0.66, 1.62]], 0.035, 0.62), C.carbon);
  for (const s of [-1, 1]) trim.add(box(0.03, 0.14, 0.3, s * 0.64, 0.64, 1.48), C.carbon);
  const edge = strut([0, 0.38, 0.64], [0, 1.08, 1.42], 0.016, 4);
  glow.add(edge, C.accent, 1.8);
  glow.add(box(0.06, 0.02, 0.24, 0, 1.09, 1.54), C.accent, 1.8);
}

function jetWing(paint, trim, glow) {
  // A wide wing on twin pylons, a thruster pod on each tip.
  paint.paint(sideProfile([[1.14, 0.84], [1.46, 0.9], [1.64, 0.86], [1.62, 0.82], [1.2, 0.79]], 1.5));
  for (const s of [-1, 1]) {
    trim.add(sideProfile([[0.98, 0.38], [1.18, 0.38], [1.4, 0.82], [1.24, 0.82]], 0.05, s * 0.3), C.carbon);
    const pod = new THREE.CylinderGeometry(0.085, 0.11, 0.6, 8);
    pod.rotateX(Math.PI / 2);
    pod.translate(s * 0.82, 0.84, 1.42);
    trim.add(pod, C.metal);
    const cone = new THREE.ConeGeometry(0.085, 0.16, 8);
    cone.rotateX(-Math.PI / 2);
    cone.translate(s * 0.82, 0.84, 1.04);
    trim.add(cone, C.chrome);
    glow.add(disc(0.075, s * 0.82, 0.84, 1.725, 'z', 10, 0.02), C.accent, 2.2);
  }
}

const SPOILERS = {
  'twin-deck': twinDeck,
  'clean-tail': () => {},
  ducktail,
  'swan-neck': swanNeck,
  'fin-blade': finBlade,
  'jet-wing': jetWing,
};

/** Builds a spoiler for a body mount. Returns { paint, trim, glow } geometries. */
export function buildSpoiler(id, mount) {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  (SPOILERS[id] ?? twinDeck)(paint, trim, glow);
  const m = new THREE.Matrix4().makeScale(mount.w, 1, 1).setPosition(0, mount.y, mount.z);
  const out = { paint: build(paint), trim: build(trim), glow: build(glow) };
  for (const g of Object.values(out)) g.applyMatrix4(m);
  return out;
}

