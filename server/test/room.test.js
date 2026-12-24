// The game server end to end: a real Colyseus server on a free port, and clients
// using the same SDK, codec and prediction code as the browser.

import { matchMaker } from '@colyseus/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MSG, NEON_CIRCUIT, PHASES, PLAYER_ID, SIM_DT, VEHICLE_IDS, createInput, encodeInputs, loadRapier, readSnapshot,
} from '@nitro/shared';
import { NetClient } from '../../client/src/networking/NetClient.js';
import { NetSession } from '../../client/src/networking/NetSession.js';
import { createGameServer } from '../src/app.js';

const TIMINGS = {
  quickPlayWait: 1.5, countdown: 1, matchSeconds: 6, resultsSeconds: 1.5, nextMatchWait: 1, reconnectSeconds: 4,
};

let server;
let url;

beforeAll(async () => {
  server = await createGameServer({ port: 0, timings: TIMINGS });
  url = `ws://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server?.close();
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, timeout = 8000, what = 'condition') {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = check();
    if (value) return value;
    await sleep(20);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

let nameCount = 10;
const profile = () => ({ name: `TurboFox${nameCount++}`, look: {} });

/** A test player: a NetClient that keeps the latest snapshot, events and report. */
async function join(how, ...args) {
  const net = new NetClient({ url });
  const room = await net[how](...args);
  const p = { net, room, snap: null, events: [], reports: [], notices: [], seq: 1, timer: null };
  net.on('snapshot', (bytes) => {
    p.snap = readSnapshot(bytes, NEON_CIRCUIT);
  });
  net.on('events', (list) => p.events.push(...list));
  net.on('report', (msg) => p.reports.push(msg));
  net.on('notice', (msg) => p.notices.push(msg));
  return p;
}

/** Sends inputs like a client at 60 Hz (two per message). */
function hold(p, input) {
  clearInterval(p.timer);
  p.timer = setInterval(() => {
    p.net.sendInputs(p.seq, [input, input]);
    p.seq += 2;
  }, 1000 / 30);
}

async function leave(...players) {
  for (const p of players) {
    clearInterval(p.timer);
    await p.net.leave();
  }
}

const phaseOf = (p) => (p.snap ? PHASES[p.snap.phase] : null);
const seats = (p) => [...p.room.state.seats].map((s) => s.kind);
const kart = (p, slot) => p.snap?.karts[slot];

describe('game server', () => {
  it('Quick Play puts players in one room, fills it with bots and everyone sees everyone move', async () => {
    const a = await join('quickPlay', profile());
    const b = await join('quickPlay', profile());
    expect(b.room.roomId).toBe(a.room.roomId);
    expect(a.room.state.isPrivate).toBe(false);
    await until(() => phaseOf(a) === 'playing', 8000, 'match start');
    expect(seats(a).filter((k) => k === 'human')).toHaveLength(2);
    expect(seats(a).filter((k) => k === 'bot')).toHaveLength(6);
    // Bots are shown as bots, with roster names.
    for (const s of a.room.state.seats) if (s.kind === 'bot') expect(s.name).toMatch(/^[A-Z]/);

    const bSlot = b.snap.ownSlot;
    const start = { ...kart(a, bSlot).pos };
    hold(b, { ...createInput(), throttle: 1 });
    await sleep(1500);
    const moved = kart(a, bSlot).pos;
    expect(Math.hypot(moved.x - start.x, moved.z - start.z)).toBeGreaterThan(8);
    expect(b.snap.ackSeq).toBeGreaterThan(30);
    await leave(a, b);
  });

  it('private rooms: join by code, only the host starts, and bots off needs a friend', async () => {
    const host = await join('createPrivate', profile(), false);
    const code = host.room.state.code;
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    expect(host.room.roomId).toBe(code);
    expect(host.room.state.botsEnabled).toBe(false);

    host.net.send(MSG.start);
    await until(() => host.notices.length > 0, 3000, 'notice');
    expect(host.notices[0].text).toMatch(/friend/);
    await sleep(300);
    expect(phaseOf(host)).toBe('waiting');

    // Quick Play never lands in a private room.
    const stranger = await join('quickPlay', profile());
    expect(stranger.room.roomId).not.toBe(code);

    const friend = await join('joinPrivate', code, profile());
    expect(friend.room.roomId).toBe(code);
    friend.net.send(MSG.start); // not the host: ignored
    await sleep(400);
    expect(phaseOf(host)).toBe('waiting');
    host.net.send(MSG.start);
    await until(() => phaseOf(friend) === 'countdown' || phaseOf(friend) === 'playing', 3000, 'countdown');
    await sleep(300);
    expect(seats(host).filter((k) => k !== 'empty')).toHaveLength(2);
    expect(friend.snap.karts.filter((k) => k.active)).toHaveLength(2);
    await expect(join('joinPrivate', 'ZZZZZ', profile())).rejects.toThrow();
    await leave(host, friend, stranger);
  });

  it('everyone drives the class they chose, and every client sees it', async () => {
    const hostProfile = { ...profile(), vehicle: 'bulldozer' };
    const friendProfile = { ...profile(), vehicle: 'hover-runner' };
    const oddProfile = { ...profile(), vehicle: '__proto__' };
    const host = await join('createPrivate', hostProfile, true);
    const code = host.room.state.code;
    const friend = await join('joinPrivate', code, friendProfile);
    const odd = await join('joinPrivate', code, oddProfile);
    host.net.send(MSG.start);
    await until(() => phaseOf(friend) === 'playing', 6000, 'match start');

    const slotOf = (p, name) => [...p.room.state.seats].findIndex((s) => s.name === name);
    const hostSlot = slotOf(friend, hostProfile.name);
    const friendSlot = slotOf(friend, friendProfile.name);
    const oddSlot = slotOf(friend, oddProfile.name);
    // The room state carries each seat's class to every client.
    expect(friend.room.state.seats[hostSlot].vehicle).toBe('bulldozer');
    expect(host.room.state.seats[friendSlot].vehicle).toBe('hover-runner');
    // An unknown class falls back to the starter kart.
    expect(friend.room.state.seats[oddSlot].vehicle).toBe('phantom');
    for (const s of friend.room.state.seats) {
      expect(s.kind).not.toBe('empty');
      expect(VEHICLE_IDS).toContain(s.vehicle);
    }

    // The server simulates each kart with its class.
    const match = matchMaker.getLocalRoomById(code).match;
    expect(match.vehicles[hostSlot].cfg.id).toBe('bulldozer');
    expect(match.vehicles[hostSlot].maxHealth).toBe(120);
    expect(match.vehicles[friendSlot].cfg.id).toBe('hover-runner');
    match.seats.forEach((seat, i) => expect(match.vehicles[i].cfg.id).toBe(seat.vehicle));

    // A client predicts its own kart and draws the others with the same classes.
    const R = await loadRapier();
    const session = new NetSession({ R, arena: NEON_CIRCUIT, net: friend.net, snap: friend.snap });
    expect(session.player.cfg.id).toBe('hover-runner');
    expect(session.vehicles[hostSlot].cfg.id).toBe('bulldozer');
    session.participants.forEach((p, i) => expect(session.vehicles[i].cfg.id).toBe(p.vehicle));
    session.dispose();
    await leave(host, friend, odd);
  });

  it('a late joiner takes a bot\'s seat, and a bot takes over from someone who leaves', async () => {
    const a = await join('createPrivate', profile(), true);
    a.net.send(MSG.start);
    await until(() => phaseOf(a) === 'playing', 4000, 'match start');
    expect(seats(a).filter((k) => k === 'bot')).toHaveLength(7);
    const b = await join('joinPrivate', a.room.state.code, profile());
    await until(() => seats(a).filter((k) => k === 'human').length === 2, 3000, 'second person');
    expect(seats(a).filter((k) => k === 'bot')).toHaveLength(6);
    await until(() => b.snap, 3000, 'snapshot');
    const slot = b.snap.ownSlot;
    expect(a.room.state.seats.at(slot).kind).toBe('human');
    expect(a.room.state.seats.at(slot).score).toBe(0);
    await leave(b);
    await until(() => a.room.state.seats.at(slot).kind === 'bot', 3000, 'bot takeover');
    await leave(a);
  });

  it('ends the match with results and a report made by the server, then starts the next one', async () => {
    const a = await join('createPrivate', profile(), true);
    hold(a, { ...createInput(), throttle: 1, steer: 0.3 });
    a.net.send(MSG.start);
    await until(() => a.reports.length > 0, 15000, 'report');
    const end = await until(() => a.events.find((e) => e.type === 'matchEnd'), 2000, 'matchEnd');
    expect(end.results).toHaveLength(8);
    const { report, round } = a.reports[0];
    expect(round).toBe(1);
    expect(report).toMatchObject({ mode: 'online', difficulty: 'normal', players: 8 });
    expect(report.stats.matches).toBe(1);
    // The final place: shared with anyone level on every tiebreak.
    const mine = end.results.find((r) => r.id === `k${a.snap.ownSlot}`);
    expect(report.rank).toBe(mine.place);
    expect(report.won).toBe(mine.place === 1 && mine.score > 0);
    await until(() => a.snap.round === 2, 6000, 'next round');
    expect(phaseOf(a)).toBe('waiting');
    // The bots of the last match left; the person kept their seat.
    await until(() => seats(a).every((k) => k !== 'bot'), 1000, 'bots to leave');
    expect(seats(a).filter((k) => k === 'human')).toHaveLength(1);
    await leave(a);
  });

  it('ignores malformed input and removes a client that floods the server', async () => {
    const a = await join('quickPlay', profile());
    for (let i = 0; i < 5; i++) a.room.sendBytes(MSG.input, new Uint8Array([7, 7, 7]));
    await sleep(300);
    expect(a.net.status).toBe('connected');

    let closeCode = 0;
    a.room.onLeave((code) => {
      closeCode = code;
    });
    // Ten times the allowed input rate, within the message limit.
    let seq = 1;
    const input = createInput();
    const flood = setInterval(() => {
      a.room.sendBytes(MSG.input, encodeInputs(seq, new Array(8).fill(input)));
      seq += 8;
    }, 1000 / 75);
    await until(() => closeCode !== 0, 15000, 'kick');
    clearInterval(flood);
    expect(closeCode).toBe(4001);
    await leave(a);
  });

  it('holds a dropped player\'s seat and gives it back when they reconnect', async () => {
    const a = await join('createPrivate', profile(), true);
    const b = await join('joinPrivate', a.room.state.code, profile());
    await until(() => b.snap, 3000, 'snapshot');
    const slot = b.snap.ownSlot;
    // Close the socket without saying goodbye, as a network drop would.
    b.room.connection.close(4999, 'test drop');
    await until(() => a.room.state.seats.at(slot).connected === false, 4000, 'seat held');
    expect(a.room.state.seats.at(slot).kind).toBe('human');
    await until(() => a.room.state.seats.at(slot).connected === true, 8000, 'reconnect');
    expect(b.room.state.seats.at(slot).kind).toBe('human');
    await leave(a, b);
  });
});

describe('client prediction', () => {
  it('keeps the predicted kart on the server\'s path with 150 ms of lag', async () => {
    const R = await loadRapier();
    const net = new NetClient({ url, lag: 150 });
    await net.createPrivate(profile(), false);
    let session = null;
    const firstSnap = new Promise((resolve) => net.on('snapshot', (bytes) => resolve(readSnapshot(bytes, NEON_CIRCUIT))));
    const snap = await firstSnap;
    session = new NetSession({ R, arena: NEON_CIRCUIT, net, snap });
    net.on('snapshot', (bytes) => session.receive(readSnapshot(bytes, NEON_CIRCUIT)));
    net.on('events', (list) => session.receiveEvents(list));

    const input = { ...createInput(), throttle: 1, steer: 0 };
    const startPos = { ...session.player.currPos };
    let acc = 0;
    let last = performance.now();
    let steps = 0;
    const errors = [];
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        const now = performance.now();
        acc += (now - last) / 1000;
        last = now;
        while (acc >= SIM_DT) {
          acc -= SIM_DT;
          steps += 1;
          // Some steering and a drift to make the path interesting.
          input.steer = Math.sin(steps / 50) * 0.6;
          input.handbrake = steps % 200 > 150;
          session.step(input);
          if (steps > 120 && steps % 10 === 0) errors.push(session.lastError);
        }
        if (steps >= 60 * 5) {
          clearInterval(timer);
          resolve();
        }
      }, 4);
    });
    const p = session.player.currPos;
    const travelled = Math.hypot(p.x - startPos.x, p.z - startPos.z);
    const meanError = errors.reduce((a, b) => a + b, 0) / errors.length;
    const t = session.netTelemetry();
    expect(session.player.id).toBe(PLAYER_ID);
    // The kart really drives. (Loosely: client and server share this process, and with
    // the other test files running beside it the loop stalls now and then.)
    expect(travelled).toBeGreaterThan(12);
    expect(t.pending).toBeGreaterThan(5); // the lag is real: inputs wait for the server
    expect(t.pending).toBeLessThan(40);
    expect(meanError).toBeLessThan(0.05);
    session.dispose();
    await net.leave();
  });
});
