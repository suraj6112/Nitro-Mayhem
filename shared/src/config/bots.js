// Bot difficulty and personality. Difficulty sets how well a bot drives and aims;
// personality sets what it wants to do. Every bot is shown with a BOT tag: bots are
// never presented as real players.

export const BOT_DIFFICULTY = Object.freeze({
  easy: {
    id: 'easy',
    name: 'Easy',
    // Seconds between decisions (randomised by +-25%).
    reaction: 0.75,
    steerGain: 1.6,
    steerNoise: 0.22,
    throttle: 0.82,
    // Extra angle (radians) a bot accepts when aiming abilities, and how often it acts on a chance.
    aimError: 0.3,
    abilityChance: 0.35,
    driftSkill: 0.2,
    nitroUse: 0.35,
    // How far ahead it aims at a moving target, as a fraction of the ideal lead.
    lead: 0,
    awareness: 40,
    // How many bots the director keeps sent after the human player.
    pressure: 1,
  },
  normal: {
    id: 'normal',
    name: 'Normal',
    reaction: 0.4,
    steerGain: 2.1,
    steerNoise: 0.08,
    throttle: 0.94,
    aimError: 0.15,
    abilityChance: 0.65,
    driftSkill: 0.6,
    nitroUse: 0.7,
    lead: 0.5,
    awareness: 60,
    pressure: 2,
  },
  hard: {
    id: 'hard',
    name: 'Hard',
    reaction: 0.2,
    steerGain: 2.5,
    steerNoise: 0.02,
    throttle: 1,
    aimError: 0.06,
    abilityChance: 0.9,
    driftSkill: 0.9,
    nitroUse: 0.9,
    lead: 1,
    awareness: 90,
    pressure: 3,
  },
});

export const BOT_DIFFICULTY_IDS = Object.freeze(Object.keys(BOT_DIFFICULTY));
export const DEFAULT_BOT_DIFFICULTY = 'normal';

// aggression: how readily it picks a fight. collect: how much it values pickups.
// fleeHealth: health (percent of the class maximum) below which it disengages.
// weakBias: preference for hurt targets. ramBias: likes to close in and hit.
// stunts: takes jumps and gates when roaming. vehicles: the classes it likes to drive.
export const BOT_PERSONALITIES = Object.freeze({
  brawler: { id: 'brawler', aggression: 0.95, collect: 0.3, fleeHealth: 15, weakBias: 0.2, ramBias: 0.9, stunts: 0.2, vehicles: ['bulldozer', 'scrap-beast'] },
  hunter: { id: 'hunter', aggression: 0.85, collect: 0.4, fleeHealth: 25, weakBias: 0.9, ramBias: 0.3, stunts: 0.2, vehicles: ['phantom', 'speedster'] },
  collector: { id: 'collector', aggression: 0.45, collect: 0.95, fleeHealth: 40, weakBias: 0.5, ramBias: 0.2, stunts: 0.4, vehicles: ['speedster', 'hover-runner'] },
  stuntman: { id: 'stuntman', aggression: 0.6, collect: 0.5, fleeHealth: 30, weakBias: 0.3, ramBias: 0.4, stunts: 0.95, vehicles: ['hover-runner', 'speedster'] },
  trickster: { id: 'trickster', aggression: 0.65, collect: 0.6, fleeHealth: 35, weakBias: 0.6, ramBias: 0.3, stunts: 0.5, vehicles: ['hover-runner', 'phantom'] },
  tank: { id: 'tank', aggression: 0.75, collect: 0.4, fleeHealth: 5, weakBias: 0.2, ramBias: 0.7, stunts: 0.1, vehicles: ['scrap-beast', 'bulldozer'] },
});

// A bot drives one of its personality's favourite classes this often, else any class.
const FAVOURITE_CHANCE = 0.75;

/** The class a bot drives this match, from its personality and a random generator. */
export function pickBotVehicle(personality, rng, all) {
  const likes = BOT_PERSONALITIES[personality]?.vehicles ?? [];
  const pool = likes.length && rng() < FAVOURITE_CHANCE ? likes : all;
  return pool[Math.floor(rng() * pool.length)];
}

// Original robot names and paint jobs. The match picks seven at random.
export const BOT_ROSTER = Object.freeze([
  { name: 'Rivet', personality: 'brawler', paint: '#2fd6ff' },
  { name: 'Glitch', personality: 'trickster', paint: '#b6ff3b' },
  { name: 'Sprocket', personality: 'collector', paint: '#ffd23b' },
  { name: 'Volt-9', personality: 'hunter', paint: '#ff3b6b' },
  { name: 'Torque', personality: 'tank', paint: '#8a7bff' },
  { name: 'Pixel', personality: 'stuntman', paint: '#3bffb0' },
  { name: 'Nova', personality: 'hunter', paint: '#ff8de0' },
  { name: 'Cog', personality: 'brawler', paint: '#e8ecff' },
  { name: 'Fuse', personality: 'trickster', paint: '#d01cff' },
  { name: 'Ziggy', personality: 'stuntman', paint: '#5a8bff' },
]);

export const PLAYER_PAINT = '#ff6a1a';
