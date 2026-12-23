// The eight combat abilities. Each costs energy and has its own cooldown.
// `offensive` abilities end spawn protection when used.
// `counter` documents the intended counterplay, so balance changes keep one.

export const ABILITIES = Object.freeze({
  plasmaOrb: {
    id: 'plasmaOrb',
    name: 'Plasma Orb',
    description: 'Fires a slow, gently homing energy orb that bursts on impact.',
    counter: 'Slow enough to steer away from; blocked by Energy Shield; Phase Shift passes through it.',
    color: '#ff4fa3',
    cost: 20,
    cooldown: 4,
    offensive: true,
    speed: 30,
    // Adds part of the shooter's forward speed so the orb always leaves the kart.
    inheritSpeed: 0.5,
    lifetime: 3,
    hitRadius: 1.4,
    homingRate: 1.1,
    homingCone: 0.5,
    damage: 26,
    splashRadius: 5,
    splashDamage: 10,
    knockback: 9,
  },

  shockwave: {
    id: 'shockwave',
    name: 'Shockwave',
    description: 'Releases a ring of force that shoves every nearby kart away.',
    counter: 'Short range: keep your distance. Energy Shield absorbs it.',
    color: '#7ff3ff',
    cost: 30,
    cooldown: 7,
    offensive: true,
    radius: 12,
    push: 15,
    lift: 4,
    damageMax: 18,
    damageMin: 6,
  },

  magneticPulse: {
    id: 'magneticPulse',
    name: 'Magnetic Pulse',
    description: 'Drags nearby karts towards you and scrambles their steering.',
    counter: 'Leave the radius before it fires; shielded or phased karts are immune.',
    color: '#ff2bd6',
    cost: 30,
    cooldown: 9,
    offensive: true,
    radius: 15,
    pullSpeed: 11,
    scrambleTime: 1.4,
    damage: 8,
  },

  gravityFlip: {
    id: 'gravityFlip',
    name: 'Gravity Flip',
    description: 'Throws nearby karts into the air, where they cannot steer.',
    counter: 'Short range; karts self-level in the air and land on their wheels.',
    color: '#a066ff',
    cost: 35,
    cooldown: 10,
    offensive: true,
    radius: 11,
    launchSpeed: 10.5,
    spin: 2.2,
    damage: 12,
  },

  nitroRam: {
    id: 'nitroRam',
    name: 'Nitro Ram',
    description: 'A burst of overdrive. Collisions hurt far more and you shrug off ram damage.',
    counter: 'Fast but straight: sidestep it, or block it with Energy Shield.',
    color: '#ff7a1a',
    cost: 25,
    cooldown: 9,
    offensive: true,
    duration: 2.6,
    speedMultiplier: 1.6,
    accel: 42,
    // Ram damage is multiplied, never below minDamage, and lands from a lower closing speed.
    damageMultiplier: 1.7,
    minDamage: 22,
    minClosingSpeed: 3,
    knockback: 8,
  },

  electricTrail: {
    id: 'electricTrail',
    name: 'Electric Trail',
    description: 'Leaves a crackling trail that slows and zaps karts driving through it.',
    counter: 'Visible on the ground: drive around it or jump over it.',
    color: '#b6ff3b',
    cost: 25,
    cooldown: 11,
    offensive: true,
    duration: 4,
    segmentInterval: 0.1,
    segmentLife: 5,
    width: 2.4,
    slowFactor: 0.55,
    slowTime: 1.5,
    damagePerHit: 5,
    hitInterval: 0.5,
  },

  phaseShift: {
    id: 'phaseShift',
    name: 'Phase Shift',
    description: 'Shift out of phase: pass through karts, barriers and hazards, untouchable.',
    counter: 'Short, and you cannot hurt anyone while phased.',
    color: '#19e3ff',
    cost: 25,
    cooldown: 12,
    offensive: false,
    duration: 2.5,
  },

  energyShield: {
    id: 'energyShield',
    name: 'Energy Shield',
    description: 'A protective bubble that absorbs damage and blocks pulls, slows and launches.',
    counter: 'Absorbs a limited amount, then breaks; it does not stop you being rammed around.',
    color: '#4fd8ff',
    cost: 25,
    cooldown: 12,
    offensive: false,
    duration: 4.5,
    absorb: 45,
  },
});

export const ABILITY_IDS = Object.freeze(Object.keys(ABILITIES));

/** Every kart starts with the orb plus one random ability; pods add more. */
export const LOADOUT = Object.freeze({
  slots: 3,
  starting: ['plasmaOrb'],
  randomExtra: 1,
});

export function getAbility(id) {
  const ability = ABILITIES[id];
  if (!ability) throw new Error(`Unknown ability "${id}"`);
  return ability;
}
