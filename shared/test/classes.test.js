import { describe, it, expect, beforeAll } from 'vitest';
import { Simulation } from '../src/sim/Simulation.js';
import { MatchSession } from '../src/match/MatchSession.js';
import { createInput } from '../src/vehicle/input.js';
import {
  DEFAULT_VEHICLE_ID, VEHICLES, VEHICLE_IDS, VEHICLE_LIST, VEHICLE_STATS, getVehicleConfig, sanitizeVehicleId, vehicleRatings,
} from '../src/config/vehicles.js';
import { BOT_PERSONALITIES, pickBotVehicle } from '../src/config/bots.js';
import { seededRandom } from '../src/math.js';
import { TEST_ARENA } from './helpers.js';

const HALF_PI = Math.PI / 2;

/** One kart of a class alone on the flat test track, settled on its springs. */
async function solo(id, spawn = 4) {
  const sim = await Simulation.create(TEST_ARENA, { combat: true, seed: 3 });
  const kart = sim.addVehicle(id, spawn, 'k0');
  run(sim, kart, 60, {});
  return { sim, kart };
}

function run(sim, kart, steps, input, onStep) {
  const inp = createInput();
  for (let i = 0; i < steps; i++) {
    Object.assign(inp, typeof input === 'function' ? input(i) : input);
    sim.step({ [kart.id]: inp });
    if (onStep) onStep(i);
  }
}

const yaw = (k) => {
  const q = k.body.rotation();
  return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
};

/** Top speed over 8 s flat out, and the time to reach 15 m/s. */
async function speedTest(id) {
  const { sim, kart } = await solo(id);
  let top = 0;
  let to15 = null;
  run(sim, kart, 60 * 8, { throttle: 1 }, (i) => {
    top = Math.max(top, kart.speed);
    if (to15 === null && kart.speed >= 15) to15 = i / 60;
  });
  return { top, to15 };
}

describe('vehicle classes', () => {
  it('has the five classes, each unlocked at its own level, with ratings from 1 to 5', () => {
    expect(VEHICLE_IDS).toEqual(['phantom', 'speedster', 'bulldozer', 'hover-runner', 'scrap-beast']);
    expect(VEHICLE_LIST[0].id).toBe(DEFAULT_VEHICLE_ID);
    expect(VEHICLE_LIST[0].unlockLevel).toBe(1);
    const levels = VEHICLE_LIST.map((v) => v.unlockLevel);
    expect(new Set(levels).size).toBe(levels.length);
    for (const v of VEHICLE_LIST) {
      const r = vehicleRatings(v.id);
      for (const { id } of VEHICLE_STATS) {
        expect(r[id], `${v.id} ${id}`).toBeGreaterThanOrEqual(1);
        expect(r[id], `${v.id} ${id}`).toBeLessThanOrEqual(5);
      }
      // Every class is best (or joint best) at something: different, not just worse.
      expect(Object.values(r), v.id).toContain(5);
    }
    // No class is better than another at everything.
    for (const a of VEHICLE_IDS) {
      for (const b of VEHICLE_IDS) {
        if (a === b) continue;
        const ra = vehicleRatings(a);
        const rb = vehicleRatings(b);
        expect(VEHICLE_STATS.some(({ id }) => ra[id] < rb[id]), `${a} vs ${b}`).toBe(true);
      }
    }
  });

  it('cleans unknown class ids', () => {
    expect(sanitizeVehicleId('bulldozer')).toBe('bulldozer');
    expect(sanitizeVehicleId('tank-9000')).toBe('phantom');
    expect(sanitizeVehicleId('__proto__')).toBe('phantom');
    expect(sanitizeVehicleId(7)).toBe('phantom');
  });

  it('every class sits level on its springs, with the hover runner floating highest', async () => {
    const heights = {};
    for (const id of VEHICLE_IDS) {
      const { kart } = await solo(id);
      const pos = kart.body.translation();
      expect(kart.upDot, id).toBeGreaterThan(0.99);
      expect(kart.groundedWheels, id).toBe(4);
      // The chassis box stays clear of the floor.
      const clearance = pos.y - kart.cfg.chassis.halfExtents[1];
      expect(clearance, id).toBeGreaterThan(0.15);
      heights[id] = clearance;
      expect(kart.body.gravityScale(), id).toBeCloseTo(kart.cfg.chassis.gravityScale, 5);
    }
    for (const id of VEHICLE_IDS) if (id !== 'hover-runner') expect(heights['hover-runner']).toBeGreaterThan(heights[id]);
  });

  it('the speedster is fastest flat out and the scrap beast quickest off the line; the bulldozer is slowest at both', async () => {
    const r = {};
    for (const id of VEHICLE_IDS) r[id] = await speedTest(id);
    for (const id of VEHICLE_IDS) {
      expect(r[id].top, id).toBeGreaterThan(VEHICLES[id].engine.maxSpeed * 0.95);
      expect(r[id].top, id).toBeLessThan(VEHICLES[id].engine.maxSpeed * 1.03);
      if (id !== 'speedster') expect(r.speedster.top).toBeGreaterThan(r[id].top);
      if (id !== 'bulldozer') expect(r.bulldozer.top).toBeLessThan(r[id].top);
      if (id !== 'scrap-beast') expect(r['scrap-beast'].to15).toBeLessThan(r[id].to15);
      if (id !== 'bulldozer') expect(r.bulldozer.to15).toBeGreaterThan(r[id].to15);
    }
  });

  it('the hover runner turns tightest at speed and the bulldozer widest', async () => {
    const turned = {};
    for (const id of VEHICLE_IDS) {
      const { sim, kart } = await solo(id);
      run(sim, kart, 60 * 3, { throttle: 1 });
      const before = yaw(kart);
      run(sim, kart, 45, { throttle: 1, steer: 1 });
      let d = yaw(kart) - before;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      turned[id] = Math.abs(d);
    }
    for (const id of VEHICLE_IDS) {
      if (id !== 'hover-runner') expect(turned['hover-runner'], id).toBeGreaterThan(turned[id]);
      if (id !== 'bulldozer') expect(turned.bulldozer, id).toBeLessThan(turned[id]);
    }
  });

  it('the phantom charges drifts fastest', () => {
    for (const v of VEHICLE_LIST) {
      if (v.id === 'phantom') continue;
      v.drift.tierCharge.forEach((t, i) => expect(t, v.id).toBeGreaterThan(VEHICLES.phantom.drift.tierCharge[i]));
    }
  });

  it('switches class in place: new chassis and handling, health capped at the new maximum', async () => {
    const { sim, kart } = await solo('phantom');
    expect(kart.health).toBe(100);
    kart.setConfig(getVehicleConfig('speedster'));
    expect(kart.cfg.id).toBe('speedster');
    expect(kart.maxHealth).toBe(VEHICLES.speedster.combat.health);
    expect(kart.health).toBe(VEHICLES.speedster.combat.health);
    expect(kart.body.mass()).toBeCloseTo(VEHICLES.speedster.chassis.mass, 0);
    expect(sim.colliderOwners.get(kart.collider.handle)?.vehicle).toBe(kart);
    expect(sim.colliderOwners.size).toBeGreaterThan(0);
    kart.setConfig(getVehicleConfig('bulldozer'));
    expect(kart.body.mass()).toBeCloseTo(VEHICLES.bulldozer.chassis.mass, 0);
    // Still drives, and the old colliders are gone.
    const owners = [...sim.colliderOwners.values()].filter((o) => o.vehicle === kart);
    expect(owners).toHaveLength(1);
    const start = { ...kart.currPos };
    run(sim, kart, 120, { throttle: 1 });
    expect(Math.hypot(kart.currPos.x - start.x, kart.currPos.z - start.z)).toBeGreaterThan(8);
    expect(kart.upDot).toBeGreaterThan(0.95);
  });

  it('switches class while out of the world (an empty seat) and comes back on its wheels', async () => {
    const { sim, kart } = await solo('phantom');
    sim.deactivateVehicle(kart);
    kart.setConfig(getVehicleConfig('hover-runner'));
    sim.activateVehicle(kart, TEST_ARENA.spawns[1]);
    expect(kart.health).toBe(VEHICLES['hover-runner'].combat.health);
    run(sim, kart, 60, {});
    expect(kart.groundedWheels).toBe(4);
    expect(kart.upDot).toBeGreaterThan(0.99);
  });
});

describe('class combat', () => {
  /** Two settled karts side by side; `a` drives into `b` broadside at `closing` m/s. */
  async function ramPair(attacker, victim, closing = 20) {
    const sim = await Simulation.create(TEST_ARENA, { combat: true, seed: 3 });
    const a = sim.addVehicle(attacker, 0, 'a');
    const b = sim.addVehicle(victim, 0, 'b');
    a.teleport({ x: 0, y: 1, z: 0 }, 0);
    b.teleport({ x: 0, y: 1, z: -3 }, HALF_PI);
    for (let i = 0; i < 30; i++) sim.step(null);
    a.fx.protect = 0;
    b.fx.protect = 0;
    a.preVel.x = 0;
    a.preVel.z = -closing;
    b.preVel.x = 0;
    b.preVel.z = 0;
    const events = [];
    const before = { a: a.health, b: b.health };
    sim.combat.ramHit(a, b);
    return { a: before.a - a.health, b: before.b - b.health, events };
  }

  it('the bulldozer rams hardest and takes rams best; the speedster the other way round', async () => {
    const base = await ramPair('phantom', 'phantom');
    const dozer = await ramPair('bulldozer', 'phantom');
    const intoDozer = await ramPair('phantom', 'bulldozer');
    const intoSpeedster = await ramPair('phantom', 'speedster');
    expect(base.b).toBeGreaterThan(10);
    expect(dozer.b).toBeCloseTo(base.b * 1.5, -0.5);
    expect(intoDozer.b).toBeLessThan(base.b * 0.75);
    expect(intoSpeedster.b).toBeGreaterThan(base.b);
    // The bulldozer also takes less recoil than a phantom ramming.
    expect(dozer.a).toBeLessThanOrEqual(base.a);
  });

  it('scrap beast armour reduces every hit', async () => {
    const sim = await Simulation.create(TEST_ARENA, { combat: true, seed: 3 });
    const beast = sim.addVehicle('scrap-beast', 0, 'beast');
    const phantom = sim.addVehicle('phantom', 1, 'phantom');
    for (let i = 0; i < 30; i++) sim.step(null);
    beast.fx.protect = 0;
    phantom.fx.protect = 0;
    const armoured = Math.round(25 * VEHICLES['scrap-beast'].combat.damageTaken);
    expect(armoured).toBeLessThan(25);
    expect(sim.combat.applyDamage(phantom, 25, null, 'hazard')).toBe(25);
    expect(sim.combat.applyDamage(beast, 25, null, 'hazard')).toBe(armoured);
    expect(beast.health).toBe(VEHICLES['scrap-beast'].combat.health - armoured);
  });

  it('health regenerates up to each class maximum, not past it', async () => {
    for (const id of ['speedster', 'bulldozer']) {
      const { sim, kart } = await solo(id);
      kart.fx.protect = 0;
      sim.combat.applyDamage(kart, 30, null, 'hazard');
      run(sim, kart, 60 * 25, {});
      expect(kart.health, id).toBe(kart.maxHealth);
    }
  });
});

describe('bots and classes', () => {
  it('bots mostly drive the classes their personality likes', () => {
    const rng = seededRandom(9);
    const counts = {};
    for (let i = 0; i < 400; i++) {
      const v = pickBotVehicle('brawler', rng, VEHICLE_IDS);
      counts[v] = (counts[v] || 0) + 1;
    }
    const liked = BOT_PERSONALITIES.brawler.vehicles.reduce((s, v) => s + (counts[v] || 0), 0);
    expect(liked / 400).toBeGreaterThan(0.7);
    expect(Object.keys(counts).length).toBe(VEHICLE_IDS.length);
    for (const p of Object.values(BOT_PERSONALITIES)) for (const v of p.vehicles) expect(VEHICLE_IDS).toContain(v);
  });

  it('a Bot Battle gives the player their class and the bots a mix', async () => {
    const session = await MatchSession.create({ seed: 5, playerVehicle: 'scrap-beast' });
    expect(session.player.cfg.id).toBe('scrap-beast');
    expect(session.participant('player').vehicle).toBe('scrap-beast');
    const bots = session.participants.filter((p) => p.isBot);
    for (const p of bots) expect(session.sim.vehicleById(p.id).cfg.id).toBe(p.vehicle);
    expect(new Set(bots.map((p) => p.vehicle)).size).toBeGreaterThan(1);
    session.dispose();
  });

  describe('a full match with every class (headless)', () => {
    let session;
    const still = new Map();
    let maxStill = {};
    beforeAll(async () => {
      session = await MatchSession.create({
        seed: 11, difficulty: 'normal', playerIsBot: true, playerVehicle: 'phantom', botVehicle: VEHICLE_IDS.slice(1),
      });
      let steps = 0;
      while (session.match.state !== 'ended' && steps < 60 * 200) {
        session.step(null);
        steps += 1;
        if (!session.match.playing) continue;
        for (const v of session.sim.vehicles) {
          const t = v.alive && v.speed < 1 ? (still.get(v.id) || 0) + 1 / 60 : 0;
          still.set(v.id, t);
          const cls = v.cfg.id;
          maxStill[cls] = Math.max(maxStill[cls] ?? 0, t);
        }
      }
    }, 120_000);

    it('finishes, and no class gets stuck', () => {
      expect(session.match.state).toBe('ended');
      expect(Object.keys(maxStill).sort()).toEqual([...VEHICLE_IDS].sort());
      for (const [cls, t] of Object.entries(maxStill)) expect(t, cls).toBeLessThan(6);
    });

    it('every class fights: deals damage and scores', () => {
      const byClass = {};
      for (const r of session.match.results) {
        const cls = session.sim.vehicleById(r.id).cfg.id;
        byClass[cls] = byClass[cls] ?? { damage: 0, score: 0 };
        byClass[cls].damage += r.damage;
        byClass[cls].score += r.score;
      }
      for (const [cls, s] of Object.entries(byClass)) {
        expect(s.damage, cls).toBeGreaterThan(100);
        expect(s.score, cls).toBeGreaterThan(0);
      }
    });
  });
});
