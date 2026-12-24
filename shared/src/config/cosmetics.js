// The cosmetic catalogue: every customization a player can earn in the garage.
//
// Cosmetics change how a kart looks, never how it drives: handling comes from the
// vehicle class (config/vehicles.js), so nothing here is pay-to-win. Every cosmetic fits
// every class. The data is plain (no three.js) so the
// future server can validate unlocks with the same rules the client shows.
//
// unlock: { type: 'default' }                     owned from the start
//         { type: 'level', level }                 owned once the player reaches the level
//         { type: 'coins', price, level? }         bought with coins (optionally from a level)
//         { type: 'achievement', achievement }     granted by an achievement
//
// Item ids are unique across the whole catalogue.

export const COSMETIC_CATEGORIES = Object.freeze([
  { id: 'body', name: 'Bodies', single: 'Body' },
  { id: 'paint', name: 'Paint', single: 'Paint' },
  { id: 'wheels', name: 'Wheels', single: 'Wheels' },
  { id: 'spoiler', name: 'Spoilers', single: 'Spoiler' },
  { id: 'decal', name: 'Decals', single: 'Decal' },
  { id: 'driver', name: 'Drivers', single: 'Driver' },
  { id: 'trail', name: 'Boost trails', single: 'Boost trail' },
  { id: 'wreck', name: 'Wrecks', single: 'Wreck effect' },
  { id: 'victory', name: 'Victory', single: 'Victory animation' },
]);

export const COSMETIC_CATEGORY_IDS = Object.freeze(COSMETIC_CATEGORIES.map((c) => c.id));

const free = { type: 'default' };
const level = (n) => ({ type: 'level', level: n });
const coins = (price, from = 1) => ({ type: 'coins', price, level: from });
const achievement = (id) => ({ type: 'achievement', achievement: id });

const ITEMS = [
  // --- Bodies: different shells over the class's chassis; they never change handling ---
  // The first body's id is 'phantom' (saved profiles use it); it is shown as Sharkfin so
  // it is not mixed up with the Phantom vehicle class.
  { id: 'phantom', category: 'body', name: 'Sharkfin', description: 'The sculpted original: sidepods, shark fin, low nose.', unlock: free },
  { id: 'razor', category: 'body', name: 'Razor', description: 'A flat, knife-edged wedge that looks fast standing still.', unlock: level(4) },
  { id: 'brawler', category: 'body', name: 'Brawler', description: 'Armoured slab sides, a bull bar and bolted plates.', unlock: coins(1200, 3) },
  { id: 'comet', category: 'body', name: 'Comet', description: 'A rounded retro bubble racer with a glass canopy.', unlock: coins(2000, 8) },

  // --- Paint: colour and finish ---
  { id: 'blaze', category: 'paint', name: 'Blaze Orange', color: '#ff6a1a', finish: 'gloss', unlock: free },
  { id: 'cyber-cyan', category: 'paint', name: 'Cyber Cyan', color: '#19c8ff', finish: 'gloss', unlock: level(2) },
  { id: 'hot-magenta', category: 'paint', name: 'Hot Magenta', color: '#ff2bb4', finish: 'gloss', unlock: coins(200) },
  { id: 'toxic-lime', category: 'paint', name: 'Toxic Lime', color: '#9dff2e', finish: 'gloss', unlock: coins(200) },
  { id: 'solar-yellow', category: 'paint', name: 'Solar Yellow', color: '#ffc21a', finish: 'gloss', unlock: coins(250) },
  { id: 'crimson', category: 'paint', name: 'Crimson Metal', color: '#e0213b', finish: 'metallic', unlock: coins(400, 2) },
  { id: 'ultra-violet', category: 'paint', name: 'Ultra Violet', color: '#7a4dff', finish: 'metallic', unlock: coins(400, 2) },
  { id: 'arctic', category: 'paint', name: 'Arctic White', color: '#e9eef8', finish: 'gloss', unlock: level(6) },
  { id: 'midnight', category: 'paint', name: 'Midnight Matte', color: '#25356e', finish: 'matte', unlock: coins(500, 4) },
  { id: 'stealth', category: 'paint', name: 'Stealth Black', color: '#262a35', finish: 'matte', unlock: coins(650, 8) },
  { id: 'neon-pulse', category: 'paint', name: 'Neon Pulse', color: '#19e3ff', finish: 'neon', unlock: level(20) },
  { id: 'gold-rush', category: 'paint', name: 'Gold Rush', color: '#e8b340', finish: 'chrome', unlock: achievement('ten-wins') },
  { id: 'liquid-chrome', category: 'paint', name: 'Liquid Chrome', color: '#d2dbea', finish: 'chrome', unlock: achievement('hard-boiled') },

  // --- Wheels: rim style and colours (the tyre size never changes) ---
  { id: 'strike', category: 'wheels', name: 'Strike', description: 'Five chrome spokes and a cyan hub.', style: 'spokes', rim: '#2a3150', spokes: '#b4bfd6', hub: '#19e3ff', unlock: free },
  { id: 'turbine', category: 'wheels', name: 'Turbine', description: 'Curved fan blades that blur at speed.', style: 'turbine', rim: '#1d2236', spokes: '#d9dee9', hub: '#ff7a1a', unlock: level(4) },
  { id: 'mesh', category: 'wheels', name: 'Mesh', description: 'Classic cross-lace mesh in gold.', style: 'mesh', rim: '#2a2418', spokes: '#e6b84a', hub: '#e6b84a', unlock: coins(300) },
  { id: 'tri-blade', category: 'wheels', name: 'Tri-Blade', description: 'Three wide blades on a black dish.', style: 'tri', rim: '#121520', spokes: '#ff2bb4', hub: '#ffffff', unlock: coins(450, 3) },
  { id: 'crawler', category: 'wheels', name: 'Crawler', description: 'Deep off-road tread on steel discs.', style: 'disc', rim: '#59606f', spokes: '#8e96a8', hub: '#ffc21a', tread: 'deep', unlock: coins(600, 5) },
  { id: 'neon-ring', category: 'wheels', name: 'Neon Ring', description: 'A glowing ring that traces every turn.', style: 'ring', rim: '#0d1020', spokes: '#19e3ff', hub: '#19e3ff', glow: true, unlock: level(12) },

  // --- Spoilers ---
  { id: 'twin-deck', category: 'spoiler', name: 'Twin Deck', description: 'Two-element wing on swan-neck struts.', unlock: free },
  { id: 'clean-tail', category: 'spoiler', name: 'Clean Tail', description: 'No wing at all: just the engine cover.', unlock: free },
  { id: 'ducktail', category: 'spoiler', name: 'Ducktail', description: 'A kicked-up lip that flows out of the body.', unlock: level(3) },
  { id: 'swan-neck', category: 'spoiler', name: 'Swan Neck', description: 'One tall, wide blade hung from above.', unlock: coins(350) },
  { id: 'fin-blade', category: 'spoiler', name: 'Fin Blade', description: 'A towering shark fin with a low winglet.', unlock: coins(500, 7) },
  { id: 'jet-wing', category: 'spoiler', name: 'Jet Wing', description: 'Wide wing with glowing thruster pods.', unlock: level(14) },

  // --- Decals: patterns painted on the shell ---
  { id: 'clean', category: 'decal', name: 'Clean', description: 'Paint only.', pattern: 'none', color: '#ffffff', unlock: free },
  { id: 'twin-stripes', category: 'decal', name: 'Twin Stripes', description: 'Racing stripes nose to tail.', pattern: 'stripes', color: '#f4f7ff', unlock: level(2) },
  { id: 'checker', category: 'decal', name: 'Checker', description: 'A chequered flag across the engine cover.', pattern: 'checker', color: '#10131c', unlock: coins(300) },
  { id: 'lightning', category: 'decal', name: 'Lightning', description: 'A bolt down each flank.', pattern: 'bolt', color: '#ffe14a', unlock: coins(350) },
  { id: 'hot-rod', category: 'decal', name: 'Hot Rod Flames', description: 'Flames licking back from the nose.', pattern: 'flames', color: '#ffb41f', unlock: coins(400, 3) },
  { id: 'claw-marks', category: 'decal', name: 'Claw Marks', description: 'Three slashes torn along the sides.', pattern: 'claws', color: '#10131c', unlock: coins(500, 9) },
  { id: 'circuitry', category: 'decal', name: 'Circuitry', description: 'Glowing circuit traces over the whole shell.', pattern: 'circuit', color: '#19e3ff', glow: true, unlock: level(10) },

  // --- Drivers: the robot in the seat ---
  { id: 'bolt', category: 'driver', name: 'Bolt', description: 'Round helmet, cyan visor, one bent antenna.', head: 'dome', body: '#c9d2e6', joint: '#333d5c', eye: '#19e3ff', unlock: free },
  { id: 'cyclops', category: 'driver', name: 'Cyclops', description: 'One huge eye that never blinks.', head: 'cyclops', body: '#e2e6ef', joint: '#2d3550', eye: '#ff3b6b', unlock: level(3) },
  { id: 'cubert', category: 'driver', name: 'Cubert', description: 'A boxy bot with antenna ears.', head: 'cube', body: '#ffcf3b', joint: '#3a2f14', eye: '#141a2c', unlock: coins(400) },
  { id: 'ace', category: 'driver', name: 'Ace', description: 'Old-school pilot helmet and big goggles.', head: 'ace', body: '#7c8db0', joint: '#22293d', eye: '#ffb347', unlock: coins(600, 6) },
  { id: 'grim', category: 'driver', name: 'Grim', description: 'Black chrome, red eyes, no mercy.', head: 'grim', body: '#2a2e3b', joint: '#11131a', eye: '#ff2020', unlock: coins(900, 11) },
  { id: 'monarch', category: 'driver', name: 'Monarch', description: 'Gold plating and a crown. Earned, never bought.', head: 'crown', body: '#e8c25a', joint: '#4a3a12', eye: '#19e3ff', unlock: achievement('mayhem-machine') },

  // --- Boost trails: exhaust flames for boosts and nitro ---
  { id: 'classic-fire', category: 'trail', name: 'Classic Fire', description: 'Orange boosts, cyan nitro.', boost: '#ff9933', nitro: '#73f2ff', unlock: free },
  { id: 'ion-blue', category: 'trail', name: 'Ion Blue', description: 'Electric blue with a white-hot core.', boost: '#4d8dff', nitro: '#d6f0ff', unlock: coins(250) },
  { id: 'toxic', category: 'trail', name: 'Toxic', description: 'Acid green that hisses.', boost: '#7dff2e', nitro: '#d4ff6a', unlock: coins(300) },
  { id: 'plasma-pink', category: 'trail', name: 'Plasma', description: 'Magenta and violet plasma.', boost: '#ff2bd6', nitro: '#a77bff', unlock: level(6) },
  { id: 'solar-gold', category: 'trail', name: 'Solar Gold', description: 'Molten gold sparks.', boost: '#ffc21a', nitro: '#fff1a6', unlock: coins(400, 4) },
  { id: 'spectrum', category: 'trail', name: 'Spectrum', description: 'Every colour at once.', boost: '#ff2bd6', nitro: '#19e3ff', rainbow: true, unlock: achievement('drift-king') },

  // --- Wreck effects: how the kart blows up ---
  { id: 'classic-blast', category: 'wreck', name: 'Classic Blast', description: 'Fire, smoke and flying panels.', style: 'blast', unlock: free },
  { id: 'confetti-pop', category: 'wreck', name: 'Confetti Pop', description: 'Goes out like a party.', style: 'confetti', unlock: coins(500, 2) },
  { id: 'plasma-nova', category: 'wreck', name: 'Plasma Nova', description: 'A violet energy flash and a ring of plasma.', style: 'plasma', unlock: level(7) },
  { id: 'pixel-shatter', category: 'wreck', name: 'Pixel Shatter', description: 'Breaks into neon pixels.', style: 'pixel', unlock: coins(700, 5) },
  { id: 'cryo-burst', category: 'wreck', name: 'Cryo Burst', description: 'Shatters like ice in a cold fog.', style: 'cryo', unlock: level(13) },

  // --- Victory animations: played by the winning kart on the results screen ---
  { id: 'spin-jump', category: 'victory', name: 'Spin Jump', description: 'A hop and a full spin.', style: 'spin', unlock: free },
  { id: 'wheelie', category: 'victory', name: 'Wheelie', description: 'Nose up, rear wheels screaming.', style: 'wheelie', unlock: level(4) },
  { id: 'hydraulics', category: 'victory', name: 'Hydraulics', description: 'Lowrider bounce, side to side.', style: 'bounce', unlock: coins(450, 3) },
  { id: 'donut', category: 'victory', name: 'Donut', description: 'Tight circles on the spot.', style: 'donut', unlock: coins(600, 9) },
  { id: 'backflip', category: 'victory', name: 'Backflip', description: 'A full backflip. Show-off.', style: 'flip', unlock: achievement('arena-legend') },
];

export const COSMETICS = Object.freeze(ITEMS.map((item) => Object.freeze({ ...item })));

const BY_ID = new Map(COSMETICS.map((item) => [item.id, item]));

export function getCosmetic(id) {
  return BY_ID.get(id) ?? null;
}

export function cosmeticsIn(category) {
  return COSMETICS.filter((item) => item.category === category);
}

/** The look every new player starts with: the first free item of each category. */
export const DEFAULT_LOOK = Object.freeze(Object.fromEntries(
  COSMETIC_CATEGORY_IDS.map((c) => [c, COSMETICS.find((item) => item.category === c && item.unlock.type === 'default').id]),
));

/** A complete, valid look: unknown or wrong-category ids fall back to the default. */
export function sanitizeLook(look) {
  const out = {};
  for (const c of COSMETIC_CATEGORY_IDS) {
    const item = getCosmetic(look?.[c]);
    out[c] = item && item.category === c ? item.id : DEFAULT_LOOK[c];
  }
  return out;
}

/**
 * A random look for a bot: shell, wheels, wing, decal, driver and effects from the whole
 * catalogue, so players see what can be earned. Bots keep their own roster paint.
 */
export function randomLook(rng) {
  const look = { ...DEFAULT_LOOK };
  for (const c of COSMETIC_CATEGORY_IDS) {
    if (c === 'paint') continue;
    const list = cosmeticsIn(c);
    look[c] = list[Math.floor(rng() * list.length)].id;
  }
  return look;
}
