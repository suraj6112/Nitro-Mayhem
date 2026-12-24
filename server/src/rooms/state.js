// Room state every client receives as patches (about ten a second): who sits in each
// seat and the scores. Kart movement goes in binary snapshots instead (see codec.js).

import { schema, t } from '@colyseus/schema';

export const SeatState = schema({
  // 'empty', 'human' or 'bot'. Bots are always shown as bots.
  kind: t.string().default('empty'),
  name: t.string().default(''),
  paint: t.string().default('#ffffff'),
  // The kart's cosmetics as JSON (a sanitised look).
  look: t.string().default(''),
  // The kart's vehicle class id (handling, health, model).
  vehicle: t.string().default('phantom'),
  // False while a person's connection is down and the seat is held for them.
  connected: t.boolean().default(true),
  // Changes whenever someone new takes the seat.
  epoch: t.uint16().default(0),
  score: t.int32().default(0),
  eliminations: t.uint16().default(0),
  deaths: t.uint16().default(0),
  assists: t.uint16().default(0),
  damage: t.uint32().default(0),
  driftPoints: t.uint32().default(0),
  streak: t.uint8().default(0),
  bestStreak: t.uint8().default(0),
}, 'SeatState');

export const BattleState = schema({
  // 'waiting', 'countdown', 'playing' or 'ended'.
  phase: t.string().default('waiting'),
  round: t.uint16().default(1),
  // The code friends type to join a private room (empty for Quick Play rooms).
  code: t.string().default(''),
  isPrivate: t.boolean().default(false),
  botsEnabled: t.boolean().default(true),
  // The seat whose player can start a private match, or -1.
  hostSeat: t.int8().default(-1),
  // True when matches start by themselves after a wait (Quick Play), false when the host starts them.
  autoStart: t.boolean().default(false),
  seats: t.array(SeatState),
}, 'BattleState');
