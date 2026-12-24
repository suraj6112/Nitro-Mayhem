import { describe, it, expect, beforeAll } from 'vitest';
import { Simulation } from '../src/sim/Simulation.js';
import { NavGraph } from '../src/bots/NavGraph.js';
import { MatchSession } from '../src/match/MatchSession.js';
import { VOLCANO_CORE } from '../src/config/arenas/volcanoCore.js';
import { NEON_CIRCUIT } from '../src/config/arenas/neonCircuit.js';
import { ARENA_IDS, DEFAULT_ARENA_ID, getArena, sanitizeArenaId } from '../src/config/arenas/index.js';
import { liftState } from '../src/physics/ArenaPhysics.js';
import { lavaZoneAt, ventState } from '../src/physics/ArenaHazards.js';
import { GROUND_RAY_GROUPS } from '../src/constants.js';
import { createInput } from '../src/vehicle/input.js';

const DOWN = { x: 0, y: -1, z: 0 };
const SOUTH = Math.PI;

/** A Volcano Core simulation with karts at [x, y, z, yaw], settled for half a second. */
async function volcano(placements, { combat = true } = {}) {
  const sim = await Simulation.create(VOLCANO_CORE, { combat, seed: 3 });
  const karts = placements.map((_, i) => sim.addVehicle('phantom', 0, `k${i}`));
  placements.forEach(([x, y, z, yaw = 0], i) => karts[i].teleport({ x, y, z }, yaw));
  return { sim, karts };
}

/** Steps with the same input for every kart (or a function of the step index). */
function run(sim, steps, input = {}) {
  const events = [];
  for (let i = 0; i < steps; i++) {
    const frame = typeof input === 'function' ? input(i) : input;
    const inputs = {};
    for (const v of sim.vehicles) inputs[v.id] = { ...createInput(), ...frame };
    sim.step(inputs);
    events.push(...sim.events);
  }
  return events;
}

/** Height of the floor (or bridge, lift, tile) under a point, or null over nothing. */
function groundBelow(sim, x, y, z) {
  const toi = sim.castRay({ x, y: y + 2, z }, DOWN, 30, GROUND_RAY_GROUPS);
  return toi === null ? null : y + 2 - toi;
}

describe('arena registry', () => {
  it('knows both arenas and falls back to Neon Circuit', () => {
    expect(ARENA_IDS).toEqual(['neon-circuit', 'volcano-core']);
    expect(getArena('volcano-core')).toBe(VOLCANO_CORE);
    expect(getArena('no-such-arena')).toBe(NEON_CIRCUIT);
    expect(sanitizeArenaId('volcano-core')).toBe('volcano-core');
    for (const bad of ['nope', '', null, undefined, 3, 'constructor', '__proto__']) {
      expect(sanitizeArenaId(bad)).toBe(DEFAULT_ARENA_ID);
    }
  });
});

describe('volcano core layout', () => {
  let sim;
  let nav;
  beforeAll(async () => {
    sim = await Simulation.create(VOLCANO_CORE);
    nav = NavGraph.build(sim, VOLCANO_CORE.nav);
  });

  it('puts every capsule and pod a little above solid ground, out of the lava', () => {
    for (const c of [...VOLCANO_CORE.capsules, ...VOLCANO_CORE.abilityPods]) {
      const [x, y, z] = c.pos;
      const ground = groundBelow(sim, x, y, z);
      expect(ground, c.id).not.toBeNull();
      expect(y - ground, c.id).toBeGreaterThan(0.5);
      expect(y - ground, c.id).toBeLessThan(1.4);
      // Over a lava zone only where a bridge or tile is under it.
      if (lavaZoneAt(VOLCANO_CORE.lava, x, z)) expect(ground, c.id).toBeGreaterThan(-0.1);
    }
  });

  it('spawns every kart on the floor, away from the lava and the vents', () => {
    for (const s of VOLCANO_CORE.spawns) {
      expect(groundBelow(sim, s.x, s.y, s.z)).toBeCloseTo(0, 1);
      expect(lavaZoneAt(VOLCANO_CORE.lava, s.x, s.z)).toBeNull();
      for (const v of VOLCANO_CORE.vents) expect(Math.hypot(s.x - v.pos[0], s.z - v.pos[2])).toBeGreaterThan(12);
    }
  });

  it('builds a navigation graph where every node reaches every other', () => {
    expect(nav.invalid).toEqual([]);
    expect(nav.nodes.length).toBeGreaterThan(100);
    const start = nav.byId.get('g:-54,-66').index;
    const stranded = nav.nodes.filter((n) => !nav.findPath(start, n.index) || !nav.findPath(n.index, start));
    expect(stranded.map((n) => n.id)).toEqual([]);
  });

  it('keeps ground nodes and walk links clear of the lava', () => {
    for (const n of nav.nodes) {
      if (n.id.startsWith('g:')) expect(lavaZoneAt(VOLCANO_CORE.lava, n.x, n.z), n.id).toBeNull();
    }
    for (const [i, links] of nav.links.entries()) {
      const a = nav.nodes[i];
      for (const l of links) {
        if (l.kind !== 'walk' || l.via) continue;
        const b = nav.nodes[l.to];
        for (let t = 0.1; t < 1; t += 0.1) {
          const x = a.x + (b.x - a.x) * t;
          const z = a.z + (b.z - a.z) * t;
          const ground = groundBelow(sim, x, a.y, z);
          expect(ground, `${a.id} -> ${b.id}`).toBeGreaterThan(-0.4);
        }
      }
    }
  });

  it('only lets bots into the Core by a lift, a tile bridge or a launch deck, and skips the closed ones', () => {
    const from = nav.byId.get('g:54,-54').index;
    const core = nav.byId.get('g:6,6').index;
    const open = nav.findPath(from, core);
    expect(open.some((s) => s.via || s.kind === 'jump')).toBe(true);
    // With every lift and tile bridge closed, only the jump off a launch deck is left.
    const passable = nav.passable;
    nav.passable = () => false;
    try {
      const closed = nav.findPath(from, core);
      expect(closed.some((s) => s.via)).toBe(false);
      expect(closed.some((s) => s.kind === 'jump')).toBe(true);
    } finally {
      nav.passable = passable;
    }
  });
});

describe('lava', () => {
  it('burns and slows a kart in the moat, and not one on the floor beside it or on a bridge', async () => {
    const { sim, karts } = await volcano([[0, 0.5, -26], [0, 1, -34], [68, 1, 18]]);
    const [lava, edge, bridge] = karts;
    const events = run(sim, 60);
    expect(lava.inLava).toBe(true);
    expect(edge.inLava).toBe(false);
    expect(bridge.inLava).toBe(false);
    expect(events.filter((e) => e.type === 'lavaEnter').map((e) => e.vehicleId)).toEqual(['k0']);
    const burns = events.filter((e) => e.type === 'damage' && e.cause === 'lava');
    expect(burns.length).toBeGreaterThanOrEqual(3);
    expect(burns.every((e) => e.targetId === 'k0')).toBe(true);
    expect(lava.health).toBeLessThan(lava.maxHealth - 20);
    expect(edge.health).toBe(edge.maxHealth);
    expect(bridge.health).toBe(bridge.maxHealth);

    // Full throttle in the lava is much slower than on the floor.
    lava.teleport({ x: -28, y: 0.5, z: -26 }, -Math.PI / 2);
    edge.teleport({ x: -28, y: 1, z: -50 }, -Math.PI / 2);
    run(sim, 20);
    run(sim, 50, { throttle: 1 });
    expect(lava.speed).toBeLessThan(edge.speed * 0.75);
  });

  it('destroys a kart that stays in, with lava as the cause', async () => {
    const { sim, karts } = await volcano([[0, 0.5, 26]]);
    const events = run(sim, 60 * 6);
    const destroyed = events.find((e) => e.type === 'destroyed');
    expect(destroyed).toMatchObject({ victimId: karts[0].id, cause: 'lava', killerId: null });
  });

  it('lets a kart drive out up the bank', async () => {
    const { sim, karts } = await volcano([[0, 0.5, -26, 0]]);
    run(sim, 20);
    run(sim, 90, { throttle: 1 });
    expect(karts[0].inLava).toBe(false);
    expect(karts[0].alive).toBe(true);
    expect(karts[0].currPos.z).toBeLessThan(-33);
  });
});

describe('lift bridges', () => {
  const def = VOLCANO_CORE.movers.find((m) => m.id === 'lift-e');
  const period = def.up + 2 * def.move + def.down;

  it('stay up, sink, stay down and rise on a fixed cycle, half a cycle apart', () => {
    expect(liftState(def, 1).state).toBe('up');
    expect(liftState(def, def.up + 0.5).state).toBe('sinking');
    expect(liftState(def, def.up + def.move + 1).state).toBe('down');
    expect(liftState(def, period - 0.5).state).toBe('rising');
    expect(liftState(def, period + 1).state).toBe('up');
    const other = VOLCANO_CORE.movers.find((m) => m.id === 'lift-w');
    expect(liftState(other, 1).state).not.toBe('up');
    expect(liftState(other, period / 2 + 1).state).toBe('up');
  });

  it('carries a kart down into the lava, and bots stop planning across one about to sink', async () => {
    const { sim, karts } = await volcano([[26, 1, 0]]);
    const kart = karts[0];
    run(sim, 60);
    expect(kart.currPos.y).toBeGreaterThan(0.3);
    expect(sim.arenaPhysics.passable('lift-e')).toBe(true);
    run(sim, Math.round((def.up - 1.5) * 60) - 60);
    expect(sim.arenaPhysics.passable('lift-e')).toBe(false);
    expect(kart.inLava).toBe(false);
    run(sim, Math.round((1.5 + def.move + 0.5) * 60));
    expect(kart.inLava).toBe(true);
    expect(kart.currPos.y).toBeLessThan(0);
  });

  it('holds a phased kart up as well', async () => {
    const { sim, karts } = await volcano([[26, 1, 0]]);
    karts[0].setPhased(true);
    run(sim, 60);
    expect(karts[0].currPos.y).toBeGreaterThan(0.3);
    expect(karts[0].inLava).toBe(false);
  });
});

describe('crumbling bridges', () => {
  const def = VOLCANO_CORE.crumblers.find((c) => c.id === 'crumble-n');
  const [tx, , tz] = def.tiles[1].pos;

  it('crack under a kart that stops on them, drop it in the lava, and rise again once it is gone', async () => {
    const { sim, karts } = await volcano([[tx, 1, tz]]);
    const kart = karts[0];
    const events = run(sim, Math.round((def.crack + def.fall + 0.6) * 60));
    const states = events.filter((e) => e.type === 'tile' && e.index === 1).map((e) => e.state);
    expect(states.slice(0, 3)).toEqual(['cracking', 'falling', 'gone']);
    expect(kart.inLava).toBe(true);
    expect(sim.arenaPhysics.passable('crumble-n')).toBe(false);

    kart.teleport({ x: 0, y: 1, z: -60 }, 0);
    const later = run(sim, Math.round((def.respawn + def.rise + 0.5) * 60));
    expect(later.filter((e) => e.type === 'tile' && e.index === 1).map((e) => e.state)).toEqual(['rising', 'intact']);
    expect(sim.arenaPhysics.passable('crumble-n')).toBe(true);
  });

  it('carry a kart that crosses at speed', async () => {
    const { sim, karts } = await volcano([[tx, 1, -45, SOUTH]]);
    const kart = karts[0];
    let burned = false;
    run(sim, 30);
    run(sim, 150, (i) => {
      if (kart.inLava) burned = true;
      return { throttle: 1 };
    });
    expect(burned).toBe(false);
    expect(kart.currPos.z).toBeGreaterThan(-19);
  });
});

describe('magma vents', () => {
  const def = VOLCANO_CORE.vents.find((v) => v.id === 'vent-n');

  it('warn, then erupt: the blast burns a kart over the vent and throws it up', async () => {
    const { sim, karts } = await volcano([[def.pos[0], 1, def.pos[2]]]);
    const kart = karts[0];
    const warnAt = def.period - def.erupt - def.warn;
    expect(ventState(def, warnAt - 0.1).state).toBe('idle');
    expect(ventState(def, warnAt + 0.1).state).toBe('warn');
    expect(ventState(def, def.period - def.erupt + 0.1).state).toBe('erupt');

    let peakVy = 0;
    const events = [];
    for (let i = 0; i < Math.round((def.period + 0.5) * 60); i++) {
      events.push(...run(sim, 1));
      peakVy = Math.max(peakVy, kart.body.linvel().y);
    }
    const order = events.filter((e) => e.type.startsWith('vent') && e.id === def.id).map((e) => e.type);
    expect(order.slice(0, 3)).toEqual(['ventWarn', 'ventErupt', 'ventLaunch']);
    expect(peakVy).toBeGreaterThan(def.launch * 0.8);
    const burns = events.filter((e) => e.type === 'damage' && e.cause === 'vent');
    expect(burns.length).toBeGreaterThan(0);
  });

  it('leave a kart beside the vent alone', async () => {
    const { sim, karts } = await volcano([[def.pos[0] + def.radius + 3, 1, def.pos[2]]]);
    const events = run(sim, Math.round((def.period + 0.5) * 60));
    expect(events.some((e) => e.type === 'ventLaunch')).toBe(false);
    expect(karts[0].health).toBe(karts[0].maxHealth);
  });
});

/** A whole headless bot battle on Volcano Core. */
async function playVolcano(seed, difficulty = 'normal') {
  const session = await MatchSession.create({ arena: VOLCANO_CORE, difficulty, seed, playerIsBot: true });
  const stats = { deaths: 0, lavaDeaths: 0, maxStill: 0, coreTime: 0, tiles: 0, liftRides: 0 };
  const still = new Map();
  const lift = VOLCANO_CORE.movers[0];
  while (session.match.state !== 'ended') {
    session.step(null);
    for (const e of session.sim.events) {
      if (e.type === 'destroyed') {
        stats.deaths += 1;
        if (e.cause === 'lava') stats.lavaDeaths += 1;
      }
      if (e.type === 'tile' && e.state === 'cracking') stats.tiles += 1;
    }
    if (!session.match.playing) continue;
    for (const v of session.sim.vehicles) {
      const t = v.alive && v.speed < 1 ? (still.get(v.id) || 0) + 1 / 60 : 0;
      still.set(v.id, t);
      stats.maxStill = Math.max(stats.maxStill, t);
      const p = v.currPos;
      if (v.alive && Math.abs(p.x) < 20 && Math.abs(p.z) < 20) stats.coreTime += 1 / 60;
      if (v.alive && Math.abs(Math.abs(p.x) - Math.abs(lift.pos[0])) < 5 && Math.abs(p.z) < 3 && p.y > 0.2) stats.liftRides += 1 / 60;
    }
  }
  return { session, stats };
}

describe('bot battle on Volcano Core (headless, full three minutes)', () => {
  const results = [];
  beforeAll(async () => {
    for (const seed of [1, 2]) results.push(await playVolcano(seed));
  }, 240_000);

  it('finishes with plenty of eliminations, no stuck bots, and the lava a hazard rather than the main killer', () => {
    for (const { session, stats } of results) {
      expect(session.match.state).toBe('ended');
      expect(stats.deaths).toBeGreaterThan(15);
      expect(stats.maxStill).toBeLessThan(6);
      expect(stats.lavaDeaths).toBeGreaterThan(0);
      expect(stats.lavaDeaths / stats.deaths).toBeLessThan(0.35);
    }
  });

  it('bots fight in the Core and use the lifts and tile bridges to get there', () => {
    for (const { stats } of results) {
      expect(stats.coreTime).toBeGreaterThan(60);
      expect(stats.tiles).toBeGreaterThan(5);
      expect(stats.liftRides).toBeGreaterThan(1);
    }
  });

  it('replays the same match from the same seed', async () => {
    const run = async () => {
      const s = await MatchSession.create({ arena: VOLCANO_CORE, difficulty: 'hard', seed: 9, playerIsBot: true });
      for (let i = 0; i < 60 * 40; i++) s.step(null);
      const out = s.sim.vehicles.map((v) => [v.id, +v.currPos.x.toFixed(4), +v.currPos.z.toFixed(4), v.health]);
      s.dispose();
      return out;
    };
    expect(await run()).toEqual(await run());
  }, 60_000);
});
