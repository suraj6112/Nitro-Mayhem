import { SIM_DT } from '../constants.js';
import { DEFAULT_VEHICLE_ID } from '../config/vehicles.js';
import { MATCH_MODES } from '../config/match.js';
import { BOT_ROSTER, PLAYER_PAINT, DEFAULT_BOT_DIFFICULTY } from '../config/bots.js';
import { NEON_CIRCUIT } from '../config/arenas/neonCircuit.js';
import { seededRandom } from '../math.js';
import { Simulation } from '../sim/Simulation.js';
import { NavGraph } from '../bots/NavGraph.js';
import { BotBrain } from '../bots/BotBrain.js';
import { Match } from './Match.js';

const SETTLE_STEPS = 60;
export const PLAYER_ID = 'player';

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Everything one match needs: the simulation, the match rules and the bots.
 * The client calls step() at the fixed rate with the player's input; tests and the
 * future server can run it headless.
 */
export class MatchSession {
  static async create({
    arena = NEON_CIRCUIT, mode = 'botBattle', seed = 1, difficulty = DEFAULT_BOT_DIFFICULTY,
    playerName = 'You', playerPaint = PLAYER_PAINT, playerIsBot = false,
  } = {}) {
    const modeCfg = MATCH_MODES[mode];
    if (!modeCfg) throw new Error(`Unknown mode "${mode}"`);
    const sim = await Simulation.create(arena, { seed, combat: modeCfg.bots > 0 });
    const rng = seededRandom((seed ^ 0x5bd1e995) >>> 0);
    const spawnOrder = mode === 'freeDrive' ? arena.spawns.map((_, i) => i) : shuffle(arena.spawns.map((_, i) => i), rng);

    const participants = [{ id: PLAYER_ID, name: playerName, isBot: false, paint: playerPaint }];
    sim.addVehicle(DEFAULT_VEHICLE_ID, spawnOrder[0], PLAYER_ID);
    const roster = shuffle(BOT_ROSTER, rng).slice(0, modeCfg.bots);
    roster.forEach((bot, i) => {
      const id = `bot-${i + 1}`;
      sim.addVehicle(DEFAULT_VEHICLE_ID, spawnOrder[(i + 1) % spawnOrder.length], id);
      participants.push({ id, name: bot.name, isBot: true, paint: bot.paint, personality: bot.personality });
    });

    // Let every kart settle on its springs before the countdown.
    for (let i = 0; i < SETTLE_STEPS; i++) sim.step(null);

    const nav = modeCfg.bots > 0 || playerIsBot ? NavGraph.build(sim, arena.nav) : null;
    const brains = [];
    const make = (p, botSeed) => new BotBrain(sim, sim.vehicleById(p.id), nav, {
      difficulty, personality: p.personality || 'hunter', seed: botSeed, squad: brains,
    });
    participants.forEach((p, i) => {
      if (p.isBot) brains.push(make(p, (seed * 31 + i * 7919) >>> 0));
    });
    let playerBrain = null;
    if (playerIsBot) {
      playerBrain = make({ id: PLAYER_ID, personality: 'hunter' }, (seed * 31 + 104729) >>> 0);
      brains.push(playerBrain);
    }
    const match = new Match(sim, modeCfg, participants);
    return new MatchSession({ sim, match, nav, brains, playerBrain, participants, mode: modeCfg, difficulty, seed });
  }

  constructor({ sim, match, nav, brains, playerBrain, participants, mode, difficulty, seed }) {
    this.sim = sim;
    this.match = match;
    this.nav = nav;
    this.brains = brains;
    this.playerBrain = playerBrain;
    this.participants = participants;
    this.mode = mode;
    this.difficulty = difficulty;
    this.seed = seed;
    this.player = sim.vehicleById(PLAYER_ID);
    this.inputs = {};
  }

  participant(id) {
    return this.participants.find((p) => p.id === id) ?? null;
  }

  /** One fixed step. Bots decide from the state the last step left behind. */
  step(playerInput) {
    const inputs = this.inputs;
    for (const brain of this.brains) inputs[brain.vehicle.id] = brain.think(SIM_DT);
    if (!this.playerBrain) inputs[PLAYER_ID] = playerInput;
    this.match.beforeStep();
    this.sim.step(inputs);
    this.match.afterStep(SIM_DT);
  }

  dispose() {
    this.sim.dispose();
  }
}
