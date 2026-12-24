// Nitro Mayhem game server. Run with `npm run server` from the repository root.
//
// Environment: PORT (default 2567), SNAPSHOT_HZ (30), SIMULATE_LATENCY_MS (0),
// QUICK_PLAY_WAIT (12 seconds), MATCH_SECONDS (180).

import { createGameServer } from './app.js';
import { readConfig } from './config.js';

const config = readConfig();
const { port, close } = await createGameServer({
  port: config.port,
  snapshotHz: config.snapshotHz,
  latency: config.latency,
  timings: config.timings,
});
console.log(`Nitro Mayhem server listening on port ${port} (snapshots ${config.snapshotHz} Hz${config.latency ? `, simulated latency ${config.latency} ms` : ''})`);

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  try {
    await close();
  } finally {
    process.exit(0);
  }
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
