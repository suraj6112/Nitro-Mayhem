import {
  BOT_ROSTER, BotBrain, COMBAT, DEFAULT_VEHICLE_ID, Match, MatchTracker, NEON_CIRCUIT, NavGraph, ONLINE_MODE, PHASE,
  SIM_DT, SLOT_IDS, Simulation, VEHICLE_IDS, buildMatchReport, getVehicleConfig, math, pickBotVehicle, randomLook,
  sanitizeVehicleId, writeOwnState, writeSnapshot,
} from '@nitro/shared';

const SETTLE_STEPS = 60;
// The director looks again this often (seconds), and sends a bot for this long.
const DIRECTOR_PERIOD = 1.5;
const FOCUS_TIME = [14, 22];
const BOT_DIFFICULTY = 'normal';
// Events clients do not need: energy comes in every snapshot, and each client
// simulates the breakable barriers itself.
const SERVER_ONLY_EVENTS = new Set(['energy', 'barrierBroken', 'barrierReset']);

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * One round of an online room on the server: a lobby where players drive while they
 * wait, then a countdown, a timed free-for-all and the results.
 *
 * There are always eight karts, one per seat (`k0` to `k7`). A seat is empty (its
 * kart is out of the world), a person, or a bot. People and bots drive by the same
 * rules: the simulation only ever sees inputs.
 */
export class OnlineMatch {
  /**
   * `seats`: eight { kind: 'empty' | 'human', name, paint, look, vehicle } from the room.
   * `waitTime`: seconds before the match starts by itself, or null to wait for start().
   */
  constructor(R, {
    arena = NEON_CIRCUIT, seed = 1, round = 1, seats, botsEnabled = true, timings, waitTime = null, nextEpoch,
  }) {
    this.arena = arena;
    this.seed = seed;
    this.round = round;
    this.botsEnabled = botsEnabled;
    this.timings = timings;
    this.phase = 'waiting';
    this.waitTimer = waitTime;
    this.endTimer = 0;
    this.finished = false;
    this.match = null;
    this.events = [];
    this.brains = [];
    this.inputs = {};
    this.directorTimer = 0;
    // Seat epochs only ever grow, across rounds too, so a client never mistakes a new
    // occupant for the old one.
    let epoch = 0;
    this.nextEpoch = nextEpoch ?? (() => ++epoch);
    this.rng = math.seededRandom((seed ^ 0x5bd1e995) >>> 0);
    this.lookRng = math.seededRandom((seed ^ 0x1b873593) >>> 0);
    this.vehicleRng = math.seededRandom((seed ^ 0x68e31da4) >>> 0);
    this.directorRng = math.seededRandom((seed ^ 0x2545f491) >>> 0);

    const sim = new Simulation(R, arena, { seed, combat: false });
    this.sim = sim;
    const spawnOrder = shuffle(arena.spawns.map((_, i) => i), this.rng);
    this.spawnOrder = spawnOrder;
    this.vehicles = SLOT_IDS.map((id, i) => sim.addVehicle(DEFAULT_VEHICLE_ID, spawnOrder[i % spawnOrder.length], id));
    for (let i = 0; i < SETTLE_STEPS; i++) sim.step(null);
    this.nav = NavGraph.build(sim, arena.nav);
    this.slotOf = (id) => {
      const i = SLOT_IDS.indexOf(id);
      return i < 0 ? 255 : i;
    };
    this.seats = SLOT_IDS.map((id, i) => ({
      index: i, id, kind: 'empty', name: '', paint: '#ffffff', look: null, vehicle: DEFAULT_VEHICLE_ID, personality: null,
      brain: null, tracker: null, joinedAt: 0, warp: 0, epoch: this.nextEpoch(),
    }));
    this.views = this.seats.map((s, i) => ({ vehicle: this.vehicles[i], active: false, warp: 0, respawnIn: 0 }));
    // Everyone starts out of the world; people then get spawn points away from each other.
    for (const v of this.vehicles) sim.deactivateVehicle(v);
    seats.forEach((s, i) => {
      if (s?.kind === 'human') this.fillSeat(i, s);
    });
  }

  // ------------------------------------------------------------------ seats

  get running() {
    return this.phase === 'countdown' || this.phase === 'playing';
  }

  humanCount() {
    return this.seats.filter((s) => s.kind === 'human').length;
  }

  /**
   * A person joins: the first empty seat, or (while a match runs) a bot's seat.
   * Returns the seat index, or -1 when every seat has a person in it.
   */
  addHuman(info) {
    let i = this.seats.findIndex((s) => s.kind === 'empty');
    if (i < 0) i = this.seats.findIndex((s) => s.kind === 'bot');
    if (i < 0) return -1;
    this.fillSeat(i, { ...info, kind: 'human' });
    return i;
  }

  /** A person left for good: a bot takes over while a match runs (when bots are on). */
  removeHuman(i) {
    if (this.seats[i]?.kind !== 'human') return;
    if (this.running && this.botsEnabled) this.fillSeat(i, this.botInfo());
    else this.emptySeat(i);
  }

  emptySeat(i) {
    const seat = this.seats[i];
    this.dropBrain(seat);
    seat.kind = 'empty';
    seat.name = '';
    seat.look = null;
    seat.vehicle = DEFAULT_VEHICLE_ID;
    seat.tracker = null;
    seat.epoch = this.nextEpoch();
    this.sim.deactivateVehicle(this.vehicles[i]);
    this.match?.setParticipant(seat.id, null);
  }

  /** Puts a person or a bot in seat i. Their kart starts fresh at a safe spawn point. */
  fillSeat(i, info) {
    const seat = this.seats[i];
    const sim = this.sim;
    const v = this.vehicles[i];
    this.dropBrain(seat);
    seat.kind = info.kind;
    seat.name = info.name;
    seat.paint = info.paint;
    seat.look = info.look;
    seat.vehicle = sanitizeVehicleId(info.vehicle);
    seat.personality = info.personality ?? null;
    seat.epoch = this.nextEpoch();
    seat.warp += 1;
    sim.deactivateVehicle(v);
    // The seat's kart takes the new occupant's class while it is out of the world.
    v.setConfig(getVehicleConfig(seat.vehicle));
    sim.activateVehicle(v, sim.combat.pickSpawn(v));
    if (this.running) v.fx.protect = COMBAT.respawn.protection;
    seat.tracker = info.kind === 'human' && this.match ? new MatchTracker(seat.id) : null;
    seat.joinedAt = this.match ? this.match.elapsed : 0;
    if (info.kind === 'bot') {
      seat.brain = new BotBrain(sim, v, this.nav, {
        difficulty: BOT_DIFFICULTY,
        personality: seat.personality || 'hunter',
        seed: (this.seed * 31 + i * 7919 + seat.epoch * 104729) >>> 0,
        squad: this.brains,
      });
      this.brains.push(seat.brain);
    }
    this.match?.setParticipant(seat.id, { name: seat.name, isBot: info.kind === 'bot', paint: seat.paint });
  }

  dropBrain(seat) {
    if (!seat.brain) return;
    const i = this.brains.indexOf(seat.brain);
    if (i >= 0) this.brains.splice(i, 1);
    seat.brain = null;
  }

  /** A bot from the roster whose name no seat is using. Bots always show as bots. */
  botInfo() {
    const used = new Set(this.seats.map((s) => s.name));
    const pool = BOT_ROSTER.filter((b) => !used.has(b.name));
    const bot = pool.length ? pool[Math.floor(this.rng() * pool.length)] : BOT_ROSTER[Math.floor(this.rng() * BOT_ROSTER.length)];
    return {
      kind: 'bot', name: bot.name, paint: bot.paint, personality: bot.personality, look: randomLook(this.lookRng),
      vehicle: pickBotVehicle(bot.personality, this.vehicleRng, VEHICLE_IDS),
    };
  }

  // ------------------------------------------------------------------ flow

  /** Waiting → countdown: bots take the empty seats (if on) and everyone lines up. */
  start() {
    if (this.phase !== 'waiting') return false;
    const sim = this.sim;
    if (this.botsEnabled) {
      this.seats.forEach((s, i) => {
        if (s.kind === 'empty') this.fillSeat(i, this.botInfo());
      });
    }
    // Everyone back to the grid with fresh meters, and the arena as new.
    sim.abilities.orbs.length = 0;
    sim.abilities.trails.length = 0;
    for (const item of sim.pickups.items) {
      item.available = true;
      item.respawnAt = 0;
    }
    this.seats.forEach((seat, i) => {
      if (seat.kind === 'empty') return;
      const v = this.vehicles[i];
      sim.deactivateVehicle(v);
      sim.activateVehicle(v, this.arena.spawns[this.spawnOrder[i % this.spawnOrder.length]]);
      seat.warp += 1;
    });
    sim.combat.enabled = true;
    const mode = { ...ONLINE_MODE, countdown: this.timings.countdown, duration: this.timings.matchSeconds };
    const participants = this.seats.map((s) => ({
      id: s.id, name: s.name, isBot: s.kind === 'bot', paint: s.paint, active: s.kind !== 'empty',
    }));
    this.match = new Match(sim, mode, participants);
    for (const seat of this.seats) {
      seat.tracker = seat.kind === 'human' ? new MatchTracker(seat.id) : null;
      seat.joinedAt = 0;
    }
    this.phase = 'countdown';
    this.waitTimer = null;
    return true;
  }

  /** Seconds left in the current phase, or -1 when nothing is counting down. */
  get phaseTime() {
    switch (this.phase) {
      case 'waiting': return this.waitTimer ?? -1;
      case 'countdown': return this.match.countdown;
      case 'playing': return this.match.timeLeft;
      default: return this.endTimer;
    }
  }

  /**
   * Keeps every person in the action: in a big arena, bots left alone spend the opening
   * collecting pickups. One bot at a time is sent after each person.
   */
  direct() {
    this.directorTimer -= SIM_DT;
    if (this.directorTimer > 0 || this.phase !== 'playing' || this.brains.length === 0) return;
    this.directorTimer = DIRECTOR_PERIOD;
    for (const seat of this.seats) {
      if (seat.kind !== 'human') continue;
      const me = this.vehicles[seat.index];
      if (!me.alive || me.fx.protect > 0) continue;
      if (this.brains.some((b) => b.activeFocus() === me)) continue;
      const free = this.brains.filter((b) => b.vehicle.alive && b.state !== 'flee' && !b.order && !b.activeFocus());
      if (free.length === 0) return;
      const p = me.currPos;
      const dist = (b) => Math.hypot(b.vehicle.currPos.x - p.x, b.vehicle.currPos.z - p.z);
      free.sort((a, b) => dist(a) - dist(b));
      const until = this.sim.time + FOCUS_TIME[0] + this.directorRng() * (FOCUS_TIME[1] - FOCUS_TIME[0]);
      free[0].focusOn(me, until);
    }
  }

  /**
   * One 60 Hz step. `inputOf(seatIndex)` gives each person's input for this step.
   * Events for the clients collect in `events` until takeEvents().
   */
  step(inputOf) {
    const sim = this.sim;
    const inputs = this.inputs;
    if (this.phase === 'waiting' && this.waitTimer !== null) {
      this.waitTimer -= SIM_DT;
      if (this.waitTimer <= 0) this.start();
    }
    this.direct();
    for (const seat of this.seats) {
      if (seat.kind === 'human') inputs[seat.id] = inputOf(seat.index);
      else if (seat.kind === 'bot') inputs[seat.id] = seat.brain.think(SIM_DT);
      else inputs[seat.id] = undefined;
    }
    const match = this.match;
    if (match) match.beforeStep();
    const scoring = match?.state === 'playing';
    sim.step(inputs);
    if (scoring) {
      for (const seat of this.seats) seat.tracker?.onEvents(sim.events);
    }
    if (match) {
      match.afterStep(SIM_DT);
      if (match.state !== this.phase && this.phase !== 'ended') {
        this.phase = match.state;
        if (this.phase === 'ended') this.endTimer = this.timings.resultsSeconds;
      }
    }
    if (this.phase === 'ended') {
      this.endTimer = Math.max(0, this.endTimer - SIM_DT);
      if (this.endTimer <= 0) this.finished = true;
    }
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.teleported) {
        this.seats[i].warp += 1;
        v.teleported = false;
      }
    }
    for (const e of sim.events) if (!SERVER_ONLY_EVENTS.has(e.type)) this.events.push(e);
  }

  takeEvents() {
    const list = this.events;
    this.events = [];
    return list;
  }

  /** Each person's match report once the match is over: seat index → report. */
  reports() {
    const out = new Map();
    const match = this.match;
    if (!match || match.state !== 'ended') return out;
    for (const seat of this.seats) {
      if (seat.kind !== 'human' || !seat.tracker) continue;
      const standing = match.results.find((r) => r.id === seat.id);
      if (!standing) continue;
      out.set(seat.index, buildMatchReport({
        standing,
        players: match.results.length,
        tracker: seat.tracker,
        difficulty: BOT_DIFFICULTY,
        mode: ONLINE_MODE.id,
        duration: match.elapsed - seat.joinedAt,
      }));
    }
    return out;
  }

  // -------------------------------------------------------------- snapshots

  /** The part of a snapshot every player receives. */
  writeShared(w) {
    const sim = this.sim;
    for (let i = 0; i < this.views.length; i++) {
      const view = this.views[i];
      const v = view.vehicle;
      view.active = this.seats[i].kind !== 'empty';
      view.warp = this.seats[i].warp;
      view.respawnIn = view.active && !v.alive ? Math.max(0, sim.combat.record(v).respawnAt - sim.time) : 0;
    }
    writeSnapshot(w, {
      tick: sim.tick,
      phase: PHASE[this.phase],
      round: this.round,
      phaseTime: this.phaseTime,
      seats: this.views,
      pickups: sim.pickups.items,
      orbs: sim.abilities.orbs,
      slotOf: this.slotOf,
    });
  }

  /** Appends seat i's full driving state (for that player's prediction). */
  writeOwn(w, i) {
    writeOwnState(w, this.vehicles[i], this.arena);
  }

  dispose() {
    this.sim.dispose();
  }
}
