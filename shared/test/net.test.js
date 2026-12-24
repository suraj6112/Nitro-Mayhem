import { describe, expect, it } from 'vitest';
import {
  ByteWriter, MatchSession, NEON_CIRCUIT, NO_SLOT, PHASE, applyOwnState, createInput, decodeInputs, encodeInputs,
  isGuestName, isRoomCode, normalizeRoomCode, personalizeSnapshot, quantizeInput, randomGuestName, randomRoomCode,
  readSnapshot, writeOwnState, writeSnapshot, math,
} from '../src/index.js';

describe('input codec', () => {
  it('round-trips inputs exactly as quantised', () => {
    const raw = [
      { throttle: 0.731, steer: -0.402, handbrake: true, nitro: false, recover: false, ability: true, cycle: false, slot: 2 },
      { throttle: -1, steer: 1, handbrake: false, nitro: true, recover: true, ability: false, cycle: true, slot: -1 },
    ];
    const msg = decodeInputs(encodeInputs(4000000000, raw));
    expect(msg.firstSeq).toBe(4000000000);
    expect(msg.inputs).toEqual(raw.map((r) => quantizeInput(r)));
  });

  it('rejects malformed messages', () => {
    expect(decodeInputs(new Uint8Array(0))).toBeNull();
    expect(decodeInputs(new Uint8Array([1, 0, 0, 0, 0]))).toBeNull(); // zero inputs
    expect(decodeInputs(new Uint8Array([1, 0, 0, 0, 9, ...new Array(36).fill(0)]))).toBeNull(); // too many
    const good = encodeInputs(1, [createInput()]);
    expect(decodeInputs(good.slice(0, good.length - 1))).toBeNull(); // short
    expect(decodeInputs(new Uint8Array([...good, 0]))).toBeNull(); // trailing bytes
  });

  it('clamps hostile values to legal input', () => {
    const msg = decodeInputs(new Uint8Array([1, 0, 0, 0, 1, 0x80, 0x80, 0xff, 0x7f]));
    expect(msg.inputs[0].throttle).toBeGreaterThanOrEqual(-1);
    expect(msg.inputs[0].steer).toBeGreaterThanOrEqual(-1);
    expect(msg.inputs[0].slot).toBe(-1); // 127 is not a slot
  });
});

describe('snapshot codec', () => {
  it('carries every kart, pickups, orbs and the full own state', async () => {
    const session = await MatchSession.create({ mode: 'botBattle', seed: 7 });
    const input = createInput();
    input.throttle = 1;
    for (let i = 0; i < 260; i++) session.step(input);
    const sim = session.sim;
    sim.abilities.orbs.push({ id: 77, ownerId: 'bot-1', pos: { x: 1, y: 2, z: 3 }, vel: { x: 10, y: 0, z: -5 }, prev: { x: 0, y: 0, z: 0 }, age: 0, closest: new Map() });
    sim.pickups.items[1].available = false;
    const ids = sim.vehicles.map((v) => v.id);
    const w = new ByteWriter(64);
    writeSnapshot(w, {
      tick: sim.tick, phase: PHASE.playing, round: 3, phaseTime: 42.5,
      seats: sim.vehicles.map((v, i) => ({ vehicle: v, active: i !== 5, warp: i, respawnIn: 0 })),
      pickups: sim.pickups.items, orbs: sim.abilities.orbs, slotOf: (id) => ids.indexOf(id),
    });
    writeOwnState(w, session.player, NEON_CIRCUIT);
    const bytes = w.bytes();
    personalizeSnapshot(bytes, 1234, 0);
    const snap = readSnapshot(bytes, NEON_CIRCUIT);
    expect(snap).toMatchObject({ tick: sim.tick, ackSeq: 1234, ownSlot: 0, phase: PHASE.playing, round: 3, phaseTime: 42.5 });
    expect(snap.karts).toHaveLength(sim.vehicles.length);
    expect(snap.karts[5]).toMatchObject({ active: false, warp: 5 });
    const v = session.player;
    const k = snap.karts[0];
    expect(k.pos.x).toBeCloseTo(v.currPos.x, 4);
    expect(k.pos.z).toBeCloseTo(v.currPos.z, 4);
    expect(Math.abs(k.rot.y - v.currRot.y)).toBeLessThan(1e-3);
    expect(k.linvel.z).toBeCloseTo(v.body.linvel().z, 1);
    expect(k.throttle).toBe(1);
    expect(snap.pickups[1]).toBe(false);
    expect(snap.pickups[0]).toBe(true);
    expect(snap.orbs).toEqual([{ id: 77, owner: 1, pos: { x: 1, y: 2, z: 3 }, vel: { x: 10, y: 0, z: -5 } }]);
    expect(snap.own.pos.x).toBeCloseTo(v.body.translation().x, 5);
    expect(snap.own.nitro).toBeCloseTo(v.nitro, 5);
    expect(snap.own.loadout.slots).toEqual(v.loadout.slots);
    session.dispose();
  });

  it('restores a kart so it drives on exactly as the original', async () => {
    const a = await MatchSession.create({ mode: 'freeDrive', seed: 3 });
    const b = await MatchSession.create({ mode: 'freeDrive', seed: 3 });
    const input = createInput();
    input.throttle = 1;
    input.steer = 0.4;
    for (let i = 0; i < 120; i++) {
      a.step(input);
      b.step(createInput());
    }
    // Copy a's kart into b through the codec, then drive both the same way.
    const w = new ByteWriter(64);
    writeOwnState(w, a.player, NEON_CIRCUIT);
    const header = new ByteWriter(32);
    writeSnapshot(header, { tick: 1, phase: 0, round: 1, phaseTime: -1, seats: [], pickups: [], orbs: [], slotOf: () => 0 });
    const bytes = new Uint8Array([...header.bytes(), ...w.bytes()]);
    applyOwnState(b.player, readSnapshot(bytes, NEON_CIRCUIT).own);
    for (let i = 0; i < 90; i++) {
      a.step(input);
      b.step(input);
    }
    const pa = a.player.body.translation();
    const pb = b.player.body.translation();
    expect(Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z)).toBeLessThan(0.01);
    a.dispose();
    b.dispose();
  });

  it('returns null for garbage', () => {
    expect(readSnapshot(new Uint8Array([1, 2, 3]), NEON_CIRCUIT)).toBeNull();
    expect(readSnapshot(new Uint8Array([9, 0, 0, 0, 0]), NEON_CIRCUIT)).toBeNull();
    expect(NO_SLOT).toBe(255);
  });
});

describe('names and room codes', () => {
  it('makes guest names the server accepts, and refuses anything else', () => {
    const rng = math.seededRandom(5);
    for (let i = 0; i < 50; i++) expect(isGuestName(randomGuestName(rng))).toBe(true);
    for (const bad of ['', 'Admin', 'NeonViper', 'NeonViper123', 'neonviper42', 'NeonFoo42', '<b>NeonViper42</b>', 42, null]) {
      expect(isGuestName(bad)).toBe(false);
    }
  });

  it('makes and normalises room codes', () => {
    const rng = math.seededRandom(9);
    for (let i = 0; i < 50; i++) expect(isRoomCode(randomRoomCode(rng))).toBe(true);
    expect(normalizeRoomCode(' ab-c d2 ')).toBe('ABCD2');
    expect(isRoomCode('ABCD2')).toBe(true);
    expect(isRoomCode('ABCD1')).toBe(false); // 1 is not used (looks like I)
    expect(isRoomCode('ABCD')).toBe(false);
  });
});
