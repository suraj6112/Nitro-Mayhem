import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { NET } from '@nitro/shared';
import { DEFAULT_TIMINGS } from './config.js';
import { BattleRoom } from './rooms/BattleRoom.js';

/**
 * Starts the game server: one room type, `battle`, matched by `kind` so Quick Play
 * (public) and private rooms never mix. Resolves once it is listening.
 *
 * Options: port (0 picks a free one), host, snapshotHz, latency (simulated round trip
 * in ms), timings (see DEFAULT_TIMINGS), greet (print the Colyseus banner).
 */
export async function createGameServer({
  port = NET.defaultPort, host, snapshotHz = NET.snapshotHz, latency = 0, timings = {}, greet = false,
} = {}) {
  // Each server gets its own room class, so two servers in one process (tests) can
  // run with different settings.
  class Battle extends BattleRoom {
    static settings = { timings: { ...DEFAULT_TIMINGS, ...timings }, snapshotHz };
  }
  const transport = new WebSocketTransport({ pingInterval: 3000, pingMaxRetries: 3 });
  const server = new Server({ transport, greet, gracefullyShutdown: false });
  server.define(NET.room, Battle).filterBy(['kind']);
  if (latency > 0) server.simulateLatency(latency);
  await server.listen(port, host);
  const address = transport.server?.address();
  return {
    server,
    port: typeof address === 'object' && address ? address.port : port,
    close: () => server.gracefullyShutdown(false),
  };
}
