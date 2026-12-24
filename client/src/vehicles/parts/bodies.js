import * as THREE from 'three';
import { PartList, ball, box, build, disc, loft, planShape, sideProfile, strut } from './shapes.js';

// Kart bodies. All of them sit on the same chassis (cockpit, undertray, suspension,
// steering) and keep clear of the wheels and the pilot, so they only change the look.
//
// Each body returns merged geometries for its materials (paint, trim, glow, tail lights,
// exhaust nozzles), where its exhaust flames start, and `mount`: where a spoiler sits,
// as an offset from the Phantom's deck (spoilers are drawn for the Phantom).

export const KART_COLORS = {
  accent: '#19e3ff',
  dark: '#151b30',
  carbon: '#0c1020',
  chrome: '#b4bfd6',
  metal: '#2c3346',
  headlight: '#e9fbff',
  amber: '#ffb347',
};
const C = KART_COLORS;

// Lower body panels get a darker shade of the paint, the middle band a little less.
const shade = (y) => (y < -0.06 ? 0.42 : y < 0.02 ? 0.7 : 1);

/**
 * Parts shared by every body: cockpit tub, seat, undertray, suspension and steering.
 * Built in body space: the model scales the body group by the class's scale, so the
 * wheel positions are divided by it here.
 */
export function buildChassis(cfg) {
  const s = cfg.model?.scale ?? 1;
  const t = new PartList();
  t.add(loft([
    { z: -0.42, hw: 0.27, bottom: 0.12, top: 0.2 },
    { z: 0.36, hw: 0.31, bottom: 0.1, top: 0.19 },
  ], { seg: 2 }), C.carbon);
  t.add(box(0.5, 0.34, 0.08, 0, 0.3, 0.38, { pitch: -0.18 }), C.dark);
  t.add(box(1.0, 0.04, 2.7, 0, -0.29, -0.05), C.carbon);
  // Suspension: upper and lower arms to every wheel hub.
  const wc = cfg.wheels;
  const hubY = (wc.y - cfg.suspension.restLength * 0.6) / s;
  // Hover pods hang from their own pylons (see kits.js); wheels get wishbones.
  const arms = !cfg.model?.hover;
  for (const zw of arms ? [wc.zFront, wc.zRear] : []) {
    const z = zw / s;
    for (const side of [-1, 1]) {
      const hx = side * (wc.x - wc.width * 0.45) / s;
      const inner = side * 0.38;
      t.add(strut([inner, 0.0, z - 0.14], [hx, hubY + 0.08, z], 0.022), C.carbon);
      t.add(strut([inner, 0.0, z + 0.14], [hx, hubY + 0.08, z], 0.022), C.carbon);
      t.add(strut([inner, -0.2, z], [hx, hubY - 0.06, z], 0.026), C.carbon);
    }
  }
  // Steering wheel and column.
  t.add(new THREE.TorusGeometry(0.14, 0.022, 4, 14).applyMatrix4(new THREE.Matrix4().makeRotationX(-0.45).setPosition(0, 0.33, -0.36)), C.carbon);
  t.add(strut([0, 0.3, -0.33], [0, 0.17, -0.6], 0.022), C.carbon);
  return build(t);
}

function mirrors(t, x = 0.46, y = 0.32, z = -0.52, round = false) {
  for (const s of [-1, 1]) {
    t.add(strut([s * (x - 0.12), y - 0.12, z + 0.02], [s * x, y, z], 0.015), C.carbon);
    if (round) {
      t.add(ball(0.055, s * (x + 0.02), y, z - 0.01, 1, [1, 0.8, 0.6]), C.chrome);
    } else {
      t.add(box(0.13, 0.07, 0.05, s * (x + 0.02), y + 0.01, z - 0.01), C.carbon);
      t.add(box(0.11, 0.05, 0.01, s * (x + 0.02), y + 0.01, z + 0.018), C.chrome);
    }
  }
}

function result({ paint, trim, glow, tail, exhaust, exhausts, mount }) {
  return {
    paint: build(paint),
    trim: build(trim),
    glow: build(glow),
    tail: build(tail),
    exhaust: build(exhaust),
    exhausts: exhausts.map((p) => new THREE.Vector3(...p)),
    mount,
  };
}

// ------------------------------------------------------------------ Phantom

function phantom() {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  const tail = new PartList();
  const exhaust = new PartList();
  paint.paint(loft([
    { z: -1.66, hw: 0.1, bottom: -0.13, top: -0.03 },
    { z: -1.45, hw: 0.22, bottom: -0.19, top: 0.06 },
    { z: -1.05, hw: 0.3, bottom: -0.24, top: 0.14 },
    { z: -0.62, hw: 0.36, bottom: -0.26, top: 0.24 },
    { z: -0.4, hw: 0.4, bottom: -0.27, top: 0.2 },
    { z: 0.2, hw: 0.43, bottom: -0.27, top: 0.15 },
    { z: 0.42, hw: 0.44, bottom: -0.27, top: 0.42 },
    { z: 0.9, hw: 0.41, bottom: -0.26, top: 0.39 },
    { z: 1.3, hw: 0.35, bottom: -0.22, top: 0.25 },
    { z: 1.5, hw: 0.28, bottom: -0.18, top: 0.1 },
  ], { shade }));
  for (const s of [-1, 1]) {
    paint.paint(loft([
      { z: -0.5, hw: 0.08, bottom: -0.2, top: -0.02 },
      { z: -0.42, hw: 0.17, bottom: -0.25, top: 0.11 },
      { z: 0.1, hw: 0.19, bottom: -0.26, top: 0.14 },
      { z: 0.48, hw: 0.14, bottom: -0.24, top: 0.06 },
      { z: 0.6, hw: 0.06, bottom: -0.2, top: -0.04 },
    ], { x: s * 0.6, shade }));
  }
  // Shark fin along the engine cover.
  paint.paint(sideProfile([[0.46, 0.4], [0.58, 0.64], [1.24, 0.52], [1.3, 0.34]], 0.04));

  for (const x of [-0.3, -0.1, 0.1, 0.3]) trim.add(box(0.025, 0.14, 0.28, x, -0.2, 1.45), C.carbon);
  // Front wing: swept main plane with endplates and an accent flap.
  trim.add(planShape([[-0.98, -1.5], [0.98, -1.5], [0.98, -1.7], [0.42, -1.8], [-0.42, -1.8], [-0.98, -1.7]], 0.045, -0.2), C.carbon);
  trim.add(planShape([[-0.96, -1.54], [0.96, -1.54], [0.96, -1.62], [-0.96, -1.62]], 0.03, -0.14), C.accent);
  for (const s of [-1, 1]) trim.add(sideProfile([[-1.82, -0.22], [-1.48, -0.22], [-1.5, -0.02], [-1.74, -0.06]], 0.035, s * 0.995), C.carbon);
  for (const s of [-1, 1]) trim.add(box(0.25, 0.2, 0.03, s * 0.6, -0.05, -0.435), C.carbon);
  // Roll hoop behind the pilot.
  const hoop = new THREE.TorusGeometry(0.27, 0.035, 5, 12, Math.PI);
  trim.add(hoop.applyMatrix4(new THREE.Matrix4().makeRotationX(-0.12).setPosition(0, 0.42, 0.44)), C.chrome);
  // Engine: side vents and up-swept exhausts.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) trim.add(box(0.02, 0.05, 0.12, s * 0.43, 0.22, 0.62 + i * 0.13), C.carbon);
    trim.add(strut([s * 0.2, 0.16, 1.28], [s * 0.24, 0.3, 1.62], 0.07, 7), C.chrome);
  }
  mirrors(trim);

  for (const s of [-1, 1]) {
    glow.add(box(0.2, 0.045, 0.05, s * 0.19, 0.02, -1.42, { yaw: s * 0.35 }), C.headlight, 2.4);
    glow.add(box(0.03, 0.025, 0.86, s * 0.79, 0.12, 0.05), C.accent, 2);
  }
  glow.add(box(0.04, 0.02, 0.62, 0, 0.6, 0.9, { pitch: 0.17 }), C.accent, 1.6);

  tail.push(box(0.5, 0.05, 0.03, 0, 0.08, 1.505));
  for (const s of [-1, 1]) tail.push(box(0.08, 0.05, 0.03, s * 0.3, 0.02, 1.47));
  for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8);
    g.rotateX(Math.PI / 2 - 0.4);
    g.translate(s * 0.242, 0.305, 1.635);
    exhaust.push(g);
  }
  return result({
    paint, trim, glow, tail, exhaust,
    exhausts: [[-0.245, 0.31, 1.68], [0.245, 0.31, 1.68]],
    mount: { y: 0, z: 0, w: 1 },
  });
}

// ------------------------------------------------------------------ Razor

function razor() {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  const tail = new PartList();
  const exhaust = new PartList();
  // A flat, faceted wedge: square corners, one segment per corner.
  paint.paint(loft([
    { z: -1.82, hw: 0.4, bottom: -0.2, top: -0.14, round: 0.3 },
    { z: -1.45, hw: 0.5, bottom: -0.24, top: -0.06, round: 0.3 },
    { z: -0.95, hw: 0.5, bottom: -0.26, top: 0.04, round: 0.3 },
    { z: -0.45, hw: 0.46, bottom: -0.27, top: 0.15, round: 0.3 },
    { z: 0.35, hw: 0.46, bottom: -0.27, top: 0.17, round: 0.3 },
    { z: 0.45, hw: 0.5, bottom: -0.27, top: 0.31, round: 0.3 },
    { z: 1.2, hw: 0.5, bottom: -0.25, top: 0.29, round: 0.3 },
    { z: 1.55, hw: 0.46, bottom: -0.2, top: 0.16, round: 0.3 },
    { z: 1.64, hw: 0.4, bottom: -0.16, top: 0.06, round: 0.3 },
  ], { seg: 1, shade }));
  // Side blades between the wheels.
  for (const s of [-1, 1]) {
    paint.paint(loft([
      { z: -0.52, hw: 0.05, bottom: -0.22, top: -0.13, round: 0.2 },
      { z: -0.4, hw: 0.14, bottom: -0.27, top: 0.04, round: 0.2 },
      { z: 0.42, hw: 0.14, bottom: -0.27, top: 0.08, round: 0.2 },
      { z: 0.58, hw: 0.05, bottom: -0.2, top: -0.06, round: 0.2 },
    ], { x: s * 0.63, seg: 1, shade }));
  }
  // Angular engine hump behind the pilot.
  paint.paint(sideProfile([[0.45, 0.3], [0.52, 0.46], [1.12, 0.42], [1.24, 0.3]], 0.52));

  // Front splitter and canards.
  trim.add(planShape([[-0.95, -1.55], [0.95, -1.55], [0.86, -1.9], [-0.86, -1.9]], 0.035, -0.23), C.carbon);
  for (const s of [-1, 1]) trim.add(box(0.26, 0.018, 0.16, s * 0.56, -0.1, -1.48, { roll: s * 0.35 }), C.carbon);
  // Blade intakes, hump vents, diffuser fins.
  for (const s of [-1, 1]) {
    trim.add(box(0.2, 0.12, 0.03, s * 0.63, -0.1, -0.41), C.carbon);
    for (let i = 0; i < 3; i++) trim.add(box(0.02, 0.06, 0.16, s * 0.27, 0.36, 0.66 + i * 0.17), C.carbon);
  }
  for (let i = -2; i <= 2; i++) trim.add(box(0.022, 0.12, 0.24, i * 0.15, -0.2, 1.52), C.carbon);
  // Angular roll bar: two posts and a top bar.
  for (const s of [-1, 1]) trim.add(strut([s * 0.26, 0.28, 0.46], [s * 0.2, 0.68, 0.42], 0.03), C.chrome);
  trim.add(strut([-0.2, 0.68, 0.42], [0.2, 0.68, 0.42], 0.03), C.chrome);
  // One big central exhaust.
  trim.add(strut([0, 0.1, 1.42], [0, 0.15, 1.68], 0.09, 8), C.chrome);
  mirrors(trim, 0.44, 0.27, -0.5);

  for (const s of [-1, 1]) {
    glow.add(box(0.4, 0.022, 0.04, s * 0.27, -0.1, -1.53, { yaw: s * 0.22 }), C.headlight, 2.6);
    glow.add(box(0.02, 0.02, 0.84, s * 0.775, 0.06, 0.01), C.accent, 2);
  }
  glow.add(box(0.04, 0.02, 0.62, 0, 0.445, 0.82, { pitch: 0.07 }), C.accent, 1.6);

  tail.push(box(0.84, 0.035, 0.03, 0, 0.13, 1.59));
  const nozzle = new THREE.CylinderGeometry(0.075, 0.075, 0.02, 10);
  nozzle.rotateX(Math.PI / 2 - 0.19);
  nozzle.translate(0, 0.152, 1.685);
  exhaust.push(nozzle);
  return result({
    paint, trim, glow, tail, exhaust,
    exhausts: [[-0.04, 0.15, 1.72], [0.04, 0.15, 1.72]],
    mount: { y: -0.08, z: 0.04, w: 1 },
  });
}

// ------------------------------------------------------------------ Brawler

function brawler() {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  const tail = new PartList();
  const exhaust = new PartList();
  // A tall armoured slab with a blunt nose.
  paint.paint(loft([
    { z: -1.74, hw: 0.5, bottom: -0.22, top: 0.0, round: 0.25 },
    { z: -1.52, hw: 0.56, bottom: -0.27, top: 0.2, round: 0.25 },
    { z: -0.45, hw: 0.56, bottom: -0.28, top: 0.26, round: 0.25 },
    { z: 0.36, hw: 0.56, bottom: -0.28, top: 0.26, round: 0.25 },
    { z: 0.46, hw: 0.58, bottom: -0.28, top: 0.48, round: 0.25 },
    { z: 1.32, hw: 0.58, bottom: -0.27, top: 0.46, round: 0.25 },
    { z: 1.58, hw: 0.54, bottom: -0.24, top: 0.3, round: 0.25 },
  ], { seg: 1, shade }));
  // Armour slabs between the wheels, and a hood scoop.
  for (const s of [-1, 1]) {
    paint.paint(loft([
      { z: -0.5, hw: 0.1, bottom: -0.27, top: 0.12, round: 0.15 },
      { z: 0.52, hw: 0.1, bottom: -0.27, top: 0.12, round: 0.15 },
    ], { x: s * 0.66, seg: 1, shade }));
  }
  paint.paint(sideProfile([[-1.25, 0.2], [-1.05, 0.34], [-0.62, 0.34], [-0.56, 0.26]], 0.36));
  trim.add(box(0.3, 0.06, 0.03, 0, 0.29, -1.06, { pitch: 0.6 }), C.carbon);

  // Bull bar.
  for (const s of [-1, 1]) trim.add(strut([s * 0.45, -0.2, -1.74], [s * 0.45, 0.2, -1.84], 0.035, 6), C.metal);
  trim.add(strut([-0.56, 0.17, -1.84], [0.56, 0.17, -1.84], 0.035, 6), C.metal);
  trim.add(strut([-0.56, -0.08, -1.8], [0.56, -0.08, -1.8], 0.035, 6), C.metal);
  // Grille with slats.
  trim.add(box(0.62, 0.16, 0.03, 0, 0.03, -1.745), C.carbon);
  for (let i = -2; i <= 2; i++) trim.add(box(0.02, 0.14, 0.02, i * 0.11, 0.03, -1.765), C.metal);
  // Bolted plates on the slabs.
  for (const s of [-1, 1]) {
    trim.add(box(0.02, 0.2, 0.92, s * 0.765, -0.07, 0.01), C.metal);
    for (const z of [-0.36, -0.08, 0.2, 0.46]) {
      trim.add(ball(0.024, s * 0.78, 0.0, z), C.chrome);
      trim.add(ball(0.024, s * 0.78, -0.14, z), C.chrome);
    }
  }
  // Roll cage over the pilot, with a light bar on top.
  for (const s of [-1, 1]) {
    trim.add(strut([s * 0.42, 0.26, -0.42], [s * 0.33, 1.02, -0.08], 0.03, 6), C.metal);
    trim.add(strut([s * 0.44, 0.48, 0.5], [s * 0.33, 1.02, 0.44], 0.03, 6), C.metal);
    trim.add(strut([s * 0.33, 1.02, -0.08], [s * 0.33, 1.02, 0.44], 0.03, 6), C.metal);
  }
  trim.add(strut([-0.33, 1.02, -0.08], [0.33, 1.02, -0.08], 0.03, 6), C.metal);
  trim.add(strut([-0.33, 1.02, 0.44], [0.33, 1.02, 0.44], 0.03, 6), C.metal);
  trim.add(box(0.56, 0.07, 0.08, 0, 1.07, -0.08), C.carbon);
  // Exhaust stacks.
  for (const s of [-1, 1]) {
    trim.add(strut([s * 0.44, 0.46, 0.78], [s * 0.44, 0.98, 0.8], 0.06, 8), C.chrome);
    trim.add(strut([s * 0.44, 0.5, 0.78], [s * 0.44, 0.6, 0.78], 0.075, 8), C.metal);
  }
  mirrors(trim, 0.5, 0.36, -0.5);

  for (const x of [-0.36, -0.16, 0.16, 0.36]) glow.add(box(0.12, 0.08, 0.03, x, 0.12, -1.765), C.headlight, 2.4);
  for (const x of [-0.18, 0, 0.18]) glow.add(box(0.12, 0.03, 0.02, x, 1.07, -0.125), C.headlight, 2.2);
  for (const s of [-1, 1]) glow.add(box(0.02, 0.025, 0.32, s * 0.77, 0.1, -0.3), C.amber, 1.8);

  for (const s of [-1, 1]) tail.push(box(0.16, 0.1, 0.03, s * 0.38, 0.2, 1.585));
  for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8);
    g.translate(s * 0.44, 0.99, 0.8);
    exhaust.push(g);
  }
  return result({
    paint, trim, glow, tail, exhaust,
    exhausts: [[-0.44, 1.02, 0.8], [0.44, 1.02, 0.8]],
    mount: { y: 0.1, z: -0.02, w: 1.05 },
  });
}

// ------------------------------------------------------------------ Comet

function comet() {
  const paint = new PartList();
  const trim = new PartList();
  const glow = new PartList();
  const tail = new PartList();
  const exhaust = new PartList();
  // A smooth teardrop: fully rounded sections.
  paint.paint(loft([
    { z: -1.76, hw: 0.16, bottom: -0.13, top: -0.03, round: 1 },
    { z: -1.58, hw: 0.32, bottom: -0.2, top: 0.07, round: 1 },
    { z: -1.12, hw: 0.46, bottom: -0.25, top: 0.17, round: 1 },
    { z: -0.45, hw: 0.52, bottom: -0.27, top: 0.22, round: 1 },
    { z: 0.36, hw: 0.54, bottom: -0.27, top: 0.24, round: 1 },
    { z: 0.56, hw: 0.54, bottom: -0.27, top: 0.36, round: 1 },
    { z: 1.02, hw: 0.52, bottom: -0.26, top: 0.38, round: 1 },
    { z: 1.42, hw: 0.42, bottom: -0.22, top: 0.29, round: 1 },
    { z: 1.66, hw: 0.22, bottom: -0.14, top: 0.13, round: 1 },
  ], { seg: 4, shade }));
  // Teardrop headrest behind the pilot, and two tail fins.
  paint.paint(loft([
    { z: 0.38, hw: 0.12, bottom: 0.2, top: 0.3, round: 1 },
    { z: 0.5, hw: 0.16, bottom: 0.2, top: 0.6, round: 1 },
    { z: 1.0, hw: 0.12, bottom: 0.2, top: 0.47, round: 1 },
    { z: 1.32, hw: 0.04, bottom: 0.2, top: 0.3, round: 1 },
  ], { seg: 3 }));
  for (const s of [-1, 1]) paint.paint(sideProfile([[1.0, 0.34], [1.46, 0.6], [1.6, 0.6], [1.56, 0.28]], 0.03, s * 0.42));

  // Wrap-around windscreen: tinted glass in a chrome frame.
  const glass = new THREE.CylinderGeometry(0.3, 0.3, 0.17, 12, 1, true, Math.PI * 0.65, Math.PI * 0.7);
  glass.applyMatrix4(new THREE.Matrix4().makeRotationX(0.32).setPosition(0, 0.33, -0.12));
  trim.add(glass, '#2b5878');
  const frame = new THREE.TorusGeometry(0.3, 0.014, 4, 14, Math.PI * 0.7);
  frame.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2 + 0.32).multiply(new THREE.Matrix4().makeRotationZ(Math.PI * 1.15)));
  frame.translate(0, 0.42, -0.1);
  trim.add(frame, C.chrome);
  // Chrome belt line, front bumper, nose intake and twin exhausts.
  for (const s of [-1, 1]) trim.add(strut([s * 0.5, 0.07, -1.05], [s * 0.53, 0.08, 1.15], 0.014, 5), C.chrome);
  trim.add(strut([-0.3, -0.15, -1.62], [0.3, -0.15, -1.62], 0.025, 6), C.chrome);
  const mouth = new THREE.CylinderGeometry(0.12, 0.12, 0.04, 14);
  mouth.rotateX(Math.PI / 2);
  mouth.scale(1.5, 0.7, 1);
  mouth.translate(0, -0.08, -1.73);
  trim.add(mouth, C.carbon);
  for (const s of [-1, 1]) trim.add(strut([s * 0.22, -0.11, 1.38], [s * 0.24, -0.09, 1.72], 0.05, 8), C.chrome);
  mirrors(trim, 0.45, 0.3, -0.55, true);

  for (const s of [-1, 1]) {
    glow.add(disc(0.075, s * 0.27, 0.04, -1.5, 'z', 12, 0.04), C.headlight, 2.4);
    glow.add(box(0.012, 0.24, 0.022, s * 0.42, 0.49, 1.54, { pitch: -0.5 }), C.accent, 1.8);
  }
  for (const s of [-1, 1]) tail.push(disc(0.06, s * 0.28, 0.17, 1.58, 'z', 10, 0.03));
  for (const s of [-1, 1]) exhaust.push(disc(0.04, s * 0.24, -0.09, 1.725, 'z', 8, 0.02));
  return result({
    paint, trim, glow, tail, exhaust,
    exhausts: [[-0.24, -0.09, 1.76], [0.24, -0.09, 1.76]],
    mount: { y: 0.0, z: 0.0, w: 0.95 },
  });
}

export const BODY_BUILDERS = { phantom, razor, brawler, comet };
