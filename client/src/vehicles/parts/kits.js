import * as THREE from 'three';
import { KART_COLORS } from './bodies.js';
import { PartList, ball, box, build, planShape, sideProfile, strut } from './shapes.js';

// Class kits: the parts that make each vehicle class recognisable whatever body,
// spoiler or paint it wears. They are built in the Phantom's body space (the model
// scales the whole body group for bigger or smaller classes) and stay clear of the
// wheels and the pilot, like the bodies do.
//
// Each kit returns merged geometries for the trim, paint and glow materials.

const C = KART_COLORS;
const STEEL = '#3a4256';
const HAZARD = '#ffb347';
const RUST = '#7a5236';
const IRON = '#4b505c';
const BRASS = '#9a7a3a';

function result(paint, trim, glow) {
  return { paint: build(paint), trim: build(trim), glow: build(glow) };
}

// ------------------------------------------------------------------ Speedster

function speedster() {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  // Long, low splitter ahead of the nose with an accent edge.
  trim.add(planShape([[-0.78, -1.74], [0.78, -1.74], [0.66, -2.02], [-0.66, -2.02]], 0.03, -0.25), C.carbon);
  glow.add(box(1.2, 0.018, 0.03, 0, -0.215, -2.0), '#ffe14a', 2.2);
  // Rear diffuser with strakes.
  trim.add(box(0.92, 0.05, 0.32, 0, -0.27, 1.5), C.carbon);
  for (const x of [-0.36, -0.12, 0.12, 0.36]) trim.add(box(0.025, 0.12, 0.34, x, -0.21, 1.52), C.carbon);
  // Twin painted stabiliser fins.
  for (const s of [-1, 1]) {
    paint.paint(sideProfile([[0.98, 0.22], [1.42, 0.66], [1.62, 0.66], [1.5, 0.22]], 0.035, s * 0.43));
    trim.add(box(0.04, 0.03, 0.22, s * 0.43, 0.67, 1.52), C.carbon);
  }
  // Speed chevrons along the flanks.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const z = -0.22 + i * 0.2;
      glow.add(box(0.02, 0.03, 0.16, s * 0.47, 0.02 + i * 0.012, z, { yaw: s * 0.5 }), '#ffe14a', 2.2);
    }
  }
  return result(paint, trim, glow);
}

// ------------------------------------------------------------------ Bulldozer

function bulldozer() {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  // Ram blade: three curved strips, wider than the wheels, with hazard stripes.
  const bladeZ = -1.86;
  const strips = [
    { y: -0.2, h: 0.2, pitch: -0.35, dz: 0.06 },
    { y: 0.0, h: 0.22, pitch: 0, dz: 0 },
    { y: 0.21, h: 0.2, pitch: 0.38, dz: 0.06 },
  ];
  for (const st of strips) trim.add(box(2.1, st.h, 0.08, 0, st.y, bladeZ + st.dz, { pitch: st.pitch }), STEEL);
  for (const s of [-1, 1]) trim.add(box(0.08, 0.62, 0.22, s * 1.05, 0.0, bladeZ + 0.05), C.carbon);
  for (let i = 0; i < 6; i++) {
    const x = -0.85 + i * 0.34;
    trim.add(box(0.13, 0.2, 0.015, x, 0.0, bladeZ - 0.045, { roll: 0.6 }), i % 2 ? C.carbon : HAZARD);
  }
  trim.add(box(2.12, 0.035, 0.05, 0, -0.31, bladeZ + 0.1), C.chrome);
  // Hydraulic arms from the blade back to the chassis.
  for (const s of [-1, 1]) {
    trim.add(strut([s * 0.62, -0.05, bladeZ + 0.1], [s * 0.42, 0.02, -1.0], 0.05, 6), C.chrome);
    trim.add(strut([s * 0.62, -0.05, bladeZ + 0.1], [s * 0.5, -0.06, -1.25], 0.035, 6), C.carbon);
  }
  // Roll cage over the cockpit.
  const cage = [
    [[-0.42, 0.18, -0.55], [-0.34, 0.86, -0.25]], [[0.42, 0.18, -0.55], [0.34, 0.86, -0.25]],
    [[-0.34, 0.86, -0.25], [-0.36, 0.88, 0.32]], [[0.34, 0.86, -0.25], [0.36, 0.88, 0.32]],
    [[-0.36, 0.88, 0.32], [-0.44, 0.24, 0.66]], [[0.36, 0.88, 0.32], [0.44, 0.24, 0.66]],
    [[-0.34, 0.86, -0.25], [0.34, 0.86, -0.25]], [[-0.36, 0.88, 0.32], [0.36, 0.88, 0.32]],
  ];
  for (const [a, b] of cage) trim.add(strut(a, b, 0.035, 6), HAZARD);
  // Warning beacon on the cage and a tall exhaust stack.
  trim.add(box(0.14, 0.05, 0.1, 0, 0.9, 0.32), C.carbon);
  glow.add(box(0.1, 0.07, 0.07, 0, 0.95, 0.32), HAZARD, 2.4);
  trim.add(strut([0.5, 0.2, 0.92], [0.5, 1.02, 0.98], 0.06, 8), C.chrome);
  trim.add(strut([0.5, 1.02, 0.98], [0.5, 1.08, 1.06], 0.075, 8), C.carbon);
  // Heavy side skirts in paint.
  for (const s of [-1, 1]) paint.add(box(0.06, 0.2, 1.2, s * 0.5, -0.17, 0.0), '#ffffff', 0.85);
  return result(paint, trim, glow);
}

// ------------------------------------------------------------------ Hover Runner

function hover() {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  // Pylons out to the four thruster pods (the pods themselves replace the wheels).
  for (const s of [-1, 1]) {
    for (const z of [-0.92, 0.98]) {
      trim.add(strut([s * 0.34, -0.06, z], [s * 0.66, -0.26, z], 0.045, 6), C.carbon);
      trim.add(strut([s * 0.34, 0.06, z - 0.12], [s * 0.66, -0.2, z], 0.025, 5), C.chrome);
    }
  }
  // Twin tail fins and a rear thruster ring.
  for (const s of [-1, 1]) paint.paint(sideProfile([[1.0, 0.3], [1.38, 0.78], [1.56, 0.78], [1.48, 0.3]], 0.04, s * 0.3));
  const ring = new THREE.TorusGeometry(0.2, 0.04, 6, 18);
  ring.translate(0, 0.16, 1.6);
  trim.add(ring, C.carbon);
  glow.add(new THREE.CircleGeometry(0.17, 18).translate(0, 0.16, 1.61), C.accent, 2.4);
  // Glowing skirt along each side.
  for (const s of [-1, 1]) glow.add(box(0.03, 0.025, 1.5, s * 0.46, -0.2, 0.05), C.accent, 2);
  return result(paint, trim, glow);
}

/**
 * One thruster pod in place of a wheel: a nacelle with a glowing ring beneath. The
 * ring takes the colour of the equipped wheels' hub, so the wheels item still shows.
 */
export function buildHoverPod(item, radius) {
  const parts = new PartList();
  const glow = new PartList();
  parts.add(ball(0.24, 0, 0.02, 0, 1, [0.8, 0.5, 1.35]), STEEL);
  parts.add(box(0.36, 0.05, 0.5, 0, -0.04, 0), C.carbon);
  parts.add(ball(0.08, 0, 0.06, -0.3, 0, [1, 0.7, 1]), item.rim ?? C.carbon);
  const ring = new THREE.TorusGeometry(Math.max(0.16, radius), 0.03, 5, 18);
  ring.rotateX(Math.PI / 2);
  ring.translate(0, -0.1, 0);
  glow.add(ring, item.hub ?? C.accent, 2.6);
  glow.add(ball(0.11, 0, -0.1, 0, 1, [1, 0.3, 1]), item.hub ?? C.accent, 2);
  return { geometry: build(parts), glow: build(glow) };
}

// ------------------------------------------------------------------ Scrap Beast

function scrap() {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  // Mismatched armour plates bolted on at odd angles, with bolts and spikes.
  const plates = [
    { x: 0.49, y: 0.0, z: -0.15, w: 0.5, h: 0.3, roll: 0.06, yaw: 0.04, c: RUST },
    { x: 0.5, y: -0.06, z: 0.38, w: 0.42, h: 0.26, roll: -0.08, yaw: -0.03, c: IRON },
    { x: -0.49, y: -0.02, z: -0.05, w: 0.62, h: 0.32, roll: -0.05, yaw: -0.05, c: IRON },
    { x: -0.5, y: 0.02, z: 0.48, w: 0.34, h: 0.24, roll: 0.1, yaw: 0.06, c: BRASS },
  ];
  for (const p of plates) {
    trim.add(box(0.04, p.h, p.w, p.x, p.y, p.z, { yaw: p.yaw, roll: p.roll }), p.c);
    for (const dz of [-p.w / 2 + 0.06, p.w / 2 - 0.06]) {
      trim.add(ball(0.022, p.x + Math.sign(p.x) * 0.025, p.y + p.h * 0.32, p.z + dz), C.chrome);
    }
    const tip = Math.sign(p.x) * 0.2;
    trim.add(strut([p.x, p.y, p.z], [p.x + tip, p.y + 0.02, p.z], 0.03, 4), C.chrome);
  }
  // Grille cage over the nose.
  for (let i = 0; i < 5; i++) {
    const x = -0.28 + i * 0.14;
    trim.add(strut([x, -0.22, -1.72], [x, 0.16, -1.5], 0.022, 5), IRON);
  }
  trim.add(strut([-0.34, 0.16, -1.5], [0.34, 0.16, -1.5], 0.028, 5), IRON);
  trim.add(strut([-0.34, -0.22, -1.72], [0.34, -0.22, -1.72], 0.028, 5), IRON);
  // Twin smokestacks behind the pilot, sooty tops.
  for (const s of [-1, 1]) {
    trim.add(strut([s * 0.26, 0.3, 0.72], [s * 0.3, 1.0, 0.86], 0.07, 8), IRON);
    trim.add(strut([s * 0.3, 1.0, 0.86], [s * 0.31, 1.06, 0.88], 0.09, 8), C.carbon);
  }
  // A painted scrap scoop on top, and a tow hook.
  paint.add(box(0.36, 0.1, 0.5, 0, 0.36, 0.95, { pitch: 0.12 }), '#ffffff', 0.8);
  trim.add(box(0.1, 0.08, 0.22, 0, -0.15, 1.7), IRON);
  glow.add(box(0.26, 0.035, 0.03, 0, 0.18, -1.52), '#ff5a2e', 2.2);
  return result(paint, trim, glow);
}

const KITS = { speedster, bulldozer, hover, scrap };

/** The kit for a class (null for the Phantom, which is the plain kart). */
export function buildKit(kit) {
  const make = KITS[kit];
  return make ? make() : null;
}
