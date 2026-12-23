import { describe, expect, it } from 'vitest';
import { NEON_CIRCUIT } from '../src/config/arenas/neonCircuit.js';
import { getVehicleConfig } from '../src/config/vehicles.js';
import { sanitizeInput } from '../src/vehicle/input.js';
import { drive, makeSim, upDot, yawOf } from './helpers.js';

const cfg = getVehicleConfig('phantom');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const types = (events) => events.map((e) => e.type);

async function atSpeed(seconds = 3) {
  const { sim, kart } = await makeSim();
  drive(sim, kart, 1);
  drive(sim, kart, seconds, { throttle: 1 });
  return { sim, kart };
}

describe('suspension', () => {
  it('settles on all four wheels without jitter', async () => {
    const { sim, kart } = await makeSim();
    drive(sim, kart, 2);
    const y0 = kart.body.translation().y;
    drive(sim, kart, 1);
    const y1 = kart.body.translation().y;
    expect(kart.groundedWheels).toBe(4);
    expect(Math.abs(y1 - y0)).toBeLessThan(0.005);
    expect(kart.speed).toBeLessThan(0.05);
    expect(upDot(kart)).toBeGreaterThan(0.999);
    for (const w of kart.wheels) {
      expect(w.compression).toBeGreaterThan(0.1);
      expect(w.compression).toBeLessThan(cfg.suspension.restLength * 0.6);
    }
  });
});

describe('engine', () => {
  it('accelerates quickly and holds near top speed', async () => {
    const { sim, kart } = await makeSim();
    drive(sim, kart, 1);
    drive(sim, kart, 1, { throttle: 1 });
    expect(kart.forwardSpeed).toBeGreaterThan(14);
    drive(sim, kart, 3, { throttle: 1 });
    expect(kart.forwardSpeed).toBeGreaterThan(cfg.engine.maxSpeed * 0.95);
    expect(kart.forwardSpeed).toBeLessThan(cfg.engine.maxSpeed * 1.02);
  });

  it('brakes to a stop and then reverses at limited speed', async () => {
    const { sim, kart } = await atSpeed();
    const z0 = kart.body.translation().z;
    let stoppedAt = null;
    drive(sim, kart, 1.5, { throttle: -1 }, () => {
      if (stoppedAt === null && kart.forwardSpeed <= 0.5) stoppedAt = kart.body.translation().z;
    });
    expect(stoppedAt).not.toBeNull();
    expect(Math.abs(stoppedAt - z0)).toBeLessThan(15);
    drive(sim, kart, 3, { throttle: -1 });
    expect(kart.forwardSpeed).toBeLessThan(-cfg.engine.reverseSpeed * 0.85);
    expect(kart.forwardSpeed).toBeGreaterThan(-cfg.engine.reverseSpeed * 1.05);
  });

  it('coasts down when the throttle is released', async () => {
    const { sim, kart } = await atSpeed();
    const v0 = kart.forwardSpeed;
    drive(sim, kart, 2);
    expect(kart.forwardSpeed).toBeLessThan(v0 - 5);
    expect(kart.forwardSpeed).toBeGreaterThan(0);
  });
});

describe('steering', () => {
  it('turns right for positive steer and stays upright', async () => {
    const { sim, kart } = await atSpeed();
    const y0 = yawOf(kart);
    drive(sim, kart, 1, { throttle: 1, steer: 1 });
    const dyaw = wrap(yawOf(kart) - y0);
    expect(dyaw).toBeLessThan(-0.8); // right turns reduce yaw
    expect(upDot(kart)).toBeGreaterThan(0.98);
    expect(kart.groundedWheels).toBe(4);
  });

  it('turns more sharply at medium speed than at top speed', async () => {
    const rate = async (throttleSeconds) => {
      const { sim, kart } = await makeSim();
      drive(sim, kart, 1);
      drive(sim, kart, throttleSeconds, { throttle: 1 });
      const y0 = yawOf(kart);
      drive(sim, kart, 0.25, { throttle: 0.4, steer: 1 });
      return Math.abs(wrap(yawOf(kart) - y0)) / 0.25;
    };
    const medium = await rate(0.45);
    const fast = await rate(4);
    expect(medium).toBeGreaterThan(fast * 1.2);
  });

  it('cannot spin on the spot when stationary without throttle', async () => {
    const { sim, kart } = await makeSim();
    drive(sim, kart, 1);
    const y0 = yawOf(kart);
    drive(sim, kart, 1, { steer: 1 });
    expect(Math.abs(wrap(yawOf(kart) - y0))).toBeLessThan(0.02);
  });
});

describe('drifting', () => {
  it('slides with a controlled angle, keeps speed and charges tiers', async () => {
    const { sim, kart } = await atSpeed();
    const events = drive(sim, kart, 1.2, { throttle: 1, steer: 1, handbrake: true });
    expect(kart.drifting).toBe(true);
    expect(types(events)).toContain('driftStart');
    const slip = Math.atan2(Math.abs(kart.lateralSpeed), kart.forwardSpeed);
    expect(slip).toBeGreaterThan(0.25);
    expect(slip).toBeLessThan(0.75);
    expect(kart.forwardSpeed).toBeGreaterThan(cfg.engine.maxSpeed * 0.75);
    expect(kart.driftTier).toBeGreaterThanOrEqual(1);
  });

  it('counter-steering widens the drift', async () => {
    const turnRate = async (steer) => {
      const { sim, kart } = await atSpeed();
      drive(sim, kart, 0.3, { throttle: 1, steer: 1, handbrake: true });
      const y0 = yawOf(kart);
      drive(sim, kart, 0.6, { throttle: 1, steer, handbrake: true });
      return Math.abs(wrap(yawOf(kart) - y0));
    };
    expect(await turnRate(1)).toBeGreaterThan((await turnRate(-1)) * 1.6);
  });

  it('releasing a charged drift gives a boost, nitro and points', async () => {
    const { sim, kart } = await atSpeed();
    drive(sim, kart, 2, { throttle: 1, steer: 1, handbrake: true });
    const nitroBefore = kart.nitro;
    const events = drive(sim, kart, 0.05, { throttle: 1 });
    const end = events.find((e) => e.type === 'driftEnd');
    expect(end.tier).toBeGreaterThanOrEqual(2);
    expect(end.points).toBeGreaterThan(0);
    expect(kart.boostTimer).toBeGreaterThan(0.5);
    expect(kart.nitro).toBeGreaterThan(nitroBefore);
    drive(sim, kart, 0.6, { throttle: 1 });
    expect(kart.forwardSpeed).toBeGreaterThan(cfg.engine.maxSpeed * 1.1);
  });

  it('chains drifts into a combo with a growing multiplier', async () => {
    const { sim, kart } = await atSpeed();
    const ends = [];
    for (let i = 0; i < 3; i++) {
      const steer = i % 2 === 0 ? 1 : -1;
      drive(sim, kart, 1.2, { throttle: 1, steer, handbrake: true });
      ends.push(...drive(sim, kart, 0.3, { throttle: 1 }).filter((e) => e.type === 'driftEnd'));
    }
    expect(ends.map((e) => e.combo)).toEqual([1, 2, 3]);
    expect(ends[2].multiplier).toBeGreaterThan(ends[0].multiplier);
    expect(kart.comboPoints).toBe(ends.reduce((sum, e) => sum + e.points, 0));
  });

  it('a hard wall hit breaks the drift combo', async () => {
    // Start a wide drift close to the wall at z = -179 and slide into it.
    const { sim: sim2, kart: kart2 } = await makeSim();
    drive(sim2, kart2, 1);
    let started = false;
    const events = drive(sim2, kart2, 8, () => {
      const z = kart2.body.translation().z;
      if (!started && z < -150) started = true;
      if (!started) return { throttle: 1, steer: 0, handbrake: false };
      return { throttle: 1, steer: kart2.drifting ? -1 : 1, handbrake: true };
    });
    expect(events.some((e) => e.type === 'driftStart')).toBe(true);
    expect(events.some((e) => e.type === 'impact' && e.side)).toBe(true);
    expect(events.some((e) => e.type === 'comboBroken' && e.reason === 'wall')).toBe(true);
    expect(kart2.drifting).toBe(false);
  });
});

describe('boosts', () => {
  it('nitro raises top speed and drains the meter', async () => {
    const { sim, kart } = await makeSim();
    drive(sim, kart, 1);
    const n0 = kart.nitro;
    let maxSpeed = 0;
    const events = drive(sim, kart, 3, { throttle: 1, nitro: true }, () => {
      maxSpeed = Math.max(maxSpeed, kart.forwardSpeed);
    });
    expect(types(events)).toContain('nitroStart');
    expect(maxSpeed).toBeGreaterThan(cfg.engine.maxSpeed * 1.2);
    expect(kart.nitro).toBeLessThan(n0);
  });

  it('nitro refills slowly over time', async () => {
    const { sim, kart } = await makeSim();
    kart.nitro = 0;
    drive(sim, kart, 2);
    expect(kart.nitro).toBeCloseTo(cfg.nitro.regenPerSec * 2, 2);
  });

  it('boost pads push the kart past top speed', async () => {
    const { sim, kart } = await makeSim(undefined, 3);
    drive(sim, kart, 1);
    let maxSpeed = 0;
    const events = drive(sim, kart, 4, { throttle: 1 }, () => {
      maxSpeed = Math.max(maxSpeed, kart.forwardSpeed);
    });
    expect(types(events)).toContain('boostPad');
    expect(maxSpeed).toBeGreaterThan(cfg.engine.maxSpeed * 1.3);
  });
});

describe('jumps and recovery', () => {
  it('launches off a kicker, flies through the gate and lands on its wheels', async () => {
    const { sim, kart } = await makeSim(undefined, 1);
    drive(sim, kart, 1);
    const events = drive(sim, kart, 4, { throttle: 1 });
    const landed = events.find((e) => e.type === 'landed');
    expect(landed).toBeDefined();
    expect(landed.airTime).toBeGreaterThan(0.4);
    expect(landed.clean).toBe(true);
    expect(types(events)).toContain('gate');
    expect(upDot(kart)).toBeGreaterThan(0.98);
  });

  it('does not tunnel through a wall at nitro speed', async () => {
    const { sim, kart } = await makeSim();
    drive(sim, kart, 1);
    drive(sim, kart, 9, { throttle: 1, nitro: true });
    const p = kart.body.translation();
    expect(p.z).toBeGreaterThan(-179);
    expect(upDot(kart)).toBeGreaterThan(0.9);
  });

  it('recovers automatically when overturned', async () => {
    const { sim, kart } = await makeSim();
    drive(sim, kart, 1);
    kart.body.setRotation({ x: 1, y: 0, z: 0, w: 0 }, true);
    kart.body.setTranslation({ x: 0, y: 2, z: 0 }, true);
    const events = drive(sim, kart, 4);
    expect(types(events)).toContain('recovered');
    expect(upDot(kart)).toBeGreaterThan(0.98);
    expect(kart.groundedWheels).toBe(4);
  });

  it('manual recovery only works when slow or overturned', async () => {
    const { sim, kart } = await atSpeed();
    let events = drive(sim, kart, 0.1, { throttle: 1, recover: true });
    expect(types(events)).not.toContain('recovered');
    drive(sim, kart, 3, { throttle: -1 });
    drive(sim, kart, 2);
    events = drive(sim, kart, 0.05, { recover: true });
    expect(types(events)).toContain('recovered');
  });

  it('respawns a kart that falls out of the world', async () => {
    const { sim, kart } = await makeSim();
    kart.body.setTranslation({ x: 0, y: -50, z: 0 }, true);
    kart.snapshot(true);
    const events = drive(sim, kart, 0.1);
    expect(types(events)).toContain('respawned');
    expect(kart.body.translation().y).toBeGreaterThan(0);
  });
});

describe('arena props', () => {
  it('barriers break when rammed and reset once the area is clear', async () => {
    const { sim, kart } = await makeSim(undefined, 2);
    drive(sim, kart, 1);
    let events = drive(sim, kart, 4, { throttle: 1 });
    expect(types(events)).toContain('barrierBroken');
    events = drive(sim, kart, 4, { throttle: 1 });
    expect(types(events)).toContain('barrierReset');
  });
});

describe('determinism', () => {
  it('produces identical results for identical inputs', async () => {
    const run = async () => {
      const { sim, kart } = await makeSim(NEON_CIRCUIT, 0);
      drive(sim, kart, 6, (t) => ({ throttle: 1, steer: Math.sin(t * 1.7), handbrake: t > 2 && t < 3, nitro: t > 4 }));
      const p = kart.body.translation();
      return [p.x, p.y, p.z, kart.nitro, kart.totalDriftPoints];
    };
    expect(await run()).toEqual(await run());
  });
});

describe('Neon Circuit', () => {
  it('every spawn point settles upright on four wheels', async () => {
    const { sim } = await makeSim(NEON_CIRCUIT, 0);
    for (let i = 1; i < NEON_CIRCUIT.spawns.length; i++) sim.addVehicle('phantom', i, `k${i}`);
    for (let i = 0; i < 120; i++) sim.step({});
    for (const kart of sim.vehicles) {
      expect(kart.groundedWheels).toBe(4);
      expect(upDot(kart)).toBeGreaterThan(0.99);
    }
  });

  it.each([
    ['east skyway', 56, -62, Math.PI, 'gate-skyway-e'],
    ['west skyway', -56, 62, 0, 'gate-skyway-w'],
    ['north field', 0, -31, 0, 'gate-field-n'],
    ['south field', 0, 31, Math.PI, 'gate-field-s'],
  ])('the %s jump reaches its energy gate', async (_, x, z, yaw, gateId) => {
    const { sim, kart } = await makeSim(NEON_CIRCUIT, 0);
    kart.teleport({ x, y: 1, z }, yaw);
    drive(sim, kart, 0.8);
    const events = drive(sim, kart, 5.5, { throttle: 1 });
    expect(events.some((e) => e.type === 'gate' && e.id === gateId)).toBe(true);
    const landed = events.find((e) => e.type === 'landed');
    expect(landed?.clean).toBe(true);
  });

  it('steps eight karts quickly', async () => {
    const { sim } = await makeSim(NEON_CIRCUIT, 0);
    for (let i = 1; i < 8; i++) sim.addVehicle('phantom', i, `k${i}`);
    const inputs = Object.fromEntries(sim.vehicles.map((k) => [k.id, { throttle: 1, steer: 0.4 }]));
    for (let i = 0; i < 60; i++) sim.step(inputs);
    const t0 = performance.now();
    for (let i = 0; i < 300; i++) sim.step(inputs);
    const msPerStep = (performance.now() - t0) / 300;
    expect(msPerStep).toBeLessThan(4);
  });
});

describe('input sanitizing', () => {
  it('clamps axes and rejects non-boolean buttons', () => {
    const out = sanitizeInput({
      throttle: 7, steer: Number.NaN, handbrake: 'yes', nitro: 1, recover: true, ability: 1, cycle: true, slot: 2,
    });
    expect(out).toEqual({
      throttle: 1, steer: 0, handbrake: false, nitro: false, recover: true, ability: false, cycle: true, slot: 2,
    });
    expect(sanitizeInput(null)).toEqual({
      throttle: 0, steer: 0, handbrake: false, nitro: false, recover: false, ability: false, cycle: false, slot: -1,
    });
    // Slots must be small whole numbers.
    expect(sanitizeInput({ slot: 1.5 }).slot).toBe(-1);
    expect(sanitizeInput({ slot: -3 }).slot).toBe(-1);
    expect(sanitizeInput({ slot: 99 }).slot).toBe(-1);
  });
});
