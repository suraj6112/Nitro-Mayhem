import * as THREE from 'three';
import { PartList, ball, box, build, disc, strut, transform } from './shapes.js';
import { KART_COLORS as C } from './bodies.js';

// Robot pilots. The torso and arms are part of the kart's trim mesh; the head is built
// in its own frame (the neck pivot at 0, 0.62, 0.12) so it can look into turns.

/** Torso, shoulders and arms reaching to the steering wheel. */
export function buildTorso(driver) {
  const t = new PartList();
  const torso = new THREE.CapsuleGeometry(0.16, 0.16, 2, 8);
  torso.applyMatrix4(new THREE.Matrix4().makeRotationX(-0.25).setPosition(0, 0.36, 0.14));
  t.add(torso, driver.body);
  t.add(new THREE.CapsuleGeometry(0.07, 0.3, 2, 6).rotateZ(Math.PI / 2).applyMatrix4(transform(0, 0.5, 0.16)), driver.joint);
  t.add(box(0.22, 0.08, 0.12, 0, 0.42, -0.02, { pitch: -0.25 }), driver.head === 'cube' ? C.accent : driver.eye, 0.9);
  for (const s of [-1, 1]) {
    const shoulder = [s * 0.22, 0.5, 0.15];
    const elbow = [s * 0.27, 0.33, -0.08];
    const hand = [s * 0.13, 0.33, -0.33];
    t.add(strut(shoulder, elbow, 0.045, 6), driver.body);
    t.add(strut(elbow, hand, 0.038, 6), driver.body);
    t.add(ball(0.05, ...elbow), driver.joint);
    t.add(ball(0.045, ...hand), driver.joint);
  }
  t.add(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 6).applyMatrix4(transform(0, 0.6, 0.12)), driver.joint);
  return build(t);
}

const HEADS = {
  dome(trim, glow, d) {
    trim.add(ball(0.2, 0, 0.13, 0, 2, [1, 0.94, 1.1]), d.body);
    trim.add(box(0.05, 0.05, 0.36, 0, 0.32, 0.02), C.accent, 0.9);
    for (const s of [-1, 1]) trim.add(box(0.06, 0.1, 0.12, s * 0.2, 0.12, 0.02), d.joint);
    trim.add(strut([0.12, 0.25, 0.08], [0.15, 0.47, 0.14], 0.01, 4), C.chrome);
    glow.add(box(0.3, 0.075, 0.08, 0, 0.13, -0.19, { pitch: -0.1 }), d.eye, 1.5);
    glow.add(ball(0.03, 0.15, 0.48, 0.14), '#ff2bd6', 2.2);
  },
  cyclops(trim, glow, d) {
    trim.add(ball(0.19, 0, 0.14, 0, 2, [1.05, 1, 1]), d.body);
    const socket = new THREE.TorusGeometry(0.105, 0.025, 5, 14);
    socket.translate(0, 0.14, -0.18);
    trim.add(socket, C.chrome);
    trim.add(disc(0.1, 0, 0.14, -0.172, 'z', 14, 0.02), '#0b0e18');
    glow.add(disc(0.055, 0, 0.14, -0.186, 'z', 12, 0.02), d.eye, 2.2);
    for (const s of [-1, 1]) trim.add(disc(0.045, s * 0.19, 0.12, 0, 'x', 8, 0.05), d.joint);
    trim.add(box(0.12, 0.025, 0.04, 0, 0.0, -0.165), d.joint);
  },
  cube(trim, glow, d) {
    trim.add(box(0.36, 0.3, 0.32, 0, 0.14, 0), d.body);
    trim.add(box(0.28, 0.17, 0.02, 0, 0.15, -0.16), d.eye);
    for (const s of [-1, 1]) {
      glow.add(box(0.06, 0.06, 0.02, s * 0.07, 0.17, -0.172), C.accent, 2);
      trim.add(strut([s * 0.18, 0.2, 0], [s * 0.3, 0.42, 0.02], 0.012, 4), C.chrome);
      glow.add(ball(0.03, s * 0.3, 0.43, 0.02), '#ff2bd6', 2.2);
    }
    glow.add(box(0.12, 0.02, 0.02, 0, 0.09, -0.172), C.accent, 1.6);
  },
  ace(trim, glow, d) {
    trim.add(ball(0.2, 0, 0.12, 0.01, 2, [1, 0.92, 1.12]), d.body);
    const strap = new THREE.TorusGeometry(0.2, 0.022, 4, 16);
    strap.rotateX(Math.PI / 2);
    strap.scale(1.02, 1, 1.12);
    strap.translate(0, 0.17, 0.01);
    trim.add(strap, d.joint);
    for (const s of [-1, 1]) {
      const rim = new THREE.TorusGeometry(0.058, 0.018, 4, 12);
      rim.translate(s * 0.085, 0.17, -0.2);
      trim.add(rim, C.chrome);
      glow.add(disc(0.05, s * 0.085, 0.17, -0.2, 'z', 12, 0.02), d.eye, 1.8);
      trim.add(box(0.05, 0.12, 0.14, s * 0.19, 0.05, 0.03), d.joint);
    }
    trim.add(box(0.12, 0.05, 0.06, 0, 0.02, -0.19), C.metal);
  },
  grim(trim, glow, d) {
    trim.add(ball(0.2, 0, 0.13, 0, 1, [0.95, 1.05, 1.1]), d.body);
    trim.add(box(0.22, 0.07, 0.12, 0, -0.02, -0.12), d.joint);
    for (const s of [-1, 1]) {
      glow.add(box(0.09, 0.03, 0.02, s * 0.075, 0.16, -0.205, { roll: s * 0.35 }), d.eye, 2.6);
      const horn = new THREE.ConeGeometry(0.035, 0.16, 5);
      horn.rotateZ(-s * 0.5);
      horn.translate(s * 0.15, 0.33, 0.02);
      trim.add(horn, C.metal);
    }
    for (let i = -1; i <= 1; i++) trim.add(box(0.025, 0.04, 0.02, i * 0.05, -0.02, -0.185), C.chrome);
  },
  crown(trim, glow, d) {
    trim.add(ball(0.2, 0, 0.13, 0, 2, [1, 0.94, 1.1]), d.body);
    glow.add(box(0.3, 0.075, 0.08, 0, 0.13, -0.19, { pitch: -0.1 }), d.eye, 1.5);
    const band = new THREE.CylinderGeometry(0.13, 0.14, 0.06, 10, 1, true);
    band.translate(0, 0.32, 0.01);
    trim.add(band, '#ffd75a');
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.ConeGeometry(0.035, 0.1, 4);
      spike.translate(Math.sin(a) * 0.12, 0.4, Math.cos(a) * 0.12 + 0.01);
      trim.add(spike, '#ffd75a');
      glow.add(ball(0.02, Math.sin(a) * 0.135, 0.33, Math.cos(a) * 0.135 + 0.01), i % 2 ? '#ff2b6b' : '#19e3ff', 2);
    }
  },
};

/** Head geometry in the neck pivot's frame: { trim, glow }. */
export function buildHead(driver) {
  const trim = new PartList();
  const glow = new PartList();
  (HEADS[driver.head] ?? HEADS.dome)(trim, glow, driver);
  return { trim: build(trim), glow: build(glow) };
}
