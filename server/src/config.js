// Game server settings. Every value has a default; deployments override them with
// environment variables, and tests pass shorter timings to createGameServer().

import { NET, ONLINE_MODE } from '@nitro/shared';

const num = (value, fallback, min, max) => {
  const n = Number(value);
  if (value === undefined || value === '' || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

/** Room timings in seconds. */
export const DEFAULT_TIMINGS = Object.freeze({
  // Quick Play waits this long for more people before bots fill the room.
  quickPlayWait: NET.quickPlayWait,
  // The wait between one match's results and the next match.
  nextMatchWait: NET.nextMatchWait,
  // Results stay up this long before the room moves on.
  resultsSeconds: NET.resultsSeconds,
  countdown: ONLINE_MODE.countdown,
  matchSeconds: ONLINE_MODE.duration,
  // A dropped player has this long to come back.
  reconnectSeconds: NET.reconnectSeconds,
  // Public rooms stop taking new players this close to the end of a match.
  lateJoinCutoff: NET.lateJoinCutoff,
});

export function readConfig(env = process.env) {
  return {
    port: num(env.PORT, NET.defaultPort, 1, 65535),
    // Snapshots a second. The simulation itself always runs at 60 Hz.
    snapshotHz: num(env.SNAPSHOT_HZ, NET.snapshotHz, 10, 60),
    // Round-trip delay added to every message, for testing on a fast network (ms).
    latency: num(env.SIMULATE_LATENCY_MS, 0, 0, 2000),
    timings: {
      ...DEFAULT_TIMINGS,
      quickPlayWait: num(env.QUICK_PLAY_WAIT, DEFAULT_TIMINGS.quickPlayWait, 0, 120),
      matchSeconds: num(env.MATCH_SECONDS, DEFAULT_TIMINGS.matchSeconds, 10, 900),
    },
  };
}
