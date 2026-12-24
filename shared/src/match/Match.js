import { COMBAT } from '../config/combat.js';

/**
 * Match flow and scoring for a free-for-all: countdown, timed play, results.
 *
 * Call beforeStep() before every sim.step() and afterStep(dt) right after it.
 * The match reads the step's events for scoring and adds its own events
 * (countdown, matchStart, matchEnd) to the same list.
 */
export class Match {
  constructor(sim, mode, participants) {
    this.sim = sim;
    this.mode = mode;
    this.timed = mode.duration > 0;
    this.state = mode.countdown > 0 ? 'countdown' : 'playing';
    this.countdown = mode.countdown;
    this.timeLeft = mode.duration;
    this.elapsed = 0;
    this.results = null;
    this.stats = new Map();
    this.order = [];
    for (const p of participants) {
      const s = { id: p.id, ...freshStats(p) };
      this.stats.set(p.id, s);
      this.order.push(s);
    }
    // One above the first whole second, so the opening number is announced too.
    this.lastCount = Math.ceil(this.countdown) + 1;
    sim.inputLocked = this.state !== 'playing';
  }

  /**
   * Online seats change hands during a match: whoever takes a seat (a person replacing
   * a bot, or a bot replacing someone who left) starts from zero. `p` null empties the
   * seat, which leaves the standings.
   */
  setParticipant(id, p) {
    const s = this.stats.get(id);
    if (!s) return;
    if (!p) s.active = false;
    else Object.assign(s, freshStats(p));
  }

  get playing() {
    return this.state === 'playing';
  }

  beforeStep() {
    this.sim.inputLocked = this.state !== 'playing';
  }

  afterStep(dt) {
    const sim = this.sim;
    const events = sim.events;
    const count = events.length;
    if (this.state === 'playing') {
      for (let i = 0; i < count; i++) this.score(events[i]);
    }

    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this.lastCount && n > 0) sim.emit('countdown', { value: n });
      this.lastCount = n;
      if (this.countdown <= 0) {
        this.countdown = 0;
        this.state = 'playing';
        sim.inputLocked = false;
        sim.emit('matchStart', {});
      }
    } else if (this.state === 'playing') {
      this.elapsed += dt;
      if (this.timed) {
        const before = Math.ceil(this.timeLeft);
        this.timeLeft = Math.max(0, this.timeLeft - dt);
        const after = Math.ceil(this.timeLeft);
        if (after !== before && after > 0 && after <= this.mode.finalCountdown) sim.emit('finalCountdown', { value: after });
        if (this.timeLeft <= 0) this.end();
      }
    }
  }

  score(e) {
    if (e.type === 'damage') {
      if (e.sourceId && e.sourceId !== e.targetId) {
        const s = this.stats.get(e.sourceId);
        if (s) s.damage += e.amount + e.absorbed;
      }
    } else if (e.type === 'destroyed') {
      const victim = this.stats.get(e.victimId);
      if (victim) {
        victim.deaths += 1;
        victim.streak = 0;
      }
      const killer = e.killerId ? this.stats.get(e.killerId) : null;
      if (killer && killer !== victim) {
        killer.eliminations += 1;
        killer.score += COMBAT.score.elimination;
        killer.streak += 1;
        killer.bestStreak = Math.max(killer.bestStreak, killer.streak);
      }
      for (const id of e.assists) {
        const s = this.stats.get(id);
        if (s) {
          s.assists += 1;
          s.score += COMBAT.score.assist;
        }
      }
    } else if (e.type === 'driftEnd') {
      const s = this.stats.get(e.vehicleId);
      if (s) s.driftPoints += e.points;
    }
  }

  /** Participants sorted by score, then eliminations, then fewest deaths, then damage. */
  standings() {
    const sorted = this.order.filter((s) => s.active).sort((a, b) => b.score - a.score
      || b.eliminations - a.eliminations
      || a.deaths - b.deaths
      || b.damage - a.damage
      || this.order.indexOf(a) - this.order.indexOf(b));
    return sorted.map((s, i) => ({ ...s, rank: i + 1 }));
  }

  end() {
    if (this.state === 'ended') return;
    this.state = 'ended';
    this.timeLeft = 0;
    this.sim.inputLocked = true;
    // Karts still coast after the final whistle: nothing they hit may count any more.
    this.sim.combat.enabled = false;
    this.results = withPlaces(this.standings());
    this.sim.emit('matchEnd', { results: this.results });
  }
}

/**
 * Final places. Karts level on every tiebreak (score, takedowns, deaths, damage) share
 * the lower of their places: the seat order that ranks them on the scoreboard decides
 * nothing, so a draw is nobody's win (two people idling in a room cannot farm wins).
 */
export function withPlaces(rows) {
  const level = (a, b) => a.score === b.score && a.eliminations === b.eliminations
    && a.deaths === b.deaths && a.damage === b.damage;
  const out = rows.map((r) => ({ ...r, place: r.rank }));
  for (let i = out.length - 2; i >= 0; i--) if (level(out[i], out[i + 1])) out[i].place = out[i + 1].place;
  return out;
}

function freshStats(p) {
  return {
    name: p.name, isBot: !!p.isBot, paint: p.paint, active: p.active !== false,
    score: 0, eliminations: 0, deaths: 0, assists: 0, damage: 0, driftPoints: 0, streak: 0, bestStreak: 0,
  };
}
