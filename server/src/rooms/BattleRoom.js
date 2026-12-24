import { Room, matchMaker } from '@colyseus/core';
import {
  ByteWriter, MSG, NET, createInput, getCosmetic, isGuestName, loadRapier, personalizeSnapshot, randomGuestName,
  sanitizeLook, sanitizeVehicleId,
} from '@nitro/shared';
import { DEFAULT_TIMINGS } from '../config.js';
import { uniqueRoomCode } from '../matchmaking/roomCodes.js';
import { OnlineMatch } from '../simulation/OnlineMatch.js';
import { InputGate } from '../validation/InputGate.js';
import { BattleState, SeatState } from './state.js';

const STAT_FIELDS = ['score', 'eliminations', 'deaths', 'assists', 'damage', 'driftPoints', 'streak', 'bestStreak'];
const IDLE = Object.freeze(createInput());
const randomSeed = () => (Math.floor(Math.random() * 0x7ffffffe) + 1) >>> 0;

/**
 * One online room: up to eight people, bots in the empty seats, one match after another.
 *
 * Quick Play rooms (`kind: 'public'`) start by themselves after a short wait and fill
 * with bots. Private rooms get a five-letter code as their id; the host starts each
 * match and chooses whether bots play. The server runs the only real simulation:
 * clients send inputs, and the room sends back snapshots, events and the scores.
 */
export class BattleRoom extends Room {
  /** Set by createGameServer(): timings and the snapshot rate. */
  static settings = { timings: DEFAULT_TIMINGS, snapshotHz: NET.snapshotHz };

  maxClients = NET.maxPlayers;
  maxMessagesPerSecond = NET.maxMessagesPerSecond;
  // Seats and scores change a few times a second at most.
  patchRate = 100;

  async onCreate(options = {}) {
    const settings = this.constructor.settings;
    this.timings = settings.timings;
    this.snapshotEvery = Math.max(1, Math.round(60 / settings.snapshotHz));
    this.R = await loadRapier();
    this.isPrivate = options.kind === 'private';
    const state = new BattleState();
    for (let i = 0; i < NET.maxPlayers; i++) state.seats.push(new SeatState());
    state.isPrivate = this.isPrivate;
    state.botsEnabled = this.isPrivate ? options.bots !== false : true;
    state.autoStart = !this.isPrivate;
    if (this.isPrivate) {
      const code = await uniqueRoomCode((id) => matchMaker.getRoomById(id));
      this.roomId = code;
      state.code = code;
      await this.setPrivate(true);
    }
    this.state = state;
    this.seatOf = new Map(); // sessionId → seat index
    this.gates = new Array(NET.maxPlayers).fill(null);
    this.epochs = new Array(NET.maxPlayers).fill(-1);
    this.joinLocked = false;
    this.round = 0;
    this.ticks = 0;
    this.epochCounter = 0;
    this.writer = new ByteWriter(4096);
    this.ownWriter = new ByteWriter(4096);
    // Each person's own kart as it was when their latest input was applied.
    this.own = Array.from({ length: NET.maxPlayers }, () => ({ writer: new ByteWriter(512), ack: 0, warp: -1, round: 0, valid: false }));
    this.newRound(this.timings.quickPlayWait);

    this.onMessageBytes(MSG.input, (client, bytes) => this.onInput(client, bytes));
    this.onMessage(MSG.start, (client) => this.onStart(client));
    this.setFixedTimestep(() => this.tick(), 60);
  }

  /** A fresh match with the people already here; the bots of the last one leave. */
  newRound(waitTime) {
    const old = this.match;
    this.round += 1;
    const seats = this.state.seats.map((s) => (s.kind === 'human'
      ? { kind: 'human', name: s.name, paint: s.paint, look: JSON.parse(s.look), vehicle: s.vehicle }
      : { kind: 'empty' }));
    this.match = new OnlineMatch(this.R, {
      seed: randomSeed(),
      round: this.round,
      seats,
      botsEnabled: this.state.botsEnabled,
      timings: this.timings,
      waitTime: this.state.autoStart ? waitTime : null,
      nextEpoch: () => (this.epochCounter = (this.epochCounter + 1) % 65536),
    });
    old?.dispose();
    for (const gate of this.gates) gate?.idle();
    this.state.round = this.round;
    this.state.phase = this.match.phase;
    this.syncSeats();
    this.updateLock();
  }

  // --------------------------------------------------------------- players

  onJoin(client, options = {}) {
    const look = sanitizeLook(options.look);
    const info = {
      name: isGuestName(options.name) ? options.name : randomGuestName(),
      look,
      paint: getCosmetic(look.paint)?.color ?? '#ffffff',
      // Unlocks live in the player's browser until accounts exist, so any known class is
      // accepted. Classes are side-grades, so a claimed one gains nothing unfair.
      vehicle: sanitizeVehicleId(options.vehicle),
    };
    const i = this.match.addHuman(info);
    if (i < 0) throw new Error('This room is full.');
    this.seatOf.set(client.sessionId, i);
    this.gates[i] = new InputGate(this.now());
    this.own[i].valid = false;
    if (this.state.hostSeat < 0) this.state.hostSeat = i;
    this.state.seats[i].connected = true;
    this.syncSeats();
    // A full Quick Play room has no reason to wait.
    if (this.state.autoStart && this.match.phase === 'waiting' && this.match.humanCount() >= NET.maxPlayers) {
      this.match.start();
      this.state.phase = this.match.phase;
      this.syncSeats();
    }
    this.updateLock();
  }

  onDrop(client) {
    const i = this.seatOf.get(client.sessionId);
    if (i === undefined) return;
    this.state.seats[i].connected = false;
    this.gates[i]?.idle();
    // Rejected when the time runs out or the room closes: onLeave then frees the seat.
    this.allowReconnection(client, this.timings.reconnectSeconds).catch(() => {});
  }

  onReconnect(client) {
    const i = this.seatOf.get(client.sessionId);
    if (i === undefined) return;
    this.state.seats[i].connected = true;
    this.gates[i]?.reset(this.now());
    this.own[i].valid = false;
  }

  onLeave(client) {
    const i = this.seatOf.get(client.sessionId);
    if (i === undefined) return;
    this.seatOf.delete(client.sessionId);
    this.gates[i] = null;
    this.match.removeHuman(i);
    this.state.seats[i].connected = true;
    if (this.state.hostSeat === i) {
      const next = this.match.seats.find((s) => s.kind === 'human');
      this.state.hostSeat = next ? next.index : -1;
    }
    this.syncSeats();
    this.updateLock();
  }

  onDispose() {
    this.match?.dispose();
  }

  onInput(client, bytes) {
    const i = this.seatOf.get(client.sessionId);
    if (i === undefined || !this.gates[i]) return;
    if (this.gates[i].receive(bytes, this.now()) === 'kick') client.leave(NET.closeKicked, 'Too many or malformed inputs.');
  }

  /** The host of a private room starts the match. */
  onStart(client) {
    const i = this.seatOf.get(client.sessionId);
    if (!this.isPrivate || i === undefined || i !== this.state.hostSeat || this.match.phase !== 'waiting') return;
    if (!this.state.botsEnabled && this.match.humanCount() < 2) {
      client.send(MSG.notice, { text: 'With bots off, you need at least one friend in the room.' });
      return;
    }
    this.match.start();
    this.state.phase = this.match.phase;
    this.syncSeats();
    this.updateLock();
  }

  now() {
    return performance.now() / 1000;
  }

  // ------------------------------------------------------------------ tick

  tick() {
    const m = this.match;
    m.step((i) => this.gates[i]?.next() ?? IDLE);
    this.captureOwn();
    this.ticks += 1;
    if (m.phase !== this.state.phase) {
      this.state.phase = m.phase;
      if (m.phase === 'ended') this.sendReports();
      this.updateLock();
    }
    if (this.ticks % this.snapshotEvery === 0) {
      this.syncSeats();
      this.sendSnapshots();
      if (m.phase === 'playing') this.updateLock();
    }
    if (m.finished) {
      this.sendSnapshots();
      this.newRound(this.timings.nextMatchWait);
    }
  }

  /**
   * Keeps each person's own kart state from the step that used their latest input, so
   * the state a snapshot acknowledges is the one their prediction reached with that
   * input (a step that repeated an old input is not on the client's timeline). Warps,
   * wrecks and new rounds are taken at once.
   */
  captureOwn() {
    const m = this.match;
    for (let i = 0; i < this.gates.length; i++) {
      const gate = this.gates[i];
      if (!gate) continue;
      const own = this.own[i];
      const seat = m.seats[i];
      const fresh = !own.valid || own.round !== this.round || own.warp !== seat.warp || !m.vehicles[i].alive;
      if (!fresh && !gate.settled) continue;
      m.writeOwn(own.writer.reset(), i);
      own.ack = gate.ack;
      own.warp = seat.warp;
      own.round = this.round;
      own.valid = true;
    }
  }

  sendSnapshots() {
    const m = this.match;
    const shared = this.writer;
    m.writeShared(shared);
    const sharedBytes = shared.bytesView.subarray(0, shared.offset);
    // Events first: a client reads the report and scores before the snapshot after them.
    const events = m.takeEvents();
    if (events.length) this.broadcast(MSG.events, events);
    for (const client of this.clients) {
      const i = this.seatOf.get(client.sessionId);
      if (i === undefined) continue;
      const own = this.own[i];
      const w = this.ownWriter.reset();
      w.raw(sharedBytes);
      if (own.valid) w.raw(own.writer.bytesView.subarray(0, own.writer.offset));
      else m.writeOwn(w, i);
      const bytes = w.bytes();
      personalizeSnapshot(bytes, own.valid ? own.ack : (this.gates[i]?.ack ?? 0), i);
      client.sendBytes(MSG.snapshot, bytes);
    }
  }

  /** Every person's XP and coins report, worked out here: clients do not score themselves. */
  sendReports() {
    const reports = this.match.reports();
    for (const client of this.clients) {
      const i = this.seatOf.get(client.sessionId);
      const report = i === undefined ? null : reports.get(i);
      if (report) client.send(MSG.report, { round: this.round, report });
    }
  }

  /** Copies seats and scores into the room state (the state only sends what changed). */
  syncSeats() {
    const m = this.match;
    const stats = m.match?.stats;
    m.seats.forEach((seat, i) => {
      const s = this.state.seats[i];
      if (this.epochs[i] !== seat.epoch) {
        this.epochs[i] = seat.epoch;
        s.kind = seat.kind;
        s.name = seat.name;
        s.paint = seat.paint;
        s.look = seat.look ? JSON.stringify(seat.look) : '';
        s.vehicle = seat.vehicle;
        s.epoch = seat.epoch;
      }
      const st = stats?.get(seat.id);
      for (const k of STAT_FIELDS) {
        const value = st && seat.kind !== 'empty' ? Math.round(st[k]) : 0;
        if (s[k] !== value) s[k] = value;
      }
    });
  }

  /**
   * Quick Play rooms stop taking people at the end of a match and in its last seconds,
   * so nobody joins just to watch the results. Every room closes when all eight seats
   * have people (a seat held for someone reconnecting counts).
   */
  updateLock() {
    const m = this.match;
    let lock = m.humanCount() >= NET.maxPlayers;
    if (!this.isPrivate) {
      lock = lock || m.phase === 'ended' || (m.phase === 'playing' && m.match.timeLeft < this.timings.lateJoinCutoff);
    }
    if (lock === this.joinLocked) return;
    this.joinLocked = lock;
    (lock ? this.lock() : this.unlock()).catch(() => {});
  }
}
