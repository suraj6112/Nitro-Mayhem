import { ABILITY_IDS } from '../config/abilities.js';
import {
  COSMETICS, COSMETIC_CATEGORY_IDS, DEFAULT_LOOK, getCosmetic, sanitizeLook,
} from '../config/cosmetics.js';
import {
  ACHIEVEMENTS, DAILY_MISSIONS, LEVELS, MATCH_REWARDS, MATCH_STATS, MISSIONS_PER_PERIOD, RECORDS, WEEKLY_MISSIONS,
} from '../config/progression.js';
import { VEHICLE_LIST, DEFAULT_VEHICLE_ID, VEHICLES, sanitizeVehicleId } from '../config/vehicles.js';
import { seededRandom } from '../math.js';
import { levelForXp, xpForLevel } from './levels.js';

// A player's progression: XP, coins, owned and equipped cosmetics, the vehicle class
// they drive, lifetime stats, personal records, missions and achievements. Every function here is pure: it returns a
// new profile and never changes the one it was given.

export const PROFILE_VERSION = 1;
const MAX_COINS = 99_999_999;
const PROFILE_STATS = [...MATCH_STATS, 'dailyDone', 'weeklyDone'];
const MISSION_POOLS = { daily: DAILY_MISSIONS, weekly: WEEKLY_MISSIONS };
const MISSION_BY_ID = new Map([...DAILY_MISSIONS, ...WEEKLY_MISSIONS].map((m) => [m.id, m]));
const ACHIEVEMENT_BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));
const ORDINALS = ['1st', '2nd', '3rd', '4th'];

const zeroes = (keys) => Object.fromEntries(keys.map((k) => [k, 0]));
const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export function createProfile() {
  return {
    version: PROFILE_VERSION,
    xp: 0,
    coins: 0,
    owned: [],
    equipped: { ...DEFAULT_LOOK },
    vehicle: DEFAULT_VEHICLE_ID,
    stats: zeroes(PROFILE_STATS),
    records: zeroes(RECORDS.map((r) => r.id)),
    abilityKinds: [],
    achievements: [],
    daily: null,
    weekly: null,
  };
}

// ------------------------------------------------------------------ periods

const pad = (n) => String(n).padStart(2, '0');

/** The local calendar day, e.g. "2026-12-24". Daily missions change when it does. */
export function dayKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The local ISO week, e.g. "2026-W52" (weeks start on Monday). */
export function weekKey(date) {
  // Local calendar date, counted in UTC so daylight-saving changes cannot shift it.
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const weekday = d.getUTCDay() || 7; // Monday 1 … Sunday 7
  d.setUTCDate(d.getUTCDate() + 4 - weekday); // the Thursday of this week decides the year
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${pad(week)}`;
}

/** When the current daily and weekly missions end (local midnight, Monday midnight). */
export function periodEnds(now) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const weekday = (now.getDay() + 6) % 7;
  const week = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7 - weekday);
  return { daily: day, weekly: week };
}

function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** The missions of one period: the same key always draws the same three. */
export function drawMissions(kind, key) {
  const pool = MISSION_POOLS[kind];
  const rng = seededRandom(hashString(`${kind}:${key}`));
  const order = pool.map((m) => ({ m, r: rng() })).sort((a, b) => a.r - b.r);
  return { key, missions: order.slice(0, MISSIONS_PER_PERIOD).map(({ m }) => ({ id: m.id, progress: 0, done: false })) };
}

/** Draws new daily or weekly missions when their period has changed. */
export function refreshMissions(profile, now) {
  const day = dayKey(now);
  const week = weekKey(now);
  const daily = profile.daily?.key === day ? profile.daily : drawMissions('daily', day);
  const weekly = profile.weekly?.key === week ? profile.weekly : drawMissions('weekly', week);
  if (daily === profile.daily && weekly === profile.weekly) return profile;
  return { ...profile, daily, weekly };
}

export function missionDef(id) {
  return MISSION_BY_ID.get(id) ?? null;
}

// ------------------------------------------------------------------ ownership

export function profileLevel(profile) {
  return levelForXp(profile.xp);
}

/** Whether the player owns an item: free, reached its level, bought it, or earned it. */
export function isOwned(profile, item) {
  if (!item) return false;
  switch (item.unlock.type) {
    case 'default':
      return true;
    case 'level':
      return profileLevel(profile) >= item.unlock.level;
    case 'coins':
      return profile.owned.includes(item.id);
    case 'achievement':
      return profile.achievements.includes(item.unlock.achievement);
    default:
      return false;
  }
}

export function ownedCount(profile) {
  return COSMETICS.filter((item) => isOwned(profile, item)).length;
}

/** The value an achievement measures, read from the profile. */
export function achievementValue(profile, achievement) {
  const [source, key] = achievement.source.split('.');
  switch (source) {
    case 'stats':
      return profile.stats[key] ?? 0;
    case 'records':
      return profile.records[key] ?? 0;
    case 'level':
      return profileLevel(profile);
    case 'owned':
      return ownedCount(profile);
    case 'abilityKinds':
      return profile.abilityKinds.length;
    default:
      return 0;
  }
}

/** Unlocks every achievement whose target is now met, paying its coins. */
export function checkAchievements(profile) {
  let p = profile;
  const unlocked = [];
  // Twice: an achievement's item can complete the Collector achievement.
  for (let pass = 0; pass < 2; pass++) {
    for (const a of ACHIEVEMENTS) {
      if (p.achievements.includes(a.id) || achievementValue(p, a) < a.target) continue;
      p = { ...p, achievements: [...p.achievements, a.id], coins: Math.min(MAX_COINS, p.coins + a.coins) };
      unlocked.push({ id: a.id, name: a.name, description: a.description, coins: a.coins, item: a.item ?? null });
    }
  }
  return { profile: p, unlocked };
}

/** Buys a coin item. Returns { ok, profile, reason, achievements }. */
export function purchase(profile, itemId) {
  const item = getCosmetic(itemId);
  if (!item) return { ok: false, profile, reason: 'unknown' };
  if (isOwned(profile, item)) return { ok: false, profile, reason: 'owned' };
  if (item.unlock.type !== 'coins') return { ok: false, profile, reason: 'not-for-sale' };
  if (profileLevel(profile) < (item.unlock.level ?? 1)) return { ok: false, profile, reason: 'level' };
  if (profile.coins < item.unlock.price) return { ok: false, profile, reason: 'coins' };
  const bought = { ...profile, coins: profile.coins - item.unlock.price, owned: [...profile.owned, item.id] };
  const { profile: next, unlocked } = checkAchievements(bought);
  return { ok: true, profile: next, reason: null, achievements: unlocked };
}

/** Puts on an owned item. Returns { ok, profile, reason }. */
export function equip(profile, itemId) {
  const item = getCosmetic(itemId);
  if (!item) return { ok: false, profile, reason: 'unknown' };
  if (!isOwned(profile, item)) return { ok: false, profile, reason: 'locked' };
  if (profile.equipped[item.category] === item.id) return { ok: true, profile, reason: null };
  return { ok: true, profile: { ...profile, equipped: { ...profile.equipped, [item.category]: item.id } }, reason: null };
}

/** Whether the player's level has unlocked a vehicle class. */
export function isVehicleUnlocked(profile, id) {
  const cfg = Object.hasOwn(VEHICLES, id) ? VEHICLES[id] : null;
  return !!cfg && profileLevel(profile) >= cfg.unlockLevel;
}

/** Picks the class the player drives. Returns { ok, profile, reason }. */
export function selectVehicle(profile, id) {
  if (!Object.hasOwn(VEHICLES, id)) return { ok: false, profile, reason: 'unknown' };
  if (!isVehicleUnlocked(profile, id)) return { ok: false, profile, reason: 'level' };
  if (profile.vehicle === id) return { ok: true, profile, reason: null };
  return { ok: true, profile: { ...profile, vehicle: id }, reason: null };
}

// ------------------------------------------------------------------ match rewards

/** XP and coins for one finished match, as labelled parts that add up to the totals. */
export function matchRewards(report) {
  const X = MATCH_REWARDS.xp;
  const C = MATCH_REWARDS.coins;
  const s = report.stats;
  const place = Math.min(report.rank, X.placement.length) - 1;
  const placeLabel = report.rank <= ORDINALS.length ? `${ORDINALS[report.rank - 1]} place` : 'Placement';
  const xp = [
    { label: 'Match finished', amount: X.finish },
    { label: `Takedowns × ${s.eliminations}`, amount: s.eliminations * X.elimination },
    { label: `Assists × ${s.assists}`, amount: s.assists * X.assist },
    { label: 'Damage dealt', amount: Math.min(X.damageCap, Math.floor(s.damage / X.damagePer)) },
    { label: 'Drifting', amount: Math.min(X.driftCap, Math.floor(s.driftPoints / X.driftPer)) },
    { label: placeLabel, amount: X.placement[place] },
  ].filter((p) => p.amount > 0);
  const coins = [
    { label: 'Match finished', amount: C.finish },
    { label: `Takedowns × ${s.eliminations}`, amount: s.eliminations * C.elimination },
    { label: `Assists × ${s.assists}`, amount: s.assists * C.assist },
    { label: placeLabel, amount: C.placement[place] },
  ].filter((p) => p.amount > 0);
  const mult = MATCH_REWARDS.difficulty[report.difficulty] ?? 1;
  if (mult !== 1) {
    const label = `${report.difficulty[0].toUpperCase()}${report.difficulty.slice(1)} bots × ${mult}`;
    const sum = (parts) => parts.reduce((t, p) => t + p.amount, 0);
    xp.push({ label, amount: Math.round(sum(xp) * (mult - 1)) });
    coins.push({ label, amount: Math.round(sum(coins) * (mult - 1)) });
  }
  return { xp, coins };
}

const total = (parts) => parts.reduce((t, p) => t + p.amount, 0);

/**
 * Adds a finished match to the profile. Returns the new profile and a summary of
 * everything earned: XP and coins (with their parts), levels gained, mission progress,
 * achievements, new personal records and cosmetics unlocked by level.
 */
export function applyMatch(profile, report, now = new Date()) {
  let p = refreshMissions(profile, now);
  const levelBefore = profileLevel(p);
  const xpBefore = p.xp;
  const rewards = matchRewards(report);
  const xpParts = [...rewards.xp];
  const coinParts = [...rewards.coins];

  // Lifetime stats, abilities used and personal records.
  const stats = { ...p.stats };
  for (const k of MATCH_STATS) stats[k] = (stats[k] ?? 0) + count(report.stats[k]);
  const abilityKinds = [...new Set([...p.abilityKinds, ...report.abilityKinds.filter((id) => ABILITY_IDS.includes(id))])];
  const matchRecords = {
    score: report.score,
    eliminations: report.stats.eliminations,
    damage: report.stats.damage,
    driftPoints: report.stats.driftPoints,
    bestStreak: report.bestStreak,
    bestDrift: report.bestDrift,
    longestAir: report.longestAir,
  };
  const records = { ...p.records };
  const newRecords = [];
  for (const r of RECORDS) {
    const value = count(matchRecords[r.id]);
    if (value > records[r.id]) {
      // The first value of a record is not news; beating one is.
      if (records[r.id] > 0) newRecords.push({ id: r.id, label: r.label, value, previous: records[r.id] });
      records[r.id] = value;
    }
  }

  // Missions: add this match's stats to every open mission.
  const missions = [];
  const advance = (period, kind) => ({
    ...period,
    missions: period.missions.map((m) => {
      const def = MISSION_BY_ID.get(m.id);
      if (!def) return m;
      const before = m.progress;
      const progress = m.done ? m.progress : Math.min(def.target, m.progress + count(report.stats[def.stat]));
      const justDone = !m.done && progress >= def.target;
      if (justDone) {
        xpParts.push({ label: `${kind === 'daily' ? 'Daily' : 'Weekly'}: ${def.text}`, amount: def.xp });
        coinParts.push({ label: `${kind === 'daily' ? 'Daily' : 'Weekly'}: ${def.text}`, amount: def.coins });
        stats[kind === 'daily' ? 'dailyDone' : 'weeklyDone'] += 1;
      }
      missions.push({
        id: m.id, kind, text: def.text, target: def.target, before, progress, done: m.done || justDone, justDone,
        xp: def.xp, coins: def.coins,
      });
      return { ...m, progress, done: m.done || justDone };
    }),
  });
  const daily = advance(p.daily, 'daily');
  const weekly = advance(p.weekly, 'weekly');

  const xpGained = total(xpParts);
  const coinsGained = total(coinParts);
  const maxXp = xpForLevel(LEVELS.max);
  p = {
    ...p,
    xp: Math.min(maxXp, p.xp + xpGained),
    coins: Math.min(MAX_COINS, p.coins + coinsGained),
    stats,
    records,
    abilityKinds,
    daily,
    weekly,
  };
  const levelAfter = profileLevel(p);
  const { profile: withAchievements, unlocked } = checkAchievements(p);
  p = withAchievements;
  for (const a of unlocked) coinParts.push({ label: `Achievement: ${a.name}`, amount: a.coins });

  const reached = (level) => level > levelBefore && level <= levelAfter;
  const unlocks = VEHICLE_LIST
    .filter((v) => reached(v.unlockLevel))
    .map((v) => ({ id: v.id, name: v.name, category: 'vehicle', reason: `Level ${v.unlockLevel}` }));
  for (const item of COSMETICS) {
    if (item.unlock.type === 'level' && reached(item.unlock.level)) {
      unlocks.push({ id: item.id, name: item.name, category: item.category, reason: `Level ${item.unlock.level}` });
    }
  }
  for (const a of unlocked) {
    const item = a.item ? getCosmetic(a.item) : null;
    if (item) unlocks.push({ id: item.id, name: item.name, category: item.category, reason: a.name });
  }

  return {
    profile: p,
    summary: {
      xp: { total: xpGained, parts: xpParts, before: xpBefore, after: p.xp },
      coins: { total: total(coinParts), parts: coinParts, before: profile.coins, after: p.coins },
      levelBefore,
      levelAfter,
      missions,
      achievements: unlocked,
      records: newRecords,
      unlocks,
    },
  };
}

// ------------------------------------------------------------------ storage

const int = (v, max = Number.MAX_SAFE_INTEGER) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

function sanitizePeriod(raw, kind) {
  if (!raw || typeof raw.key !== 'string' || !Array.isArray(raw.missions)) return null;
  const pool = new Set(MISSION_POOLS[kind].map((m) => m.id));
  const seen = new Set();
  const missions = [];
  for (const m of raw.missions) {
    if (!m || !pool.has(m.id) || seen.has(m.id)) return null;
    seen.add(m.id);
    const def = MISSION_BY_ID.get(m.id);
    const progress = Math.min(def.target, num(m.progress));
    missions.push({ id: m.id, progress, done: m.done === true && progress >= def.target });
  }
  return missions.length === MISSIONS_PER_PERIOD ? { key: raw.key.slice(0, 16), missions } : null;
}

/**
 * Rebuilds a profile from stored data, keeping only what is valid: known items and
 * achievements, non-negative whole numbers, equipped items the player owns, and a
 * vehicle class the player has unlocked.
 */
export function sanitizeProfile(raw) {
  const base = createProfile();
  if (!raw || typeof raw !== 'object') return base;
  const forSale = new Set(COSMETICS.filter((i) => i.unlock.type === 'coins').map((i) => i.id));
  const p = {
    ...base,
    xp: int(raw.xp, xpForLevel(LEVELS.max)),
    coins: int(raw.coins, MAX_COINS),
    owned: [...new Set(Array.isArray(raw.owned) ? raw.owned.filter((id) => forSale.has(id)) : [])],
    stats: Object.fromEntries(PROFILE_STATS.map((k) => [k, num(raw.stats?.[k])])),
    records: Object.fromEntries(RECORDS.map((r) => [r.id, num(raw.records?.[r.id])])),
    abilityKinds: [...new Set(Array.isArray(raw.abilityKinds) ? raw.abilityKinds.filter((id) => ABILITY_IDS.includes(id)) : [])],
    achievements: [...new Set(Array.isArray(raw.achievements) ? raw.achievements.filter((id) => ACHIEVEMENT_BY_ID.has(id)) : [])],
    daily: sanitizePeriod(raw.daily, 'daily'),
    weekly: sanitizePeriod(raw.weekly, 'weekly'),
  };
  const look = sanitizeLook(raw.equipped);
  for (const c of COSMETIC_CATEGORY_IDS) {
    if (!isOwned(p, getCosmetic(look[c]))) look[c] = DEFAULT_LOOK[c];
  }
  p.equipped = look;
  const vehicle = sanitizeVehicleId(raw.vehicle);
  p.vehicle = isVehicleUnlocked(p, vehicle) ? vehicle : DEFAULT_VEHICLE_ID;
  return p;
}
