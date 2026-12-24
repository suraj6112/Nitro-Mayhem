// Area hazards that have no collider: lava and magma vents.
//
// Both depend only on kart positions and the simulation clock, so a client predicting
// its own kart applies the same drag and the same eruption launch as the server.
// Damage goes through the combat system, which is off on clients and in Free Drive.

import { GROUND_RAY_GROUPS } from '../constants.js';

/** Where a vent is in its cycle at time t: 'idle', 'warn' or 'erupt', and the time left in it. */
export function ventState(def, t) {
  const p = def.period;
  let u = ((t / p + def.phase) % 1) * p;
  if (u < 0) u += p;
  const eruptAt = p - def.erupt;
  const warnAt = eruptAt - def.warn;
  if (u >= eruptAt) return { state: 'erupt', left: p - u, into: u - eruptAt };
  if (u >= warnAt) return { state: 'warn', left: eruptAt - u, into: u - warnAt };
  return { state: 'idle', left: warnAt - u, into: u };
}

/** The lava zone containing (x, z), or null. */
export function lavaZoneAt(lava, x, z) {
  if (!lava) return null;
  for (const zn of lava.zones) {
    if (x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1) return zn;
  }
  return null;
}

const DOWN = Object.freeze({ x: 0, y: -1, z: 0 });
// The kart burns once the ground under its middle is below the molten surface.
const SUBMERGED = 0.12;
const LAUNCH_COOLDOWN = 1.2;
const VENT_REACH = 3.5; // how far above the vent mouth the blast still reaches

export class ArenaHazards {
  constructor(sim, arena) {
    this.sim = sim;
    this.lava = arena.lava ?? null;
    this.vents = (arena.vents || []).map((def) => ({ def, state: ventState(def, 0).state }));
    // Per kart: damage waiting to be dealt, time to the next damage tick, launch cooldowns.
    this.burns = new Map();
  }

  get active() {
    return !!this.lava || this.vents.length > 0;
  }

  /**
   * The kart is down in the lava: over molten ground and low enough to touch it. Not on a
   * bridge, a raised lift or a tile over it, not on the dry top of a bank, not flying over.
   */
  inLava(v) {
    const lava = this.lava;
    if (!lava) return false;
    const p = v.currPos;
    if (p.y >= lava.burnLine || lavaZoneAt(lava, p.x, p.z) === null) return false;
    const reach = p.y - lava.surface + 2;
    const toi = this.sim.castRay(p, DOWN, reach, GROUND_RAY_GROUPS);
    return toi === null || p.y - toi < lava.surface + SUBMERGED;
  }

  record(v) {
    let r = this.burns.get(v.id);
    if (!r) {
      r = { lava: 0, vent: 0, tick: 0, launchCooldown: 0, ventId: null };
      this.burns.set(v.id, r);
    }
    return r;
  }

  postStep(dt) {
    const sim = this.sim;
    const t = sim.time;
    for (const vent of this.vents) {
      const s = ventState(vent.def, t).state;
      if (s !== vent.state) {
        vent.state = s;
        if (s === 'warn' || s === 'erupt') {
          const [x, y, z] = vent.def.pos;
          sim.emit(s === 'warn' ? 'ventWarn' : 'ventErupt', { id: vent.def.id, pos: { x, y, z } });
        }
      }
    }

    const lava = this.lava;
    for (const v of sim.vehicles) {
      const r = this.record(v);
      r.launchCooldown = Math.max(0, r.launchCooldown - dt);
      if (!v.alive) {
        v.inLava = false;
        r.lava = 0;
        r.vent = 0;
        continue;
      }

      const burning = this.inLava(v);
      if (burning && !v.inLava) sim.emit('lavaEnter', { vehicleId: v.id });
      v.inLava = burning;
      if (burning) {
        // Molten rock holds the kart back.
        const vel = v.body.linvel();
        const k = Math.exp(-lava.drag * dt);
        v.body.setLinvel({ x: vel.x * k, y: vel.y, z: vel.z * k }, true);
        r.lava += lava.dps * dt;
      } else {
        r.lava = 0;
      }

      for (const vent of this.vents) {
        if (vent.state !== 'erupt') continue;
        const def = vent.def;
        const p = v.currPos;
        const dx = p.x - def.pos[0];
        const dz = p.z - def.pos[2];
        const d = Math.hypot(dx, dz);
        if (d > def.radius || p.y > def.pos[1] + VENT_REACH) continue;
        r.vent += def.dps * dt;
        if (r.launchCooldown <= 0) {
          // Thrown up and a little outwards, away from the vent mouth.
          r.launchCooldown = LAUNCH_COOLDOWN;
          const vel = v.body.linvel();
          const out = d > 0.3 ? 3.5 / d : 0;
          v.body.setLinvel({ x: vel.x + dx * out, y: Math.max(vel.y, def.launch), z: vel.z + dz * out }, true);
          sim.emit('ventLaunch', { vehicleId: v.id, id: def.id });
        }
      }

      // Burns land in ticks, so the damage numbers read as a few hits, not sixty a second.
      r.tick -= dt;
      if (r.tick <= 0 && (r.lava >= 1 || r.vent >= 1)) {
        r.tick = lava?.tick ?? 0.25;
        if (r.lava >= 1) {
          const dmg = Math.floor(r.lava);
          r.lava -= dmg;
          sim.combat.applyDamage(v, dmg, null, 'lava');
        }
        if (v.alive && r.vent >= 1) {
          const dmg = Math.floor(r.vent);
          r.vent -= dmg;
          sim.combat.applyDamage(v, dmg, null, 'vent');
        }
      }
    }
  }
}
