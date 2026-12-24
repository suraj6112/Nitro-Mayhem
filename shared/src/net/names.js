// Guest names for online play: two words and a number, such as "NeonViper42".
//
// Players pick from generated names instead of typing their own, so no one sees an
// offensive name and the server can check every name against these lists.

export const NAME_ADJECTIVES = Object.freeze([
  'Turbo', 'Neon', 'Rapid', 'Lucky', 'Rogue', 'Crimson', 'Cosmic', 'Atomic', 'Wild', 'Silent',
  'Electric', 'Hyper', 'Iron', 'Golden', 'Shadow', 'Stellar', 'Frosty', 'Blazing', 'Sonic', 'Mega',
  'Swift', 'Lunar', 'Solar', 'Rusty', 'Nimble', 'Daring', 'Mighty', 'Pixel', 'Quantum', 'Fuzzy',
]);

export const NAME_NOUNS = Object.freeze([
  'Fox', 'Comet', 'Viper', 'Racer', 'Falcon', 'Panda', 'Tiger', 'Rocket', 'Shark', 'Wolf',
  'Hornet', 'Raven', 'Badger', 'Bison', 'Cobra', 'Gecko', 'Lynx', 'Otter', 'Mantis', 'Phoenix',
  'Dragon', 'Yeti', 'Koala', 'Moose', 'Piston', 'Gizmo', 'Bandit', 'Ranger', 'Drifter', 'Spark',
]);

const PATTERN = /^([A-Z][a-z]+)([A-Z][a-z]+)(\d{2})$/;

export function randomGuestName(rng = Math.random) {
  const a = NAME_ADJECTIVES[Math.floor(rng() * NAME_ADJECTIVES.length)];
  const n = NAME_NOUNS[Math.floor(rng() * NAME_NOUNS.length)];
  return `${a}${n}${10 + Math.floor(rng() * 90)}`;
}

/** True for names randomGuestName can make: a listed adjective, a listed noun and two digits. */
export function isGuestName(name) {
  if (typeof name !== 'string' || name.length > 24) return false;
  const m = PATTERN.exec(name);
  return !!m && NAME_ADJECTIVES.includes(m[1]) && NAME_NOUNS.includes(m[2]);
}
