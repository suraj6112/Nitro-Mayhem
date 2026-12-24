import { LOCAL_FORWARD } from '../constants.js';
import { COMBAT } from '../config/combat.js';
import { ABILITIES } from '../config/abilities.js';
import * as M from '../math.js';

const RAM = ABILITIES.nitroRam;
const fwd = M.v3();

const pairKey = (a, b) => (a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`);

/**
 * Health, damage, destruction, respawning and energy.
 *
 * Damage always goes through applyDamage, so shields, immunity, credit for
 * eliminations and the damage events the client shows are handled in one place.
 * When the simulation runs without combat (Free Drive) karts never take damage
 * and a fall respawns them at once, but energy still works for practice.
 */
export class CombatSystem {
  constructor(sim) {
    this.sim = sim;
    this.enabled = sim.options.combat;
    this.records = new Map();
    this.pairCooldowns = new Map();
    this.passes = new Map();
  }

  record(v) {
    let rec = this.records.get(v.id);
    if (!rec) {
      rec = {
        damageBy: new Map(), lastHitBy: null, lastHitTime: -Infinity, respawnAt: 0,
        hazardCooldown: 0, trailCooldown: 0, nearMissCooldown: 0,
      };
      this.records.set(v.id, rec);
    }
    return rec;
  }

  /** Phased, spawn protected or destroyed: nothing can hurt or move it. */
  isImmune(v) {
    return !v.alive || v.fx.phase > 0 || v.fx.protect > 0;
  }

  /** Immune or shielded: pulls, launches, slows and knockback from abilities do not apply. */
  blocksEffects(v) {
    return this.isImmune(v) || v.fx.shield > 0;
  }

  addEnergy(v, amount, source) {
    if (!v.alive || !(amount > 0)) return 0;
    const before = v.energy;
    v.energy = Math.min(COMBAT.energy.max, v.energy + amount);
    const gained = v.energy - before;
    if (gained > 0) this.sim.emit('energy', { vehicleId: v.id, amount: gained, source });
    return gained;
  }

  /**
   * Deals damage to `target`. `source` is the kart responsible, or null for the arena.
   * Returns the health actually removed.
   */
  applyDamage(target, amount, source, cause) {
    if (!this.enabled || !target.alive || !(amount > 0)) return 0;
    const sim = this.sim;
    if (source === target) source = null;
    if (this.isImmune(target)) {
      sim.emit('damageBlocked', { targetId: target.id, sourceId: source?.id ?? null, cause, reason: target.fx.phase > 0 ? 'phase' : 'protected' });
      return 0;
    }
    // Armour: some classes take less from every hit.
    let dmg = Math.max(1, Math.round(amount * target.cfg.combat.damageTaken));
    let absorbed = 0;
    const fx = target.fx;
    if (fx.shield > 0) {
      absorbed = Math.min(fx.shieldHp, dmg);
      fx.shieldHp -= absorbed;
      dmg -= absorbed;
      if (fx.shieldHp <= 0) {
        fx.shield = 0;
        fx.shieldHp = 0;
        sim.emit('shieldBroken', { vehicleId: target.id });
      }
    }
    target.health = Math.max(0, target.health - dmg);
    target.lastDamageTime = sim.time;
    const rec = this.record(target);
    if (source) {
      const prev = rec.damageBy.get(source.id);
      rec.damageBy.set(source.id, { amount: (prev ? prev.amount : 0) + dmg + absorbed, time: sim.time });
      rec.lastHitBy = source.id;
      rec.lastHitTime = sim.time;
    }
    const p = target.currPos;
    sim.emit('damage', {
      targetId: target.id, sourceId: source?.id ?? null, amount: dmg, absorbed, cause,
      health: target.health, pos: { x: p.x, y: p.y, z: p.z },
    });
    if (target.health <= 0) this.destroy(target, source, cause);
    return dmg;
  }

  destroy(target, source, cause) {
    const sim = this.sim;
    const rec = this.record(target);
    let killerId = source && source !== target ? source.id : null;
    if (!killerId && rec.lastHitBy && sim.time - rec.lastHitTime <= COMBAT.creditWindow) killerId = rec.lastHitBy;
    const assists = [];
    for (const [id, d] of rec.damageBy) {
      if (id === killerId) continue;
      if (sim.time - d.time <= COMBAT.assist.window && d.amount >= COMBAT.assist.minDamage) assists.push(id);
    }
    const p = target.currPos;
    const pos = { x: p.x, y: p.y, z: p.z };
    const vel = { x: target.preVel.x, y: target.preVel.y, z: target.preVel.z };
    target.health = 0;
    target.disable();
    rec.damageBy.clear();
    rec.lastHitBy = null;
    rec.lastHitTime = -Infinity;
    rec.respawnAt = sim.time + COMBAT.respawn.delay;
    sim.abilities.onDestroyed(target);
    sim.emit('destroyed', { victimId: target.id, killerId, assists, cause, pos, vel, respawnIn: COMBAT.respawn.delay });
  }

  /** The kart fell out of the world. */
  fellOut(v) {
    if (this.enabled) this.destroy(v, null, 'fall');
    else v.respawn();
  }

  /** Called with every contact force event between two collider owners. */
  onContact(a, b, magnitude) {
    if (!this.enabled) return;
    if (a?.kind === 'vehicle' && b?.kind === 'vehicle') {
      this.ramHit(a.vehicle, b.vehicle);
      return;
    }
    if (a?.kind === 'vehicle' && b?.kind === 'mover') this.hazardHit(a.vehicle, magnitude);
    else if (b?.kind === 'vehicle' && a?.kind === 'mover') this.hazardHit(b.vehicle, magnitude);
  }

  /** Kart-into-kart damage from the closing speed just before contact. */
  ramHit(a, b) {
    const sim = this.sim;
    if (!a.alive || !b.alive) return;
    const key = pairKey(a, b);
    const pass = this.passes.get(key);
    if (pass) pass.contact = true;
    if ((this.pairCooldowns.get(key) ?? -Infinity) > sim.time) return;

    let nx = b.currPos.x - a.currPos.x;
    let nz = b.currPos.z - a.currPos.z;
    const len = Math.hypot(nx, nz) || 1;
    nx /= len;
    nz /= len;
    const va = a.preVel.x * nx + a.preVel.z * nz;
    const vb = b.preVel.x * nx + b.preVel.z * nz;
    const closing = va - vb;
    const attacker = va >= -vb ? a : b;
    const victim = attacker === a ? b : a;
    const ramming = attacker.fx.ram > 0;
    const threshold = ramming ? RAM.minClosingSpeed : COMBAT.ram.threshold;
    if (closing < threshold) return;
    this.pairCooldowns.set(key, sim.time + COMBAT.ram.pairCooldown);

    const dirX = attacker === a ? nx : -nx;
    const dirZ = attacker === a ? nz : -nz;
    M.rotate(attacker.currRot, LOCAL_FORWARD, fwd);
    const front = fwd.x * dirX + fwd.z * dirZ > 0.6;
    const r = COMBAT.ram;
    let dmg = Math.min(r.max, Math.max(0, closing - r.threshold) * r.perMs);
    if (front) dmg *= r.frontBonus;
    if (ramming) {
      dmg = Math.max(RAM.minDamage, dmg * RAM.damageMultiplier);
      if (!this.blocksEffects(victim)) {
        const v = victim.body.linvel();
        victim.body.setLinvel({ x: v.x + dirX * RAM.knockback, y: v.y + RAM.knockback * 0.35, z: v.z + dirZ * RAM.knockback }, true);
      }
    }
    sim.emit('ram', {
      attackerId: attacker.id, victimId: victim.id, closing, ramming,
      pos: { x: (a.currPos.x + b.currPos.x) / 2, y: (a.currPos.y + b.currPos.y) / 2 + 0.3, z: (a.currPos.z + b.currPos.z) / 2 },
    });
    if (dmg > 0) {
      // Heavy classes hit harder and shrug off rams; light ones the other way round.
      this.applyDamage(victim, dmg * attacker.cfg.combat.ramDealt * victim.cfg.combat.ramTaken, attacker, ramming ? 'nitroRam' : 'ram');
      // Ramming is not free, unless you are in Nitro Ram.
      if (!ramming && attacker.alive) this.applyDamage(attacker, dmg * r.attackerShare * attacker.cfg.combat.ramTaken, victim, 'ram');
    }
  }

  hazardHit(v, magnitude) {
    if (!v.alive) return;
    const rec = this.record(v);
    if (rec.hazardCooldown > 0) return;
    const h = COMBAT.hazard;
    const impactSpeed = (magnitude * (1 / 60)) / v.mass;
    if (impactSpeed < h.minImpact) return;
    rec.hazardCooldown = h.cooldown;
    this.applyDamage(v, Math.min(h.max, h.base + (impactSpeed - h.minImpact) * h.perMs), null, 'hazard');
  }

  /** Before the karts move: status effect timers. */
  preStep(dt) {
    const sim = this.sim;
    for (const v of sim.vehicles) {
      const rec = this.record(v);
      rec.hazardCooldown = Math.max(0, rec.hazardCooldown - dt);
      rec.trailCooldown = Math.max(0, rec.trailCooldown - dt);
      rec.nearMissCooldown = Math.max(0, rec.nearMissCooldown - dt);
      if (!v.alive) continue;
      const fx = v.fx;
      if (fx.slow > 0) fx.slow = Math.max(0, fx.slow - dt);
      if (fx.scramble > 0) fx.scramble = Math.max(0, fx.scramble - dt);
      if (fx.protect > 0) {
        fx.protect = Math.max(0, fx.protect - dt);
        if (fx.protect === 0) sim.emit('protectionEnd', { vehicleId: v.id });
      }
      if (fx.ram > 0) {
        fx.ram = Math.max(0, fx.ram - dt);
        if (fx.ram === 0) sim.emit('abilityEnd', { vehicleId: v.id, ability: 'nitroRam' });
      }
      if (fx.trail > 0) {
        fx.trail = Math.max(0, fx.trail - dt);
        if (fx.trail === 0) sim.emit('abilityEnd', { vehicleId: v.id, ability: 'electricTrail' });
      }
      if (fx.phase > 0) {
        fx.phase = Math.max(0, fx.phase - dt);
        if (fx.phase === 0) {
          v.setPhased(false);
          sim.emit('abilityEnd', { vehicleId: v.id, ability: 'phaseShift' });
        }
      }
      if (fx.shield > 0) {
        fx.shield = Math.max(0, fx.shield - dt);
        if (fx.shield === 0) {
          fx.shieldHp = 0;
          sim.emit('abilityEnd', { vehicleId: v.id, ability: 'energyShield' });
        }
      }
    }
  }

  /** After physics: energy rewards, regeneration, near misses and respawns. */
  postStep(dt) {
    const sim = this.sim;
    const E = COMBAT.energy;
    const events = sim.events;
    const count = events.length;
    for (let i = 0; i < count; i++) {
      const e = events[i];
      if (e.type === 'driftEnd') {
        if (e.tier > 0) this.addEnergy(sim.vehicleById(e.vehicleId), E.driftTier[e.tier - 1] * e.multiplier, 'drift');
      } else if (e.type === 'landed') {
        if (e.clean && e.airTime >= E.landingMinAir) {
          const amount = Math.min(E.landingMax, E.landingBase + E.landingPerAirSecond * e.airTime);
          this.addEnergy(sim.vehicleById(e.vehicleId), amount, 'landing');
        }
      } else if (e.type === 'gate') {
        this.addEnergy(sim.vehicleById(e.vehicleId), E.gate, 'gate');
      }
    }

    const H = COMBAT.health;
    for (const v of sim.vehicles) {
      if (v.alive) {
        if (this.enabled && v.health < v.maxHealth && sim.time - v.lastDamageTime >= H.regenDelay) {
          v.health = Math.min(v.maxHealth, v.health + H.regenPerSec * dt);
        }
      } else if (this.enabled && sim.time >= this.record(v).respawnAt) {
        this.respawn(v);
      }
    }
    this.checkNearMisses();
  }

  /** Fast, close passes between karts without touching earn both a little energy. */
  checkNearMisses() {
    const E = COMBAT.energy;
    const vehicles = this.sim.vehicles;
    const near = E.nearMissPassDistance;
    const far = near + 1.5;
    for (let i = 0; i < vehicles.length; i++) {
      const a = vehicles[i];
      for (let j = i + 1; j < vehicles.length; j++) {
        const b = vehicles[j];
        const key = pairKey(a, b);
        let pass = this.passes.get(key);
        if (!a.alive || !b.alive) {
          if (pass) pass.close = false;
          continue;
        }
        const dx = a.currPos.x - b.currPos.x;
        const dy = a.currPos.y - b.currPos.y;
        const dz = a.currPos.z - b.currPos.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < near) {
          if (!pass) {
            pass = { close: false, fast: false, contact: false };
            this.passes.set(key, pass);
          }
          if (!pass.close) {
            pass.close = true;
            pass.fast = false;
            pass.contact = false;
          }
          const va = a.body.linvel();
          const vb = b.body.linvel();
          if (Math.hypot(va.x - vb.x, va.z - vb.z) >= E.nearMissPassSpeed) pass.fast = true;
        } else if (pass?.close && d > far) {
          pass.close = false;
          if (pass.fast && !pass.contact) {
            this.nearMiss(a);
            this.nearMiss(b);
          }
        }
      }
    }
  }

  nearMiss(v, amount = COMBAT.energy.nearMissPass) {
    const rec = this.record(v);
    if (rec.nearMissCooldown > 0) return;
    rec.nearMissCooldown = COMBAT.energy.nearMissCooldown;
    if (this.addEnergy(v, amount, 'nearMiss') > 0) this.sim.emit('nearMiss', { vehicleId: v.id });
  }

  respawn(v) {
    const sim = this.sim;
    const spawn = this.pickSpawn(v);
    v.revive(spawn);
    v.resetCombat();
    v.fx.protect = COMBAT.respawn.protection;
    sim.emit('respawned', { vehicleId: v.id, pos: { x: spawn.x, y: spawn.y, z: spawn.z }, protection: COMBAT.respawn.protection });
  }

  /** Picks a spawn point away from live enemies, varying between the safest few. */
  pickSpawn(v) {
    const sim = this.sim;
    const scored = sim.arena.spawns.map((s) => {
      let nearest = Infinity;
      for (const o of sim.vehicles) {
        if (o === v || !o.alive) continue;
        nearest = Math.min(nearest, Math.hypot(o.currPos.x - s.x, o.currPos.z - s.z));
      }
      return { s, nearest };
    });
    scored.sort((p, q) => q.nearest - p.nearest);
    const safe = scored.filter((p) => p.nearest >= COMBAT.respawn.safeDistance);
    const pool = safe.length > 0 ? safe.slice(0, 3) : scored.slice(0, 1);
    return pool[Math.floor(sim.rng() * pool.length)].s;
  }
}
