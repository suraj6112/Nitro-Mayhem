import { COMBAT } from '../config/combat.js';
import { LOADOUT } from '../config/abilities.js';

export const PICKUP = Object.freeze({
  capsule: { radius: 2.4, respawn: 8 },
  pod: { radius: 2.6, respawn: 12 },
});

/**
 * Energy capsules and ability pods placed by the arena.
 * A kart that cannot use a pickup (full energy, or full slots and full energy)
 * drives through it and leaves it for someone else.
 */
export class PickupSystem {
  constructor(sim) {
    this.sim = sim;
    const arena = sim.arena;
    this.items = [
      ...(arena.capsules || []).map((c) => ({ kind: 'capsule', id: c.id, pos: c.pos, available: true, respawnAt: 0 })),
      ...(arena.abilityPods || []).map((c) => ({ kind: 'pod', id: c.id, pos: c.pos, available: true, respawnAt: 0 })),
    ];
  }

  postStep() {
    const sim = this.sim;
    for (const item of this.items) {
      if (!item.available) {
        if (sim.time >= item.respawnAt) {
          item.available = true;
          sim.emit('pickupSpawn', { id: item.id, kind: item.kind });
        }
        continue;
      }
      const rule = PICKUP[item.kind];
      const r2 = rule.radius * rule.radius;
      const [x, y, z] = item.pos;
      for (const v of sim.vehicles) {
        if (!v.alive) continue;
        const dx = v.currPos.x - x;
        const dy = v.currPos.y - y;
        const dz = v.currPos.z - z;
        if (dx * dx + dz * dz > r2 || Math.abs(dy) > 2.5) continue;
        if (this.collect(item, v)) {
          item.available = false;
          item.respawnAt = sim.time + rule.respawn;
          break;
        }
      }
    }
  }

  collect(item, v) {
    const sim = this.sim;
    const E = COMBAT.energy;
    if (item.kind === 'capsule') {
      if (v.energy >= E.max) return false;
      sim.combat.addEnergy(v, E.capsule, 'capsule');
      sim.emit('pickup', { id: item.id, kind: item.kind, vehicleId: v.id, ability: null });
      return true;
    }
    if (v.loadout.slots.length < LOADOUT.slots) {
      const ability = sim.abilities.grantRandom(v);
      sim.emit('pickup', { id: item.id, kind: item.kind, vehicleId: v.id, ability });
      return true;
    }
    if (v.energy >= E.max) return false;
    sim.combat.addEnergy(v, E.duplicateAbility, 'pod');
    sim.emit('pickup', { id: item.id, kind: item.kind, vehicleId: v.id, ability: null });
    return true;
  }
}
