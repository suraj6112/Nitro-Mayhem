import { describe, it, expect } from 'vitest';
import { MatchSession, PLAYER_ID } from '../src/match/MatchSession.js';
import { MATCH_MODES } from '../src/config/match.js';
import { COMBAT } from '../src/config/combat.js';
import { createInput } from '../src/vehicle/input.js';
import { withPlaces } from '../src/match/Match.js';
import { buildMatchReport } from '../src/progression/MatchTracker.js';

const ofType = (events, type) => events.filter((e) => e.type === type);

function stepFor(session, seconds, input) {
  const events = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    session.step(input);
    events.push(...session.sim.events);
  }
  return events;
}

describe('bot battle match', () => {
  it('sets up the player and seven named, tagged bots on separate spawns', async () => {
    const s = await MatchSession.create({ seed: 3 });
    expect(s.sim.vehicles).toHaveLength(8);
    expect(s.participants[0]).toMatchObject({ id: PLAYER_ID, isBot: false });
    const bots = s.participants.filter((p) => p.isBot);
    expect(bots).toHaveLength(7);
    expect(new Set(bots.map((b) => b.name)).size).toBe(7);
    const spots = new Set(s.sim.vehicles.map((v) => `${Math.round(v.spawn.x)},${Math.round(v.spawn.z)}`));
    expect(spots.size).toBe(8);
  });

  it('counts down with input locked, then starts', async () => {
    const s = await MatchSession.create({ seed: 3 });
    expect(s.match.state).toBe('countdown');
    const start = { ...s.player.currPos };
    const full = { ...createInput(), throttle: 1, ability: true };
    const events = stepFor(s, MATCH_MODES.botBattle.countdown - 0.1, full);
    expect(Math.hypot(s.player.currPos.x - start.x, s.player.currPos.z - start.z)).toBeLessThan(0.3);
    expect(ofType(events, 'ability')).toHaveLength(0);
    expect(ofType(events, 'countdown').map((e) => e.value)).toEqual([3, 2, 1]);
    const more = stepFor(s, 0.2, full);
    expect(ofType(more, 'matchStart')).toHaveLength(1);
    expect(s.match.state).toBe('playing');
    stepFor(s, 1, { ...createInput(), throttle: 1 });
    expect(s.player.speed).toBeGreaterThan(5);
  });

  it('scores eliminations and assists', async () => {
    const s = await MatchSession.create({ seed: 3 });
    stepFor(s, MATCH_MODES.botBattle.countdown + 0.1, null);
    const [player, b1, b2] = s.sim.vehicles;
    b1.fx.protect = 0;
    s.sim.events.length = 0;
    s.sim.combat.applyDamage(b1, 30, b2, 'test');
    s.sim.combat.applyDamage(b1, 90, player, 'test');
    // Scoring reads each step's events, so feed these through the match.
    s.match.afterStep(0);
    const me = s.match.stats.get(PLAYER_ID);
    expect(me).toMatchObject({ eliminations: 1, score: COMBAT.score.elimination });
    expect(s.match.stats.get(b2.id)).toMatchObject({ assists: 1, score: COMBAT.score.assist });
    expect(s.match.stats.get(b1.id).deaths).toBe(1);
  });

  it('ends when the timer runs out, locks input and ranks everyone', async () => {
    const s = await MatchSession.create({ seed: 5 });
    stepFor(s, MATCH_MODES.botBattle.countdown + 0.1, null);
    s.match.timeLeft = 2;
    const events = stepFor(s, 2.1, null);
    expect(ofType(events, 'finalCountdown').map((e) => e.value)).toEqual([1]);
    const end = ofType(events, 'matchEnd')[0];
    expect(end.results).toHaveLength(8);
    expect(end.results.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(s.match.state).toBe('ended');
    expect(s.sim.inputLocked).toBe(true);
    // Karts coasting after the whistle can no longer hurt or wreck each other.
    const bot = s.sim.vehicles.find((v) => v.alive && v.id !== PLAYER_ID);
    const health = bot.health;
    expect(s.sim.combat.applyDamage(bot, 500, s.player, 'ram')).toBe(0);
    expect(bot.health).toBe(health);
    expect(bot.alive).toBe(true);
    // A second end call changes nothing.
    s.sim.events.length = 0;
    s.match.end();
    expect(ofType(s.sim.events, 'matchEnd')).toHaveLength(0);
  });

  it('free drive has no timer, no bots and no damage', async () => {
    const s = await MatchSession.create({ mode: 'freeDrive' });
    expect(s.sim.vehicles).toHaveLength(1);
    expect(s.match.state).toBe('playing');
    expect(s.sim.combat.enabled).toBe(false);
    stepFor(s, 1, { ...createInput(), throttle: 1 });
    expect(s.match.state).toBe('playing');
    expect(s.player.speed).toBeGreaterThan(5);
  });
});

describe('final places', () => {
  const row = (rank, o = {}) => ({
    id: `k${rank}`, rank, score: 0, eliminations: 0, deaths: 0, damage: 0, assists: 0, driftPoints: 0, bestStreak: 0, ...o,
  });
  const tracker = {
    bestDrift: 0, longestAir: 0, abilityKinds: new Set(), abilitiesUsed: 0, tier3Drifts: 0, bigAirs: 0,
    capsules: 0, pods: 0, nearMisses: 0, gates: 0,
  };
  const report = (standing) => buildMatchReport({ standing, players: 2, tracker, difficulty: 'normal', mode: 'online', duration: 60 });

  it('are shared on a dead heat, at the lower place', () => {
    expect(withPlaces([row(1), row(2), row(3, { deaths: 1 })]).map((r) => r.place)).toEqual([2, 2, 3]);
    expect(withPlaces([row(1, { score: 50 }), row(2), row(3), row(4)]).map((r) => r.place)).toEqual([1, 4, 4, 4]);
  });

  it('follow the real tiebreaks', () => {
    const rows = withPlaces([row(1, { score: 100, eliminations: 2 }), row(2, { score: 100, eliminations: 1 }), row(3, { score: 100, eliminations: 1, damage: 5 })]);
    expect(rows.map((r) => r.place)).toEqual([1, 2, 3]);
  });

  it('make a draw nobody\'s win: two people idling cannot farm wins', () => {
    const [a, b] = withPlaces([row(1), row(2)]);
    for (const r of [report(a), report(b)]) {
      expect(r.rank).toBe(2);
      expect(r.won).toBe(false);
      expect(r.stats.wins).toBe(0);
      expect(r.stats.flawlessWins).toBe(0);
    }
    const lead = report(withPlaces([row(1, { score: 10 }), row(2)])[0]);
    expect(lead).toMatchObject({ rank: 1, won: true });
    expect(lead.stats.wins).toBe(1);
  });
});
