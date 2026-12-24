// Class balance check: plays headless bot-only matches and compares the classes.
//
//   node shared/tools/balance.js [matches=20] [difficulty=normal] [arena=neon-circuit]
//
// Every match has eight bots. Classes are handed out in turn, shifted by one each
// match, so every class drives every seat, personality and spawn point equally often.
// Prints, per class: average finishing place, win rate, score, takedowns, deaths,
// damage dealt and taken, falls out of the arena, deaths in lava or vents, abilities
// used per match, and the average speed while alive.
//
// Bots do not play to every class's strengths the way a person would, so treat the
// numbers as a guard against a class that is clearly too strong or too weak, not as
// the last word.

import { MatchSession } from '../src/match/MatchSession.js';
import { VEHICLE_IDS } from '../src/config/vehicles.js';
import { ARENAS, getArena } from '../src/config/arenas/index.js';

const matches = Number(process.argv[2] ?? 20);
const difficulty = process.argv[3] ?? 'normal';
const arenaId = process.argv[4] ?? 'neon-circuit';
if (!Object.hasOwn(ARENAS, arenaId)) throw new Error(`Unknown arena "${arenaId}": ${Object.keys(ARENAS).join(', ')}`);
const arena = getArena(arenaId);

const totals = Object.fromEntries(VEHICLE_IDS.map((id) => [id, {
  seats: 0, place: 0, wins: 0, score: 0, eliminations: 0, deaths: 0, damage: 0, taken: 0, falls: 0, burns: 0,
  speedSum: 0, speedSamples: 0, abilities: 0,
}]));

const started = Date.now();
for (let m = 0; m < matches; m++) {
  const seed = 1000 + m;
  const classes = Array.from({ length: 8 }, (_, i) => VEHICLE_IDS[(i + m) % VEHICLE_IDS.length]);
  const session = await MatchSession.create({
    arena, seed, difficulty, playerIsBot: true, playerVehicle: classes[0], botVehicle: classes.slice(1),
  });
  const taken = new Map();
  const classOf = (id) => session.sim.vehicleById(id)?.cfg.id;
  let steps = 0;
  while (session.match.state !== 'ended' && steps < 60 * 200) {
    session.step(null);
    steps += 1;
    if (!session.match.playing) continue;
    for (const e of session.sim.events) {
      if (e.type === 'damage') taken.set(e.targetId, (taken.get(e.targetId) ?? 0) + e.amount);
      else if (e.type === 'destroyed' && e.cause === 'fall') totals[classOf(e.victimId)].falls += 1;
      else if (e.type === 'destroyed' && (e.cause === 'lava' || e.cause === 'vent')) totals[classOf(e.victimId)].burns += 1;
      else if (e.type === 'ability') totals[classOf(e.vehicleId)].abilities += 1;
    }
    if (steps % 30 === 0) {
      for (const v of session.sim.vehicles) {
        if (!v.alive) continue;
        totals[v.cfg.id].speedSum += v.speed;
        totals[v.cfg.id].speedSamples += 1;
      }
    }
  }
  for (const r of session.match.results) {
    const cls = session.sim.vehicleById(r.id).cfg.id;
    const t = totals[cls];
    const place = r.place ?? r.rank;
    t.seats += 1;
    t.place += place;
    t.wins += place === 1 && r.score > 0 ? 1 : 0;
    t.score += r.score;
    t.eliminations += r.eliminations;
    t.deaths += r.deaths;
    t.damage += r.damage;
    t.taken += taken.get(r.id) ?? 0;
  }
  session.dispose();
  process.stdout.write(`\rmatch ${m + 1}/${matches}`);
}
process.stdout.write('\n');

const rows = VEHICLE_IDS.map((id) => {
  const t = totals[id];
  const n = t.seats || 1;
  return {
    class: id,
    seats: t.seats,
    'avg place': (t.place / n).toFixed(2),
    'win %': ((100 * t.wins) / n).toFixed(1),
    score: (t.score / n).toFixed(0),
    takedowns: (t.eliminations / n).toFixed(2),
    deaths: (t.deaths / n).toFixed(2),
    'damage dealt': (t.damage / n).toFixed(0),
    'damage taken': (t.taken / n).toFixed(0),
    falls: (t.falls / n).toFixed(2),
    'lava deaths': (t.burns / n).toFixed(2),
    abilities: (t.abilities / n).toFixed(1),
    'avg speed': (t.speedSum / (t.speedSamples || 1)).toFixed(1),
  };
});
console.table(rows);
console.log(`${matches} matches on ${arena.name}, ${difficulty}, in ${((Date.now() - started) / 1000).toFixed(0)} s`);
