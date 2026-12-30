import * as THREE from 'three';
import { getCosmetic, sanitizeLook } from '@nitro/shared';
import { cached as cachedTexture, glowTexture, makeCanvas, toTexture } from '../rendering/textures.js';
import { BODY_BUILDERS, KART_COLORS, buildChassis } from './parts/bodies.js';
import { buildHead, buildTorso } from './parts/drivers.js';
import { buildHoverPod, buildKit } from './parts/kits.js';
import { creased, mergeKeep } from './parts/shapes.js';
import { buildSpoiler } from './parts/spoilers.js';
import { buildWheel } from './parts/wheels.js';
import { createPaintMaterial } from './paintMaterial.js';

// Procedural low-poly kart, assembled from its vehicle class (size, class kit, wheels
// or hover pods) and the parts picked by its look (body, spoiler, wheels, driver,
// decal). Local frame matches the physics body: forward is -Z, right is +X, origin at
// the chassis centre.
//
// Parts are built once and kept. The merged meshes of one combination (body + spoiler +
// driver) are shared by every kart that uses it and freed when the last one goes.

const parts = new Map();
function cached(key, make) {
  let value = parts.get(key);
  if (!value) {
    value = make();
    parts.set(key, value);
  }
  return value;
}

const bodyParts = (id) => cached(`body:${id}`, () => (BODY_BUILDERS[id] ?? BODY_BUILDERS.phantom)());

const assemblies = new Map();

function acquireAssembly(cfg, look) {
  const key = `${cfg.id}|${look.body}|${look.spoiler}|${look.driver}`;
  let entry = assemblies.get(key);
  if (!entry) {
    const body = bodyParts(look.body);
    const chassis = cached(`chassis:${cfg.id}`, () => buildChassis(cfg));
    const kit = cached(`kit:${cfg.id}`, () => buildKit(cfg.model?.kit));
    const spoiler = cached(`spoiler:${look.body}:${look.spoiler}`, () => buildSpoiler(look.spoiler, body.mount));
    const driver = getCosmetic(look.driver);
    const torso = cached(`torso:${driver.id}`, () => buildTorso(driver));
    entry = {
      key,
      users: 0,
      paint: creased(mergeKeep([body.paint, spoiler.paint, kit?.paint])),
      trim: creased(mergeKeep([chassis, body.trim, spoiler.trim, torso, kit?.trim])),
      glow: mergeKeep([body.glow, spoiler.glow, kit?.glow]),
      tail: body.tail,
      exhaust: body.exhaust,
      exhausts: body.exhausts,
    };
    assemblies.set(key, entry);
  }
  entry.users += 1;
  return entry;
}

function releaseAssembly(entry) {
  entry.users -= 1;
  if (entry.users > 0) return;
  entry.paint.dispose();
  entry.trim.dispose();
  entry.glow.dispose();
  assemblies.delete(entry.key);
}

const headParts = (driver) => cached(`head:${driver.id}`, () => {
  const head = buildHead(driver);
  creased(head.trim);
  return head;
});
const wheelParts = (cfg, item) => cached(`wheel:${cfg.id}:${item.id}`, () => {
  const wheel = cfg.model?.hover
    ? buildHoverPod(item, cfg.wheels.radius)
    : buildWheel(item, cfg.wheels.radius, cfg.wheels.width);
  creased(wheel.geometry);
  return wheel;
});

/**
 * Trim, chassis, pilot and wheels: one material whose roughness and metalness come from
 * each vertex's surface (see shapes.js), so tyres are rubber, rims metal, visors glass.
 */
function surfaceMaterial(envMap) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMap, envMapIntensity: 1 });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute vec2 surface;\nvarying vec2 vSurface;\n${shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vSurface = surface;',
    )}`;
    shader.fragmentShader = `varying vec2 vSurface;\n${shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= vSurface.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor *= vSurface.y;')}`;
  };
  mat.customProgramCacheKey = () => 'kart-surface-1';
  return mat;
}

// Materials without per-kart state are shared by every kart (one set per environment map).
const sharedMaterials = new Map();
function materialsFor(envMap) {
  let mats = sharedMaterials.get(envMap);
  if (!mats) {
    const trim = surfaceMaterial(envMap);
    mats = { trim, glow: new THREE.MeshBasicMaterial({ vertexColors: true }), wheel: trim };
    sharedMaterials.set(envMap, mats);
  }
  return mats;
}

let underglowGeometry = null;
let contactGeometry = null;

/** A soft dark blob: the occlusion right under a kart, which grounds it on every preset. */
function contactTexture() {
  return cachedTexture('kart-contact', () => {
    const size = 128;
    const [c, ctx] = makeCanvas(size, size);
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.75)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return toTexture(c, { repeat: false });
  });
}

/**
 * A kart model for a vehicle config and a look. `paint` is the colour and `finish` the
 * paint finish (gloss, metallic, matte, chrome, neon). Call `dispose()` when done.
 *
 * Groups: root (simulation transform) → rig (victory animations) → body (roll, pitch,
 * hop) and the wheel pivots and underglow.
 */
export function createKartModel(cfg, { paint = '#ff6a1a', finish = 'gloss', look = null, envMap = null } = {}) {
  const fullLook = sanitizeLook(look);
  const assembly = acquireAssembly(cfg, fullLook);
  const mats = materialsFor(envMap);
  const driver = getCosmetic(fullLook.driver);

  const root = new THREE.Group();
  root.name = 'kart';
  const rig = new THREE.Group();
  root.add(rig);
  const body = new THREE.Group();
  // Bigger and smaller classes: the shell, pilot and kit scale; wheels sit at the class's mounts.
  const scale = cfg.model?.scale ?? 1;
  body.scale.setScalar(scale);
  rig.add(body);

  const paintMat = createPaintMaterial({ color: paint, finish, decal: getCosmetic(fullLook.decal), envMap });
  const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2040').multiplyScalar(1.4) });
  const exhaustMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff7a1a').multiplyScalar(1.2) });

  const paintMesh = new THREE.Mesh(assembly.paint, paintMat);
  const trimMesh = new THREE.Mesh(assembly.trim, mats.trim);
  const glowMesh = new THREE.Mesh(assembly.glow, mats.glow);
  const tailMesh = new THREE.Mesh(assembly.tail, tailMat);
  const exhaustMesh = new THREE.Mesh(assembly.exhaust, exhaustMat);
  for (const m of [paintMesh, trimMesh]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  body.add(paintMesh, trimMesh, glowMesh, tailMesh, exhaustMesh);

  // Pilot's head on a neck pivot.
  const headGeo = headParts(driver);
  const head = new THREE.Group();
  head.position.set(0, 0.62, 0.12);
  const headTrimMesh = new THREE.Mesh(headGeo.trim, mats.trim);
  headTrimMesh.castShadow = true;
  const headGlowMesh = new THREE.Mesh(headGeo.glow, mats.glow);
  head.add(headTrimMesh, headGlowMesh);
  body.add(head);

  // --- Wheels -------------------------------------------------------------------
  const wc = cfg.wheels;
  const wheelGeo = wheelParts(cfg, getCosmetic(fullLook.wheels));
  const mounts = [
    [-wc.x, wc.y, wc.zFront], [wc.x, wc.y, wc.zFront], [-wc.x, wc.y, wc.zRear], [wc.x, wc.y, wc.zRear],
  ];
  const wheelGlows = [];
  const wheels = mounts.map(([x, y, z], i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y - cfg.suspension.restLength * 0.6, z);
    const spin = new THREE.Mesh(wheelGeo.geometry, mats.wheel);
    // Mirror left wheels so the spokes and hub face outwards on both sides.
    if (x < 0) spin.scale.x = -1;
    spin.castShadow = true;
    if (wheelGeo.glow) {
      const glow = new THREE.Mesh(wheelGeo.glow, mats.glow);
      spin.add(glow);
      wheelGlows.push(glow);
    }
    pivot.add(spin);
    rig.add(pivot);
    return { pivot, spin, mountY: y, front: i < 2 };
  });

  // --- Underglow ------------------------------------------------------------------
  if (!underglowGeometry) underglowGeometry = new THREE.PlaneGeometry(2.6, 3.8);
  const underglowMat = new THREE.MeshBasicMaterial({
    map: glowTexture(), color: new THREE.Color(KART_COLORS.accent).multiplyScalar(1.2), transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85,
  });
  const underglow = new THREE.Mesh(underglowGeometry, underglowMat);
  underglow.rotation.x = -Math.PI / 2;
  // Just above the ground under this class's wheels (or pods).
  underglow.position.y = wc.y - cfg.suspension.restLength * 0.6 - wc.radius + 0.05;
  underglow.scale.setScalar(cfg.model?.hover ? scale * 1.15 : scale);
  if (cfg.model?.hover) underglowMat.opacity = 1;
  underglow.renderOrder = 3;
  rig.add(underglow);

  // --- Contact shadow -------------------------------------------------------------
  if (!contactGeometry) contactGeometry = new THREE.PlaneGeometry(2.3, 3.9);
  const contactMat = new THREE.MeshBasicMaterial({
    map: contactTexture(), color: '#000000', transparent: true, depthWrite: false, opacity: 0.5,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const contact = new THREE.Mesh(contactGeometry, contactMat);
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = underglow.position.y - 0.02;
  contact.scale.setScalar(scale);
  contact.renderOrder = 2;
  contact.name = 'contact-shadow';
  rig.add(contact);

  const ownMaterials = [paintMat, tailMat, exhaustMat, underglowMat, contactMat];
  const meshes = [paintMesh, trimMesh, glowMesh, tailMesh, exhaustMesh, headTrimMesh, headGlowMesh, ...wheels.map((w) => w.spin), ...wheelGlows];
  let disposed = false;
  return {
    root,
    rig,
    body,
    head,
    wheels,
    look: fullLook,
    hover: !!cfg.model?.hover,
    scale,
    exhausts: assembly.exhausts,
    materials: { paint: paintMat, tail: tailMat, exhaust: exhaustMat, underglow: underglowMat, contact: contactMat },
    ownMaterials,
    meshes,
    // Which meshes cast shadows normally (restored after Phase Shift).
    shadowCasters: new Set([paintMesh, trimMesh, headTrimMesh, ...wheels.map((w) => w.spin)]),
    underglow,
    contact,
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      for (const mat of ownMaterials) mat.dispose();
      releaseAssembly(assembly);
    },
  };
}

/** Number of merged part combinations alive (for tests). */
export function liveAssemblies() {
  return assemblies.size;
}
