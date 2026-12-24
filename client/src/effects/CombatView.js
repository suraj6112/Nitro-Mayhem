import * as THREE from 'three';
import { ABILITIES, ABILITY_IDS, SIM_DT } from '@nitro/shared';

const MAX_ORBS = 48;
const MAX_TRAIL_SEGMENTS = 640;
const RING_POOL = 14;
const DEBRIS_PER_KART = 16;
const MAX_DEBRIS = DEBRIS_PER_KART * 8;
const CAPSULE_COLOR = new THREE.Color('#d8ff3b');
const POD_COLOR = new THREE.Color('#ff2bd6');

const hex = (c) => new THREE.Color(c);
const rgb = (c) => {
  const col = hex(c);
  return { r: col.r, g: col.g, b: col.b };
};
// Debris shapes, as box scale factors: body panels and cube "pixels".
const PANEL = [1, 1, 1];
const PIXEL = [0.6, 1, 0.45];

// Wreck cosmetics: debris, particle bursts, smoke and rings for each style.
const WRECKS = {
  blast: {
    bursts: [
      { count: 70, life: 0.7, size: 0.55, color: { r: 1, g: 0.75, b: 0.3 }, gravity: -14, drag: 0.7, speed: 14, up: 7 },
      { count: 40, life: 0.5, size: 0.7, color: 'paint', gravity: -8, drag: 1.2, speed: 9, up: 5 },
    ],
    smoke: { count: 26, life: 1.6, color: { r: 0.22, g: 0.24, b: 0.32 } },
    rings: [
      { r1: 9, life: 0.55, color: '#ffb347' },
      { r1: 3.5, life: 0.5, color: '#ffffff', opacity: 0.9, column: true, height: 7 },
    ],
  },
  confetti: {
    palette: ['#ff2bb4', '#19e3ff', '#ffe14a', '#9dff2e', '#7a4dff', '#ffffff'],
    debris: 24, size: 0.45, gravity: 9, spread: 0.8, lift: 1.3, spin: 26,
    bursts: [
      { count: 30, life: 0.9, size: 0.4, color: '#ff2bb4', gravity: -5, drag: 1.4, speed: 10, up: 8 },
      { count: 30, life: 0.9, size: 0.4, color: '#19e3ff', gravity: -5, drag: 1.4, speed: 10, up: 8 },
      { count: 30, life: 0.9, size: 0.4, color: '#ffe14a', gravity: -5, drag: 1.4, speed: 10, up: 8 },
    ],
    smoke: { count: 10, life: 0.8, color: '#e8ecf6', alpha: 0.35, size: 3 },
    rings: [{ r1: 6, life: 0.45, color: '#ff2bb4' }],
  },
  plasma: {
    palette: ['#151b30', '#2a1f4a', '#a77bff'],
    debris: 10, spread: 0.7,
    bursts: [
      { count: 60, life: 0.6, size: 0.6, color: '#a77bff', gravity: 0, drag: 1.6, speed: 16, up: 4 },
      { count: 40, life: 0.45, size: 0.45, color: '#19e3ff', gravity: 0, drag: 2, speed: 11, up: 6 },
    ],
    smoke: { count: 14, life: 1.1, color: '#4a3570', alpha: 0.4 },
    rings: [
      { r1: 11, life: 0.6, color: '#a77bff' },
      { r1: 6, life: 0.45, color: '#19e3ff', opacity: 0.8 },
      { r1: 2.5, life: 0.6, color: '#d9c6ff', column: true, height: 10 },
    ],
  },
  pixel: {
    palette: ['#19e3ff', '#ff2bd6', '#9dff2e', '#ffe14a'],
    debris: 22, size: 0.55, shape: PIXEL, spin: 0, lift: 1.1,
    bursts: [
      { count: 50, life: 0.5, size: 0.5, color: '#19e3ff', gravity: -12, drag: 1, speed: 10, up: 5 },
      { count: 40, life: 0.5, size: 0.5, color: '#ff2bd6', gravity: -12, drag: 1, speed: 10, up: 5 },
    ],
    rings: [
      { r1: 7, life: 0.4, color: '#19e3ff' },
      { r1: 4, life: 0.35, color: '#ff2bd6', opacity: 0.8 },
    ],
  },
  cryo: {
    palette: ['#e8fbff', '#bfe9ff', '#7fc8ff', '#ffffff'],
    debris: 20, size: 0.7, shape: [0.5, 1.4, 0.5], gravity: 28, spread: 0.9,
    bursts: [
      { count: 60, life: 0.7, size: 0.45, color: '#d6f6ff', gravity: -16, drag: 0.8, speed: 12, up: 6 },
      { count: 30, life: 0.9, size: 0.3, color: '#7fc8ff', gravity: -4, drag: 1.6, speed: 6, up: 3 },
    ],
    smoke: { count: 30, life: 2.4, color: '#cfe9f7', alpha: 0.42, up: 0.8, speed: 4.5, size: 5 },
    rings: [
      { r1: 9, life: 0.6, color: '#9fe8ff' },
      { r1: 3, life: 0.5, color: '#ffffff', opacity: 0.8, column: true, height: 6 },
    ],
  },
};
export const WRECK_STYLES = Object.keys(WRECKS);
const ABILITY_RGB = Object.fromEntries(ABILITY_IDS.map((id) => [id, rgb(ABILITIES[id].color)]));

const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});

/**
 * Everything combat looks like: plasma orbs, electric trails, area blasts, pickups,
 * kart destruction and respawns. Reads live state from the simulation each frame and
 * reacts to its events. Particles go through the shared Effects pools.
 */
export class CombatView {
  constructor(scene, effects) {
    this.scene = scene;
    this.effects = effects;
    this.group = new THREE.Group();
    this.group.name = 'combat-view';
    scene.add(this.group);
    this.time = 0;
    this.matrix = new THREE.Matrix4();
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.scale = new THREE.Vector3();
    this.euler = new THREE.Euler();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);

    this.buildOrbs();
    this.buildTrails();
    this.buildRings();
    this.buildDebris();
    this.buildPickups();
  }

  // ------------------------------------------------------------------ build

  buildOrbs() {
    const core = new THREE.IcosahedronGeometry(0.42, 1);
    this.orbMesh = new THREE.InstancedMesh(core, new THREE.MeshBasicMaterial({ color: hex(ABILITIES.plasmaOrb.color).multiplyScalar(2.6) }), MAX_ORBS);
    this.orbHalo = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.7, 3), additive(hex(ABILITIES.plasmaOrb.color).multiplyScalar(0.8), 0.22), MAX_ORBS);
    for (const m of [this.orbMesh, this.orbHalo]) {
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
    }
  }

  buildTrails() {
    const verts = MAX_TRAIL_SEGMENTS * 12;
    this.trailPos = new Float32Array(verts * 3);
    this.trailCol = new Float32Array(verts * 4);
    const g = new THREE.BufferGeometry();
    this.trailPosAttr = new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage);
    this.trailColAttr = new THREE.BufferAttribute(this.trailCol, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.trailPosAttr);
    g.setAttribute('color', this.trailColAttr);
    g.setDrawRange(0, 0);
    this.trailGeo = g;
    this.trailMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    }));
    this.trailMesh.frustumCulled = false;
    this.trailMesh.renderOrder = 4;
    this.group.add(this.trailMesh);
  }

  buildRings() {
    const ringGeo = new THREE.RingGeometry(0.86, 1, 56).rotateX(-Math.PI / 2);
    // Open cylinder whose colour fades from the base to nothing at the top: a light beam.
    const columnGeo = new THREE.CylinderGeometry(1, 1, 1, 32, 4, true).translate(0, 0.5, 0);
    const pos = columnGeo.attributes.position;
    const fade = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const k = (1 - pos.getY(i)) ** 1.6;
      fade[i * 3] = k;
      fade[i * 3 + 1] = k;
      fade[i * 3 + 2] = k;
    }
    columnGeo.setAttribute('color', new THREE.BufferAttribute(fade, 3));
    this.rings = [];
    for (let i = 0; i < RING_POOL; i++) {
      const mat = additive('#ffffff', 0);
      const colMat = additive('#ffffff', 0);
      colMat.vertexColors = true;
      const ring = new THREE.Mesh(ringGeo, mat);
      const column = new THREE.Mesh(columnGeo, colMat);
      ring.visible = false;
      column.visible = false;
      ring.renderOrder = 6;
      column.renderOrder = 6;
      this.group.add(ring, column);
      this.rings.push({ ring, column, mat, colMat, active: false, t: 0, life: 1, r0: 0, r1: 1, color: new THREE.Color(), columnOn: false, height: 0 });
    }
  }

  buildDebris() {
    const geo = new THREE.BoxGeometry(0.34, 0.2, 0.46);
    this.debrisMesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.3, flatShading: true }), MAX_DEBRIS);
    this.debrisMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS * 3), 3);
    this.debrisMesh.count = 0;
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = true;
    this.group.add(this.debrisMesh);
    this.debris = [];
  }

  buildPickups() {
    this.capsuleMesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.5, 0).scale(0.8, 1.25, 0.8),
      new THREE.MeshBasicMaterial({ color: CAPSULE_COLOR.clone().multiplyScalar(2) }), 32,
    );
    this.capsuleHalo = new THREE.InstancedMesh(new THREE.RingGeometry(0.75, 0.95, 24).rotateX(-Math.PI / 2), additive(CAPSULE_COLOR.clone().multiplyScalar(0.9), 0.55), 32);
    this.podMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.8, 0.8, 0.8),
      new THREE.MeshStandardMaterial({ color: '#2a0f3a', emissive: POD_COLOR, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.6 }), 16,
    );
    this.podFrame = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.3, 1.3, 1.3),
      new THREE.MeshBasicMaterial({ color: hex('#19e3ff').multiplyScalar(1.8), wireframe: true }), 16,
    );
    for (const m of [this.capsuleMesh, this.capsuleHalo, this.podMesh, this.podFrame]) {
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.pickups = [];
  }

  /** Points the view at a new match's simulation. */
  setSim(sim) {
    this.sim = sim;
    this.clear();
    this.pickups = sim.pickups.items.map((item) => ({ item, pop: 1, phase: (item.pos[0] * 0.13 + item.pos[2] * 0.07) % (Math.PI * 2) }));
    this.capsuleMesh.count = this.pickups.filter((p) => p.item.kind === 'capsule').length;
    this.capsuleHalo.count = this.capsuleMesh.count;
    this.podMesh.count = this.pickups.filter((p) => p.item.kind === 'pod').length;
    this.podFrame.count = this.podMesh.count;
  }

  // ---------------------------------------------------------------- effects

  spawnRing({ x, y, z, r0, r1, life, color, opacity = 1, column = false, height = 0 }) {
    const slot = this.rings.find((r) => !r.active) || this.rings.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
    Object.assign(slot, { active: true, t: 0, life, r0, r1, opacity, columnOn: column, height });
    slot.color.set(color);
    slot.ring.position.set(x, y + 0.08, z);
    slot.column.position.set(x, y, z);
    slot.ring.visible = true;
    slot.column.visible = column;
    return slot;
  }

  burstAt(p, count, look, speed = 6, up = 3) {
    this.effects.burst(this.effects.sparks, p, count, { speed, up, ...look });
  }

  /**
   * Breaks a destroyed kart apart. `style` is the kart's wreck cosmetic: blast (fire and
   * panels), confetti, plasma, pixel or cryo.
   */
  explode(e, paint, style = 'blast') {
    const p = e.pos;
    const base = hex(paint);
    const look = WRECKS[style] ?? WRECKS.blast;
    const palette = look.palette ? look.palette.map(hex) : [base, base.clone().multiplyScalar(0.6), hex('#e3e8f2'), hex('#19e3ff'), hex('#151b30')];
    const vx = e.vel?.x ?? 0;
    const vz = e.vel?.z ?? 0;
    const count = look.debris ?? DEBRIS_PER_KART;
    for (let i = 0; i < count; i++) {
      if (this.debris.length >= MAX_DEBRIS) this.debris.shift();
      const a = Math.random() * Math.PI * 2;
      const s = (4 + Math.random() * 7) * (look.spread ?? 1);
      const spin = look.spin ?? 18;
      this.debris.push({
        x: p.x + (Math.random() - 0.5) * 1.2, y: p.y + Math.random() * 0.6, z: p.z + (Math.random() - 0.5) * 1.6,
        vx: Math.cos(a) * s + vx * 0.35, vy: (5 + Math.random() * 8) * (look.lift ?? 1), vz: Math.sin(a) * s + vz * 0.35,
        rx: spin ? Math.random() * 6 : 0, ry: spin ? Math.random() * 6 : 0, rz: spin ? Math.random() * 6 : 0,
        wx: (Math.random() - 0.5) * spin, wy: (Math.random() - 0.5) * spin, wz: (Math.random() - 0.5) * spin,
        floor: p.y - 0.55, life: 2.6 + Math.random() * 0.8, age: 0, gravity: look.gravity ?? 24,
        size: (0.6 + Math.random() * 0.9) * (look.size ?? 1), shape: look.shape ?? PANEL, color: palette[i % palette.length],
      });
    }
    const colorOf = (c) => (c === 'paint' ? { r: base.r, g: base.g, b: base.b } : typeof c === 'string' ? rgb(c) : c);
    for (const b of look.bursts) {
      const c = colorOf(b.color);
      this.burstAt(p, b.count, { life: b.life, size0: b.size, size1: 0.05, ...c, gravity: b.gravity ?? -10, drag: b.drag ?? 1 }, b.speed, b.up);
    }
    if (look.smoke) {
      const sm = look.smoke;
      const c = colorOf(sm.color);
      this.effects.burst(this.effects.smoke, { x: p.x, y: p.y + 0.4, z: p.z }, sm.count, {
        speed: sm.speed ?? 3.5, up: sm.up ?? 2.2, life: sm.life, size0: 1.2, size1: sm.size ?? 4.2, ...c, alpha: sm.alpha ?? 0.5, drag: 1.6,
      });
    }
    for (const r of look.rings) {
      this.spawnRing({ x: p.x, y: p.y - 0.5, z: p.z, r0: r.r0 ?? 0.5, r1: r.r1, life: r.life, color: r.color, opacity: r.opacity ?? 1, column: !!r.column, height: r.height ?? 7 });
    }
  }

  /** Reacts to one simulation event. paintOf(id) gives a kart's colour, wreckOf(id) its wreck style. */
  onEvent(e, sim, paintOf, wreckOf = () => 'blast') {
    const vehicle = e.vehicleId ? sim.vehicleById(e.vehicleId) : null;
    const p = vehicle?.alive ? vehicle.currPos : null;
    switch (e.type) {
      case 'ability': {
        const a = ABILITIES[e.ability];
        const p = e.pos;
        const c = ABILITY_RGB[e.ability];
        if (e.ability === 'shockwave') {
          this.spawnRing({ x: p.x, y: p.y - 0.5, z: p.z, r0: 1, r1: a.radius, life: 0.4, color: a.color });
          this.spawnRing({ x: p.x, y: p.y - 0.5, z: p.z, r0: 0.5, r1: a.radius * 0.7, life: 0.3, color: '#ffffff', opacity: 0.7 });
          this.effects.burst(this.effects.smoke, { x: p.x, y: p.y - 0.3, z: p.z }, 24, {
            speed: 12, up: 0.4, life: 0.6, size0: 0.8, size1: 2.6, r: 0.6, g: 0.9, b: 1, alpha: 0.32, drag: 3,
          });
        } else if (e.ability === 'magneticPulse') {
          this.spawnRing({ x: p.x, y: p.y - 0.4, z: p.z, r0: a.radius, r1: 1, life: 0.45, color: a.color });
          this.spawnRing({ x: p.x, y: p.y - 0.4, z: p.z, r0: a.radius * 0.7, r1: 0.5, life: 0.4, color: '#ffffff', opacity: 0.6 });
        } else if (e.ability === 'gravityFlip') {
          this.spawnRing({ x: p.x, y: p.y - 0.5, z: p.z, r0: 1, r1: a.radius, life: 0.5, color: a.color, column: true, height: 6 });
        } else if (e.ability !== 'plasmaOrb') {
          this.spawnRing({ x: p.x, y: p.y - 0.5, z: p.z, r0: 0.5, r1: 4, life: 0.35, color: a.color });
        }
        this.burstAt({ x: p.x, y: p.y + 0.4, z: p.z }, 18, { life: 0.4, size0: 0.4, size1: 0.05, ...c, drag: 2 }, 5, 3);
        break;
      }
      case 'statusApplied':
        if (p && e.status === 'launched') {
          this.burstAt(p, 20, { life: 0.5, size0: 0.4, size1: 0.05, ...ABILITY_RGB.gravityFlip, gravity: -6, drag: 1.5 }, 3, 6);
        }
        break;
      case 'orbBurst': {
        const a = ABILITIES.plasmaOrb;
        this.burstAt(e.pos, 36, { life: 0.5, size0: 0.5, size1: 0.05, ...ABILITY_RGB.plasmaOrb, gravity: -6, drag: 1.4 }, 9, 4);
        this.spawnRing({ x: e.pos.x, y: e.pos.y - 0.5, z: e.pos.z, r0: 0.5, r1: a.splashRadius, life: 0.35, color: a.color });
        break;
      }
      case 'orbFizzle':
        this.burstAt(e.pos, 10, { life: 0.3, size0: 0.3, size1: 0.05, ...ABILITY_RGB.plasmaOrb, drag: 2 }, 3, 1);
        break;
      case 'shieldBroken':
        if (p) this.burstAt(p, 40, { life: 0.5, size0: 0.4, size1: 0.05, ...ABILITY_RGB.energyShield, drag: 1.5 }, 8, 3);
        break;
      case 'damage':
        if (e.absorbed > 0 && e.amount === 0) {
          this.burstAt(e.pos, 10, { life: 0.3, size0: 0.35, size1: 0.05, ...ABILITY_RGB.energyShield, drag: 2 }, 4, 2);
        }
        break;
      case 'ram':
        this.burstAt(e.pos, e.ramming ? 46 : 22, { life: 0.45, size0: 0.45, size1: 0.05, r: 1, g: 0.6, b: 0.2, gravity: -14, drag: 0.8 }, 9, 4);
        break;
      case 'destroyed':
        this.explode(e, paintOf(e.victimId), wreckOf(e.victimId));
        break;
      case 'respawned':
        if (e.pos) {
          this.spawnRing({ x: e.pos.x, y: e.pos.y - 0.5, z: e.pos.z, r0: 4, r1: 0.6, life: 0.6, color: '#19e3ff', column: true, height: 9 });
        }
        break;
      case 'pickup': {
        const item = this.pickups.find((x) => x.item.id === e.id);
        if (!item) break;
        const [x, y, z] = item.item.pos;
        const look = e.kind === 'pod'
          ? { life: 0.5, size0: 0.45, size1: 0.05, r: 1, g: 0.2, b: 0.85, drag: 1.5 }
          : { life: 0.45, size0: 0.4, size1: 0.05, r: 0.85, g: 1, b: 0.25, drag: 1.5 };
        this.burstAt({ x, y, z }, 24, look, 5, 3);
        this.spawnRing({ x, y: y - 0.9, z, r0: 0.5, r1: 3, life: 0.35, color: e.kind === 'pod' ? '#ff2bd6' : '#d8ff3b' });
        break;
      }
      case 'pickupSpawn': {
        const item = this.pickups.find((x) => x.item.id === e.id);
        if (item) item.pop = 0;
        break;
      }
      default:
        break;
    }
  }

  // ----------------------------------------------------------------- update

  update(dt, alpha, camera) {
    this.time += dt;
    // Blasts and debris also play without a simulation (the garage previews wrecks).
    this.updateRings(dt, camera);
    this.updateDebris(dt);
    if (!this.sim) return;
    this.updateOrbs(dt, alpha);
    this.updateTrails(dt);
    this.updatePickups(dt);
  }

  updateOrbs(dt, alpha) {
    const orbs = this.sim.abilities.orbs;
    const n = Math.min(MAX_ORBS, orbs.length);
    const back = (1 - alpha) * SIM_DT;
    const pulse = 1 + Math.sin(this.time * 30) * 0.12;
    for (let i = 0; i < n; i++) {
      const o = orbs[i];
      this.pos.set(o.pos.x - o.vel.x * back, o.pos.y - o.vel.y * back, o.pos.z - o.vel.z * back);
      this.matrix.makeScale(pulse, pulse, pulse).setPosition(this.pos);
      this.orbMesh.setMatrixAt(i, this.matrix);
      this.matrix.makeScale(pulse * 1.1, pulse * 1.1, pulse * 1.1).setPosition(this.pos);
      this.orbHalo.setMatrixAt(i, this.matrix);
      if (dt > 0 && Math.random() < 0.9) {
        this.effects.sparks.spawn(this.pos.x, this.pos.y, this.pos.z,
          (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5,
          { life: 0.28, size0: 0.55, size1: 0.05, ...ABILITY_RGB.plasmaOrb, alpha: 0.85 });
      }
    }
    this.orbMesh.count = n;
    this.orbHalo.count = n;
    if (n > 0) {
      this.orbMesh.instanceMatrix.needsUpdate = true;
      this.orbHalo.instanceMatrix.needsUpdate = true;
    }
  }

  updateTrails(dt) {
    const a = ABILITIES.electricTrail;
    const trails = this.sim.abilities.trails;
    const n = Math.min(MAX_TRAIL_SEGMENTS, trails.length);
    const c = ABILITY_RGB.electricTrail;
    const half = a.width / 2;
    const P = this.trailPos;
    const C = this.trailCol;
    let v = 0;
    const put = (x, y, z, alpha) => {
      P[v * 3] = x;
      P[v * 3 + 1] = y;
      P[v * 3 + 2] = z;
      C[v * 4] = c.r * 1.2;
      C[v * 4 + 1] = c.g * 1.2;
      C[v * 4 + 2] = c.b * 1.2;
      C[v * 4 + 3] = alpha;
      v += 1;
    };
    for (let i = 0; i < n; i++) {
      const s = trails[i];
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * half;
      const nz = (dx / len) * half;
      const fade = Math.min(1, (a.segmentLife - s.age) / 1.2) * Math.min(1, s.age * 8);
      const flicker = 0.6 + 0.4 * Math.sin(this.time * 47 + i * 1.7);
      const core = fade * flicker * 0.55;
      const ay = s.ay + 0.06;
      const by = s.by + 0.06;
      // Two strips from each edge (transparent) to the centre line (bright): a soft electric band.
      for (const side of [-1, 1]) {
        const ex = nx * side;
        const ez = nz * side;
        put(s.ax + ex, ay, s.az + ez, 0);
        put(s.ax, ay, s.az, core);
        put(s.bx, by, s.bz, core);
        put(s.ax + ex, ay, s.az + ez, 0);
        put(s.bx, by, s.bz, core);
        put(s.bx + ex, by, s.bz + ez, 0);
      }
      if (dt > 0 && Math.random() < 0.08) {
        const t = Math.random();
        this.effects.sparks.spawn(s.ax + dx * t + (Math.random() - 0.5) * a.width, ay + 0.1, s.az + dz * t + (Math.random() - 0.5) * a.width,
          (Math.random() - 0.5) * 2, 2 + Math.random() * 3, (Math.random() - 0.5) * 2,
          { life: 0.25, size0: 0.3, size1: 0.04, r: c.r, g: c.g, b: c.b, alpha: fade, gravity: -10 });
      }
    }
    this.trailGeo.setDrawRange(0, v);
    if (v > 0) {
      this.trailPosAttr.addUpdateRange(0, v * 3);
      this.trailColAttr.addUpdateRange(0, v * 4);
      this.trailPosAttr.needsUpdate = true;
      this.trailColAttr.needsUpdate = true;
    }
  }

  updateRings(dt, camera) {
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      if (k >= 1) {
        r.active = false;
        r.ring.visible = false;
        r.column.visible = false;
        continue;
      }
      const ease = 1 - (1 - k) * (1 - k);
      const radius = r.r0 + (r.r1 - r.r0) * ease;
      r.ring.scale.set(radius, 1, radius);
      r.mat.color.copy(r.color).multiplyScalar(1.5);
      r.mat.opacity = r.opacity * (1 - k);
      if (r.columnOn) {
        const cr = Math.min(1.6, radius * 0.3);
        r.column.scale.set(cr, r.height * (0.3 + ease * 0.7), cr);
        r.colMat.color.copy(r.color).multiplyScalar(1.3);
        r.colMat.opacity = r.opacity * (1 - k) * 0.7;
        // A beam around the camera would tint the whole screen: hide it then.
        const c = r.column.position;
        r.column.visible = !camera || Math.hypot(camera.position.x - c.x, camera.position.z - c.z) > cr + 0.8;
      }
    }
  }

  updateDebris(dt) {
    const list = this.debris;
    let w = 0;
    for (const d of list) {
      d.age += dt;
      if (d.age >= d.life) continue;
      d.vy -= d.gravity * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < d.floor) {
        d.y = d.floor;
        d.vy = Math.abs(d.vy) * 0.35;
        d.vx *= 0.6;
        d.vz *= 0.6;
        d.wx *= 0.6;
        d.wy *= 0.6;
        d.wz *= 0.6;
      }
      d.rx += d.wx * dt;
      d.ry += d.wy * dt;
      d.rz += d.wz * dt;
      list[w++] = d;
    }
    list.length = w;
    for (let i = 0; i < w; i++) {
      const d = list[i];
      const shrink = Math.min(1, (d.life - d.age) / 0.6);
      const s = d.size * shrink;
      this.quat.setFromEuler(this.euler.set(d.rx, d.ry, d.rz));
      this.matrix.compose(this.pos.set(d.x, d.y, d.z), this.quat, this.scale.set(s * d.shape[0], s * d.shape[1], s * d.shape[2]));
      this.debrisMesh.setMatrixAt(i, this.matrix);
      this.debrisMesh.setColorAt(i, d.color);
    }
    this.debrisMesh.count = w;
    if (w > 0) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
      this.debrisMesh.instanceColor.needsUpdate = true;
    }
  }

  updatePickups(dt) {
    let ci = 0;
    let pi = 0;
    const t = this.time;
    for (const p of this.pickups) {
      const item = p.item;
      p.pop = Math.min(1, p.pop + dt * 3);
      const [x, y, z] = item.pos;
      const bob = Math.sin(t * 2.4 + p.phase) * 0.18;
      const s = item.available ? 1 - (1 - p.pop) * (1 - p.pop) : 0;
      if (item.kind === 'capsule') {
        if (s === 0) {
          this.capsuleMesh.setMatrixAt(ci, this.zero);
          this.capsuleHalo.setMatrixAt(ci, this.zero);
        } else {
          this.quat.setFromEuler(this.euler.set(0, t * 2 + p.phase, 0));
          this.matrix.compose(this.pos.set(x, y + bob, z), this.quat, this.scale.set(s, s, s));
          this.capsuleMesh.setMatrixAt(ci, this.matrix);
          const hs = s * (1 + Math.sin(t * 4 + p.phase) * 0.12);
          this.matrix.compose(this.pos.set(x, y - 0.85, z), this.quat.identity(), this.scale.set(hs, hs, hs));
          this.capsuleHalo.setMatrixAt(ci, this.matrix);
        }
        ci += 1;
      } else {
        if (s === 0) {
          this.podMesh.setMatrixAt(pi, this.zero);
          this.podFrame.setMatrixAt(pi, this.zero);
        } else {
          this.quat.setFromEuler(this.euler.set(t * 0.9 + p.phase, t * 1.3, 0.4));
          this.matrix.compose(this.pos.set(x, y + bob, z), this.quat, this.scale.set(s, s, s));
          this.podMesh.setMatrixAt(pi, this.matrix);
          this.quat.setFromEuler(this.euler.set(-t * 0.6, -t * 0.8 + p.phase, 0));
          this.matrix.compose(this.pos.set(x, y + bob, z), this.quat, this.scale.set(s, s, s));
          this.podFrame.setMatrixAt(pi, this.matrix);
        }
        pi += 1;
      }
    }
    for (const m of [this.capsuleMesh, this.capsuleHalo, this.podMesh, this.podFrame]) m.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.debris.length = 0;
    this.debrisMesh.count = 0;
    for (const r of this.rings) {
      r.active = false;
      r.ring.visible = false;
      r.column.visible = false;
    }
    this.orbMesh.count = 0;
    this.orbHalo.count = 0;
    this.trailGeo.setDrawRange(0, 0);
  }
}
