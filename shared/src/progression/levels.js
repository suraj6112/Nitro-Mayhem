import { LEVELS } from '../config/progression.js';

/** XP needed to go from `level` to the next one. */
export function xpToNext(level) {
  return LEVELS.base + LEVELS.perLevel * (level - 1);
}

/** Total XP at which `level` starts (level 1 starts at 0). */
export function xpForLevel(level) {
  let total = 0;
  for (let l = 1; l < Math.min(level, LEVELS.max); l++) total += xpToNext(l);
  return total;
}

/** Where a total XP amount sits: the level, XP into it, and XP the level needs (0 at max). */
export function levelInfo(xp) {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp || 0));
  while (level < LEVELS.max && rest >= xpToNext(level)) {
    rest -= xpToNext(level);
    level += 1;
  }
  const needed = level < LEVELS.max ? xpToNext(level) : 0;
  return { level, into: needed ? rest : 0, needed, max: level >= LEVELS.max };
}

export function levelForXp(xp) {
  return levelInfo(xp).level;
}
