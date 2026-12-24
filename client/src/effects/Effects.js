import * as THREE from 'three';
import { ParticlePool } from './ParticlePool.js';
import { SkidMarks } from './SkidMarks.js';

const TIER_COLORS = [
  [0.6, 0.9, 1.0],
  [0.1, 0.9, 1.0],
  [1.0, 0.5, 0.1],
  [1.0, 0.2, 0.85],
];

export const MAX_KARTS = 8;
// Karts further than this from the camera emit no tyre smoke, sparks or flames.
const EMIT_DISTANCE = 75;
// A damaged kart smokes below this share of its health, and burns below the second.
const DAMAGE_SMOKE_AT = 0.6;
const DAMAGE_FIRE_AT = 0.3;

/** Turns kart state and simulation events into smoke, sparks, flames and tyre marks, for every kart. */
export class Effects {
  constructor(scene, preset) {
    this.scene = scene;
    this.smoke = new ParticlePool(scene, { max: 700, name: 'smoke' });
    this.sparks = new ParticlePool(scene, { max: 1200, additive: true, name: 'sparks' });
    this.skids = new SkidMarks(scene, preset.skidSegments, MAX_KARTS * 4);
    this.setPreset(preset);
    this.emitters = new Map();
    this.tmp = new THREE.Vector3();
    this.fwd = new THREE.Vector3();
  }

  setPreset(preset) {
    this.scale = preset.particleScale;
    if (preset.skidSegments !== this.skids.max) {
      this.skids.dispose();
      this.skids = new SkidMarks(this.scene, preset.skidSegments, MAX_KARTS * 4);
    }
  }

  emitterFor(vehicle) {
    let e = this.emitters.get(vehicle.id);
    if (!e) {
      e = { smoke: [0, 0], drift: [0, 0], flame: [0, 0], status: [0], damage: [0, 0], lava: [0, 0] };
      this.emitters.set(vehicle.id, e);
    }
    return e;
  }

  /** Breaks the tyre marks of one kart (after a teleport). */
  resetTracks(slot) {
    for (let i = 0; i < 4; i++) this.skids.tracks[slot * 4 + i] = null;
  }

  /** How many particles to emit this frame for a rate, carrying the fraction over. */
  take(bucket, i, rate, dt) {
    bucket[i] += rate * this.scale * dt;
    const n = Math.floor(bucket[i]);
    bucket[i] -= n;
    return n;
  }

  /** karts: [{ vehicle, view, slot }], slot being a stable index below MAX_KARTS. */
  update(dt, karts, camera, viewportHeight) {
    if (dt > 0) {
      for (const k of karts) this.updateKart(dt, k.vehicle, k.view, k.slot, camera);
    }
    this.smoke.update(dt, camera, viewportHeight);
    this.sparks.update(dt, camera, viewportHeight);
  }

  updateKart(dt, vehicle, kartView, slot, camera) {
    const base = slot * 4;
    if (!vehicle.alive) {
      this.resetTracks(slot);
      return;
    }
    const p = vehicle.currPos;
    const far = camera.position.distanceToSquared(this.tmp.set(p.x, p.y, p.z)) > EMIT_DISTANCE * EMIT_DISTANCE;
    const rand = Math.random;
    const lv = vehicle.body.linvel();
    const slipping = vehicle.drifting || Math.abs(vehicle.lateralSpeed) > 4 || (vehicle.braking && Math.abs(vehicle.forwardSpeed) > 7);
    const emit = this.emitterFor(vehicle);

    // Hover pods leave no tyre marks (their thrusters still kick up dust).
    const tyres = !vehicle.cfg.model?.hover;
    vehicle.wheels.forEach((w, i) => {
      const active = tyres && w.grounded && slipping && (i >= 2 || Math.abs(vehicle.lateralSpeed) > 6);
      this.skids.add(base + i, w.contact, w.normal, active);
    });
    if (far) return;

    // Rear wheels: smoke and drift-tier sparks
    for (let k = 0; k < 2; k++) {
      const w = vehicle.wheels[2 + k];
      if (!w.grounded || !slipping) continue;
      const c = w.contact;
      const smokeCount = this.take(emit.smoke, k, vehicle.drifting ? 34 : 18, dt);
      for (let n = 0; n < smokeCount; n++) {
        this.smoke.spawn(c.x + (rand() - 0.5) * 0.3, c.y + 0.15, c.z + (rand() - 0.5) * 0.3,
          lv.x * 0.25 + (rand() - 0.5) * 1.2, 0.6 + rand() * 0.8, lv.z * 0.25 + (rand() - 0.5) * 1.2,
          { life: 0.9 + rand() * 0.5, size0: 0.5, size1: 2.4, r: 0.74, g: 0.78, b: 0.9, alpha: 0.34, drag: 1.8 });
      }
      if (vehicle.drifting && vehicle.driftTier > 0) {
        const [r, g, b] = TIER_COLORS[vehicle.driftTier];
        const sparkCount = this.take(emit.drift, k, 26 + vehicle.driftTier * 10, dt);
        for (let n = 0; n < sparkCount; n++) {
          this.sparks.spawn(c.x, c.y + 0.1, c.z,
            -lv.x * 0.15 + (rand() - 0.5) * 3, 1.5 + rand() * 2.5, -lv.z * 0.15 + (rand() - 0.5) * 3,
            { life: 0.25 + rand() * 0.2, size0: 0.22, size1: 0.05, r, g, b, alpha: 1, gravity: -14, drag: 1 });
        }
      }
    }

    // Exhaust flames while boosting
    if (vehicle.boosting) {
      this.fwd.set(0, 0, -1).applyQuaternion(kartView.root.quaternion);
      const nitro = vehicle.nitroActive;
      const ram = vehicle.fx.ram > 0;
      for (let k = 0; k < 2; k++) {
        kartView.exhaustWorld(k, this.tmp);
        const count = this.take(emit.flame, k, ram ? 110 : 70, dt);
        for (let n = 0; n < count; n++) {
          const back = 3 + rand() * 3;
          let look;
          if (ram) look = { life: 0.26 + rand() * 0.12, size0: 0.8, size1: 0.12, r: 1, g: 0.42, b: 0.08, alpha: 0.95 };
          else {
            // The kart's boost trail cosmetic picks the flame colour.
            const c = kartView.flameColor(nitro);
            look = nitro
              ? { life: 0.18 + rand() * 0.1, size0: 0.55, size1: 0.1, r: c.r, g: c.g, b: c.b, alpha: 0.9 }
              : { life: 0.15 + rand() * 0.1, size0: 0.5, size1: 0.1, r: c.r, g: c.g, b: c.b, alpha: 0.9 };
          }
          this.sparks.spawn(this.tmp.x, this.tmp.y, this.tmp.z,
            lv.x - this.fwd.x * back + (rand() - 0.5), lv.y + (rand() - 0.5), lv.z - this.fwd.z * back + (rand() - 0.5), look);
        }
      }
    } else {
      emit.flame[0] = 0;
      emit.flame[1] = 0;
    }

    // Damage: grey smoke from the engine when hurt, black smoke and flames when nearly destroyed.
    const health = vehicle.health / vehicle.maxHealth;
    if (health < DAMAGE_SMOKE_AT) {
      this.fwd.set(0, 0, -1).applyQuaternion(kartView.root.quaternion);
      const burning = health < DAMAGE_FIRE_AT;
      const ex = p.x - this.fwd.x * 0.75;
      const ey = p.y + 0.7;
      const ez = p.z - this.fwd.z * 0.75;
      const puffs = this.take(emit.damage, 0, burning ? 26 : 14, dt);
      for (let n = 0; n < puffs; n++) {
        const shade = burning ? 0.2 + rand() * 0.1 : 0.5 + rand() * 0.12;
        this.smoke.spawn(ex + (rand() - 0.5) * 0.4, ey, ez + (rand() - 0.5) * 0.4,
          lv.x * 0.3 + (rand() - 0.5) * 0.8, 1.2 + rand() * 1.2, lv.z * 0.3 + (rand() - 0.5) * 0.8,
          { life: 1.2 + rand() * 0.6, size0: 0.7, size1: burning ? 3.4 : 2.6, r: shade, g: shade * 1.03, b: shade * 1.15, alpha: burning ? 0.9 : 0.7, drag: 1.3 });
      }
      if (burning) {
        const flames = this.take(emit.damage, 1, 40, dt);
        for (let n = 0; n < flames; n++) {
          this.sparks.spawn(ex + (rand() - 0.5) * 0.4, ey - 0.05, ez + (rand() - 0.5) * 0.4,
            lv.x * 0.7 + (rand() - 0.5), 1.6 + rand() * 1.8, lv.z * 0.7 + (rand() - 0.5),
            { life: 0.3 + rand() * 0.18, size0: 0.85, size1: 0.15, r: 1, g: 0.35 + rand() * 0.25, b: 0.05, alpha: 0.85, drag: 2.2 });
        }
      }
    }

    // In lava: embers spit up round the kart and smoke pours off it.
    if (vehicle.inLava) {
      const embers = this.take(emit.lava, 0, 60, dt);
      for (let n = 0; n < embers; n++) {
        const a = rand() * Math.PI * 2;
        this.sparks.spawn(p.x + Math.cos(a) * 1.1, p.y - 0.3, p.z + Math.sin(a) * 1.1,
          lv.x * 0.3 + Math.cos(a) * 1.5, 3 + rand() * 4, lv.z * 0.3 + Math.sin(a) * 1.5,
          { life: 0.45 + rand() * 0.3, size0: 0.3, size1: 0.05, r: 1, g: 0.45 + rand() * 0.3, b: 0.08, alpha: 1, gravity: -12, drag: 0.8 });
      }
      const puffs = this.take(emit.lava, 1, 22, dt);
      for (let n = 0; n < puffs; n++) {
        const shade = 0.16 + rand() * 0.1;
        this.smoke.spawn(p.x + (rand() - 0.5) * 1.6, p.y, p.z + (rand() - 0.5) * 1.6,
          lv.x * 0.2 + (rand() - 0.5), 2 + rand() * 1.5, lv.z * 0.2 + (rand() - 0.5),
          { life: 1.3 + rand() * 0.6, size0: 0.9, size1: 3.6, r: shade * 1.2, g: shade, b: shade * 0.9, alpha: 0.7, drag: 1.2 });
      }
    }

    // Status sparks: electric slow (lime crackle) and scrambled steering (magenta swirl).
    const fx = vehicle.fx;
    if (fx.slow > 0 || fx.scramble > 0) {
      const scrambled = fx.scramble > 0;
      const count = this.take(emit.status, 0, 30, dt);
      for (let n = 0; n < count; n++) {
        const a = rand() * Math.PI * 2;
        this.sparks.spawn(p.x + Math.cos(a) * 1.2, p.y + 0.2 + rand() * 0.8, p.z + Math.sin(a) * 1.2,
          lv.x + (rand() - 0.5) * 2, 1 + rand() * 2, lv.z + (rand() - 0.5) * 2,
          scrambled
            ? { life: 0.3, size0: 0.3, size1: 0.05, r: 1, g: 0.2, b: 0.85, alpha: 1, drag: 2 }
            : { life: 0.22, size0: 0.28, size1: 0.04, r: 0.75, g: 1, b: 0.25, alpha: 1, drag: 3 });
      }
    }
  }

  burst(pool, p, count, { speed = 6, up = 2, ...opts }) {
    const n = Math.max(1, Math.round(count * this.scale));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      pool.spawn(p.x, p.y, p.z, Math.cos(a) * s, up * (0.5 + Math.random()), Math.sin(a) * s, opts);
    }
  }

  /** Effects for one simulation event. `vehicle` is the kart the event is about (when there is one). */
  onEvent(e, vehicle, slot = 0) {
    const p = vehicle ? vehicle.currPos : null;
    if (!p && ['landed', 'boostPad', 'driftEnd', 'gate', 'recovered', 'respawned', 'lavaEnter', 'ventLaunch'].includes(e.type)) return;
    switch (e.type) {
      case 'impact': {
        if (e.speed < 2.5) break;
        const count = Math.min(40, 6 + e.speed * 2);
        this.burst(this.sparks, e.point, count, {
          speed: 3 + e.speed * 0.5, up: 3, life: 0.35, size0: 0.25, size1: 0.04, r: 1, g: 0.75, b: 0.35, gravity: -18, drag: 0.6,
        });
        break;
      }
      case 'landed':
        this.burst(this.smoke, { x: p.x, y: p.y - 0.4, z: p.z }, 10 + e.airTime * 12, {
          speed: 4, up: 0.6, life: 0.8, size0: 0.8, size1: 2.6, r: 0.7, g: 0.75, b: 0.9, alpha: 0.3, drag: 2.5,
        });
        break;
      case 'boostPad':
        this.burst(this.sparks, { x: p.x, y: p.y, z: p.z }, 18, {
          speed: 5, up: 2, life: 0.4, size0: 0.35, size1: 0.05, r: 0.2, g: 0.95, b: 1, drag: 2,
        });
        break;
      case 'driftEnd':
        if (e.tier > 0) {
          const [r, g, b] = TIER_COLORS[e.tier];
          this.burst(this.sparks, { x: p.x, y: p.y, z: p.z }, 10 + e.tier * 10, {
            speed: 6, up: 3, life: 0.45, size0: 0.4, size1: 0.05, r, g, b, gravity: -10, drag: 1.5,
          });
        }
        break;
      case 'gate':
        this.burst(this.sparks, { x: p.x, y: p.y + 0.5, z: p.z }, 30, {
          speed: 8, up: 4, life: 0.6, size0: 0.45, size1: 0.05, r: 0.7, g: 1, b: 0.3, drag: 2,
        });
        break;
      case 'barrierBroken':
        this.burst(this.sparks, { x: e.pos[0], y: 1, z: e.pos[2] }, 30, {
          speed: 7, up: 5, life: 0.6, size0: 0.35, size1: 0.05, r: 0.2, g: 0.9, b: 1, gravity: -16, drag: 0.8,
        });
        break;
      case 'lavaEnter':
        // A splash of molten rock where the kart went in.
        this.burst(this.sparks, { x: p.x, y: p.y - 0.4, z: p.z }, 34, {
          speed: 4, up: 7, life: 0.7, size0: 0.42, size1: 0.06, r: 1, g: 0.5, b: 0.1, gravity: -16, drag: 0.6,
        });
        this.burst(this.smoke, { x: p.x, y: p.y, z: p.z }, 12, {
          speed: 2, up: 2.5, life: 1.4, size0: 1.2, size1: 4, r: 0.22, g: 0.18, b: 0.16, alpha: 0.75, drag: 1.4,
        });
        break;
      case 'ventWarn': {
        const at = e.pos;
        this.burst(this.smoke, { x: at.x, y: at.y + 0.3, z: at.z }, 14, {
          speed: 1.2, up: 2.4, life: 1.8, size0: 1.4, size1: 4.5, r: 0.3, g: 0.24, b: 0.22, alpha: 0.6, drag: 1,
        });
        break;
      }
      case 'ventErupt': {
        const at = e.pos;
        this.burst(this.sparks, { x: at.x, y: at.y + 0.5, z: at.z }, 90, {
          speed: 5, up: 16, life: 1.3, size0: 0.55, size1: 0.08, r: 1, g: 0.55, b: 0.12, gravity: -14, drag: 0.4,
        });
        this.burst(this.smoke, { x: at.x, y: at.y + 1, z: at.z }, 30, {
          speed: 2.5, up: 7, life: 2.6, size0: 2, size1: 7, r: 0.2, g: 0.16, b: 0.14, alpha: 0.75, drag: 0.9,
        });
        break;
      }
      case 'ventLaunch':
        this.burst(this.sparks, { x: p.x, y: p.y, z: p.z }, 26, {
          speed: 6, up: 6, life: 0.6, size0: 0.4, size1: 0.05, r: 1, g: 0.6, b: 0.15, gravity: -12, drag: 1,
        });
        break;
      case 'tile': {
        const at = e.pos;
        if (e.state === 'cracking') {
          this.burst(this.smoke, { x: at.x, y: at.y + 0.2, z: at.z }, 10, {
            speed: 3, up: 0.8, life: 0.9, size0: 0.8, size1: 2.6, r: 0.42, g: 0.34, b: 0.3, alpha: 0.5, drag: 2.4,
          });
          this.burst(this.sparks, { x: at.x, y: at.y + 0.1, z: at.z }, 14, {
            speed: 4, up: 2, life: 0.4, size0: 0.25, size1: 0.04, r: 1, g: 0.6, b: 0.2, gravity: -14, drag: 1,
          });
        } else if (e.state === 'falling') {
          this.burst(this.sparks, { x: at.x, y: at.y - 0.6, z: at.z }, 40, {
            speed: 5, up: 8, life: 0.8, size0: 0.45, size1: 0.06, r: 1, g: 0.48, b: 0.1, gravity: -16, drag: 0.5,
          });
        }
        break;
      }
      case 'recovered':
      case 'respawned':
        this.resetTracks(slot);
        this.burst(this.sparks, { x: p.x, y: p.y, z: p.z }, 24, {
          speed: 3, up: 3, life: 0.6, size0: 0.4, size1: 0.05, r: 0.3, g: 0.9, b: 1, drag: 1.5,
        });
        break;
      default:
        break;
    }
  }

  clear() {
    this.smoke.clear();
    this.sparks.clear();
    this.skids.clear();
  }
}
