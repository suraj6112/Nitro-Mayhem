// Online play: the numbers the client and the game server agree on.
//
// The simulation runs at SIM_HZ (60) on both sides. The server takes one input per
// player per step and sends snapshots at `snapshotHz`; between snapshots the client
// predicts its own kart and interpolates everyone else.

export const NET = Object.freeze({
  room: 'battle',
  defaultPort: 2567,
  maxPlayers: 8,
  /** Snapshots per second from the server (the network tick). */
  snapshotHz: 30,
  /** Inputs the client packs into one message (60 Hz steps, 30 messages a second). */
  inputsPerPacket: 2,
  /** The most inputs one message may carry. */
  maxInputsPerPacket: 8,
  /** Inputs the server queues per player before it drops the oldest (about 130 ms). */
  maxQueuedInputs: 8,
  /**
   * Steps the server repeats a player's last input while waiting for the next one.
   * After that the kart gets neutral input (a hidden tab sends nothing).
   */
  inputStarveSteps: 20,
  /** Steady-state inputs a second the server accepts per player, and the burst on top. */
  inputRate: 66,
  inputBurst: 24,
  /** A player whose excess inputs exceed this many within `floodWindow` seconds is removed. */
  floodLimit: 240,
  floodWindow: 10,
  /** Messages per second Colyseus allows a client before it drops the connection. */
  maxMessagesPerSecond: 90,
  /** How far behind the newest snapshot other karts are drawn (seconds). */
  interpolationDelay: 0.1,
  /** Seconds a dropped player has to come back before the slot is given away. */
  reconnectSeconds: 20,
  /** Quick Play waits this long for more players before bots fill the room. */
  quickPlayWait: 12,
  /** Between matches in the same room. */
  nextMatchWait: 8,
  /** Results stay on screen this long before the room moves on. */
  resultsSeconds: 12,
  /** No one joins a match in its last seconds. */
  lateJoinCutoff: 30,
  /** Private room codes: unambiguous letters and digits. */
  codeLength: 5,
  codeAlphabet: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  /** Close code sent to a client removed for flooding or bad messages. */
  closeKicked: 4001,
});

/** Message types. Bytes messages (input, snapshot) use the binary codec. */
export const MSG = Object.freeze({
  input: 'i',
  snapshot: 's',
  events: 'e',
  report: 'r',
  start: 'start',
  notice: 'n',
});

/** Room phases, in order. The index is what snapshots carry. */
export const PHASES = Object.freeze(['waiting', 'countdown', 'playing', 'ended']);
export const PHASE = Object.freeze(Object.fromEntries(PHASES.map((p, i) => [p, i])));

/** The online match: a free-for-all like Bot Battle, with people in some seats. */
export const ONLINE_MODE = Object.freeze({
  id: 'online',
  name: 'Online Battle',
  duration: 180,
  countdown: 3,
  bots: 7,
  finalCountdown: 10,
});

/** Vehicle ids of the eight seats on the server. */
export const SLOT_IDS = Object.freeze(Array.from({ length: NET.maxPlayers }, (_, i) => `k${i}`));

/** A private room code: uppercase letters and digits from the code alphabet. */
export function isRoomCode(code) {
  if (typeof code !== 'string' || code.length !== NET.codeLength) return false;
  for (const ch of code) if (!NET.codeAlphabet.includes(ch)) return false;
  return true;
}

/** Normalises what a player typed as a room code: trims, uppercases, drops spaces and dashes. */
export function normalizeRoomCode(text) {
  return String(text ?? '').toUpperCase().replace(/[\s-]/g, '').slice(0, 16);
}

export function randomRoomCode(rng = Math.random) {
  let code = '';
  for (let i = 0; i < NET.codeLength; i++) code += NET.codeAlphabet[Math.floor(rng() * NET.codeAlphabet.length)];
  return code;
}
