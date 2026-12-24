import { NET, createInput, decodeInputs } from '@nitro/shared';

const MAX_BAD_MESSAGES = 20;

/**
 * One player's inputs on their way into the simulation.
 *
 * The client sends every 60 Hz step's input with a sequence number. The gate drops
 * repeats, refuses more than a steady `inputRate` a second (a token bucket with a
 * small burst), keeps at most `maxQueuedInputs` waiting, and hands the simulation
 * exactly one input per step. When nothing is waiting it repeats the last input, so a
 * late packet slows nobody down and a fast client cannot drive faster than the server.
 *
 * Each repeated step is a step the client never took. The gate remembers them (`debt`)
 * and, once the late inputs pile up behind it, skips that many, so the kart keeps one
 * server step per client input: prediction stays exact and the delay stays short.
 * While a debt is open the kart is a step off the client's timeline, so `settled` is
 * false and the room keeps sending the player the state from before it. A debt no late
 * input shows up for within `maxQueuedInputs` steps was real lost time (a client that
 * stalled and skipped ahead): it is dropped, and the client corrects once.
 */
export class InputGate {
  constructor(now = 0, net = NET) {
    this.net = net;
    this.tokens = net.inputBurst;
    this.refilledAt = now;
    this.queue = [];
    this.lastSeq = 0;
    this.ack = 0;
    this.current = createInput();
    this.excess = [];
    this.badMessages = 0;
    this.starved = 0;
    this.debt = 0;
    this.debtAge = 0;
    this.skipped = 0;
    // True after a step that used a new input with no repeats left to make up.
    this.settled = false;
  }

  /**
   * Takes one input message. Returns 'ok', 'bad' (malformed, ignored) or 'kick'
   * (the client keeps sending far too much or too much garbage).
   */
  receive(bytes, now) {
    const msg = decodeInputs(bytes);
    if (!msg) {
      this.badMessages += 1;
      return this.badMessages > MAX_BAD_MESSAGES ? 'kick' : 'bad';
    }
    this.refill(now);
    const { firstSeq, inputs } = msg;
    let refused = 0;
    for (let i = 0; i < inputs.length; i++) {
      const seq = firstSeq + i;
      if (seq <= this.lastSeq) continue;
      if (this.tokens < 1) {
        refused += 1;
        continue;
      }
      this.tokens -= 1;
      this.lastSeq = seq;
      this.queue.push({ seq, input: inputs[i] });
    }
    // Too far ahead: the oldest inputs go, so the player's delay stays short.
    while (this.queue.length > this.net.maxQueuedInputs) {
      this.queue.shift();
      if (this.debt > 0) this.debt -= 1;
    }
    if (refused > 0) {
      this.excess.push({ at: now, count: refused });
      const since = now - this.net.floodWindow;
      while (this.excess.length && this.excess[0].at < since) this.excess.shift();
      let total = 0;
      for (const e of this.excess) total += e.count;
      if (total > this.net.floodLimit) return 'kick';
    }
    return 'ok';
  }

  refill(now) {
    const elapsed = Math.max(0, now - this.refilledAt);
    this.refilledAt = now;
    this.tokens = Math.min(this.net.inputBurst, this.tokens + elapsed * this.net.inputRate);
  }

  /**
   * The input for the coming step. A late input is covered by repeating the last one
   * (never its one-shot recover); when nothing comes for a while the kart lets go.
   */
  next() {
    if (this.debt > 0 && ++this.debtAge > this.net.maxQueuedInputs) this.debt = 0;
    // More waiting than one packet's worth after repeated steps: those inputs came late.
    while (this.debt > 0 && this.queue.length > this.net.inputsPerPacket) {
      this.queue.shift();
      this.debt -= 1;
      this.skipped += 1;
    }
    const item = this.queue.shift();
    if (item) {
      this.current = item.input;
      this.ack = item.seq;
      this.starved = 0;
      this.settled = this.debt === 0;
      return this.current;
    }
    this.settled = false;
    this.starved += 1;
    this.current.recover = false;
    if (this.starved > this.net.inputStarveSteps) {
      // A long silence (a hidden tab, a lost connection): nothing to make up afterwards.
      this.current = createInput();
      this.debt = 0;
    } else {
      if (this.debt === 0) this.debtAge = 0;
      this.debt += 1;
    }
    return this.current;
  }

  /** The player is back after a drop: their client starts counting again. */
  reset(now) {
    this.queue.length = 0;
    this.debt = 0;
    this.lastSeq = 0;
    this.ack = 0;
    this.current = createInput();
    this.tokens = this.net.inputBurst;
    this.refilledAt = now;
  }

  /** Neutral input while the player is away. */
  idle() {
    this.queue.length = 0;
    this.debt = 0;
    this.current = createInput();
  }
}
