import { describe, it, expect } from 'vitest';
import {
  COSMETICS, COSMETIC_CATEGORY_IDS, DEFAULT_LOOK, cosmeticsIn, getCosmetic, randomLook, sanitizeLook,
} from '../src/config/cosmetics.js';
import {
  ACHIEVEMENTS, DAILY_MISSIONS, LEVELS, MATCH_REWARDS, MATCH_STATS, MISSIONS_PER_PERIOD, WEEKLY_MISSIONS,
} from '../src/config/progression.js';
import { levelInfo, xpForLevel, xpToNext } from '../src/progression/levels.js';
import {
  applyMatch, createProfile, dayKey, drawMissions, equip, isOwned, isVehicleUnlocked, matchRewards, purchase,
  refreshMissions, sanitizeProfile, selectVehicle, weekKey,
} from '../src/progression/profile.js';
import { VEHICLES, VEHICLE_LIST } from '../src/config/vehicles.js';
import { MatchSession, PLAYER_ID } from '../src/match/MatchSession.js';
import { seededRandom } from '../src/math.js';

const DAY = new Date(2026, 11, 24, 15, 0); // a Thursday
const NEXT_DAY = new Date(2026, 11, 25, 9, 0);
const NEXT_WEEK = new Date(2026, 11, 28, 9, 0); // the Monday after

/** A match report with every stat zero, then the given overrides. */
function report(overrides = {}, stats = {}) {
  return {
    mode: 'botBattle',
    difficulty: 'normal',
    players: 8,
    rank: 5,
    won: false,
    score: 0,
    bestStreak: 0,
    bestDrift: 0,
    longestAir: 0,
    abilityKinds: [],
    ...overrides,
    stats: { ...Object.fromEntries(MATCH_STATS.map((k) => [k, 0])), matches: 1, playTime: 180, ...stats },
  };
}

const sum = (parts) => parts.reduce((t, p) => t + p.amount, 0);

describe('cosmetic catalogue', () => {
  it('has unique ids, a free default in every category, and only known unlock rules', () => {
    const ids = COSMETICS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of COSMETIC_CATEGORY_IDS) {
      expect(cosmeticsIn(c).length).toBeGreaterThanOrEqual(4);
      expect(getCosmetic(DEFAULT_LOOK[c]).unlock.type).toBe('default');
    }
    const achievementIds = new Set(ACHIEVEMENTS.map((a) => a.id));
    for (const item of COSMETICS) {
      expect(COSMETIC_CATEGORY_IDS).toContain(item.category);
      expect(['default', 'level', 'coins', 'achievement']).toContain(item.unlock.type);
      if (item.unlock.type === 'coins') expect(item.unlock.price).toBeGreaterThan(0);
      if (item.unlock.type === 'level') expect(item.unlock.level).toBeLessThanOrEqual(LEVELS.max);
      if (item.unlock.type === 'achievement') {
        // The achievement exists and names this item as its reward.
        expect(achievementIds.has(item.unlock.achievement)).toBe(true);
        expect(ACHIEVEMENTS.find((a) => a.id === item.unlock.achievement).item).toBe(item.id);
      }
    }
    for (const a of ACHIEVEMENTS.filter((x) => x.item)) {
      expect(getCosmetic(a.item).unlock).toEqual({ type: 'achievement', achievement: a.id });
    }
  });

  it('cleans up looks and gives bots varied, valid ones', () => {
    expect(sanitizeLook(null)).toEqual(DEFAULT_LOOK);
    expect(sanitizeLook({ body: 'razor', paint: 'razor', wheels: 'nope' })).toEqual({ ...DEFAULT_LOOK, body: 'razor' });
    const rng = seededRandom(7);
    const looks = Array.from({ length: 20 }, () => randomLook(rng));
    for (const look of looks) expect(sanitizeLook(look)).toEqual(look);
    expect(new Set(looks.map((l) => l.body)).size).toBeGreaterThan(1);
    expect(new Set(looks.map((l) => l.wheels)).size).toBeGreaterThan(2);
  });
});

describe('levels', () => {
  it('needs more XP for each level and stops at the maximum', () => {
    expect(xpToNext(1)).toBe(LEVELS.base);
    expect(xpToNext(2)).toBe(LEVELS.base + LEVELS.perLevel);
    expect(levelInfo(0)).toMatchObject({ level: 1, into: 0, needed: xpToNext(1) });
    expect(levelInfo(xpToNext(1) - 1).level).toBe(1);
    expect(levelInfo(xpToNext(1))).toMatchObject({ level: 2, into: 0 });
    expect(levelInfo(xpForLevel(10) + 5)).toMatchObject({ level: 10, into: 5 });
    expect(levelInfo(xpForLevel(LEVELS.max) * 3)).toMatchObject({ level: LEVELS.max, max: true, needed: 0 });
  });
});

describe('match rewards', () => {
  it('pays for finishing, takedowns, assists, damage, drifting and placement', () => {
    const r = report({ rank: 1, won: true }, { eliminations: 4, assists: 2, damage: 455, driftPoints: 2380 });
    const { xp, coins } = matchRewards(r);
    const X = MATCH_REWARDS.xp;
    expect(sum(xp)).toBe(X.finish + 4 * X.elimination + 2 * X.assist + 45 + 23 + X.placement[0]);
    const C = MATCH_REWARDS.coins;
    expect(sum(coins)).toBe(C.finish + 4 * C.elimination + 2 * C.assist + C.placement[0]);
  });

  it('pays a last place something, and caps damage and drift XP', () => {
    const last = matchRewards(report({ rank: 8 }, { damage: 99_999, driftPoints: 99_999 }));
    expect(sum(last.xp)).toBe(MATCH_REWARDS.xp.finish + MATCH_REWARDS.xp.damageCap + MATCH_REWARDS.xp.driftCap + 15);
    expect(sum(last.coins)).toBeGreaterThan(0);
  });

  it('scales with bot difficulty', () => {
    const base = sum(matchRewards(report({ rank: 2 }, { eliminations: 3 })).xp);
    expect(sum(matchRewards(report({ rank: 2, difficulty: 'hard' }, { eliminations: 3 })).xp)).toBe(Math.round(base * 1.35));
    expect(sum(matchRewards(report({ rank: 2, difficulty: 'easy' }, { eliminations: 3 })).xp)).toBe(Math.round(base * 0.75));
  });
});

describe('missions', () => {
  it('draws three different missions per period, the same for the same day or week', () => {
    const a = drawMissions('daily', dayKey(DAY));
    expect(a.missions).toHaveLength(MISSIONS_PER_PERIOD);
    expect(new Set(a.missions.map((m) => m.id)).size).toBe(MISSIONS_PER_PERIOD);
    expect(drawMissions('daily', dayKey(DAY))).toEqual(a);
    // Different days usually differ; over a fortnight at least some draws must.
    const draws = new Set(Array.from({ length: 14 }, (_, i) => drawMissions('daily', `2026-12-${10 + i}`).missions.map((m) => m.id).join()));
    expect(draws.size).toBeGreaterThan(5);
    const w = drawMissions('weekly', weekKey(DAY));
    expect(w.missions.every((m) => WEEKLY_MISSIONS.some((d) => d.id === m.id))).toBe(true);
  });

  it('knows days and ISO weeks', () => {
    expect(dayKey(DAY)).toBe('2026-12-24');
    expect(weekKey(DAY)).toBe('2026-W52');
    expect(weekKey(new Date(2027, 0, 1))).toBe('2026-W53');
    expect(weekKey(new Date(2027, 0, 4))).toBe('2027-W01');
    expect(weekKey(NEXT_WEEK)).toBe('2026-W53');
  });

  it('keeps missions within a period and draws new ones when it changes', () => {
    const p = refreshMissions(createProfile(), DAY);
    expect(refreshMissions(p, new Date(2026, 11, 24, 23, 59))).toBe(p);
    const tomorrow = refreshMissions(p, NEXT_DAY);
    expect(tomorrow.daily.key).toBe('2026-12-25');
    expect(tomorrow.weekly).toBe(p.weekly);
    expect(refreshMissions(p, NEXT_WEEK).weekly.key).toBe('2026-W53');
  });

  it('adds match stats to missions and pays each completed one once', () => {
    let p = refreshMissions(createProfile(), DAY);
    const mission = DAILY_MISSIONS.find((m) => m.id === p.daily.missions[0].id);
    const half = Math.ceil(mission.target / 2);
    let res = applyMatch(p, report({}, { [mission.stat]: half }), DAY);
    p = res.profile;
    const progress = res.summary.missions.find((m) => m.id === mission.id);
    expect(progress).toMatchObject({ before: 0, progress: Math.min(half, mission.target) });
    res = applyMatch(p, report({}, { [mission.stat]: mission.target }), DAY);
    const done = res.summary.missions.find((m) => m.id === mission.id);
    expect(done).toMatchObject({ progress: mission.target, done: true, justDone: true });
    expect(res.summary.xp.parts.some((x) => x.label.includes(mission.text) && x.amount === mission.xp)).toBe(true);
    expect(res.profile.stats.dailyDone).toBeGreaterThanOrEqual(1);
    const doneCount = res.profile.stats.dailyDone;
    // A further match does not pay the same mission again.
    res = applyMatch(res.profile, report({}, { [mission.stat]: mission.target }), DAY);
    expect(res.summary.missions.find((m) => m.id === mission.id).justDone).toBe(false);
    expect(res.summary.xp.parts.some((x) => x.label.includes(mission.text))).toBe(false);
    expect(res.profile.stats.dailyDone).toBe(doneCount);
  });
});

describe('applying a match', () => {
  it('adds XP and coins, lifetime stats and the abilities used', () => {
    const r = report({ rank: 3, score: 340, abilityKinds: ['plasmaOrb', 'shockwave', 'bogus'] }, { eliminations: 3, assists: 1, damage: 400, top3: 1 });
    const { profile, summary } = applyMatch(createProfile(), r, DAY);
    expect(summary.xp.total).toBe(sum(summary.xp.parts));
    expect(profile.xp).toBe(summary.xp.total);
    expect(profile.coins).toBe(summary.coins.after);
    expect(summary.coins.after - summary.coins.before).toBe(summary.coins.total);
    expect(profile.stats).toMatchObject({ matches: 1, eliminations: 3, assists: 1, damage: 400, top3: 1 });
    expect(profile.abilityKinds.sort()).toEqual(['plasmaOrb', 'shockwave']);
  });

  it('reports beaten records, but not the very first ones', () => {
    const first = applyMatch(createProfile(), report({ score: 200, bestDrift: 600 }, { eliminations: 2 }), DAY);
    expect(first.summary.records).toEqual([]);
    expect(first.profile.records).toMatchObject({ score: 200, eliminations: 2, bestDrift: 600 });
    const second = applyMatch(first.profile, report({ score: 150, bestDrift: 900 }, { eliminations: 4 }), DAY);
    expect(second.summary.records.map((r) => r.id).sort()).toEqual(['bestDrift', 'eliminations']);
    expect(second.profile.records).toMatchObject({ score: 200, eliminations: 4, bestDrift: 900 });
  });

  it('levels up, and lists the cosmetics a new level unlocks', () => {
    const p = { ...createProfile(), xp: xpForLevel(2) - 10 };
    const { summary, profile } = applyMatch(p, report({ rank: 8 }), DAY);
    expect(summary.levelBefore).toBe(1);
    expect(summary.levelAfter).toBeGreaterThanOrEqual(2);
    expect(summary.unlocks.map((u) => u.id)).toEqual(expect.arrayContaining(['cyber-cyan', 'twin-stripes']));
    expect(isOwned(profile, getCosmetic('cyber-cyan'))).toBe(true);
  });

  it('unlocks achievements once, with their coins and items', () => {
    const win = report({ rank: 1, won: true, difficulty: 'hard', bestStreak: 5 }, { wins: 1, hardWins: 1, eliminations: 5, top3: 1 });
    const { profile, summary } = applyMatch(createProfile(), win, DAY);
    const ids = summary.achievements.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['first-blood', 'champion', 'hat-trick', 'hard-boiled', 'mayhem-machine']));
    expect(summary.unlocks.map((u) => u.id)).toEqual(expect.arrayContaining(['liquid-chrome', 'monarch']));
    expect(isOwned(profile, getCosmetic('monarch'))).toBe(true);
    const coinsFromAchievements = summary.achievements.reduce((t, a) => t + a.coins, 0);
    expect(summary.coins.parts.filter((x) => x.label.startsWith('Achievement')).reduce((t, x) => t + x.amount, 0)).toBe(coinsFromAchievements);
    const again = applyMatch(profile, win, DAY);
    expect(again.summary.achievements.map((a) => a.id)).not.toContain('champion');
  });
});

describe('buying and equipping', () => {
  it('buys with enough coins at the right level, and only once', () => {
    let p = { ...createProfile(), coins: 1000 };
    expect(purchase(p, 'hot-magenta')).toMatchObject({ ok: true });
    p = purchase(p, 'hot-magenta').profile;
    expect(p.coins).toBe(800);
    expect(isOwned(p, getCosmetic('hot-magenta'))).toBe(true);
    expect(purchase(p, 'hot-magenta')).toMatchObject({ ok: false, reason: 'owned' });
    expect(purchase(p, 'brawler')).toMatchObject({ ok: false, reason: 'level' });
    expect(purchase({ ...p, coins: 10 }, 'mesh')).toMatchObject({ ok: false, reason: 'coins' });
    expect(purchase(p, 'razor')).toMatchObject({ ok: false, reason: 'not-for-sale' });
    expect(purchase(p, 'liquid-chrome')).toMatchObject({ ok: false, reason: 'not-for-sale' });
    expect(purchase(p, 'nothing')).toMatchObject({ ok: false, reason: 'unknown' });
  });

  it('equips only owned items', () => {
    const p = createProfile();
    expect(equip(p, 'razor')).toMatchObject({ ok: false, reason: 'locked' });
    expect(equip(p, 'clean-tail').profile.equipped.spoiler).toBe('clean-tail');
    const rich = purchase({ ...p, coins: 500 }, 'mesh').profile;
    expect(equip(rich, 'mesh').profile.equipped.wheels).toBe('mesh');
  });
});

describe('vehicle classes', () => {
  it('a new player drives the Phantom and unlocks the other classes by level', () => {
    const p = createProfile();
    expect(p.vehicle).toBe('phantom');
    for (const v of VEHICLE_LIST) {
      expect(isVehicleUnlocked(p, v.id), v.id).toBe(v.unlockLevel <= 1);
      const at = { ...p, xp: xpForLevel(v.unlockLevel) };
      expect(isVehicleUnlocked(at, v.id), v.id).toBe(true);
      const before = { ...p, xp: xpForLevel(v.unlockLevel) - 1 };
      if (v.unlockLevel > 1) expect(isVehicleUnlocked(before, v.id), v.id).toBe(false);
    }
    expect(isVehicleUnlocked(p, 'hovercraft')).toBe(false);
  });

  it('selects only unlocked classes', () => {
    const p = createProfile();
    expect(selectVehicle(p, 'bulldozer')).toMatchObject({ ok: false, reason: 'level' });
    expect(selectVehicle(p, 'nope')).toMatchObject({ ok: false, reason: 'unknown' });
    const levelled = { ...p, xp: xpForLevel(VEHICLES.bulldozer.unlockLevel) };
    const r = selectVehicle(levelled, 'bulldozer');
    expect(r.ok).toBe(true);
    expect(r.profile.vehicle).toBe('bulldozer');
    expect(levelled.vehicle).toBe('phantom');
  });

  it('a level-up lists the classes it unlocks', () => {
    const level = VEHICLES.speedster.unlockLevel;
    const p = { ...refreshMissions(createProfile(), DAY), xp: xpForLevel(level) - 10 };
    const { summary } = applyMatch(p, report(), DAY);
    expect(summary.levelAfter).toBeGreaterThanOrEqual(level);
    expect(summary.unlocks).toContainEqual({ id: 'speedster', name: 'Speedster', category: 'vehicle', reason: `Level ${level}` });
  });
});

describe('stored profiles', () => {
  it('keeps a stored class only when it is known and unlocked', () => {
    const level = VEHICLES['scrap-beast'].unlockLevel;
    expect(sanitizeProfile({ xp: xpForLevel(level), vehicle: 'scrap-beast' }).vehicle).toBe('scrap-beast');
    expect(sanitizeProfile({ xp: 0, vehicle: 'scrap-beast' }).vehicle).toBe('phantom');
    expect(sanitizeProfile({ xp: xpForLevel(level), vehicle: 'monster' }).vehicle).toBe('phantom');
    expect(sanitizeProfile({ xp: xpForLevel(level) }).vehicle).toBe('phantom');
  });

  it('survive a save and load unchanged', () => {
    const played = applyMatch(createProfile(), report({ rank: 1, won: true }, { wins: 1, eliminations: 3 }), DAY).profile;
    const bought = purchase({ ...played, coins: 900 }, 'mesh').profile;
    const p = equip(bought, 'mesh').profile;
    expect(sanitizeProfile(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('drop anything invalid or tampered with', () => {
    const p = sanitizeProfile({
      xp: -50,
      coins: 'lots',
      owned: ['mesh', 'razor', 'liquid-chrome', 'made-up', 'mesh'],
      equipped: { body: 'razor', wheels: 'mesh', paint: 'liquid-chrome', spoiler: 'jet-wing' },
      stats: { wins: Infinity, matches: 4, eliminations: -3 },
      achievements: ['champion', 'fake'],
      abilityKinds: ['shockwave', 'laser'],
      daily: { key: '2026-12-24', missions: [{ id: 'd-play', progress: 99, done: true }, { id: 'w-wins', progress: 0 }] },
    });
    expect(p.xp).toBe(0);
    expect(p.coins).toBe(0);
    // Only items that are for sale can be in the bought list.
    expect(p.owned).toEqual(['mesh']);
    expect(p.equipped).toEqual({ ...DEFAULT_LOOK, wheels: 'mesh' });
    expect(p.stats.wins).toBe(0);
    expect(p.stats.matches).toBe(4);
    expect(p.stats.eliminations).toBe(0);
    expect(p.achievements).toEqual(['champion']);
    expect(p.abilityKinds).toEqual(['shockwave']);
    expect(p.daily).toBeNull();
    expect(sanitizeProfile('garbage')).toEqual(createProfile());
  });
});

describe('a real match', () => {
  it('reports what the player did, and bots wear cosmetics', async () => {
    const s = await MatchSession.create({ seed: 21, difficulty: 'normal', playerIsBot: true, playerLook: { body: 'comet', wheels: 'junk' } });
    expect(s.participants[0].look).toEqual({ ...DEFAULT_LOOK, body: 'comet' });
    for (const p of s.participants.slice(1)) expect(sanitizeLook(p.look)).toEqual(p.look);
    expect(s.report()).toBeNull();
    while (s.match.state !== 'ended') s.step(null);
    const r = s.report();
    const standing = s.match.results.find((x) => x.id === PLAYER_ID);
    expect(r).toMatchObject({ mode: 'botBattle', difficulty: 'normal', players: 8, rank: standing.place, score: standing.score });
    expect(r.stats).toMatchObject({
      matches: 1, eliminations: standing.eliminations, deaths: standing.deaths, driftPoints: standing.driftPoints,
      wins: standing.place === 1 && standing.score > 0 ? 1 : 0, playTime: 180,
    });
    // A bot driving the player's kart uses abilities and picks things up.
    expect(r.stats.abilitiesUsed).toBeGreaterThan(0);
    expect(r.abilityKinds.length).toBeGreaterThan(0);
    expect(r.stats.capsules + r.stats.pods).toBeGreaterThan(0);
    const { profile } = applyMatch(createProfile(), r, DAY);
    expect(profile.stats.matches).toBe(1);
    expect(profile.xp).toBeGreaterThan(MATCH_REWARDS.xp.finish);
    s.dispose();
  }, 30_000);

  it('has no report in Free Drive', async () => {
    const s = await MatchSession.create({ mode: 'freeDrive', seed: 2 });
    for (let i = 0; i < 30; i++) s.step(null);
    expect(s.report()).toBeNull();
    s.dispose();
  });
});
