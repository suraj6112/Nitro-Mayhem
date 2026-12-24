import { describe, it, expect, beforeAll } from 'vitest';
import { Simulation } from '../src/sim/Simulation.js';
import { NavGraph } from '../src/bots/NavGraph.js';
import { BotBrain } from '../src/bots/BotBrain.js';
import { MatchSession } from '../src/match/MatchSession.js';
import { NEON_CIRCUIT } from '../src/config/arenas/neonCircuit.js';
import { ABILITY_IDS } from '../src/config/abilities.js';
import { createInput } from '../src/vehicle/input.js';

/** Runs a whole headless match where the player slot is also a bot. */
async function playMatch(difficulty, seed, options = {}) {
  const session = await MatchSession.create({ difficulty, seed, playerIsBot: true, ...options });
  const stats = { abilities: {}, still: new Map(), maxStill: 0, wallSecondsMax: 0 };
  let steps = 0;
  while (session.match.state !== 'ended' && steps < 60 * 200) {
    session.step(null);
    steps += 1;
    for (const e of session.sim.events) {
      if (e.type === 'ability') stats.abilities[e.ability] = (stats.abilities[e.ability] || 0) + 1;
    }
    if (!session.match.playing) continue;
    for (const v of session.sim.vehicles) {
      const t = v.alive && v.speed < 1 ? (stats.still.get(v.id) || 0) + 1 / 60 : 0;
      stats.still.set(v.id, t);
      stats.maxStill = Math.max(stats.maxStill, t);
    }
  }
  stats.uses = Object.values(stats.abilities).reduce((a, b) => a + b, 0);
  return { session, stats, steps };
}

describe('navigation graph', () => {
  let sim;
  let nav;
  beforeAll(async () => {
    sim = await Simulation.create(NEON_CIRCUIT);
    nav = NavGraph.build(sim, NEON_CIRCUIT.nav);
  });

  it('places every authored node on a real surface', () => {
    expect(nav.invalid).toEqual([]);
    expect(nav.nodes.length).toBeGreaterThan(120);
  });

  it('keeps ground nodes clear of walls and inside the arena', () => {
    for (const n of nav.nodes.filter((x) => x.id.startsWith('g:'))) {
      expect(nav.isClear(n.x, n.y, n.z, 2.9)).toBe(true);
      expect(Math.abs(n.x)).toBeLessThan(78);
      expect(Math.abs(n.z)).toBeLessThan(78);
    }
  });

  it('connects every node to every level: ground, plaza and both skyways', () => {
    for (const goal of ['plaza-n', 'sky-e-2', 'sky-w-3', 'g:-66,66']) {
      const to = nav.byId.get(goal).index;
      const unreachable = nav.nodes.filter((n) => !nav.findPath(n.index, to)).map((n) => n.id);
      expect(unreachable, goal).toEqual([]);
    }
  });

  it('only climbs to raised levels by ramp, and leaves them by ramp, jump or drop', () => {
    for (const [i, links] of nav.links.entries()) {
      const a = nav.nodes[i];
      for (const l of links) {
        const b = nav.nodes[l.to];
        if (a.level === b.level) continue;
        expect(['ramp', 'jump', 'drop']).toContain(l.kind);
        if (b.y > a.y + 1) expect(l.kind).toBe('ramp');
      }
    }
  });

  it('routes around the sweeper hazards when the detour is short', () => {
    // Straight through the north-east sweeper vs around it.
    const from = nav.nearest({ x: 18, y: 0.7, z: -42 }).index;
    const to = nav.nearest({ x: 42, y: 0.7, z: -18 }).index;
    const path = nav.findPath(from, to);
    const hazard = NEON_CIRCUIT.nav.hazards[0];
    const inside = path.filter((s) => Math.hypot(s.node.x - hazard.pos[0], s.node.z - hazard.pos[1]) < hazard.radius);
    expect(inside).toEqual([]);
  });
});

describe('bot driving', () => {
  it('drives from the far corner up the ramp onto the east skyway', async () => {
    const sim = await Simulation.create(NEON_CIRCUIT, { combat: true });
    const kart = sim.addVehicle('phantom', 0, 'bot');
    kart.teleport({ x: -66, y: 1, z: 66 }, 0);
    for (let i = 0; i < 30; i++) sim.step(null);
    const nav = NavGraph.build(sim, NEON_CIRCUIT.nav);
    const brain = new BotBrain(sim, kart, nav, { difficulty: 'normal', personality: 'collector', seed: 3 });
    const goal = nav.byId.get('sky-e-2');
    brain.goal = { x: goal.x, y: goal.y, z: goal.z, item: null };
    brain.planTo(brain.goal, 1000);
    brain.decide = () => {};
    let reachedAt = null;
    for (let i = 0; i < 60 * 40 && reachedAt === null; i++) {
      sim.step({ bot: brain.think(1 / 60) });
      if (kart.currPos.y > 4.2 && Math.hypot(kart.currPos.x - goal.x, kart.currPos.z - goal.z) < 6) reachedAt = i / 60;
    }
    expect(reachedAt).not.toBeNull();
    expect(reachedAt).toBeLessThan(30);
  });
});

describe('bot battle (headless, full three minutes)', () => {
  const results = {};
  beforeAll(async () => {
    // Every kart is a Phantom here, so the only difference between the runs is the difficulty.
    for (const d of ['easy', 'normal', 'hard']) results[d] = await playMatch(d, 1, { botVehicle: 'phantom' });
  }, 120_000);

  it('every difficulty finishes a full match with eliminations and no stuck bots', () => {
    for (const d of ['easy', 'normal', 'hard']) {
      const { session, stats, steps } = results[d];
      expect(session.match.state, d).toBe('ended');
      expect(steps, d).toBeGreaterThan(60 * 180);
      const total = session.match.results.reduce((a, r) => a + r.eliminations, 0);
      expect(total, d).toBeGreaterThan(8);
      expect(stats.maxStill, d).toBeLessThan(6);
      expect(stats.uses, d).toBeGreaterThan(40);
    }
  });

  it('harder bots fight harder: more abilities, more drifting energy, more damage', () => {
    const sum = (d, key) => results[d].session.match.results.reduce((a, r) => a + r[key], 0);
    expect(results.hard.stats.uses).toBeGreaterThan(results.normal.stats.uses);
    expect(results.normal.stats.uses).toBeGreaterThan(results.easy.stats.uses);
    expect(sum('hard', 'damage')).toBeGreaterThan(sum('easy', 'damage'));
    expect(sum('hard', 'driftPoints')).toBeGreaterThan(sum('easy', 'driftPoints'));
  });

  it('bots use most of the ability set, not just one', () => {
    const used = new Set();
    for (const d of ['easy', 'normal', 'hard']) for (const id of Object.keys(results[d].stats.abilities)) used.add(id);
    expect(used.size).toBeGreaterThanOrEqual(ABILITY_IDS.length - 1);
  });

  it('results rank by score and add up', () => {
    const { session } = results.normal;
    const r = session.match.results;
    expect(r).toHaveLength(8);
    for (let i = 1; i < r.length; i++) expect(r[i - 1].score).toBeGreaterThanOrEqual(r[i].score);
    for (const row of r) expect(row.score).toBe(row.eliminations * 100 + row.assists * 40);
    const kills = r.reduce((a, x) => a + x.eliminations, 0);
    const deaths = r.reduce((a, x) => a + x.deaths, 0);
    expect(kills).toBeLessThanOrEqual(deaths);
    expect(r.filter((x) => x.isBot)).toHaveLength(7);
  });
});

describe('match director', () => {
  /** A human who never touches the controls, sampled once a second for the first 30 s of play. */
  async function idlePlayer(difficulty, seed) {
    const s = await MatchSession.create({ difficulty, seed });
    const idle = createInput();
    const samples = [];
    for (let i = 0; i < 60 * 33; i++) {
      s.step(idle);
      if (!s.match.playing || i % 60) continue;
      const me = s.player;
      const nearest = Math.min(...s.sim.vehicles.filter((v) => v !== me && v.alive)
        .map((v) => Math.hypot(v.currPos.x - me.currPos.x, v.currPos.z - me.currPos.z)));
      samples.push({ nearest, hunters: s.brains.filter((b) => b.focus === me).length, alive: me.alive });
    }
    s.dispose();
    return samples;
  }

  it('sends bots after a player who waits at spawn, more on harder settings', async () => {
    for (const [difficulty, pressure] of [['easy', 1], ['normal', 2], ['hard', 3]]) {
      const samples = await idlePlayer(difficulty, 7);
      // Within a few seconds of GO the director has the right number of bots on the player.
      expect(Math.max(...samples.slice(0, 5).map((x) => x.hunters))).toBe(pressure);
      // And they arrive: someone gets within ram range inside the first 20 s.
      expect(Math.min(...samples.slice(0, 20).map((x) => x.nearest))).toBeLessThan(12);
    }
  }, 60_000);
});

describe('determinism', () => {
  it('the same seed replays the same match', async () => {
    const run = async () => {
      const s = await MatchSession.create({ seed: 42, difficulty: 'hard', playerIsBot: true });
      for (let i = 0; i < 60 * 25; i++) s.step(null);
      const out = s.sim.vehicles.map((v) => [v.currPos.x.toFixed(4), v.currPos.z.toFixed(4), v.health.toFixed(2)].join(','));
      s.dispose();
      return out;
    };
    expect(await run()).toEqual(await run());
  }, 30_000);
});
