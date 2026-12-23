// Combat, energy and respawn rules shared by every kart and every mode.
// Everything that decides damage, rewards or timing lives here so balance changes
// never need code changes.

export const COMBAT = Object.freeze({
  health: {
    max: 100,
    // Out of combat for this long, a kart slowly repairs itself.
    regenDelay: 6,
    regenPerSec: 5,
  },

  // Kart-into-kart hits. Damage = (closing speed - threshold) * perMs, capped.
  ram: {
    threshold: 7,
    perMs: 1.5,
    max: 22,
    // The kart that hit (the one moving into the other) takes this share.
    attackerShare: 0.25,
    // Extra damage when the hit lands with the attacker's nose.
    frontBonus: 1.2,
    pairCooldown: 0.6,
  },

  // Moving arena hazards (sliders, sweeper arms).
  hazard: {
    minImpact: 3,
    base: 6,
    perMs: 1.0,
    max: 18,
    cooldown: 1.0,
  },

  // A kill caused by a hazard or a fall is credited to the last kart that hit the victim.
  creditWindow: 6,
  // Damage that counts towards an assist when someone else lands the kill.
  assist: { window: 6, minDamage: 15 },

  respawn: {
    delay: 3,
    protection: 3,
    // Spawn points closer than this to a live enemy are avoided when possible.
    safeDistance: 22,
  },

  score: {
    elimination: 100,
    assist: 40,
  },

  energy: {
    max: 100,
    start: 50,
    // Paid when a drift is released, by tier, multiplied by the combo multiplier.
    driftTier: [10, 20, 32],
    // Clean landings: base + perAirSecond * air time, capped.
    landingMinAir: 0.6,
    landingBase: 6,
    landingPerAirSecond: 10,
    landingMax: 24,
    gate: 20,
    capsule: 20,
    // Dodging: a plasma orb passing close by, or a high-speed pass by an enemy kart.
    nearMissOrb: 7,
    nearMissPass: 6,
    nearMissPassSpeed: 14,
    nearMissPassDistance: 3.2,
    nearMissCooldown: 2,
    // Picking up an ability you already carry refunds this much energy instead.
    duplicateAbility: 20,
  },
});
