import { Client } from '@colyseus/sdk';
import { MSG, NET, encodeInputs } from '@nitro/shared';

const PING_INTERVAL = 2000;

/** Where the game server is: VITE_SERVER_URL at build time, else this host on port 2567. */
export function defaultServerUrl() {
  const env = import.meta.env?.VITE_SERVER_URL;
  if (env) return env;
  if (typeof location === 'undefined') return `ws://127.0.0.1:${NET.defaultPort}`;
  const secure = location.protocol === 'https:';
  return `${secure ? 'wss' : 'ws'}://${location.hostname}:${NET.defaultPort}`;
}

/** A readable message for a failed join or a dropped room. */
export function describeNetError(err) {
  const text = String(err?.message || err || '');
  if (/locked|full/i.test(text)) return 'That room is full or its match is ending. Try again in a moment.';
  if (/not found|invalid|no rooms|room id/i.test(text)) return 'No room with that code. Check the code and try again.';
  if (/fetch|network|ECONNREFUSED|failed|websocket|offline/i.test(text)) return 'Could not reach the game server. Check your connection and try again.';
  return text || 'Something went wrong with the connection.';
}

/**
 * The connection to one online room: joining, inputs out, snapshots, events, reports
 * and notices in. `lag` (ms, tests only) delays every message both ways by half.
 */
export class NetClient {
  constructor({ url = defaultServerUrl(), lag = 0 } = {}) {
    this.url = url;
    this.lag = Math.max(0, lag);
    this.client = new Client(url);
    this.room = null;
    this.rtt = 0;
    this.status = 'idle'; // idle | connecting | connected | reconnecting | closed
    this.closeCode = 0;
    this.lastSnapshot = null;
    this.handlers = { snapshot: null, events: null, report: null, notice: null, status: null };
    this.pingTimer = null;
  }

  quickPlay(profile) {
    return this.connect(() => this.client.joinOrCreate(NET.room, { kind: 'public', ...profile }));
  }

  createPrivate(profile, bots) {
    return this.connect(() => this.client.create(NET.room, { kind: 'private', bots: !!bots, ...profile }));
  }

  joinPrivate(code, profile) {
    return this.connect(() => this.client.joinById(code, profile));
  }

  async connect(join) {
    this.status = 'connecting';
    let room;
    try {
      room = await join();
    } catch (err) {
      this.status = 'closed';
      throw err;
    }
    this.room = room;
    const delayed = (fn) => (payload) => {
      if (this.lag > 0) setTimeout(() => fn(payload), this.lag / 2);
      else fn(payload);
    };
    room.onMessage(MSG.snapshot, delayed((bytes) => {
      this.lastSnapshot = bytes;
      this.handlers.snapshot?.(bytes);
    }));
    room.onMessage(MSG.events, delayed((list) => this.handlers.events?.(list)));
    room.onMessage(MSG.report, delayed((msg) => this.handlers.report?.(msg)));
    room.onMessage(MSG.notice, delayed((msg) => this.handlers.notice?.(msg)));
    room.onDrop(() => this.setStatus('reconnecting'));
    room.onReconnect(() => this.setStatus('connected'));
    room.onLeave((code) => {
      this.closeCode = code;
      this.setStatus('closed');
      this.stopPing();
    });
    // The seats and the room code come with the first state patch, just after joining.
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 3000);
      room.onStateChange.once(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    this.status = 'connected';
    this.startPing();
    return room;
  }

  setStatus(status) {
    if (this.status === status) return;
    this.status = status;
    this.handlers.status?.(status);
  }

  on(name, fn) {
    this.handlers[name] = fn;
  }

  get connected() {
    return this.status === 'connected';
  }

  get state() {
    return this.room?.state ?? null;
  }

  get roomCode() {
    return this.room?.state?.code || '';
  }

  sendInputs(firstSeq, inputs) {
    if (!this.room || this.status !== 'connected') return;
    const bytes = encodeInputs(firstSeq, inputs);
    if (this.lag > 0) setTimeout(() => this.room?.sendBytes(MSG.input, bytes), this.lag / 2);
    else this.room.sendBytes(MSG.input, bytes);
  }

  send(type, message = {}) {
    if (this.room && this.status === 'connected') this.room.send(type, message);
  }

  startPing() {
    this.stopPing();
    const ping = () => {
      if (this.status !== 'connected') return;
      this.room.ping((ms) => {
        this.rtt = ms + this.lag;
      });
    };
    ping();
    this.pingTimer = setInterval(ping, PING_INTERVAL);
  }

  stopPing() {
    clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  async leave() {
    this.stopPing();
    const room = this.room;
    this.room = null;
    for (const k of Object.keys(this.handlers)) this.handlers[k] = null;
    this.status = 'closed';
    if (room) {
      try {
        await room.leave(true);
      } catch {
        // Already gone.
      }
    }
  }
}
