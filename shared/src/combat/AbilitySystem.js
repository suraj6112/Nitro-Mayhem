import { LOCAL_FORWARD, PROJECTILE_RAY_GROUPS } from '../constants.js';
import { ABILITIES, ABILITY_IDS, LOADOUT } from '../config/abilities.js';
import { COMBAT } from '../config/combat.js';
import * as M from '../math.js';

const fwd = M.v3();
const dir = M.v3();
const KART_RADIUS = 1.0;
const GLOBAL_LOCKOUT = 0.35;
const ORB_NEAR_MISS = 3;
const ORB_HOMING_RANGE = 32;

/** Planar unit forward of a kart. */
function forwardXZ(v, out) {
  M.rotate(v.currRot, LOCAL_FORWARD, out);
  out.y = 0;
  const l = Math.hypot(out.x, out.z);
  if (l < 1e-6) return M.set(out, 0, 0, -1);
  out.x /= l;
  out.z /= l;
  return out;
}

/**
 * Ability loadouts, activation and every live ability effect: plasma orbs,
 * electric trail segments and the instant area effects.
 * Live projectiles and trails are plain arrays the client renders directly.
 */
export class AbilitySystem {
  constructor(sim) {
    this.sim = sim;
    this.orbs = [];
    this.trails = [];
    this.nextId = 1;
    this.buttons = new Map();
  }

  /** Starting loadout: the fixed starters plus random extras, all different. */
  initVehicle(v) {
    const slots = [...LOADOUT.starting];
    for (let i = 0; i < LOADOUT.randomExtra && slots.length < LOADOUT.slots; i++) {
      slots.push(this.randomAbility(slots));
    }
    v.loadout = { slots, selected: 0, cooldowns: {}, lockout: 0 };
    v.trailLast = null;
  }

  randomAbility(exclude) {
    const pool = ABILITY_IDS.filter((id) => !exclude.includes(id));
    if (pool.length === 0) return null;
    return pool[Math.floor(this.sim.rng() * pool.length)];
  }

  /** Ability pod: a new ability in a free slot. Returns its id, or null when the slots are full. */
  grantRandom(v) {
    const lo = v.loadout;
    if (lo.slots.length >= LOADOUT.slots) return null;
    const id = this.randomAbility(lo.slots);
    if (!id) return null;
    lo.slots.push(id);
    this.sim.emit('abilityGained', { vehicleId: v.id, ability: id, slot: lo.slots.length - 1 });
    return id;
  }

  onDestroyed(v) {
    this.initVehicle(v);
  }

  cooldown(v, id) {
    return v.loadout.cooldowns[id] || 0;
  }

  /** Reads ability buttons after the karts have taken their input for this step. */
  preStep(dt) {
    const sim = this.sim;
    for (const v of sim.vehicles) {
      const lo = v.loadout;
      for (const id of Object.keys(lo.cooldowns)) {
        const t = lo.cooldowns[id] - dt;
        if (t <= 0) delete lo.cooldowns[id];
        else lo.cooldowns[id] = t;
      }
      lo.lockout = Math.max(0, lo.lockout - dt);

      const inp = v.input;
      let prev = this.buttons.get(v.id);
      if (!prev) {
        prev = { ability: false, cycle: false };
        this.buttons.set(v.id, prev);
      }
      const pressAbility = inp.ability && !prev.ability;
      const pressCycle = inp.cycle && !prev.cycle;
      prev.ability = inp.ability;
      prev.cycle = inp.cycle;
      if (!v.alive) continue;

      if (inp.slot >= 0 && inp.slot < lo.slots.length && inp.slot !== lo.selected) {
        lo.selected = inp.slot;
        sim.emit('abilitySelected', { vehicleId: v.id, slot: lo.selected, ability: lo.slots[lo.selected] });
      }
      if (pressCycle && lo.slots.length > 1) {
        lo.selected = (lo.selected + 1) % lo.slots.length;
        sim.emit('abilitySelected', { vehicleId: v.id, slot: lo.selected, ability: lo.slots[lo.selected] });
      }
      if (pressAbility) this.tryActivate(v);
      if (v.fx.trail > 0) this.dropTrail(v, dt);
      else v.trailLast = null;
    }
  }

  /** Why the selected ability cannot fire right now, or null when it can. */
  blockedReason(v) {
    const lo = v.loadout;
    const id = lo.slots[lo.selected];
    const a = ABILITIES[id];
    if (!a || !v.alive) return 'unavailable';
    if (this.sim.inputLocked) return 'locked';
    if (this.cooldown(v, id) > 0) return 'cooldown';
    if (v.energy < a.cost) return 'energy';
    if (a.offensive && v.phased) return 'phased';
    return null;
  }

  tryActivate(v) {
    const sim = this.sim;
    const lo = v.loadout;
    if (lo.lockout > 0) return false;
    const id = lo.slots[lo.selected];
    const reason = this.blockedReason(v);
    if (reason) {
      sim.emit('abilityDenied', { vehicleId: v.id, ability: id, reason });
      return false;
    }
    const a = ABILITIES[id];
    v.energy -= a.cost;
    lo.cooldowns[id] = a.cooldown;
    lo.lockout = GLOBAL_LOCKOUT;
    // Attacking gives up spawn protection, so nobody can fight from inside it.
    if (a.offensive && v.fx.protect > 0) {
      v.fx.protect = 0;
      sim.emit('protectionEnd', { vehicleId: v.id });
    }
    const p = v.currPos;
    sim.emit('ability', { vehicleId: v.id, ability: id, pos: { x: p.x, y: p.y, z: p.z } });
    this[id](v, a);
    return true;
  }

  /** Calls fn for every other live kart within radius, with distance and the unit direction away from v. */
  forEachNear(v, radius, fn) {
    const p = v.currPos;
    for (const o of this.sim.vehicles) {
      if (o === v || !o.alive) continue;
      const dx = o.currPos.x - p.x;
      const dy = o.currPos.y - p.y;
      const dz = o.currPos.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > radius || Math.abs(dy) > 4) continue;
      const nx = d > 1e-3 ? dx / d : 0;
      const nz = d > 1e-3 ? dz / d : 1;
      fn(o, d, nx, nz);
    }
  }

  // ---------------------------------------------------------------- abilities

  plasmaOrb(v, a) {
    forwardXZ(v, fwd);
    const p = v.currPos;
    const speed = a.speed + Math.max(0, v.forwardSpeed) * a.inheritSpeed;
    const origin = { x: p.x, y: p.y + 0.55, z: p.z };
    this.orbs.push({
      id: this.nextId++,
      ownerId: v.id,
      // The first segment starts inside the kart, so an orb fired against a wall still bursts on it.
      prev: { ...origin },
      pos: { x: p.x + fwd.x * 1.8, y: p.y + 0.55, z: p.z + fwd.z * 1.8 },
      vel: { x: fwd.x * speed, y: 0, z: fwd.z * speed },
      age: 0,
      closest: new Map(),
    });
  }

  shockwave(v, a) {
    const combat = this.sim.combat;
    this.forEachNear(v, a.radius, (o, d, nx, nz) => {
      const t = 1 - d / a.radius;
      if (!combat.blocksEffects(o)) {
        const push = a.push * (0.4 + 0.6 * t);
        const vel = o.body.linvel();
        o.body.setLinvel({ x: vel.x + nx * push, y: Math.max(vel.y, 0) + a.lift * (0.5 + 0.5 * t), z: vel.z + nz * push }, true);
      }
      combat.applyDamage(o, M.lerp(a.damageMin, a.damageMax, t), v, 'shockwave');
    });
  }

  magneticPulse(v, a) {
    const combat = this.sim.combat;
    this.forEachNear(v, a.radius, (o, d, nx, nz) => {
      const t = 1 - d / a.radius;
      if (!combat.blocksEffects(o)) {
        const pull = a.pullSpeed * (0.5 + 0.5 * t);
        const vel = o.body.linvel();
        o.body.setLinvel({ x: vel.x - nx * pull, y: Math.max(vel.y, 0) + 1.5, z: vel.z - nz * pull }, true);
        o.fx.scramble = Math.max(o.fx.scramble, a.scrambleTime);
        if (o.drifting) o.breakCombo('pulse');
        this.sim.emit('statusApplied', { vehicleId: o.id, status: 'scramble', sourceId: v.id, duration: a.scrambleTime });
      }
      combat.applyDamage(o, a.damage, v, 'magneticPulse');
    });
  }

  gravityFlip(v, a) {
    const combat = this.sim.combat;
    this.forEachNear(v, a.radius, (o) => {
      if (!combat.blocksEffects(o)) {
        const vel = o.body.linvel();
        o.body.setLinvel({ x: vel.x * 0.6, y: Math.max(vel.y, 0) + a.launchSpeed, z: vel.z * 0.6 }, true);
        forwardXZ(o, dir);
        const w = o.body.angvel();
        const spin = (this.sim.rng() < 0.5 ? -1 : 1) * a.spin;
        o.body.setAngvel({ x: w.x + dir.x * spin, y: w.y, z: w.z + dir.z * spin }, true);
        if (o.drifting) o.breakCombo('launched');
        this.sim.emit('statusApplied', { vehicleId: o.id, status: 'launched', sourceId: v.id, duration: 1 });
      }
      combat.applyDamage(o, a.damage, v, 'gravityFlip');
    });
  }

  nitroRam(v, a) {
    v.fx.ram = a.duration;
  }

  electricTrail(v, a) {
    v.fx.trail = a.duration;
    v.fx.trailDrop = 0;
    v.trailLast = null;
  }

  phaseShift(v, a) {
    v.fx.phase = a.duration;
    v.fx.slow = 0;
    v.fx.scramble = 0;
    v.setPhased(true);
  }

  energyShield(v, a) {
    v.fx.shield = a.duration;
    v.fx.shieldHp = a.absorb;
    v.fx.slow = 0;
    v.fx.scramble = 0;
  }

  // ------------------------------------------------------------ live effects

  dropTrail(v, dt) {
    const a = ABILITIES.electricTrail;
    v.fx.trailDrop -= dt;
    if (v.fx.trailDrop > 0) return;
    v.fx.trailDrop = a.segmentInterval;
    forwardXZ(v, fwd);
    const p = v.currPos;
    const point = { x: p.x - fwd.x * 1.5, y: p.y - 0.35, z: p.z - fwd.z * 1.5 };
    const last = v.trailLast;
    // A big jump between drops (teleport, respawn) starts a new trail instead of a long segment.
    if (last && M.distSqXZ(last, point) < 36 && Math.abs(last.y - point.y) < 2.5) {
      const seg = {
        id: this.nextId++, ownerId: v.id, ax: last.x, ay: last.y, az: last.z, bx: point.x, by: point.y, bz: point.z, age: 0,
      };
      this.trails.push(seg);
      // Online, clients draw trails from this event (the server owns the hits).
      this.sim.emit('trailSegment', { ...seg });
    }
    v.trailLast = point;
  }

  postStep(dt) {
    this.updateOrbs(dt);
    this.updateTrails(dt);
  }

  updateOrbs(dt) {
    const sim = this.sim;
    const a = ABILITIES.plasmaOrb;
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const orb = this.orbs[i];
      orb.age += dt;
      if (orb.age > a.lifetime) {
        this.finishOrb(i, null, null, false);
        continue;
      }
      this.steerOrb(orb, a, dt);
      if (orb.age > dt * 1.5) M.copy(orb.prev, orb.pos);
      orb.pos.x += orb.vel.x * dt;
      orb.pos.y += orb.vel.y * dt;
      orb.pos.z += orb.vel.z * dt;

      // Karts first: the closest kart along this step's path is hit.
      const hit = this.orbKartHit(orb, a);
      if (hit) {
        this.finishOrb(i, hit, { ...orb.pos }, true);
        continue;
      }
      M.sub(orb.pos, orb.prev, dir);
      const len = M.length(dir);
      if (len > 1e-6) {
        M.scale(dir, 1 / len, dir);
        const toi = sim.castRay(orb.prev, dir, len, PROJECTILE_RAY_GROUPS);
        if (toi !== null) {
          const at = M.addScaled(orb.prev, dir, toi);
          this.finishOrb(i, null, at, true);
        }
      }
    }
  }

  /** Gentle homing towards the best kart in front of the orb. */
  steerOrb(orb, a, dt) {
    const owner = this.sim.vehicleById(orb.ownerId);
    const combat = this.sim.combat;
    const speed = Math.hypot(orb.vel.x, orb.vel.z);
    if (speed < 1e-3) return;
    const hx = orb.vel.x / speed;
    const hz = orb.vel.z / speed;
    let best = null;
    let bestScore = -Infinity;
    for (const o of this.sim.vehicles) {
      if (o === owner || !o.alive || combat.isImmune(o)) continue;
      const dx = o.currPos.x - orb.pos.x;
      const dz = o.currPos.z - orb.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > ORB_HOMING_RANGE || d < 1e-3) continue;
      const along = (dx * hx + dz * hz) / d;
      if (along < a.homingCone) continue;
      const score = along - d / ORB_HOMING_RANGE;
      if (score > bestScore) {
        bestScore = score;
        best = o;
      }
    }
    if (!best) return;
    const want = Math.atan2(best.currPos.x - orb.pos.x, best.currPos.z - orb.pos.z);
    const have = Math.atan2(hx, hz);
    const delta = M.clamp(M.wrapAngle(want - have), -a.homingRate * dt, a.homingRate * dt);
    const yaw = have + delta;
    orb.vel.x = Math.sin(yaw) * speed;
    orb.vel.z = Math.cos(yaw) * speed;
    // Follow the target's height a little, so orbs can reach karts on ramps.
    const dy = best.currPos.y + 0.4 - orb.pos.y;
    orb.vel.y = M.clamp(dy * 2, -6, 6);
  }

  orbKartHit(orb, a) {
    const owner = orb.ownerId;
    let best = null;
    let bestT = Infinity;
    const ax = orb.prev.x;
    const ay = orb.prev.y;
    const az = orb.prev.z;
    const dx = orb.pos.x - ax;
    const dy = orb.pos.y - ay;
    const dz = orb.pos.z - az;
    const len2 = dx * dx + dy * dy + dz * dz;
    const reach = a.hitRadius + KART_RADIUS;
    for (const o of this.sim.vehicles) {
      if (o.id === owner || !o.alive || o.phased) continue;
      const px = o.currPos.x - ax;
      const py = o.currPos.y - ay;
      const pz = o.currPos.z - az;
      let t = len2 > 1e-9 ? (px * dx + py * dy + pz * dz) / len2 : 0;
      t = M.clamp(t, 0, 1);
      const cx = ax + dx * t - o.currPos.x;
      const cy = ay + dy * t - o.currPos.y;
      const cz = az + dz * t - o.currPos.z;
      const d = Math.sqrt(cx * cx + cy * cy + cz * cz);
      const prevClosest = orb.closest.get(o.id);
      if (prevClosest === undefined || d < prevClosest) orb.closest.set(o.id, d);
      if (d <= reach && t < bestT) {
        bestT = t;
        best = o;
      }
    }
    return best;
  }

  /** Removes an orb, bursting it with damage when `burst` is true. */
  finishOrb(index, target, at, burst) {
    const sim = this.sim;
    const combat = sim.combat;
    const a = ABILITIES.plasmaOrb;
    const orb = this.orbs[index];
    this.orbs.splice(index, 1);
    const owner = sim.vehicleById(orb.ownerId);
    const pos = at || orb.pos;
    if (burst) {
      if (target) {
        if (!combat.blocksEffects(target)) {
          const speed = Math.hypot(orb.vel.x, orb.vel.z) || 1;
          const vel = target.body.linvel();
          target.body.setLinvel({
            x: vel.x + (orb.vel.x / speed) * a.knockback,
            y: Math.max(vel.y, 0) + 3.5,
            z: vel.z + (orb.vel.z / speed) * a.knockback,
          }, true);
        }
        combat.applyDamage(target, a.damage, owner, 'plasmaOrb');
      }
      for (const o of sim.vehicles) {
        if (o === target || o.id === orb.ownerId || !o.alive) continue;
        const d = Math.hypot(o.currPos.x - pos.x, o.currPos.y - pos.y, o.currPos.z - pos.z);
        if (d <= a.splashRadius) combat.applyDamage(o, a.splashDamage * (1 - 0.5 * (d / a.splashRadius)), owner, 'plasmaOrb');
      }
    }
    // Karts that the orb passed close to without hitting dodged it.
    for (const [id, d] of orb.closest) {
      if (d > ORB_NEAR_MISS || id === target?.id) continue;
      const o = sim.vehicleById(id);
      if (o && o.alive) combat.nearMiss(o, COMBAT.energy.nearMissOrb);
    }
    sim.emit(burst ? 'orbBurst' : 'orbFizzle', {
      id: orb.id, ownerId: orb.ownerId, hitId: target?.id ?? null, pos: { x: pos.x, y: pos.y, z: pos.z },
    });
  }

  updateTrails(dt) {
    const sim = this.sim;
    const combat = sim.combat;
    const a = ABILITIES.electricTrail;
    let write = 0;
    for (const seg of this.trails) {
      seg.age += dt;
      if (seg.age < a.segmentLife) this.trails[write++] = seg;
    }
    this.trails.length = write;
    if (write === 0) return;

    const reach = a.width / 2 + KART_RADIUS * 0.9;
    const reach2 = reach * reach;
    for (const v of sim.vehicles) {
      if (!v.alive || combat.isImmune(v)) continue;
      const rec = combat.record(v);
      if (rec.trailCooldown > 0) continue;
      const p = v.currPos;
      for (const seg of this.trails) {
        if (seg.ownerId === v.id) continue;
        if (Math.abs(p.y - (seg.ay + seg.by) / 2) > 1.8) continue;
        if (M.segmentDistSqXZ(p.x, p.z, seg.ax, seg.az, seg.bx, seg.bz) > reach2) continue;
        rec.trailCooldown = a.hitInterval;
        const owner = sim.vehicleById(seg.ownerId);
        if (!combat.blocksEffects(v)) {
          const firstHit = v.fx.slow <= 0;
          v.fx.slow = a.slowTime;
          if (firstHit) {
            const vel = v.body.linvel();
            v.body.setLinvel({ x: vel.x * 0.8, y: vel.y, z: vel.z * 0.8 }, true);
          }
          sim.emit('statusApplied', { vehicleId: v.id, status: 'slow', sourceId: seg.ownerId, duration: a.slowTime });
        }
        combat.applyDamage(v, a.damagePerHit, owner, 'electricTrail');
        break;
      }
    }
  }
}
