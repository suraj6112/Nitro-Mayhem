import { describe, it, expect } from 'vitest';
import { Simulation } from '../src/sim/Simulation.js';
import { createInput } from '../src/vehicle/input.js';
import { ABILITIES } from '../src/config/abilities.js';
import { COMBAT } from '../src/config/combat.js';
import { TEST_ARENA } from './helpers.js';

const HALF_PI = Math.PI / 2;

/** Flat combat arena with an energy capsule and an ability pod off to the side. */
const COMBAT_ARENA = Object.freeze({
  ...TEST_ARENA,
  id: 'test-combat',
  capsules: [{ id: 'cap', pos: [150, 1, 0] }],
  abilityPods: [{ id: 'pod', pos: [150, 1, 40] }],
});

/** A combat simulation with karts placed at [x, z, yaw] positions, settled on their wheels. */
async function arena(placements, { combat = true } = {}) {
  const sim = await Simulation.create(COMBAT_ARENA, { combat, seed: 7 });
  const karts = placements.map((_, i) => sim.addVehicle('phantom', 0, `k${i}`));
  placements.forEach(([x, z, yaw = 0], i) => karts[i].teleport({ x, y: 1, z }, yaw));
  run(sim, 30);
  for (const k of karts) k.energy = COMBAT.energy.max;
  return { sim, karts };
}

/** Steps with per-kart inputs (an object, or a function of the step index). */
function run(sim, steps, inputs = {}) {
  const events = [];
  for (let i = 0; i < steps; i++) {
    const frame = typeof inputs === 'function' ? inputs(i) : inputs;
    const full = {};
    for (const [id, inp] of Object.entries(frame)) full[id] = { ...createInput(), ...inp };
    sim.step(full);
    events.push(...sim.events);
  }
  return events;
}

/** Presses the ability button in the given slot for one step, then releases it. */
function useSlot(sim, kart, slot, steps = 1, extra = {}) {
  const ev = run(sim, 1, { [kart.id]: { ability: true, slot, ...extra } });
  return ev.concat(run(sim, steps, { [kart.id]: extra }));
}

function give(kart, ...abilities) {
  kart.loadout.slots = abilities;
  kart.loadout.selected = 0;
  kart.loadout.cooldowns = {};
}

const ofType = (events, type) => events.filter((e) => e.type === type);
const planarSpeed = (k) => Math.hypot(k.body.linvel().x, k.body.linvel().z);

describe('abilities', () => {
  it('every kart starts with the Plasma Orb and one other ability', async () => {
    const { karts } = await arena([[0, 0], [20, 0]]);
    for (const k of karts) {
      expect(k.loadout.slots[0]).toBe('plasmaOrb');
      expect(k.loadout.slots).toHaveLength(2);
      expect(k.loadout.slots[1]).not.toBe('plasmaOrb');
    }
  });

  it('a plasma orb flies forward, hits the kart ahead, costs energy and starts a cooldown', async () => {
    // Target 20 m north of the shooter, who faces north (yaw 0).
    const { sim, karts: [a, b] } = await arena([[0, 0, 0], [0, -20, 0]]);
    give(a, 'plasmaOrb');
    const before = a.energy;
    const events = useSlot(sim, a, 0, 90);
    expect(ofType(events, 'ability')[0]).toMatchObject({ vehicleId: 'k0', ability: 'plasmaOrb' });
    expect(a.energy).toBeCloseTo(before - ABILITIES.plasmaOrb.cost + 0, 0);
    const hit = ofType(events, 'damage').find((e) => e.targetId === 'k1');
    expect(hit).toMatchObject({ sourceId: 'k0', cause: 'plasmaOrb', amount: ABILITIES.plasmaOrb.damage });
    expect(b.health).toBe(COMBAT.health.max - ABILITIES.plasmaOrb.damage);
    expect(ofType(events, 'orbBurst')[0].hitId).toBe('k1');
    expect(sim.abilities.orbs).toHaveLength(0);
    expect(a.loadout.cooldowns.plasmaOrb).toBeGreaterThan(0);
  });

  it('homes gently onto a target slightly off the line of fire', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0, 0], [6, -28, 0]]);
    give(a, 'plasmaOrb');
    const events = useSlot(sim, a, 0, 120);
    expect(ofType(events, 'damage').some((e) => e.targetId === b.id && e.cause === 'plasmaOrb')).toBe(true);
  });

  it('bursts on walls instead of passing through them', async () => {
    // The test wall is at z = -180; fire north from 20 m in front of it.
    const { sim, karts: [a] } = await arena([[0, -158, 0]]);
    give(a, 'plasmaOrb');
    const events = useSlot(sim, a, 0, 90);
    const burst = ofType(events, 'orbBurst')[0];
    expect(burst).toBeDefined();
    expect(burst.hitId).toBeNull();
    expect(burst.pos.z).toBeGreaterThan(-180);
  });

  it('refuses to fire without enough energy or while cooling down, and says why', async () => {
    const { sim, karts: [a] } = await arena([[0, 0]]);
    give(a, 'shockwave');
    a.energy = 5;
    let events = useSlot(sim, a, 0, 2);
    expect(ofType(events, 'abilityDenied')[0]).toMatchObject({ reason: 'energy' });
    a.energy = 100;
    useSlot(sim, a, 0, 30);
    events = useSlot(sim, a, 0, 2);
    expect(ofType(events, 'abilityDenied')[0]).toMatchObject({ reason: 'cooldown' });
  });

  it('cycles and selects ability slots', async () => {
    const { sim, karts: [a] } = await arena([[0, 0]]);
    give(a, 'plasmaOrb', 'shockwave', 'energyShield');
    run(sim, 1, { k0: { cycle: true } });
    expect(a.loadout.selected).toBe(1);
    run(sim, 1, { k0: { cycle: true } }); // held: no second cycle
    expect(a.loadout.selected).toBe(1);
    run(sim, 1, {});
    run(sim, 1, { k0: { cycle: true } });
    expect(a.loadout.selected).toBe(2);
    run(sim, 1, { k0: { slot: 0 } });
    expect(a.loadout.selected).toBe(0);
  });

  it('shockwave shoves nearby karts away with damage that falls off with distance', async () => {
    const { sim, karts: [a, near, far, out] } = await arena([[0, 0], [4, 0], [-9, 0], [40, 0]]);
    give(a, 'shockwave');
    const events = useSlot(sim, a, 0, 1);
    const dmg = (id) => ofType(events, 'damage').find((e) => e.targetId === id)?.amount ?? 0;
    expect(dmg('k1')).toBeGreaterThan(dmg('k2'));
    expect(dmg('k2')).toBeGreaterThan(0);
    expect(dmg('k3')).toBe(0);
    expect(near.body.linvel().x).toBeGreaterThan(5);
    expect(far.body.linvel().x).toBeLessThan(-2);
    expect(planarSpeed(out)).toBeLessThan(0.5);
  });

  it('magnetic pulse drags karts in and scrambles their steering', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0], [10, 0]]);
    give(a, 'magneticPulse');
    useSlot(sim, a, 0, 1);
    expect(b.body.linvel().x).toBeLessThan(-4);
    expect(b.fx.scramble).toBeGreaterThan(1);
    // Holding straight while scrambled still wobbles the steering.
    let maxSteer = 0;
    for (let i = 0; i < 30; i++) {
      run(sim, 1, { k1: { throttle: 1, steer: 0 } });
      maxSteer = Math.max(maxSteer, Math.abs(b.steerSmooth));
    }
    expect(maxSteer).toBeGreaterThan(0.3);
  });

  it('gravity flip throws nearby karts into the air', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0], [6, 0]]);
    give(a, 'gravityFlip');
    useSlot(sim, a, 0, 1);
    expect(b.body.linvel().y).toBeGreaterThan(6);
    let peak = 0;
    for (let i = 0; i < 80; i++) {
      run(sim, 1);
      peak = Math.max(peak, b.currPos.y);
    }
    expect(peak).toBeGreaterThan(2.2);
    run(sim, 120);
    expect(b.upDot).toBeGreaterThan(0.8);
    expect(b.health).toBe(COMBAT.health.max - ABILITIES.gravityFlip.damage);
  });

  it('nitro ram raises top speed and turns contact into heavy damage', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0, 0], [0, -30, HALF_PI]]);
    give(a, 'nitroRam');
    b.fx.protect = 0;
    const events = useSlot(sim, a, 0, 120, { throttle: 1 });
    const ram = ofType(events, 'damage').find((e) => e.targetId === b.id);
    expect(ram).toMatchObject({ cause: 'nitroRam', sourceId: a.id });
    expect(ram.amount).toBeGreaterThanOrEqual(ABILITIES.nitroRam.minDamage);
    // The rammer takes no recoil damage.
    expect(ofType(events, 'damage').some((e) => e.targetId === a.id)).toBe(false);
  });

  it('nitro ram is faster than plain driving', async () => {
    const plain = await arena([[0, 0, 0]]);
    run(plain.sim, 150, { k0: { throttle: 1 } });
    const boosted = await arena([[0, 0, 0]]);
    give(boosted.karts[0], 'nitroRam');
    useSlot(boosted.sim, boosted.karts[0], 0, 149, { throttle: 1 });
    expect(planarSpeed(boosted.karts[0])).toBeGreaterThan(planarSpeed(plain.karts[0]) + 6);
  });

  it('electric trail slows and zaps a kart following through it', async () => {
    // Leader drives north from z = 0; the follower starts 12 m behind it.
    const { sim, karts: [lead, follow] } = await arena([[0, 0, 0], [0, 12, 0]]);
    give(lead, 'electricTrail');
    const events = useSlot(sim, lead, 0, 150, { throttle: 1 });
    expect(sim.abilities.trails.length).toBeGreaterThan(10);
    // Second half: the follower drives through the trail.
    const more = run(sim, 120, { k0: { throttle: 1 }, k1: { throttle: 1 } });
    const all = events.concat(more);
    expect(ofType(all, 'statusApplied').some((e) => e.vehicleId === follow.id && e.status === 'slow')).toBe(true);
    expect(ofType(all, 'damage').some((e) => e.targetId === follow.id && e.cause === 'electricTrail')).toBe(true);
  });

  it('phase shift passes through karts untouched and solidifies afterwards', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0, 0], [0, -14, 0]]);
    give(a, 'phaseShift');
    b.fx.protect = 0;
    const events = useSlot(sim, a, 0, 100, { throttle: 1 });
    expect(a.currPos.z).toBeLessThan(b.currPos.z - 4);
    expect(ofType(events, 'ram')).toHaveLength(0);
    expect(ofType(events, 'damage')).toHaveLength(0);
    const later = run(sim, 100, { k0: { throttle: 1 } });
    expect(a.phased).toBe(false);
    expect(ofType(later, 'abilityEnd')[0]).toMatchObject({ vehicleId: 'k0', ability: 'phaseShift' });
  });

  it('a phased kart cannot be hurt and cannot attack', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0, 0], [0, -20, 0]]);
    give(a, 'phaseShift', 'plasmaOrb');
    give(b, 'shockwave');
    useSlot(sim, a, 0, 30);
    expect(a.phased).toBe(true);
    expect(sim.combat.applyDamage(a, 50, b, 'test')).toBe(0);
    expect(a.health).toBe(COMBAT.health.max);
    const events = useSlot(sim, a, 1, 5);
    expect(ofType(events, 'abilityDenied')[0]).toMatchObject({ reason: 'phased' });
  });

  it('energy shield absorbs damage and status effects, then breaks', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0], [8, 0]]);
    give(a, 'energyShield');
    give(b, 'magneticPulse');
    useSlot(sim, a, 0, 1);
    useSlot(sim, b, 0, 1);
    expect(a.health).toBe(COMBAT.health.max);
    expect(a.fx.scramble).toBe(0);
    expect(a.fx.shieldHp).toBe(ABILITIES.energyShield.absorb - ABILITIES.magneticPulse.damage);
    const events = [];
    sim.combat.applyDamage(a, 60, b, 'test');
    events.push(...sim.events);
    expect(ofType(events, 'shieldBroken')).toHaveLength(1);
    expect(a.health).toBe(COMBAT.health.max - (60 - (ABILITIES.energyShield.absorb - ABILITIES.magneticPulse.damage)));
  });
});

describe('health, destruction and respawn', () => {
  it('ramming another kart hurts the victim more than the attacker', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0, 0], [0, -40, HALF_PI]]);
    const events = run(sim, 150, { k0: { throttle: 1 } });
    const toB = ofType(events, 'damage').filter((e) => e.targetId === 'k1').reduce((s, e) => s + e.amount, 0);
    const toA = ofType(events, 'damage').filter((e) => e.targetId === 'k0').reduce((s, e) => s + e.amount, 0);
    expect(toB).toBeGreaterThan(5);
    expect(toA).toBeLessThan(toB);
    expect(ofType(events, 'ram')[0]).toMatchObject({ attackerId: 'k0', victimId: 'k1' });
  });

  it('a destroyed kart leaves the world, then respawns protected with a fresh loadout', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0], [30, 0]]);
    give(b, 'plasmaOrb', 'shockwave', 'energyShield');
    b.fx.protect = 0;
    sim.combat.applyDamage(b, 150, a, 'test');
    const destroyed = ofType(sim.events, 'destroyed')[0];
    expect(destroyed).toMatchObject({ victimId: 'k1', killerId: 'k0', respawnIn: COMBAT.respawn.delay });
    expect(b.alive).toBe(false);
    expect(b.body.isEnabled()).toBe(false);
    expect(b.loadout.slots).toHaveLength(2);
    // Dead karts cannot be hurt again or pick anything up.
    expect(sim.combat.applyDamage(b, 10, a, 'test')).toBe(0);
    const events = run(sim, Math.round(COMBAT.respawn.delay * 60) + 2);
    expect(ofType(events, 'respawned').some((e) => e.vehicleId === 'k1')).toBe(true);
    expect(b.alive).toBe(true);
    expect(b.health).toBe(COMBAT.health.max);
    expect(b.fx.protect).toBeGreaterThan(COMBAT.respawn.protection - 0.2);
    expect(sim.combat.applyDamage(b, 30, a, 'test')).toBe(0);
  });

  it('respawns away from enemies when it can', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0], [0, 4]]);
    sim.combat.applyDamage(b, 200, a, 'test');
    run(sim, Math.round(COMBAT.respawn.delay * 60) + 2);
    const d = Math.hypot(b.currPos.x - a.currPos.x, b.currPos.z - a.currPos.z);
    expect(d).toBeGreaterThan(COMBAT.respawn.safeDistance);
  });

  it('attacking ends spawn protection early', async () => {
    const { sim, karts: [a] } = await arena([[0, 0]]);
    give(a, 'shockwave', 'energyShield');
    a.fx.protect = 3;
    useSlot(sim, a, 1, 30);
    expect(a.fx.protect).toBeGreaterThan(2); // shield is not an attack
    const events = useSlot(sim, a, 0, 1);
    expect(a.fx.protect).toBe(0);
    expect(ofType(events, 'protectionEnd')).toHaveLength(1);
  });

  it('credits the last attacker and assists when a kart dies to a fall', async () => {
    const { sim, karts: [a, b, c] } = await arena([[0, 0], [30, 0], [60, 0]]);
    b.fx.protect = 0;
    sim.combat.applyDamage(b, 20, c, 'test');
    sim.combat.applyDamage(b, 10, a, 'test');
    b.teleport({ x: 30, y: -40, z: 0 }, 0);
    const events = run(sim, 2);
    expect(ofType(events, 'destroyed')[0]).toMatchObject({ victimId: 'k1', killerId: 'k0', cause: 'fall', assists: ['k2'] });
  });

  it('regenerates health after staying out of combat', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0], [30, 0]]);
    sim.combat.applyDamage(a, 40, b, 'test');
    run(sim, Math.round((COMBAT.health.regenDelay - 1) * 60));
    expect(a.health).toBe(60);
    run(sim, 3 * 60);
    expect(a.health).toBeGreaterThan(60 + COMBAT.health.regenPerSec * 1.5);
  });

  it('without combat (Free Drive) karts never take damage and a fall respawns at once', async () => {
    const { sim, karts: [a, b] } = await arena([[0, 0], [30, 0]], { combat: false });
    expect(sim.combat.applyDamage(a, 50, b, 'test')).toBe(0);
    a.teleport({ x: 0, y: -40, z: 0 }, 0);
    const events = run(sim, 2);
    expect(ofType(events, 'respawned')).toHaveLength(1);
    expect(a.alive).toBe(true);
  });
});

describe('energy', () => {
  it('a released drift pays energy by tier', async () => {
    const { sim, karts: [a] } = await arena([[0, 0, 0]]);
    a.energy = 0;
    const events = run(sim, 360, (i) => ({ k0: { throttle: 1, steer: i > 90 && i < 300 ? 1 : 0, handbrake: i > 90 && i < 300 } }));
    const drift = ofType(events, 'driftEnd').find((e) => e.tier > 0);
    expect(drift).toBeDefined();
    const gained = ofType(events, 'energy').filter((e) => e.source === 'drift');
    expect(gained[0].amount).toBeCloseTo(COMBAT.energy.driftTier[drift.tier - 1] * drift.multiplier, 5);
  });

  it('flying through an energy gate pays energy', async () => {
    // Same line as the vehicle test: kicker at x = 100, gate just past it.
    const { sim, karts: [a] } = await arena([[100, 0, 0]]);
    a.energy = 0;
    const events = run(sim, 240, { k0: { throttle: 1, nitro: true } });
    expect(ofType(events, 'energy').some((e) => e.source === 'gate' && e.amount === COMBAT.energy.gate)).toBe(true);
  });

  it('capsules refill energy and respawn; pods add abilities, then pay energy when full', async () => {
    const { sim, karts: [a] } = await arena([[150, 6, 0]]);
    a.energy = 10;
    let events = run(sim, 120, { k0: { throttle: 0.6 } });
    expect(ofType(events, 'pickup')[0]).toMatchObject({ id: 'cap', kind: 'capsule' });
    expect(a.energy).toBeCloseTo(10 + COMBAT.energy.capsule, 5);
    expect(sim.pickups.items.find((i) => i.id === 'cap').available).toBe(false);

    a.teleport({ x: 150, y: 1, z: 46 }, 0);
    a.energy = 10;
    give(a, 'plasmaOrb', 'shockwave');
    events = run(sim, 120, { k0: { throttle: 0.6 } });
    const pod = ofType(events, 'pickup').find((e) => e.kind === 'pod');
    expect(pod.ability).toBeTruthy();
    expect(a.loadout.slots).toHaveLength(3);
    expect(new Set(a.loadout.slots).size).toBe(3);

    events = run(sim, 60 * 13);
    expect(ofType(events, 'pickupSpawn').map((e) => e.id).sort()).toEqual(['cap', 'pod']);
  });

  it('a fast, close pass without contact pays a near-miss bonus', async () => {
    // Two karts driving past each other in opposite directions, 2.6 m apart.
    const { sim, karts: [a, b] } = await arena([[0, 30, 0], [2.6, -30, Math.PI]]);
    a.energy = 0;
    b.energy = 0;
    const events = run(sim, 180, { k0: { throttle: 1 }, k1: { throttle: 1 } });
    expect(ofType(events, 'ram')).toHaveLength(0);
    expect(ofType(events, 'nearMiss').map((e) => e.vehicleId).sort()).toEqual(['k0', 'k1']);
  });
});
