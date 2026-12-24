import { SIM_DT } from '../constants.js';
import { VEHICLE_IDS, sanitizeVehicleId } from '../config/vehicles.js';
import { MATCH_MODES } from '../config/match.js';
import {
  BOT_DIFFICULTY, BOT_ROSTER, PLAYER_PAINT, DEFAULT_BOT_DIFFICULTY, pickBotVehicle,
} from '../config/bots.js';
import { NEON_CIRCUIT } from '../config/arenas/neonCircuit.js';
import { seededRandom } from '../math.js';
import { Simulation } from '../sim/Simulation.js';
import { NavGraph } from '../bots/NavGraph.js';
import { BotBrain } from '../bots/BotBrain.js';
import { Match } from './Match.js';
import { DEFAULT_LOOK, randomLook, sanitizeLook } from '../config/cosmetics.js';
import { MatchTracker, buildMatchReport } from '../progression/MatchTracker.js';

const SETTLE_STEPS = 60;
export const PLAYER_ID = 'player';
// The director looks again this often (seconds), and sends a bot for this long.
const DIRECTOR_PERIOD = 1.5;
const FOCUS_TIME = [14, 22];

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
    playerName = 'You', playerPaint = PLAYER_PAINT, playerLook = DEFAULT_LOOK, playerIsBot = false,
    playerVehicle = 'phantom', botVehicle = null,
  } = {}) {
    const modeCfg = MATCH_MODES[mode];
    if (!modeCfg) throw new Error(`Unknown mode "${mode}"`);
    const sim = await Simulation.create(arena, { seed, combat: modeCfg.bots > 0 });
    const rng = seededRandom((seed ^ 0x5bd1e995) >>> 0);
    const spawnOrder = mode === 'freeDrive' ? arena.spawns.map((_, i) => i) : shuffle(arena.spawns.map((_, i) => i), rng);

    const playerClass = sanitizeVehicleId(playerVehicle);
    const participants = [{
      id: PLAYER_ID, name: playerName, isBot: false, paint: playerPaint, look: sanitizeLook(playerLook), vehicle: playerClass,
    }];
    sim.addVehicle(playerClass, spawnOrder[0], PLAYER_ID);
    const roster = shuffle(BOT_ROSTER, rng).slice(0, modeCfg.bots);
    // Bots wear cosmetics from the whole catalogue. A separate generator keeps the
    // simulation's random choices the same as before cosmetics existed.
    const lookRng = seededRandom((seed ^ 0x1b873593) >>> 0);
    // Bots drive classes their personality likes. Tests can set `botVehicle`: one class
    // for every bot, or a list handed out in turn.
    const vehicleRng = seededRandom((seed ^ 0x68e31da4) >>> 0);
    const forced = (i) => (Array.isArray(botVehicle) ? botVehicle[i % botVehicle.length] : botVehicle);
    roster.forEach((bot, i) => {
      const id = `bot-${i + 1}`;
      const vehicle = botVehicle ? sanitizeVehicleId(forced(i)) : pickBotVehicle(bot.personality, vehicleRng, VEHICLE_IDS);
      sim.addVehicle(vehicle, spawnOrder[(i + 1) % spawnOrder.length], id);
      participants.push({
        id, name: bot.name, isBot: true, paint: bot.paint, personality: bot.personality, look: randomLook(lookRng), vehicle,
      });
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
    this.pressure = mode.bots > 0 ? (BOT_DIFFICULTY[difficulty] ?? BOT_DIFFICULTY.normal).pressure : 0;
    this.directorRng = seededRandom((seed ^ 0x2545f491) >>> 0);
    this.directorTimer = 0;
    // Counts what the player does in a scored match, for missions and achievements.
    this.tracker = mode.bots > 0 ? new MatchTracker(PLAYER_ID) : null;
  }

  /**
   * Keeps the human in the action: in a big arena, bots left alone spend the opening
   * collecting pickups and the player can drive for half a minute without meeting
   * anyone. The director keeps a few bots (by difficulty) sent after the player.
   */
  direct() {
    const me = this.player;
    if (!this.pressure || this.playerBrain || !me) return;
    this.directorTimer -= SIM_DT;
    if (this.directorTimer > 0) return;
    this.directorTimer = DIRECTOR_PERIOD;
    if (this.match.state !== 'playing' || !me.alive || me.fx.protect > 0) return;
    let sent = 0;
    const free = [];
    for (const b of this.brains) {
      if (b.activeFocus() === me) sent += 1;
      else if (b.vehicle.alive && b.state !== 'flee' && !b.order) free.push(b);
    }
    if (sent >= this.pressure || free.length === 0) return;
    const p = me.currPos;
    const dist = (b) => Math.hypot(b.vehicle.currPos.x - p.x, b.vehicle.currPos.z - p.z);
    free.sort((a, b) => dist(a) - dist(b));
    const rng = this.directorRng;
    for (let i = 0; i < this.pressure - sent && i < free.length; i++) {
      free[i].focusOn(me, this.sim.time + FOCUS_TIME[0] + rng() * (FOCUS_TIME[1] - FOCUS_TIME[0]));
    }
  }

  participant(id) {
    return this.participants.find((p) => p.id === id) ?? null;
  }

  /** One fixed step. Bots decide from the state the last step left behind. */
  step(playerInput) {
    const inputs = this.inputs;
    this.direct();
    for (const brain of this.brains) inputs[brain.vehicle.id] = brain.think(SIM_DT);
    if (!this.playerBrain) inputs[PLAYER_ID] = playerInput;
    this.match.beforeStep();
    const scoring = this.match.state === 'playing';
    this.sim.step(inputs);
    if (scoring && this.tracker) this.tracker.onEvents(this.sim.events);
    this.match.afterStep(SIM_DT);
  }

  /** The player's report of a finished scored match (null before the end, or in Free Drive). */
  report() {
    if (!this.tracker || this.match.state !== 'ended') return null;
    const standing = this.match.results.find((r) => r.id === PLAYER_ID);
    if (!standing) return null;
    return buildMatchReport({
      standing,
      players: this.match.results.length,
      tracker: this.tracker,
      difficulty: this.difficulty,
      mode: this.mode.id,
      duration: this.match.elapsed,
    });
  }

  dispose() {
    this.sim.dispose();
  }
}
