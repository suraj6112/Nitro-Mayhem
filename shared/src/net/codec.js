// Binary messages between the client and the game server.
//
// Input (client → server): the first sequence number, then 4 bytes per 60 Hz step.
// Snapshot (server → client): the room's phase and every seat's kart, the pickups and
// live plasma orbs, then (for the receiving player only) their own kart's full driving
// state for prediction. Shared code means both ends read and write the same layout.

import { ABILITY_IDS } from '../config/abilities.js';
import { createInput, sanitizeInput } from '../vehicle/input.js';
import { NET } from './protocol.js';
import { ByteReader, ByteWriter, quant } from './binary.js';

// ------------------------------------------------------------------ input

const BUTTON = Object.freeze({ handbrake: 1, nitro: 2, recover: 4, ability: 8, cycle: 16 });
const AXIS = 127;

/** The input exactly as the server will see it after the trip: clients predict with this. */
export function quantizeInput(raw, out = createInput()) {
  sanitizeInput(raw, out);
  out.throttle = Math.round(out.throttle * AXIS) / AXIS;
  out.steer = Math.round(out.steer * AXIS) / AXIS;
  return out;
}

function writeInput(w, inp) {
  w.i8(quant(inp.throttle, AXIS, -AXIS, AXIS));
  w.i8(quant(inp.steer, AXIS, -AXIS, AXIS));
  let bits = 0;
  if (inp.handbrake) bits |= BUTTON.handbrake;
  if (inp.nitro) bits |= BUTTON.nitro;
  if (inp.recover) bits |= BUTTON.recover;
  if (inp.ability) bits |= BUTTON.ability;
  if (inp.cycle) bits |= BUTTON.cycle;
  w.u8(bits);
  w.i8(inp.slot >= 0 && inp.slot < 8 ? inp.slot : -1);
}

function readInput(r) {
  const throttle = r.i8() / AXIS;
  const steer = r.i8() / AXIS;
  const bits = r.u8();
  const slot = r.i8();
  return sanitizeInput({
    throttle,
    steer,
    handbrake: (bits & BUTTON.handbrake) !== 0,
    nitro: (bits & BUTTON.nitro) !== 0,
    recover: (bits & BUTTON.recover) !== 0,
    ability: (bits & BUTTON.ability) !== 0,
    cycle: (bits & BUTTON.cycle) !== 0,
    slot,
  });
}

const inputWriter = new ByteWriter(64);

/** Packs consecutive inputs starting at sequence number `firstSeq`. */
export function encodeInputs(firstSeq, inputs) {
  const w = inputWriter.reset();
  w.u32(firstSeq);
  w.u8(inputs.length);
  for (const inp of inputs) writeInput(w, inp);
  return w.bytes();
}

/** Unpacks an input message, or returns null when it is malformed. */
export function decodeInputs(bytes) {
  try {
    if (!bytes || bytes.byteLength < 5) return null;
    const r = new ByteReader(bytes);
    const firstSeq = r.u32();
    const count = r.u8();
    if (count === 0 || count > NET.maxInputsPerPacket || r.remaining !== count * 4) return null;
    const inputs = [];
    for (let i = 0; i < count; i++) inputs.push(readInput(r));
    return { firstSeq, inputs };
  } catch {
    return null;
  }
}

// --------------------------------------------------------------- snapshot

const SNAPSHOT = 1;
const OWN_MARK = 0xa5;
export const SNAPSHOT_ACK_OFFSET = 5;
export const SNAPSHOT_SLOT_OFFSET = 9;
export const NO_SLOT = 255;

/** Status timers a snapshot carries for every kart (seconds, 1/20 s steps up to 12.75 s). */
export const FX_TIMERS = Object.freeze(['slow', 'scramble', 'ram', 'phase', 'shield', 'protect', 'trail']);

const FLAG = Object.freeze({
  active: 1, alive: 2, drifting: 4, nitroActive: 8, boosting: 16, braking: 32, phased: 64, grounded: 128,
});
const ROT = 32767;
const LINVEL = 100;
const ANGVEL = 1000;
const TIMER = 20;
const u8Timer = (t) => quant(t, TIMER, 0, 255);

/**
 * Writes the part of a snapshot every player receives.
 * `seats[i]` is { vehicle, active, warp, respawnIn } for seat i; `slotOf(id)` maps a vehicle id to its seat.
 * `phaseTime` is the seconds left in the phase, or -1 when nothing is counting down.
 */
export function writeSnapshot(w, { tick, phase, round, phaseTime, seats, pickups, orbs, slotOf }) {
  w.reset();
  w.u8(SNAPSHOT);
  w.u32(tick);
  w.u32(0); // ack, set per player
  w.u8(NO_SLOT); // the receiving player's seat, set per player
  w.u8(phase);
  w.u16(round & 0xffff);
  w.f32(phaseTime);
  w.u8(seats.length);
  for (const seat of seats) {
    const v = seat.vehicle;
    const active = seat.active;
    let flags = 0;
    if (active) flags |= FLAG.active;
    if (active && v.alive) flags |= FLAG.alive;
    if (v.drifting) flags |= FLAG.drifting;
    if (v.nitroActive) flags |= FLAG.nitroActive;
    if (v.boostTimer > 0) flags |= FLAG.boosting;
    if (v.braking) flags |= FLAG.braking;
    if (v.phased) flags |= FLAG.phased;
    if (v.groundedWheels > 0) flags |= FLAG.grounded;
    w.u8(flags);
    w.u8(seat.warp & 255);
    if (!active) continue;
    const b = v.body;
    const p = v.currPos;
    const q = v.currRot;
    w.f32(p.x);
    w.f32(p.y);
    w.f32(p.z);
    w.i16(quant(q.x, ROT, -ROT, ROT));
    w.i16(quant(q.y, ROT, -ROT, ROT));
    w.i16(quant(q.z, ROT, -ROT, ROT));
    w.i16(quant(q.w, ROT, -ROT, ROT));
    const lv = v.alive ? b.linvel() : ZERO;
    const av = v.alive ? b.angvel() : ZERO;
    w.i16(quant(lv.x, LINVEL, -32767, 32767));
    w.i16(quant(lv.y, LINVEL, -32767, 32767));
    w.i16(quant(lv.z, LINVEL, -32767, 32767));
    w.i16(quant(av.x, ANGVEL, -32767, 32767));
    w.i16(quant(av.y, ANGVEL, -32767, 32767));
    w.i16(quant(av.z, ANGVEL, -32767, 32767));
    w.i8(quant(v.steerSmooth, AXIS, -AXIS, AXIS));
    w.i8(quant(v.input.throttle, AXIS, -AXIS, AXIS));
    w.i8(v.driftDir);
    w.u8(v.driftTier);
    w.u8(Math.max(0, Math.min(255, Math.ceil(v.health))));
    w.u8(Math.max(0, Math.min(255, Math.round(v.energy))));
    for (const k of FX_TIMERS) w.u8(u8Timer(v.fx[k]));
    w.u8(Math.max(0, Math.min(255, Math.round(v.fx.shieldHp))));
    w.u8(u8Timer(seat.respawnIn));
  }
  w.u8(pickups.length);
  for (let i = 0; i < pickups.length; i += 8) {
    let bits = 0;
    for (let j = 0; j < 8 && i + j < pickups.length; j++) if (pickups[i + j].available) bits |= 1 << j;
    w.u8(bits);
  }
  const orbCount = Math.min(255, orbs.length);
  w.u8(orbCount);
  for (let i = 0; i < orbCount; i++) {
    const o = orbs[i];
    w.u16(o.id & 0xffff);
    w.u8(slotOf(o.ownerId));
    w.f32(o.pos.x);
    w.f32(o.pos.y);
    w.f32(o.pos.z);
    w.i16(quant(o.vel.x, LINVEL, -32767, 32767));
    w.i16(quant(o.vel.y, LINVEL, -32767, 32767));
    w.i16(quant(o.vel.z, LINVEL, -32767, 32767));
  }
}

const ZERO = Object.freeze({ x: 0, y: 0, z: 0 });

/** Fills in the receiving player's ack and seat in a copy of the shared part. */
export function personalizeSnapshot(bytes, ackSeq, slot) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(SNAPSHOT_ACK_OFFSET, ackSeq >>> 0, true);
  view.setUint8(SNAPSHOT_SLOT_OFFSET, slot);
}

const SCALARS = Object.freeze([
  'steerSmooth', 'nitro', 'boostTimer', 'airTime', 'driftCharge', 'driftTime', 'comboTimer', 'flipTimer',
  'recoverCooldown', 'impactCooldown',
]);
const EXACT_FX = Object.freeze(['slow', 'scramble', 'ram', 'phase', 'shield', 'shieldHp', 'protect', 'trail', 'trailDrop']);

/**
 * Appends a kart's full driving state: everything the owner's prediction needs to
 * restart from the server's state, at full precision.
 */
export function writeOwnState(w, v, arena) {
  w.u8(OWN_MARK);
  const b = v.body;
  const p = b.translation();
  const q = b.rotation();
  const lv = b.linvel();
  const av = b.angvel();
  w.f32(p.x); w.f32(p.y); w.f32(p.z);
  w.f32(q.x); w.f32(q.y); w.f32(q.z); w.f32(q.w);
  w.f32(lv.x); w.f32(lv.y); w.f32(lv.z);
  w.f32(av.x); w.f32(av.y); w.f32(av.z);
  for (const k of SCALARS) w.f32(v[k]);
  w.u8((v.drifting ? 1 : 0) | (v.driftLock ? 2 : 0) | (v.nitroActive ? 4 : 0));
  w.i8(v.driftDir);
  w.u8(v.driftTier);
  w.u8(Math.min(255, v.comboCount));
  w.u32(Math.max(0, Math.round(v.comboPoints)));
  w.u32(Math.max(0, Math.round(v.totalDriftPoints)));
  const pad = v.onPadId ? arena.boostPads.findIndex((x) => x.id === v.onPadId) : -1;
  w.u8(pad + 1);
  const gates = [...v.gateCooldowns].slice(0, 32);
  w.u8(gates.length);
  for (const [id, t] of gates) {
    w.u8(Math.max(0, arena.gates.findIndex((g) => g.id === id)));
    w.f32(t);
  }
  for (const k of EXACT_FX) w.f32(v.fx[k]);
  w.f32(v.health);
  w.f32(v.energy);
  const lo = v.loadout;
  w.u8(lo.slots.length);
  for (const id of lo.slots) w.u8(Math.max(0, ABILITY_IDS.indexOf(id)));
  w.u8(lo.selected);
  for (const id of lo.slots) w.u16(quant(lo.cooldowns[id] || 0, 100, 0, 65535));
}

function readOwnState(r, arena) {
  if (r.u8() !== OWN_MARK) return null;
  const s = {
    pos: { x: r.f32(), y: r.f32(), z: r.f32() },
    rot: { x: r.f32(), y: r.f32(), z: r.f32(), w: r.f32() },
    linvel: { x: r.f32(), y: r.f32(), z: r.f32() },
    angvel: { x: r.f32(), y: r.f32(), z: r.f32() },
  };
  for (const k of SCALARS) s[k] = r.f32();
  const bits = r.u8();
  s.drifting = (bits & 1) !== 0;
  s.driftLock = (bits & 2) !== 0;
  s.nitroActive = (bits & 4) !== 0;
  s.driftDir = r.i8();
  s.driftTier = r.u8();
  s.comboCount = r.u8();
  s.comboPoints = r.u32();
  s.totalDriftPoints = r.u32();
  const pad = r.u8();
  s.onPadId = pad > 0 ? arena.boostPads[pad - 1]?.id ?? null : null;
  const gateCount = r.u8();
  s.gates = [];
  for (let i = 0; i < gateCount; i++) {
    const g = arena.gates[r.u8()];
    const t = r.f32();
    if (g) s.gates.push([g.id, t]);
  }
  s.fx = {};
  for (const k of EXACT_FX) s.fx[k] = r.f32();
  s.health = r.f32();
  s.energy = r.f32();
  const n = r.u8();
  const slots = [];
  for (let i = 0; i < n; i++) slots.push(ABILITY_IDS[r.u8()] ?? ABILITY_IDS[0]);
  const selected = r.u8();
  const cooldowns = {};
  for (let i = 0; i < n; i++) {
    const c = r.u16() / 100;
    if (c > 0) cooldowns[slots[i]] = c;
  }
  s.loadout = { slots, selected: Math.min(selected, Math.max(0, n - 1)), cooldowns };
  return s;
}

/** Reads a snapshot. Returns null when it is malformed. */
export function readSnapshot(bytes, arena) {
  try {
    const r = new ByteReader(bytes);
    if (r.u8() !== SNAPSHOT) return null;
    const snap = { tick: r.u32(), ackSeq: r.u32(), ownSlot: r.u8(), phase: r.u8(), round: r.u16(), phaseTime: r.f32(), karts: [] };
    const count = r.u8();
    for (let i = 0; i < count; i++) {
      const flags = r.u8();
      const warp = r.u8();
      const k = {
        active: (flags & FLAG.active) !== 0,
        alive: (flags & FLAG.alive) !== 0,
        drifting: (flags & FLAG.drifting) !== 0,
        nitroActive: (flags & FLAG.nitroActive) !== 0,
        boosting: (flags & FLAG.boosting) !== 0,
        braking: (flags & FLAG.braking) !== 0,
        phased: (flags & FLAG.phased) !== 0,
        grounded: (flags & FLAG.grounded) !== 0,
        warp,
      };
      if (k.active) {
        k.pos = { x: r.f32(), y: r.f32(), z: r.f32() };
        const rot = { x: r.i16() / ROT, y: r.i16() / ROT, z: r.i16() / ROT, w: r.i16() / ROT };
        const len = Math.hypot(rot.x, rot.y, rot.z, rot.w) || 1;
        rot.x /= len;
        rot.y /= len;
        rot.z /= len;
        rot.w /= len;
        k.rot = rot;
        k.linvel = { x: r.i16() / LINVEL, y: r.i16() / LINVEL, z: r.i16() / LINVEL };
        k.angvel = { x: r.i16() / ANGVEL, y: r.i16() / ANGVEL, z: r.i16() / ANGVEL };
        k.steer = r.i8() / AXIS;
        k.throttle = r.i8() / AXIS;
        k.driftDir = r.i8();
        k.driftTier = r.u8();
        k.health = r.u8();
        k.energy = r.u8();
        k.fx = {};
        for (const f of FX_TIMERS) k.fx[f] = r.u8() / TIMER;
        k.fx.shieldHp = r.u8();
        k.respawnIn = r.u8() / TIMER;
      }
      snap.karts.push(k);
    }
    const pickupCount = r.u8();
    snap.pickups = [];
    for (let i = 0; i < pickupCount; i += 8) {
      const bits = r.u8();
      for (let j = 0; j < 8 && i + j < pickupCount; j++) snap.pickups.push((bits & (1 << j)) !== 0);
    }
    const orbCount = r.u8();
    snap.orbs = [];
    for (let i = 0; i < orbCount; i++) {
      snap.orbs.push({
        id: r.u16(),
        owner: r.u8(),
        pos: { x: r.f32(), y: r.f32(), z: r.f32() },
        vel: { x: r.i16() / LINVEL, y: r.i16() / LINVEL, z: r.i16() / LINVEL },
      });
    }
    snap.own = r.remaining > 0 ? readOwnState(r, arena) : null;
    return snap;
  } catch {
    return null;
  }
}

/**
 * Puts a kart into a driving state read from a snapshot: body, meters, drift and combo,
 * status effects and loadout. Prediction restarts from here.
 */
export function applyOwnState(v, s) {
  const b = v.body;
  b.setTranslation(s.pos, true);
  b.setRotation(s.rot, true);
  b.setLinvel(s.linvel, true);
  b.setAngvel(s.angvel, true);
  for (const k of SCALARS) v[k] = s[k];
  v.drifting = s.drifting;
  v.driftLock = s.driftLock;
  v.nitroActive = s.nitroActive;
  v.driftDir = s.driftDir;
  v.driftTier = s.driftTier;
  v.comboCount = s.comboCount;
  v.comboPoints = s.comboPoints;
  v.totalDriftPoints = s.totalDriftPoints;
  v.onPadId = s.onPadId;
  v.gateCooldowns.clear();
  for (const [id, t] of s.gates) v.gateCooldowns.set(id, t);
  applyStatus(v, s);
  v.snapshot(true);
}

/** Status effects, meters and loadout of a kart from its own state (no movement). */
export function applyStatus(v, s) {
  for (const k of Object.keys(s.fx)) v.fx[k] = s.fx[k];
  v.setPhased(s.fx.phase > 0);
  v.health = s.health;
  v.energy = s.energy;
  v.loadout.slots = s.loadout.slots;
  v.loadout.selected = s.loadout.selected;
  v.loadout.cooldowns = s.loadout.cooldowns;
}
