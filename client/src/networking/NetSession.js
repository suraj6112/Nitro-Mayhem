import {
  ABILITIES, DEFAULT_LOOK, DEFAULT_VEHICLE_ID, LOCAL_FORWARD, LOCAL_RIGHT, LOCAL_UP, NET, ONLINE_MODE, PHASES,
  PLAYER_ID, SIM_DT, SLOT_IDS, Simulation, applyOwnState, getVehicleConfig, math as M, quantizeInput, readSnapshot,
  sanitizeLook, sanitizeVehicleId,
} from '@nitro/shared';

// Own-kart events the client already made by predicting its kart: the server's
// copies are dropped so nothing plays twice.
const PREDICTED = new Set([
  'driftStart', 'driftTier', 'driftEnd', 'comboEnd', 'boostPad', 'gate', 'landed', 'impact', 'nitroStart', 'nitroEmpty',
  'recovered',
]);
// Event fields that hold a kart id.
const ID_FIELDS = ['vehicleId', 'targetId', 'sourceId', 'victimId', 'killerId', 'attackerId', 'ownerId', 'hitId'];
// Corrections smaller than this are left alone (metres, m/s, 1 - |quaternion dot|).
const POS_TOLERANCE = 0.03;
const VEL_TOLERANCE = 0.15;
const ROT_TOLERANCE = 2e-4;
// A correction bigger than this snaps instead of sliding the kart across.
const SNAP_DISTANCE = 6;
// The visual offset left by a correction fades at this rate (1/s).
const SMOOTHING = 12;
const HISTORY = 256;
const MAX_PENDING = 180;
const MAX_SNAPSHOTS = 40;
const TRAIL = ABILITIES.electricTrail;

const up = M.v3();
const fwd = M.v3();
const right = M.v3();

/** Shortest-arc normalised lerp between two quaternions. */
function nlerpQuat(a, b, t, out) {
  const d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const s = d < 0 ? -1 : 1;
  out.x = a.x + (b.x * s - a.x) * t;
  out.y = a.y + (b.y * s - a.y) * t;
  out.z = a.z + (b.z * s - a.z) * t;
  out.w = a.w + (b.w * s - a.w) * t;
  const l = Math.hypot(out.x, out.y, out.z, out.w) || 1;
  out.x /= l;
  out.y /= l;
  out.z /= l;
  out.w /= l;
  return out;
}

const lerpV = (a, b, t, out) => M.set(out, M.lerp(a.x, b.x, t), M.lerp(a.y, b.y, t), M.lerp(a.z, b.z, t));

/**
 * The client's view of an online round. It looks like a MatchSession to the rest of the
 * client (sim, match, participants, player, step, report), but the server owns the rules:
 *
 * - The player's kart is predicted: every input moves it at once, the input goes to the
 *   server with a sequence number, and each snapshot says which input the server reached.
 *   When the server's kart differs from what was predicted at that input, the kart takes
 *   the server's state and the inputs since are replayed; the jump fades out on screen.
 * - Other karts are kinematic bodies placed from snapshots, drawn a little in the past
 *   (`interpolationDelay`) so there are always two snapshots to blend between.
 * - Damage, scores, abilities, pickups and respawns come from the server only.
 */
export class NetSession {
  /** `seq`: the last input number used in this room, so numbering carries on across rounds. */
  constructor({ R, arena, net, snap, seq = 0 }) {
    this.net = net;
    this.arena = arena;
    this.round = snap.round;
    this.slot = snap.ownSlot;
    this.mode = ONLINE_MODE;
    this.difficulty = 'normal';
    this.online = true;
    this.stale = false;
    this.disposed = false;

    const sim = new Simulation(R, arena, { seed: 1, combat: false });
    this.sim = sim;
    // A kart that falls out is the server's business: it reports the wreck and the respawn.
    sim.onVehicleFell = () => {};
    this.vehicles = SLOT_IDS.map((sid, i) => {
      const v = sim.addVehicle(DEFAULT_VEHICLE_ID, i, i === this.slot ? PLAYER_ID : sid);
      if (i !== this.slot) v.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true);
      return v;
    });
    for (const v of this.vehicles) sim.deactivateVehicle(v);
    this.player = this.vehicles[this.slot];
    this.idOf = (serverId) => (serverId === SLOT_IDS[this.slot] ? PLAYER_ID : serverId);

    this.participants = SLOT_IDS.map((sid, i) => ({
      id: this.vehicles[i].id, seat: i, kind: 'empty', name: '', isBot: false, paint: '#ffffff', look: { ...DEFAULT_LOOK },
      vehicle: DEFAULT_VEHICLE_ID, connected: true, epoch: -1,
    }));
    this.seatChanges = [];
    this.match = new NetMatch(this);
    this.syncSeats();

    this.seq = seq;
    this.pending = [];
    this.outbox = [];
    this.history = new Array(HISTORY).fill(null);
    this.tickOffset = 0;
    this.ownWarp = -1;
    this.smooth = M.v3();
    this.player.renderOffset = this.smooth;
    this.snapshots = [];
    this.inbox = [];
    this.eventQueue = [];
    this.clockTick = snap.tick;
    this.interpTicks = Math.round(NET.interpolationDelay / SIM_DT);
    this.phase = 'waiting';
    this.phaseTime = -1;
    this.phaseTick = snap.tick;
    this.reportData = null;
    this.corrections = 0;
    this.lastError = 0;
    this.remote = this.vehicles.map(() => ({
      linvel: M.v3(), angvel: M.v3(), pos: M.v3(), rot: { x: 0, y: 0, z: 0, w: 1 }, warp: -1,
    }));
    // The player's kart is in place from the start, so the camera begins behind it.
    this.applySnapshot(snap);
  }

  // ------------------------------------------------------------------ input

  /** Every snapshot of this round goes through here (Game routes them). */
  receive(snap) {
    if (snap.round !== this.round || snap.ownSlot !== this.slot) {
      this.stale = true;
      return;
    }
    this.inbox.push(snap);
  }

  /** Server events: own seat renamed to the player, predicted ones dropped, the rest queued. */
  receiveEvents(list) {
    for (const raw of list) {
      const e = this.remap(raw);
      const kart = e.vehicleId ?? e.targetId ?? e.victimId ?? e.attackerId ?? e.ownerId ?? null;
      if (kart === PLAYER_ID && PREDICTED.has(e.type)) continue;
      if (e.type === 'comboBroken' && kart === PLAYER_ID && e.reason === 'wall') continue;
      // Events about other karts wait until those karts are drawn at that moment.
      e.releaseTick = kart && kart !== PLAYER_ID ? e.tick : 0;
      this.eventQueue.push(e);
    }
  }

  receiveReport(msg) {
    if (msg?.round === this.round) this.reportData = msg.report;
  }

  remap(e) {
    const out = { ...e };
    for (const k of ID_FIELDS) if (typeof out[k] === 'string') out[k] = this.idOf(out[k]);
    if (Array.isArray(out.assists)) out.assists = out.assists.map(this.idOf);
    if (Array.isArray(out.results)) out.results = out.results.map((r) => ({ ...r, id: this.idOf(r.id) }));
    return out;
  }

  // ------------------------------------------------------------------- step

  /** One 60 Hz step with the player's raw input. */
  step(rawInput) {
    const sim = this.sim;
    this.clockTick += 1;
    for (const snap of this.inbox) this.applySnapshot(snap);
    this.inbox.length = 0;
    this.syncSeats();

    const input = quantizeInput(rawInput);
    const seq = ++this.seq;
    this.pending.push({ seq, input });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    this.outbox.push(input);
    if (this.outbox.length >= NET.inputsPerPacket) {
      this.net.sendInputs(seq - this.outbox.length + 1, this.outbox);
      this.outbox = [];
    }

    this.placeRemotes();
    for (const v of this.vehicles) {
      if (v !== this.player && v.alive) {
        M.copy(v.prevPos, v.currPos);
        Object.assign(v.prevRot, v.currRot);
      }
    }
    this.stepWorld(input, seq);
    this.record(seq);
    for (const v of this.vehicles) if (v !== this.player && v.alive) this.finishRemote(v);
    this.updateTrails();
    const k = Math.exp(-SMOOTHING * SIM_DT);
    M.scale(this.smooth, Math.abs(this.smooth.x) + Math.abs(this.smooth.y) + Math.abs(this.smooth.z) < 1e-3 ? 0 : k, this.smooth);
    this.releaseEvents();
  }

  get locked() {
    return this.phase === 'countdown' || this.phase === 'ended';
  }

  moverTime(seq) {
    return (seq + this.tickOffset) * SIM_DT;
  }

  /** Moves the player's kart (and the moving obstacles) one step; other karts stay as placed. */
  stepWorld(input, seq) {
    const sim = this.sim;
    const own = this.player;
    const t = this.moverTime(seq);
    sim.events.length = 0;
    sim.time = t - SIM_DT;
    sim.arenaPhysics.preStep(t);
    const live = own.alive && sim.isActive(own);
    if (live) {
      own.preStep(SIM_DT, this.locked ? undefined : input);
      tickStatus(own, SIM_DT);
    }
    sim.world.step(sim.eventQueue);
    sim.eventQueue.drainContactForceEvents((e) => {
      const a = sim.colliderOwners.get(e.collider1());
      const b = sim.colliderOwners.get(e.collider2());
      if (a?.vehicle === own) own.onImpact(e.totalForceMagnitude(), e.maxForceDirection(), b);
      else if (b?.vehicle === own) own.onImpact(e.totalForceMagnitude(), e.maxForceDirection(), a);
    });
    sim.time = t;
    sim.tick += 1;
    if (live) own.postStep(SIM_DT);
    sim.arenaPhysics.postStep(sim.time);
  }

  record(seq) {
    const v = this.player;
    const b = v.body;
    const p = b.translation();
    const q = b.rotation();
    const lv = b.linvel();
    this.history[seq % HISTORY] = {
      seq, pos: { x: p.x, y: p.y, z: p.z }, rot: { x: q.x, y: q.y, z: q.z, w: q.w }, vel: { x: lv.x, y: lv.y, z: lv.z },
      drifting: v.drifting, alive: v.alive,
    };
  }

  // -------------------------------------------------------------- snapshots

  applySnapshot(snap) {
    const last = this.snapshots[this.snapshots.length - 1];
    if (last && snap.tick <= last.tick) return;
    this.snapshots.push(snap);
    if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
    // The local clock follows the server's ticks, gently, so drawing stays smooth.
    const drift = snap.tick - this.clockTick;
    if (Math.abs(drift) > 20) this.clockTick = snap.tick;
    else this.clockTick += drift * 0.05;
    this.phase = PHASES[snap.phase] ?? 'waiting';
    this.phaseTime = snap.phaseTime;
    this.phaseTick = snap.tick;
    if (snap.ackSeq > 0) this.tickOffset = snap.tick - snap.ackSeq;
    else this.tickOffset = snap.tick - this.seq;
    this.reconcile(snap);
  }

  /** Lines the player's kart up with the server's, replaying the inputs it has not seen yet. */
  reconcile(snap) {
    const sim = this.sim;
    const own = this.player;
    const k = snap.karts[this.slot];
    const s = snap.own;
    while (this.pending.length && this.pending[0].seq <= snap.ackSeq) this.pending.shift();
    if (!k?.active) {
      if (sim.isActive(own)) sim.deactivateVehicle(own);
      return;
    }
    let hard = false;
    if (!sim.isActive(own)) {
      sim.activateVehicle(own, this.arena.spawns[0]);
      hard = true;
    }
    sim.combat.record(own).respawnAt = sim.time + (k.alive ? 0 : k.respawnIn);
    if (!k.alive) {
      if (own.alive) own.disable();
      if (s) this.applyStatus(own, s, 0);
      this.ownWarp = k.warp;
      return;
    }
    if (!own.alive) {
      own.body.setEnabled(true);
      own.alive = true;
      hard = true;
    }
    if (k.warp !== this.ownWarp) hard = true;
    this.ownWarp = k.warp;
    if (!s) return;

    const h = this.history[snap.ackSeq % HISTORY];
    let needed = hard || !h || h.seq !== snap.ackSeq;
    if (!needed) {
      const posErr = Math.hypot(h.pos.x - s.pos.x, h.pos.y - s.pos.y, h.pos.z - s.pos.z);
      const velErr = Math.hypot(h.vel.x - s.linvel.x, h.vel.y - s.linvel.y, h.vel.z - s.linvel.z);
      const dot = Math.abs(h.rot.x * s.rot.x + h.rot.y * s.rot.y + h.rot.z * s.rot.z + h.rot.w * s.rot.w);
      this.lastError = posErr;
      needed = posErr > POS_TOLERANCE || velErr > VEL_TOLERANCE || 1 - dot > ROT_TOLERANCE || h.drifting !== s.drifting;
    }
    if (!needed) {
      this.applyStatus(own, s, this.pending.length);
      return;
    }
    // Replay from the server's state. Remote karts hold still; events of the replay are dropped.
    const before = { x: own.currPos.x + this.smooth.x, y: own.currPos.y + this.smooth.y, z: own.currPos.z + this.smooth.z };
    applyOwnState(own, s);
    this.record(snap.ackSeq);
    for (const p of this.pending) {
      this.stepWorld(p.input, p.seq);
      this.record(p.seq);
    }
    sim.events.length = 0;
    own.snapshot(true);
    this.corrections += 1;
    if (hard) {
      M.set(this.smooth, 0, 0, 0);
      return;
    }
    M.sub(before, own.currPos, this.smooth);
    if (M.length(this.smooth) > SNAP_DISTANCE) M.set(this.smooth, 0, 0, 0);
  }

  /** Meters, status effects and loadout from the server, aged by the steps predicted since. */
  applyStatus(v, s, steps) {
    const ahead = steps * SIM_DT;
    for (const key of Object.keys(s.fx)) {
      v.fx[key] = key === 'shieldHp' ? s.fx[key] : Math.max(0, s.fx[key] - (key === 'trailDrop' ? 0 : ahead));
    }
    v.setPhased(v.fx.phase > 0);
    v.health = s.health;
    v.energy = s.energy;
    const lo = v.loadout;
    lo.slots = s.loadout.slots;
    lo.selected = s.loadout.selected;
    const cooldowns = {};
    for (const [id, c] of Object.entries(s.loadout.cooldowns)) if (c - ahead > 0) cooldowns[id] = c - ahead;
    lo.cooldowns = cooldowns;
  }

  /** The two snapshots around the moment other karts are drawn at, and how far between them. */
  framePair() {
    const list = this.snapshots;
    const rt = this.clockTick - this.interpTicks;
    if (list.length === 0) return null;
    let a = list[0];
    let b = list[0];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].tick <= rt) {
        a = list[i];
        b = list[Math.min(i + 1, list.length - 1)];
        break;
      }
    }
    const t = b.tick > a.tick ? M.clamp((rt - a.tick) / (b.tick - a.tick), 0, 1) : 1;
    return { a, b, t, rt };
  }

  /** Sets every other kart's kinematic target for this step, from the snapshots. */
  placeRemotes() {
    const pair = this.framePair();
    if (!pair) return;
    const { a, b, t } = pair;
    const sim = this.sim;
    this.vehicles.forEach((v, i) => {
      if (i === this.slot) return;
      const ka = a.karts[i];
      const kb = b.karts[i];
      if (!kb?.active) {
        if (sim.isActive(v)) sim.deactivateVehicle(v);
        return;
      }
      const smooth = ka?.active && ka.alive && kb.alive && ka.warp === kb.warp;
      const k = smooth && t < 0.5 ? ka : kb;
      const r = this.remote[i];
      if (!sim.isActive(v)) sim.activateVehicle(v, this.arena.spawns[i % this.arena.spawns.length]);
      if (!k.alive) {
        if (v.alive) v.disable();
        this.copyRemoteStatus(v, k);
        return;
      }
      if (smooth) {
        lerpV(ka.pos, kb.pos, t, r.pos);
        nlerpQuat(ka.rot, kb.rot, t, r.rot);
        lerpV(ka.linvel, kb.linvel, t, r.linvel);
        lerpV(ka.angvel, kb.angvel, t, r.angvel);
        v.steerSmooth = M.lerp(ka.steer, kb.steer, t);
      } else {
        M.copy(r.pos, kb.pos);
        Object.assign(r.rot, kb.rot);
        M.copy(r.linvel, kb.linvel);
        M.copy(r.angvel, kb.angvel);
        v.steerSmooth = kb.steer;
      }
      const warped = !v.alive || r.warp !== kb.warp;
      r.warp = kb.warp;
      if (warped) {
        v.body.setEnabled(true);
        v.alive = true;
        v.body.setTranslation(r.pos, true);
        v.body.setRotation(r.rot, true);
        v.snapshot(true);
      }
      v.body.setNextKinematicTranslation(r.pos);
      v.body.setNextKinematicRotation(r.rot);
      v.input.throttle = k.throttle;
      v.drifting = k.drifting;
      v.driftDir = k.driftDir;
      v.driftTier = k.driftTier;
      v.nitroActive = k.nitroActive;
      v.boostTimer = k.boosting && !k.nitroActive && !(k.fx.ram > 0) ? 0.2 : 0;
      v.braking = k.braking;
      this.copyRemoteStatus(v, k);
    });
    // Pickups and orbs on the same timeline as the karts.
    const items = this.sim.pickups.items;
    for (let i = 0; i < items.length && i < b.pickups.length; i++) items[i].available = b.pickups[i];
    const orbs = [];
    for (const ob of b.orbs) {
      const oa = a.orbs.find((o) => o.id === ob.id);
      const pos = oa ? lerpV(oa.pos, ob.pos, t, M.v3()) : M.addScaled(ob.pos, ob.vel, -(1 - t) * (b.tick - a.tick) * SIM_DT);
      orbs.push({ id: ob.id, ownerId: this.vehicles[ob.owner]?.id ?? null, pos, vel: ob.vel });
    }
    this.sim.abilities.orbs = orbs;
    this.renderTick = pair.rt;
  }

  copyRemoteStatus(v, k) {
    if (k.health === undefined) return;
    v.health = k.health;
    v.energy = k.energy;
    for (const key of Object.keys(k.fx)) v.fx[key] = k.fx[key];
    v.setPhased(k.phased);
  }

  /** After the physics step: other karts' wheels, speeds and positions for drawing. */
  finishRemote(v) {
    v.snapshot(false);
    const r = this.remote[this.vehicles.indexOf(v)];
    const q = v.currRot;
    M.rotate(q, LOCAL_FORWARD, fwd);
    M.rotate(q, LOCAL_RIGHT, right);
    v.forwardSpeed = M.dot(r.linvel, fwd);
    v.lateralSpeed = M.dot(r.linvel, right);
    v.speed = Math.hypot(r.linvel.x, r.linvel.z);
    this.probeWheels(v);
  }

  /** The wheel rays of a kart placed from a snapshot, for suspension, skid marks and smoke. */
  probeWheels(v) {
    const cfg = v.cfg;
    const radius = cfg.wheels.radius;
    const maxDist = cfg.suspension.restLength + radius;
    const p = v.currPos;
    M.rotate(v.currRot, LOCAL_UP, up);
    const ray = v.ray;
    ray.dir.x = -up.x;
    ray.dir.y = -up.y;
    ray.dir.z = -up.z;
    let grounded = 0;
    for (const wheel of v.wheels) {
      M.rotate(v.currRot, wheel.mount, wheel.origin);
      M.add(wheel.origin, p, wheel.origin);
      ray.origin.x = wheel.origin.x;
      ray.origin.y = wheel.origin.y;
      ray.origin.z = wheel.origin.z;
      const hit = this.sim.world.castRayAndGetNormal(ray, maxDist, true, v.rayFlags, v.wheelRayGroups, v.collider, v.body);
      if (hit) {
        wheel.grounded = true;
        wheel.springLength = Math.max(0, hit.timeOfImpact - radius);
        M.addScaled(wheel.origin, ray.dir, hit.timeOfImpact, wheel.contact);
        M.copy(wheel.normal, hit.normal);
        grounded += 1;
      } else {
        wheel.grounded = false;
        wheel.springLength = cfg.suspension.restLength;
      }
    }
    v.groundedWheels = grounded;
    v.upDot = up.y;
  }

  updateTrails() {
    const trails = this.sim.abilities.trails;
    let w = 0;
    for (const seg of trails) {
      seg.age += SIM_DT;
      if (seg.age < TRAIL.segmentLife) trails[w++] = seg;
    }
    trails.length = w;
  }

  /** Server events whose moment has come join this step's events. */
  releaseEvents() {
    const events = this.sim.events;
    const rt = this.renderTick ?? this.clockTick;
    let w = 0;
    for (const e of this.eventQueue) {
      if (e.releaseTick > rt) {
        this.eventQueue[w++] = e;
        continue;
      }
      if (e.type === 'trailSegment') {
        this.sim.abilities.trails.push({ ...e, age: 0 });
        continue;
      }
      if (e.type === 'matchEnd') this.match.results = e.results;
      events.push(e);
    }
    this.eventQueue.length = w;
  }

  // ------------------------------------------------------------------ seats

  /** Seats from the room state. Changed seats are listed in seatChanges for the views. */
  syncSeats() {
    const seats = this.net.state?.seats;
    if (!seats) return;
    for (let i = 0; i < this.participants.length; i++) {
      const s = seats.at ? seats.at(i) : seats[i];
      if (!s) continue;
      const p = this.participants[i];
      p.connected = s.connected;
      const st = this.match.stats.get(p.id);
      st.score = s.score;
      st.eliminations = s.eliminations;
      st.deaths = s.deaths;
      st.assists = s.assists;
      st.damage = s.damage;
      st.driftPoints = s.driftPoints;
      st.streak = s.streak;
      st.bestStreak = s.bestStreak;
      if (p.epoch === s.epoch && p.kind === s.kind) continue;
      p.epoch = s.epoch;
      p.kind = s.kind;
      p.name = s.kind === 'empty' ? '' : s.name;
      p.isBot = s.kind === 'bot';
      p.paint = s.paint || '#ffffff';
      let look = DEFAULT_LOOK;
      try {
        look = s.look ? JSON.parse(s.look) : DEFAULT_LOOK;
      } catch {
        look = DEFAULT_LOOK;
      }
      p.look = sanitizeLook(look);
      // The seat's kart takes its occupant's class, as on the server: the same handling
      // for prediction, and the same size for collisions with it.
      p.vehicle = sanitizeVehicleId(s.vehicle);
      this.vehicles[i].setConfig(getVehicleConfig(p.vehicle));
      st.name = p.name;
      st.isBot = p.isBot;
      st.paint = p.paint;
      st.active = s.kind !== 'empty';
      this.seatChanges.push(i);
    }
  }

  takeSeatChanges() {
    const list = this.seatChanges;
    this.seatChanges = [];
    return list;
  }

  participant(id) {
    return this.participants.find((p) => p.id === id) ?? null;
  }

  /**
   * The server's report of the finished match for this player (XP, coins, missions).
   * It arrives just before the matchEnd event.
   */
  report() {
    return this.reportData;
  }

  /** Seconds left in the current phase, counted down locally between snapshots. */
  get timeLeftInPhase() {
    if (this.phaseTime < 0) return -1;
    return Math.max(0, this.phaseTime - (this.clockTick - this.phaseTick) * SIM_DT);
  }

  /** Read-only numbers for tests and the debug overlay. */
  netTelemetry() {
    return {
      round: this.round,
      slot: this.slot,
      phase: this.phase,
      seq: this.seq,
      pending: this.pending.length,
      snapshots: this.snapshots.length,
      corrections: this.corrections,
      lastError: this.lastError,
      smoothing: M.length(this.smooth),
      tickOffset: this.tickOffset,
      rtt: this.net.rtt,
      status: this.net.status,
    };
  }

  dispose() {
    this.disposed = true;
    this.player.renderOffset = null;
    this.sim.dispose();
  }
}

/** Status timers count down between snapshots, like the server's combat system does. */
function tickStatus(v, dt) {
  const fx = v.fx;
  if (fx.slow > 0) fx.slow = Math.max(0, fx.slow - dt);
  if (fx.scramble > 0) fx.scramble = Math.max(0, fx.scramble - dt);
  if (fx.protect > 0) fx.protect = Math.max(0, fx.protect - dt);
  if (fx.ram > 0) fx.ram = Math.max(0, fx.ram - dt);
  if (fx.trail > 0) fx.trail = Math.max(0, fx.trail - dt);
  if (fx.phase > 0) {
    fx.phase = Math.max(0, fx.phase - dt);
    if (fx.phase === 0) v.setPhased(false);
  }
  if (fx.shield > 0) {
    fx.shield = Math.max(0, fx.shield - dt);
    if (fx.shield === 0) fx.shieldHp = 0;
  }
}

/**
 * The match as the HUD and results see it: phase and clock from snapshots, scores
 * from the room state. Shaped like the offline Match.
 */
class NetMatch {
  constructor(session) {
    this.session = session;
    this.mode = ONLINE_MODE;
    this.timed = true;
    this.results = null;
    this.stats = new Map();
    this.order = [];
    for (const p of session.participants) {
      const s = {
        id: p.id, name: '', isBot: false, paint: '#ffffff', active: false,
        score: 0, eliminations: 0, deaths: 0, assists: 0, damage: 0, driftPoints: 0, streak: 0, bestStreak: 0,
      };
      this.stats.set(p.id, s);
      this.order.push(s);
    }
  }

  get state() {
    return this.session.phase;
  }

  get playing() {
    return this.state === 'playing';
  }

  get timeLeft() {
    return this.state === 'playing' ? this.session.timeLeftInPhase : this.state === 'countdown' ? ONLINE_MODE.duration : 0;
  }

  get countdown() {
    return this.state === 'countdown' ? this.session.timeLeftInPhase : 0;
  }

  standings() {
    const sorted = this.order.filter((s) => s.active).sort((a, b) => b.score - a.score
      || b.eliminations - a.eliminations
      || a.deaths - b.deaths
      || b.damage - a.damage
      || this.order.indexOf(a) - this.order.indexOf(b));
    return sorted.map((s, i) => ({ ...s, rank: i + 1 }));
  }
}

