import * as THREE from 'three';
import { bake, colorize, merge, transform } from '../rendering/geometry.js';
import { glowTexture } from '../rendering/textures.js';

// Procedural low-poly model of the Phantom kart and its robot pilot.
// Local frame matches the physics body: forward is -Z, right is +X, origin is the chassis centre.
// The body is lofted from rounded cross-sections, so it reads as a sculpted shell, not boxes.

const PALETTE = {
  accent: '#19e3ff',
  dark: '#151b30',
  carbon: '#0c1020',
  chrome: '#b4bfd6',
  robot: '#c9d2e6',
  robotJoint: '#333d5c',
  tire: '#14161c',
  rim: '#2a3150',
  disc: '#6c7590',
};
// Lower body panels get this share of the paint colour: a darker shade of the same hue.
const LOWER_SHADE = 0.42;

// ------------------------------------------------------------------ builders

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
 * { z, hw, bottom, top, round } with an optional x offset `x`. The ends are capped.
 * `shade(y)` returns a 0..1 colour factor per vertex (for two-tone paint).
 */
function loft(sections, { seg = 3, x = 0, shade = null } = {}) {
  const rings = sections.map((s) => ringPoints(s.hw, s.bottom, s.top, s.round ?? 0.6, seg).map(([px, py]) => [px + x, py, s.z]));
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
  if (shade) {
    const colors = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      const f = shade(pos[i + 1]);
      colors[i] = f;
      colors[i + 1] = f;
      colors[i + 2] = f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return g;
}

/** Extrudes a side profile (points are [z, y]) across `width`, centred on x. */
function sideProfile(points, width, x = 0, bevel = 0.015) {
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
function planShape(points, thickness, y) {
  const shape = new THREE.Shape();
  points.forEach(([px, pz], i) => (i === 0 ? shape.moveTo(px, -pz) : shape.lineTo(px, -pz)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

function box(w, h, l, x, y, z, { yaw = 0, pitch = 0, roll = 0 } = {}) {
  const g = new THREE.BoxGeometry(w, h, l);
  if (roll) g.rotateZ(roll);
  if (pitch) g.rotateX(pitch);
  return bake(g, transform(x, y, z, yaw));
}

/** Segment between two points as a thin prism (arms, struts, antenna). */
function strut(a, b, r, sides = 5) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r, r, va.distanceTo(vb), sides);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Matrix4().lookAt(vb, va, new THREE.Vector3(0, 1, 0));
  m.setPosition(va.clone().add(vb).multiplyScalar(0.5));
  return bake(g, m);
}

function ball(r, x, y, z, detail = 0, scale = [1, 1, 1]) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.scale(...scale);
  return bake(g, transform(x, y, z));
}

function buildWheelGeometry(radius, width) {
  const r = radius;
  const hw = width / 2;
  // Tyre: rounded shoulders, slightly narrower at the tread centre line.
  const tireProfile = [
    [r * 0.6, -hw], [r * 0.86, -hw], [r * 0.97, -hw * 0.78], [r, -hw * 0.4], [r, hw * 0.4], [r * 0.97, hw * 0.78], [r * 0.86, hw], [r * 0.6, hw],
  ].map(([px, py]) => new THREE.Vector2(px, py));
  const tire = new THREE.LatheGeometry(tireProfile, 18);
  tire.rotateZ(Math.PI / 2);
  const parts = [colorize(tire, PALETTE.tire)];
  // Chunky tread blocks make the spin readable and the tyre look like rubber.
  const blocks = 16;
  for (let i = 0; i < blocks; i++) {
    const a = (i / blocks) * Math.PI * 2;
    const g = new THREE.BoxGeometry(width * 0.78, 0.035, 0.075);
    g.translate(0, r + 0.004, 0);
    g.rotateX(a);
    parts.push(colorize(g, '#1c1f28'));
  }
  // Rim: dark dish, chrome lip and five spokes on the outer face, accent hub.
  const dish = new THREE.CylinderGeometry(r * 0.6, r * 0.6, width * 0.7, 12);
  dish.rotateZ(Math.PI / 2);
  parts.push(colorize(dish, PALETTE.rim));
  const lip = new THREE.TorusGeometry(r * 0.6, 0.022, 4, 16);
  lip.rotateY(Math.PI / 2);
  lip.translate(width * 0.36, 0, 0);
  parts.push(colorize(lip, PALETTE.chrome));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const g = new THREE.BoxGeometry(0.04, r * 0.48, 0.07);
    g.translate(width * 0.37, r * 0.3, 0);
    g.rotateX(a);
    parts.push(colorize(g, PALETTE.chrome));
  }
  const hub = new THREE.CylinderGeometry(r * 0.17, r * 0.2, width * 0.84, 6);
  hub.rotateZ(Math.PI / 2);
  parts.push(colorize(hub, PALETTE.accent, 1.3));
  // Brake disc on the inner side.
  const disc = new THREE.CylinderGeometry(r * 0.46, r * 0.46, 0.03, 14);
  disc.rotateZ(Math.PI / 2);
  disc.translate(-width * 0.3, 0, 0);
  parts.push(colorize(disc, PALETTE.disc));
  return merge(parts);
}

// ------------------------------------------------------------------ shared parts

const sharedParts = new Map();

function buildShared(cfg, envMap) {
  const shade = (y) => (y < -0.06 ? LOWER_SHADE : y < 0.02 ? 0.7 : 1);
  const white = (g) => colorize(g, '#ffffff');

  // --- Painted shell (vertex colours shade the paint: white = full paint colour) ---
  const paintParts = [];
  const tub = loft([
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
  ], { shade });
  paintParts.push(tub);
  for (const s of [-1, 1]) {
    paintParts.push(loft([
      { z: -0.5, hw: 0.08, bottom: -0.2, top: -0.02 },
      { z: -0.42, hw: 0.17, bottom: -0.25, top: 0.11 },
      { z: 0.1, hw: 0.19, bottom: -0.26, top: 0.14 },
      { z: 0.48, hw: 0.14, bottom: -0.24, top: 0.06 },
      { z: 0.6, hw: 0.06, bottom: -0.2, top: -0.04 },
    ], { x: s * 0.6, shade }));
  }
  // Shark fin along the engine cover, and the rear wing's main plane.
  paintParts.push(white(sideProfile([[0.46, 0.4], [0.58, 0.64], [1.24, 0.52], [1.3, 0.34]], 0.04)));
  paintParts.push(white(sideProfile([[1.1, 0.88], [1.46, 0.95], [1.62, 0.9], [1.6, 0.86], [1.16, 0.82]], 1.62)));

  // --- Trim: carbon, chrome, accents, pilot body ---
  const trim = [];
  const add = (g, color, intensity = 1) => trim.push(colorize(g, color, intensity));
  // Cockpit opening and seat back.
  add(loft([
    { z: -0.42, hw: 0.27, bottom: 0.12, top: 0.2 },
    { z: 0.36, hw: 0.31, bottom: 0.1, top: 0.19 },
  ], { seg: 2 }), PALETTE.carbon);
  add(box(0.5, 0.34, 0.08, 0, 0.3, 0.38, { pitch: -0.18 }), PALETTE.dark);
  // Undertray and diffuser fins.
  add(box(1.0, 0.04, 2.7, 0, -0.29, -0.05), PALETTE.carbon);
  for (const x of [-0.3, -0.1, 0.1, 0.3]) add(box(0.025, 0.14, 0.28, x, -0.2, 1.45), PALETTE.carbon);
  // Front wing: swept main plane with endplates and an accent flap.
  add(planShape([[-0.98, -1.5], [0.98, -1.5], [0.98, -1.7], [0.42, -1.8], [-0.42, -1.8], [-0.98, -1.7]], 0.045, -0.2), PALETTE.carbon);
  add(planShape([[-0.96, -1.54], [0.96, -1.54], [0.96, -1.62], [-0.96, -1.62]], 0.03, -0.14), PALETTE.accent);
  for (const s of [-1, 1]) add(sideProfile([[-1.82, -0.22], [-1.48, -0.22], [-1.5, -0.02], [-1.74, -0.06]], 0.035, s * 0.995), PALETTE.carbon);
  // Sidepod intakes.
  for (const s of [-1, 1]) add(box(0.25, 0.2, 0.03, s * 0.6, -0.05, -0.435), PALETTE.carbon);
  // Rear wing: flap, endplates, swan-neck struts.
  add(sideProfile([[1.3, 0.76], [1.6, 0.8], [1.66, 0.75], [1.34, 0.72]], 1.6), PALETTE.accent);
  for (const s of [-1, 1]) {
    add(sideProfile([[1.02, 0.6], [1.7, 0.64], [1.74, 1.0], [1.12, 0.98]], 0.035, s * 0.82), PALETTE.carbon);
    add(strut([s * 0.18, 0.38, 1.02], [s * 0.18, 0.9, 1.36], 0.03), PALETTE.carbon);
  }
  // Roll hoop behind the pilot.
  const hoop = new THREE.TorusGeometry(0.27, 0.035, 5, 12, Math.PI);
  add(bake(hoop, new THREE.Matrix4().makeRotationX(-0.12).setPosition(0, 0.42, 0.44)), PALETTE.chrome);
  // Engine: side vents and up-swept exhausts.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) add(box(0.02, 0.05, 0.12, s * 0.43, 0.22, 0.62 + i * 0.13), PALETTE.carbon);
    add(strut([s * 0.2, 0.16, 1.28], [s * 0.24, 0.3, 1.62], 0.07, 7), PALETTE.chrome);
  }
  // Suspension: upper and lower arms to every wheel hub (wheels sit at about y -0.25).
  const wc = cfg.wheels;
  const hubY = wc.y - cfg.suspension.restLength * 0.6;
  for (const z of [wc.zFront, wc.zRear]) {
    for (const s of [-1, 1]) {
      const hx = s * (wc.x - wc.width * 0.45);
      const inner = s * 0.38;
      add(strut([inner, 0.0, z - 0.14], [hx, hubY + 0.08, z], 0.022), PALETTE.carbon);
      add(strut([inner, 0.0, z + 0.14], [hx, hubY + 0.08, z], 0.022), PALETTE.carbon);
      add(strut([inner, -0.2, z], [hx, hubY - 0.06, z], 0.026), PALETTE.carbon);
    }
  }
  // Mirrors on stalks.
  for (const s of [-1, 1]) {
    add(strut([s * 0.34, 0.2, -0.5], [s * 0.46, 0.32, -0.52], 0.015), PALETTE.carbon);
    add(box(0.13, 0.07, 0.05, s * 0.48, 0.33, -0.53), PALETTE.carbon);
    add(box(0.11, 0.05, 0.01, s * 0.48, 0.33, -0.502), PALETTE.chrome);
  }
  // Pilot: torso, shoulders, arms to the wheel, steering wheel.
  add(bake(new THREE.CapsuleGeometry(0.16, 0.16, 2, 8), new THREE.Matrix4().makeRotationX(-0.25).setPosition(0, 0.36, 0.14)), PALETTE.robot);
  add(bake(new THREE.CapsuleGeometry(0.07, 0.3, 2, 6).rotateZ(Math.PI / 2), transform(0, 0.5, 0.16)), PALETTE.robotJoint);
  add(box(0.22, 0.08, 0.12, 0, 0.42, -0.02, { pitch: -0.25 }), PALETTE.accent, 0.9);
  for (const s of [-1, 1]) {
    const shoulder = [s * 0.22, 0.5, 0.15];
    const elbow = [s * 0.27, 0.33, -0.08];
    const hand = [s * 0.13, 0.33, -0.33];
    add(strut(shoulder, elbow, 0.045, 6), PALETTE.robot);
    add(strut(elbow, hand, 0.038, 6), PALETTE.robot);
    add(ball(0.05, ...elbow), PALETTE.robotJoint);
    add(ball(0.045, ...hand), PALETTE.robotJoint);
  }
  const wheel = new THREE.TorusGeometry(0.14, 0.022, 4, 14);
  add(bake(wheel, new THREE.Matrix4().makeRotationX(-0.45).setPosition(0, 0.33, -0.36)), PALETTE.carbon);
  add(strut([0, 0.3, -0.33], [0, 0.17, -0.6], 0.022), PALETTE.carbon);
  add(bake(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 6), transform(0, 0.6, 0.12)), PALETTE.robotJoint);

  // --- Glowing details on the body ---
  const glow = [];
  for (const s of [-1, 1]) {
    glow.push(colorize(box(0.2, 0.045, 0.05, s * 0.19, 0.02, -1.42, { yaw: s * 0.35 }), '#e9fbff', 2.4)); // headlights
    glow.push(colorize(box(0.03, 0.025, 0.86, s * 0.79, 0.12, 0.05), PALETTE.accent, 2)); // sidepod strips
    glow.push(colorize(box(0.012, 0.3, 0.025, s * 0.84, 0.8, 1.73), PALETTE.accent, 1.8)); // wing endplate edges
  }
  glow.push(colorize(box(0.04, 0.02, 0.62, 0, 0.6, 0.9, { pitch: 0.17 }), PALETTE.accent, 1.6)); // fin stripe

  // --- Head: its own group, so the pilot can look into turns ---
  const headTrim = [];
  const helmet = new THREE.IcosahedronGeometry(0.2, 2);
  helmet.scale(1, 0.94, 1.1);
  headTrim.push(colorize(bake(helmet, transform(0, 0.13, 0)), PALETTE.robot));
  headTrim.push(colorize(box(0.05, 0.05, 0.36, 0, 0.32, 0.02), PALETTE.accent, 0.9)); // crest stripe
  for (const s of [-1, 1]) headTrim.push(colorize(box(0.06, 0.1, 0.12, s * 0.2, 0.12, 0.02), PALETTE.robotJoint)); // ear pods
  headTrim.push(colorize(strut([0.12, 0.25, 0.08], [0.15, 0.47, 0.14], 0.01, 4), PALETTE.chrome)); // antenna
  const headGlow = [];
  headGlow.push(colorize(box(0.3, 0.075, 0.08, 0, 0.13, -0.19, { pitch: -0.1 }), PALETTE.accent, 1.5)); // visor
  headGlow.push(colorize(new THREE.IcosahedronGeometry(0.03, 0).translate(0.15, 0.48, 0.14), '#ff2bd6', 2.2)); // antenna tip

  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.45, flatShading: true });
  trimMat.envMap = envMap;
  trimMat.envMapIntensity = 0.55;
  return {
    paint: merge(paintParts.map((g) => (g.attributes.color ? g : white(g)))),
    trim: merge(trim),
    glow: merge(glow),
    headTrim: merge(headTrim),
    headGlow: merge(headGlow),
    // Full-width brake-light bar and two exhaust nozzles.
    tail: merge([box(0.5, 0.05, 0.03, 0, 0.08, 1.505), ...[-1, 1].map((s) => box(0.08, 0.05, 0.03, s * 0.3, 0.02, 1.47))]),
    exhaust: merge([-1, 1].map((s) => {
      const g = new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8);
      g.rotateX(Math.PI / 2 - 0.4);
      return bake(g, transform(s * 0.242, 0.305, 1.635));
    })),
    wheel: buildWheelGeometry(wc.radius, wc.width),
    underglow: new THREE.PlaneGeometry(2.6, 3.8),
    trimMat,
    glowMat: new THREE.MeshBasicMaterial({ vertexColors: true }),
    wheelMat: new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.7, metalness: 0.3, flatShading: true, envMap, envMapIntensity: 0.4,
    }),
  };
}

/**
 * A kart model. Geometry and most materials are shared between karts of the same config;
 * paint, lights and underglow have their own materials so each kart can be coloured and lit.
 * Dispose only the returned `ownMaterials`.
 */
export function createKartModel(cfg, { paint = '#ff6a1a', envMap = null } = {}) {
  let parts = sharedParts.get(cfg.id);
  if (!parts) {
    parts = buildShared(cfg, envMap);
    sharedParts.set(cfg.id, parts);
  }
  const root = new THREE.Group();
  root.name = 'kart';
  const body = new THREE.Group();
  root.add(body);

  const paintMat = new THREE.MeshStandardMaterial({
    color: paint, emissive: paint, emissiveIntensity: 0.1, roughness: 0.32, metalness: 0.18, flatShading: true, vertexColors: true,
  });
  paintMat.envMap = envMap;
  paintMat.envMapIntensity = 0.7;
  const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2040').multiplyScalar(1.4) });
  const exhaustMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff7a1a').multiplyScalar(1.2) });

  const paintMesh = new THREE.Mesh(parts.paint, paintMat);
  const trimMesh = new THREE.Mesh(parts.trim, parts.trimMat);
  const glowMesh = new THREE.Mesh(parts.glow, parts.glowMat);
  const tailMesh = new THREE.Mesh(parts.tail, tailMat);
  const exhaustMesh = new THREE.Mesh(parts.exhaust, exhaustMat);
  for (const m of [paintMesh, trimMesh]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  body.add(paintMesh, trimMesh, glowMesh, tailMesh, exhaustMesh);

  // Pilot's head on a neck pivot.
  const head = new THREE.Group();
  head.position.set(0, 0.62, 0.12);
  const headTrimMesh = new THREE.Mesh(parts.headTrim, parts.trimMat);
  headTrimMesh.castShadow = true;
  const headGlowMesh = new THREE.Mesh(parts.headGlow, parts.glowMat);
  head.add(headTrimMesh, headGlowMesh);
  body.add(head);

  // --- Wheels -------------------------------------------------------------------
  const wc = cfg.wheels;
  const mounts = [
    [-wc.x, wc.y, wc.zFront], [wc.x, wc.y, wc.zFront], [-wc.x, wc.y, wc.zRear], [wc.x, wc.y, wc.zRear],
  ];
  const wheels = mounts.map(([x, y, z], i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y - cfg.suspension.restLength * 0.6, z);
    const spin = new THREE.Mesh(parts.wheel, parts.wheelMat);
    // Mirror left wheels so the spokes and hub face outwards on both sides.
    if (x < 0) spin.scale.x = -1;
    spin.castShadow = true;
    pivot.add(spin);
    root.add(pivot);
    return { pivot, spin, mountY: y, front: i < 2 };
  });

  // --- Underglow ------------------------------------------------------------------
  const underglowMat = new THREE.MeshBasicMaterial({
    map: glowTexture(), color: new THREE.Color(PALETTE.accent).multiplyScalar(1.2), transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85,
  });
  const underglow = new THREE.Mesh(parts.underglow, underglowMat);
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = -0.56;
  underglow.renderOrder = 3;
  root.add(underglow);

  const meshes = [paintMesh, trimMesh, glowMesh, tailMesh, exhaustMesh, headTrimMesh, headGlowMesh, ...wheels.map((w) => w.spin)];
  return {
    root,
    body,
    head,
    wheels,
    exhausts: [new THREE.Vector3(-0.245, 0.31, 1.68), new THREE.Vector3(0.245, 0.31, 1.68)],
    materials: { paint: paintMat, tail: tailMat, exhaust: exhaustMat, underglow: underglowMat },
    ownMaterials: [paintMat, tailMat, exhaustMat, underglowMat],
    meshes,
    // Which meshes cast shadows normally (restored after Phase Shift).
    shadowCasters: new Set([paintMesh, trimMesh, headTrimMesh, ...wheels.map((w) => w.spin)]),
    underglow,
  };
}
