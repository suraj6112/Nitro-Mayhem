import { TRACKING } from '../config/progression.js';

/**
 * Counts what one kart does during a match, from the simulation's events: abilities used,
 * level-3 drifts, big air, pickups, near misses and gates. Together with the match's own
 * scoring stats this makes the match report that missions and achievements read.
 */
export class MatchTracker {
  constructor(vehicleId) {
    this.id = vehicleId;
    this.abilitiesUsed = 0;
    this.abilityKinds = new Set();
    this.tier3Drifts = 0;
    this.bestDrift = 0;
    this.bigAirs = 0;
    this.longestAir = 0;
    this.capsules = 0;
    this.pods = 0;
    this.nearMisses = 0;
    this.gates = 0;
  }

  onEvents(events) {
    for (let i = 0; i < events.length; i++) this.onEvent(events[i]);
  }

  onEvent(e) {
    if (e.vehicleId !== this.id) return;
    switch (e.type) {
      case 'ability':
        this.abilitiesUsed += 1;
        this.abilityKinds.add(e.ability);
        break;
      case 'driftEnd':
        if (e.tier >= TRACKING.topDriftTier) this.tier3Drifts += 1;
        this.bestDrift = Math.max(this.bestDrift, e.points);
        break;
      case 'landed':
        if (e.airTime >= TRACKING.bigAirSeconds) this.bigAirs += 1;
        this.longestAir = Math.max(this.longestAir, e.airTime);
        break;
      case 'pickup':
        if (e.kind === 'capsule') this.capsules += 1;
        else if (e.kind === 'pod') this.pods += 1;
        break;
      case 'nearMiss':
        this.nearMisses += 1;
        break;
      case 'gate':
        this.gates += 1;
        break;
      default:
        break;
    }
  }
}

/**
 * The report of one finished match for one participant. `standing` is the participant's
 * row from Match.standings(); stats use the same keys as MATCH_STATS.
 */
export function buildMatchReport({ standing, players, tracker, difficulty, mode, duration }) {
  // The final place (shared on a dead heat); a win takes a lead and at least one point.
  const rank = standing.place ?? standing.rank;
  const won = rank === 1 && standing.score > 0;
  const t = tracker;
  return {
    mode,
    difficulty,
    players,
    rank,
    won,
    score: standing.score,
    bestStreak: standing.bestStreak,
    bestDrift: t.bestDrift,
    longestAir: Math.round(t.longestAir * 10) / 10,
    abilityKinds: [...t.abilityKinds],
    stats: {
      matches: 1,
      wins: won ? 1 : 0,
      top3: rank <= 3 ? 1 : 0,
      eliminations: standing.eliminations,
      assists: standing.assists,
      deaths: standing.deaths,
      damage: Math.round(standing.damage),
      driftPoints: standing.driftPoints,
      abilitiesUsed: t.abilitiesUsed,
      tier3Drifts: t.tier3Drifts,
      bigAirs: t.bigAirs,
      capsules: t.capsules,
      pods: t.pods,
      nearMisses: t.nearMisses,
      gates: t.gates,
      hardWins: won && difficulty === 'hard' ? 1 : 0,
      flawlessWins: won && standing.deaths === 0 ? 1 : 0,
      tripleStreaks: standing.bestStreak >= 3 ? 1 : 0,
      playTime: Math.round(duration),
    },
  };
}
