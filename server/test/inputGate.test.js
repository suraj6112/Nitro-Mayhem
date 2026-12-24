import { describe, expect, it } from 'vitest';
import { NET, createInput, encodeInputs } from '@nitro/shared';
import { InputGate } from '../src/validation/InputGate.js';
import { uniqueRoomCode } from '../src/matchmaking/roomCodes.js';

const drive = (throttle = 1) => ({ ...createInput(), throttle });

describe('InputGate', () => {
  it('hands over one input per step in order and acknowledges it', () => {
    const gate = new InputGate(0);
    gate.receive(encodeInputs(1, [drive(0.5), drive(1)]), 0);
    expect(gate.next().throttle).toBeCloseTo(0.5, 2);
    expect(gate.ack).toBe(1);
    expect(gate.next().throttle).toBe(1);
    expect(gate.ack).toBe(2);
  });

  it('repeats the last input when nothing is waiting, without repeating a recover', () => {
    const gate = new InputGate(0);
    gate.receive(encodeInputs(1, [{ ...drive(1), recover: true }]), 0);
    expect(gate.next().recover).toBe(true);
    const again = gate.next();
    expect(again.throttle).toBe(1);
    expect(again.recover).toBe(false);
    expect(gate.ack).toBe(1);
  });

  it('lets go of the controls when inputs stop coming', () => {
    const gate = new InputGate(0);
    gate.receive(encodeInputs(1, [drive(1)]), 0);
    gate.next();
    for (let i = 0; i < NET.inputStarveSteps; i++) expect(gate.next().throttle).toBe(1);
    expect(gate.next().throttle).toBe(0);
  });

  it('skips late inputs that piled up after a repeated step, one for each repeat', () => {
    const gate = new InputGate(0);
    gate.receive(encodeInputs(1, [drive(), drive()]), 0);
    gate.next();
    gate.next();
    expect(gate.settled).toBe(true);
    // The next packet is late: the server repeats input 2 for one step.
    gate.next();
    expect(gate.debt).toBe(1);
    expect(gate.ack).toBe(2);
    expect(gate.settled).toBe(false);
    // Then two packets at once: four inputs where two were due.
    gate.receive(encodeInputs(3, [drive(), drive()]), 0.06);
    gate.receive(encodeInputs(5, [drive(), drive()]), 0.06);
    gate.next();
    // Input 3 is skipped for the repeated step; the kart is again one step per input.
    expect(gate.ack).toBe(4);
    expect(gate.debt).toBe(0);
    expect(gate.skipped).toBe(1);
    expect(gate.settled).toBe(true);
    expect(gate.queue.map((q) => q.seq)).toEqual([5, 6]);
  });

  it('drops a debt that no late input makes up: that client lost the time', () => {
    const gate = new InputGate(0);
    let seq = 1;
    gate.receive(encodeInputs(seq, [drive(), drive()]), 0);
    seq += 2;
    gate.next();
    gate.next();
    gate.next(); // a repeat the client never makes up
    expect(gate.debt).toBe(1);
    const settled = [];
    for (let i = 0; i < 8; i++) {
      gate.receive(encodeInputs(seq, [drive(), drive()]), 0.1 + i / 30);
      seq += 2;
      gate.next();
      settled.push(gate.settled);
      gate.next();
      settled.push(gate.settled);
    }
    expect(gate.debt).toBe(0);
    expect(gate.skipped).toBe(0);
    // Unsettled while the debt was open, settled once it was dropped.
    expect(settled.slice(0, 4).every((s) => !s)).toBe(true);
    expect(settled.slice(-4).every(Boolean)).toBe(true);
  });

  it('skips nothing for a client that keeps its pace', () => {
    const gate = new InputGate(0);
    let seq = 1;
    for (let i = 0; i < 600; i++) {
      gate.receive(encodeInputs(seq, [drive(), drive()]), i / 30);
      seq += 2;
      gate.next();
      gate.next();
    }
    expect(gate.skipped).toBe(0);
    expect(gate.queue.length).toBe(0);
  });

  it('forgets the repeats of a long silence', () => {
    const gate = new InputGate(0);
    gate.receive(encodeInputs(1, [drive()]), 0);
    gate.next();
    for (let i = 0; i < NET.inputStarveSteps + 5; i++) gate.next();
    expect(gate.debt).toBe(0);
    gate.receive(encodeInputs(2, [drive(), drive(), drive(), drive()]), 1);
    gate.next();
    expect(gate.ack).toBe(2);
  });

  it('ignores repeated sequence numbers', () => {
    const gate = new InputGate(0);
    gate.receive(encodeInputs(1, [drive(), drive()]), 0);
    gate.receive(encodeInputs(1, [drive(), drive()]), 0.03);
    expect(gate.queue.length).toBe(2);
  });

  it('keeps the queue short so a player cannot bank inputs', () => {
    const gate = new InputGate(0);
    for (let i = 0; i < 4; i++) gate.receive(encodeInputs(1 + i * 2, [drive(), drive()]), 0);
    expect(gate.queue.length).toBe(NET.maxQueuedInputs);
    expect(gate.queue[0].seq).toBe(1);
    gate.receive(encodeInputs(9, [drive(), drive()]), 0.2);
    expect(gate.queue.length).toBe(NET.maxQueuedInputs);
    expect(gate.queue[0].seq).toBe(3);
  });

  it('refuses inputs above the steady rate and asks to kick a flooding client', () => {
    const gate = new InputGate(0);
    let result = 'ok';
    let seq = 1;
    // 600 inputs a second for 2 seconds: ten times the real rate.
    for (let t = 0; t < 2 && result !== 'kick'; t += 1 / 75) {
      result = gate.receive(encodeInputs(seq, new Array(8).fill(drive())), t);
      seq += 8;
    }
    expect(result).toBe('kick');
  });

  it('accepts a normal client for a long time', () => {
    const gate = new InputGate(0);
    let seq = 1;
    for (let i = 0; i < 30 * 60; i++) {
      // 30 messages a second, 2 inputs each, with some jitter.
      const t = i / 30 + (i % 3) * 0.004;
      expect(gate.receive(encodeInputs(seq, [drive(), drive()]), t)).toBe('ok');
      seq += 2;
      gate.next();
      gate.next();
    }
    expect(gate.ack).toBe(seq - 1);
  });

  it('counts malformed messages and kicks after many', () => {
    const gate = new InputGate(0);
    const results = [];
    for (let i = 0; i < 25; i++) results.push(gate.receive(new Uint8Array([1, 2, 3]), i));
    expect(results[0]).toBe('bad');
    expect(results.at(-1)).toBe('kick');
  });
});

describe('room codes', () => {
  it('skips codes already in use', async () => {
    const used = new Set();
    const rng = () => 0; // always the same code
    const first = await uniqueRoomCode((c) => used.has(c), rng);
    used.add(first);
    await expect(uniqueRoomCode((c) => used.has(c), rng, 3)).rejects.toThrow(/free room code/);
  });
});
