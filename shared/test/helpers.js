import { Simulation } from '../src/sim/Simulation.js';
import { createInput } from '../src/vehicle/input.js';

const HALF_PI = Math.PI / 2;

/** A flat test track: open floor, one wall far north, a kicker and a boost pad off to the side. */
export const TEST_ARENA = Object.freeze({
  id: 'test-flat',
  name: 'Test Flat',
  halfSize: 200,
  killY: -20,
  barrierResetDelay: 2,
  staticPieces: [
    { id: 'floor', type: 'box', pos: [0, -0.5, 0], size: [600, 1, 600], yaw: 0, style: 'floor' },
    { id: 'wall', type: 'box', pos: [0, 2, -180], size: [60, 4, 2], yaw: 0, style: 'outerWall' },
    // Kicker 100 m east of the origin, climbing north
    { id: 'kicker', type: 'ramp', pos: [100, 0, -40], size: [8, 1.2, 6], yaw: 0, style: 'kicker' },
  ],
  movers: [],
  barriers: [
    { id: 'barrier', pos: [-100, 0, -60], yaw: 0, cols: 4, rows: 2, block: [2.4, 1.1, 1.0] },
  ],
  boostPads: [
    { id: 'pad', pos: [-200, 0, -40], size: [5, 9], yaw: 0, duration: 1.1, kick: 6 },
  ],
  gates: [
    { id: 'gate', pos: [100, 3.4, -50], yaw: 0, radius: 3, nitro: 0.25, cooldown: 4 },
  ],
  spawns: [
    { x: 0, y: 1, z: 0, yaw: 0 },
    { x: 100, y: 1, z: 0, yaw: 0 },
    { x: -100, y: 1, z: 0, yaw: 0 },
    { x: -200, y: 1, z: 0, yaw: 0 },
    { x: 0, y: 1, z: 100, yaw: HALF_PI },
  ],
  theme: {},
});

export async function makeSim(arena = TEST_ARENA, spawnIndex = 0) {
  const sim = await Simulation.create(arena);
  const kart = sim.addVehicle('phantom', spawnIndex, 'player');
  return { sim, kart };
}

/** Steps the simulation for `seconds` with a fixed input (or a function of time). */
export function drive(sim, kart, seconds, input = {}, onStep) {
  const steps = Math.round(seconds * 60);
  const events = [];
  const inp = createInput();
  for (let i = 0; i < steps; i++) {
    Object.assign(inp, typeof input === 'function' ? input(i / 60) : input);
    sim.step({ [kart.id]: inp });
    events.push(...sim.events);
    if (onStep) onStep(i);
  }
  return events;
}

export const yawOf = (kart) => {
  const q = kart.body.rotation();
  // forward = rotate(q, (0,0,-1))
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  return Math.atan2(-fx, -fz);
};

export const upDot = (kart) => {
  const q = kart.body.rotation();
  return 1 - 2 * (q.x * q.x + q.z * q.z);
};
