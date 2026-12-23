import * as THREE from 'three';
import { bake, colorize, merge, transform } from '../rendering/geometry.js';
import { glowTexture } from '../rendering/textures.js';

// Procedural low-poly model of the Phantom kart and its robot driver.
// Local frame matches the physics body: forward is -Z, right is +X, origin is the chassis centre.

const PALETTE = {
  accent: '#19e3ff',
  dark: '#151b30',
  carbon: '#0c1020',
  chrome: '#b4bfd6',
  robot: '#e3e8f2',
  robotJoint: '#3a4566',
  tire: '#14161c',
  rim: '#a9b4cc',
};

/** Extrudes a side profile (points are [z, y]) across the kart's width. */
function sideProfile(points, width, bevel = 0.04) {
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => (i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  // Shape x becomes kart z; the extrusion axis becomes kart x, centred on 0.
  g.rotateY(-Math.PI / 2);
  g.translate((width - bevel * 2) / 2, 0, 0);
  return g;
}

function box(w, h, l, x, y, z, yaw = 0, pitch = 0) {
  const g = new THREE.BoxGeometry(w, h, l);
  if (pitch) g.rotateX(pitch);
  return bake(g, transform(x, y, z, yaw));
}

function cylinderAlong(axis, r1, r2, len, segments, x, y, z) {
  const g = new THREE.CylinderGeometry(r1, r2, len, segments);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return bake(g, transform(x, y, z));
}

/** Segment between two points as a thin prism (arms, struts, antenna). */
function strut(a, b, r) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r, r, va.distanceTo(vb), 5);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Matrix4().lookAt(vb, va, new THREE.Vector3(0, 1, 0));
  m.setPosition(va.clone().add(vb).multiplyScalar(0.5));
  return bake(g, m);
}

function buildWheelGeometry(radius, width) {
  const r = radius;
  const hw = width / 2;
  const tireProfile = [
    [r * 0.62, -hw], [r * 0.92, -hw], [r, -hw * 0.7], [r, hw * 0.7], [r * 0.92, hw], [r * 0.62, hw],
  ].map(([px, py]) => new THREE.Vector2(px, py));
  const tire = new THREE.LatheGeometry(tireProfile, 14);
  tire.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(r * 0.64, r * 0.64, width * 0.8, 7);
  rim.rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(r * 0.24, r * 0.24, width * 0.92, 6);
  hub.rotateZ(Math.PI / 2);
  // A notch on the rim face makes spin readable even at a glance
  const notch = new THREE.BoxGeometry(width * 0.84, r * 0.12, r * 0.5).translate(0, r * 0.36, 0);
  return merge([
    colorize(tire, PALETTE.tire),
    colorize(rim, PALETTE.rim),
    colorize(hub, PALETTE.accent, 1.4),
    colorize(notch, '#ff7a1a'),
  ]);
}

/** Geometry and the materials every kart shares, built once per vehicle config. */
const sharedParts = new Map();

function buildShared(cfg, envMap) {
  // --- Painted shell -------------------------------------------------------
  const hull = sideProfile([
    [-1.42, -0.2], [-1.56, -0.04], [-1.3, 0.1], [-0.6, 0.2], [-0.38, 0.15],
    [0.3, 0.15], [0.5, 0.42], [1.12, 0.39], [1.42, 0.2], [1.46, -0.1], [1.12, -0.26], [-1.1, -0.26],
  ], 1.02);
  const noseFin = sideProfile([[-1.3, 0.1], [-0.62, 0.3], [-0.5, 0.2], [-0.62, 0.18]], 0.12, 0.02);
  const rearWing = sideProfile([[1.06, 0.82], [1.52, 0.9], [1.6, 0.83], [1.12, 0.75]], 1.66, 0.02);
  const paintParts = [hull, noseFin, rearWing].map((g) => colorize(g, '#ffffff'));

  // --- Trim: accents, carbon parts, driver -----------------------------------
  const trim = [];
  const add = (g, color, intensity = 1) => trim.push(colorize(g, color, intensity));
  // Side pods
  for (const s of [-1, 1]) {
    const pod = sideProfile([[-0.5, -0.24], [-0.62, -0.06], [-0.42, 0.08], [0.48, 0.1], [0.58, -0.04], [0.52, -0.24]], 0.2, 0.03);
    pod.translate(s * 0.6, 0, 0);
    add(pod, PALETTE.accent);
    add(box(0.05, 0.04, 0.9, s * 0.71, 0.11, 0), PALETTE.carbon);
  }
  // Front wing with endplates
  add(sideProfile([[-1.7, -0.2], [-1.66, -0.12], [-1.34, -0.1], [-1.32, -0.18]], 1.94, 0.02), PALETTE.accent);
  for (const s of [-1, 1]) add(box(0.04, 0.22, 0.42, s * 0.97, -0.1, -1.5), PALETTE.carbon);
  // Rear wing struts and endplates
  for (const s of [-1, 1]) {
    add(strut([s * 0.32, 0.38, 1.18], [s * 0.32, 0.8, 1.3], 0.035), PALETTE.carbon);
    add(box(0.04, 0.36, 0.6, s * 0.84, 0.8, 1.32), PALETTE.accent);
  }
  // Engine deck: intake, cooling fins, block
  add(box(0.46, 0.16, 0.42, 0, 0.5, 0.78), PALETTE.dark);
  add(box(0.34, 0.06, 0.12, 0, 0.6, 0.6), PALETTE.carbon);
  for (let i = 0; i < 4; i++) add(box(0.6, 0.05, 0.05, 0, 0.44, 0.96 + i * 0.08), PALETTE.chrome);
  // Exhaust pipes
  for (const s of [-1, 1]) add(cylinderAlong('z', 0.085, 0.1, 0.36, 7, s * 0.22, 0.2, 1.48), PALETTE.chrome);
  // Undertray and bumpers
  add(box(1.1, 0.06, 2.4, 0, -0.26, 0), PALETTE.carbon);
  add(box(1.3, 0.1, 0.12, 0, -0.16, 1.44), PALETTE.dark);
  // Cockpit tub
  add(box(0.7, 0.08, 0.7, 0, 0.12, -0.04), PALETTE.carbon);

  // Robot driver
  add(bake(new THREE.CylinderGeometry(0.19, 0.25, 0.42, 6), new THREE.Matrix4().makeRotationX(-0.2).setPosition(0, 0.36, 0.1)), PALETTE.robot);
  add(box(0.5, 0.1, 0.2, 0, 0.55, 0.12), PALETTE.robotJoint);
  const head = new THREE.IcosahedronGeometry(0.22, 1);
  head.scale(1, 0.88, 1.06);
  add(bake(head, transform(0, 0.75, 0.08)), PALETTE.robot);
  add(box(0.08, 0.1, 0.08, 0, 0.6, 0.1), PALETTE.robotJoint);
  for (const s of [-1, 1]) {
    add(strut([s * 0.22, 0.5, 0.1], [s * 0.15, 0.32, -0.3], 0.04), PALETTE.robotJoint);
    add(box(0.07, 0.1, 0.12, s * 0.24, 0.79, 0.08), PALETTE.robotJoint);
  }
  const wheelGeo = new THREE.TorusGeometry(0.13, 0.025, 4, 12);
  add(bake(wheelGeo, new THREE.Matrix4().makeRotationX(-0.5).setPosition(0, 0.32, -0.36)), PALETTE.carbon);
  add(strut([0, 0.3, -0.33], [0, 0.18, -0.55], 0.025), PALETTE.carbon);
  add(strut([0.12, 0.92, 0.14], [0.14, 1.12, 0.2], 0.012), PALETTE.chrome);

  // --- Glowing details --------------------------------------------------------
  const glow = [];
  glow.push(colorize(box(0.36, 0.07, 0.12, 0, 0.77, -0.12), PALETTE.accent, 2.8)); // visor
  glow.push(colorize(new THREE.IcosahedronGeometry(0.04, 0).translate(0.14, 1.14, 0.2), '#ff2bd6', 3)); // antenna tip
  for (const s of [-1, 1]) {
    glow.push(colorize(box(0.24, 0.06, 0.06, s * 0.3, -0.01, -1.49, 0, 0.35), '#e9fbff', 3)); // headlights
    glow.push(colorize(box(0.04, 0.03, 0.86, s * 0.66, 0.13, -0.02), PALETTE.accent, 2.2)); // pod strips
  }

  const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.45, flatShading: true });
  trimMat.envMap = envMap;
  trimMat.envMapIntensity = 0.55;
  const wc = cfg.wheels;
  return {
    paint: merge(paintParts),
    trim: merge(trim),
    glow: merge(glow),
    tail: merge([-1, 1].map((s) => box(0.36, 0.07, 0.04, s * 0.34, 0.05, 1.53))),
    exhaust: merge([-1, 1].map((s) => cylinderAlong('z', 0.06, 0.06, 0.02, 7, s * 0.22, 0.2, 1.67))),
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
    color: paint, emissive: paint, emissiveIntensity: 0.12, roughness: 0.38, metalness: 0.12, flatShading: true,
  });
  paintMat.envMap = envMap;
  paintMat.envMapIntensity = 0.55;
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

  // --- Wheels -------------------------------------------------------------------
  const wc = cfg.wheels;
  const wheelGeometry = parts.wheel;
  const wheelMat = parts.wheelMat;
  const mounts = [
    [-wc.x, wc.y, wc.zFront], [wc.x, wc.y, wc.zFront], [-wc.x, wc.y, wc.zRear], [wc.x, wc.y, wc.zRear],
  ];
  const wheels = mounts.map(([x, y, z], i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y - cfg.suspension.restLength * 0.6, z);
    const spin = new THREE.Mesh(wheelGeometry, wheelMat);
    // Mirror left wheels so the hub notch faces outwards on both sides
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

  return {
    root,
    body,
    wheels,
    exhausts: [new THREE.Vector3(-0.22, 0.2, 1.72), new THREE.Vector3(0.22, 0.2, 1.72)],
    materials: { paint: paintMat, tail: tailMat, exhaust: exhaustMat, underglow: underglowMat },
    ownMaterials: [paintMat, tailMat, exhaustMat, underglowMat],
    meshes: [paintMesh, trimMesh, glowMesh, tailMesh, exhaustMesh, ...wheels.map((w) => w.spin)],
    underglow,
  };
}
