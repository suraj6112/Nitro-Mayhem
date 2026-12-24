// Data-driven vehicle handling. Tune these numbers to change how a kart drives;
// the simulation code reads everything from here.
//
// Units: metres, seconds, kilograms, metres per second. Rates marked "/s" are
// exponential rates: a grip of 14 removes about 21% of sideways speed per 60 Hz step.

// Every class drives on the same model with its own numbers. Classes are different
// playstyles, not upgrades: what one gains (speed, armour, a hard ram) it pays for
// elsewhere (health, top speed, turning, drift charge). The headless balance test
// plays bot matches with every class to keep it that way.

const PHANTOM = {
  id: 'phantom',
  name: 'Phantom',
  vehicleClass: 'Phantom',
  description: 'Balanced all-rounder with razor-sharp handling and quick drift charge.',
  tagline: 'Best drifter. Good at everything.',
  // Player level that unlocks the class (1: from the start).
  unlockLevel: 1,
  // How the client draws it: size against the Phantom, extra parts, hover pods for wheels.
  model: { scale: 1, kit: 'phantom', hover: false },

  // Durability and contact damage. damageTaken multiplies every hit the kart takes;
  // ramDealt and ramTaken multiply kart-into-kart damage dealt and taken.
  combat: {
    health: 100,
    damageTaken: 1,
    ramDealt: 1,
    ramTaken: 1,
  },

  chassis: {
    halfExtents: [0.85, 0.32, 1.35],
    roundness: 0.12,
    mass: 220,
    centerOfMassY: -0.28,
    // Multiplies the box inertia. Higher pitch and roll inertia keeps the kart planted.
    inertiaScale: [1.8, 1.0, 1.8],
    friction: 0.08,
    restitution: 0.25,
    linearDamping: 0.04,
    angularDamping: 0.5,
    // Below 1 the kart falls slower: longer, floatier jumps.
    gravityScale: 1,
  },

  wheels: {
    radius: 0.36,
    width: 0.3,
    // Mount points in chassis space (forward is -Z).
    x: 0.8,
    y: 0.0,
    zFront: -0.92,
    zRear: 0.98,
  },

  suspension: {
    restLength: 0.42,
    stiffness: 7200,
    damping: 700,
    maxForce: 30000,
  },

  engine: {
    maxSpeed: 26,
    accel: 24,
    accelCurve: 0.7,
    brake: 40,
    reverseSpeed: 10,
    reverseAccel: 16,
    coastDrag: 4,
    overspeedDrag: 1.6,
    handbrakeDecel: 10,
    airThrust: 0.25,
  },

  steering: {
    maxYawRate: 2.7,
    fullAt: 7,
    highSpeedFactor: 0.52,
    response: 12,
    inputRate: 7,
    returnRate: 10,
    stalledPivotSpeed: 2.5,
    visualMaxAngle: 0.5,
  },

  grip: {
    lateral: 14,
    handbrake: 4,
    redirect: 0.15,
    downforce: 0.35,
  },

  drift: {
    minSpeed: 9,
    grip: 4.0,
    baseYawRate: 1.55,
    steerYawRate: 0.75,
    redirect: 0.6,
    minSteer: 0.3,
    // Seconds of charge needed for tiers 1, 2 and 3.
    tierCharge: [0.8, 1.7, 2.8],
    tierBoostTime: [0.45, 0.85, 1.35],
    tierNitro: [0.06, 0.12, 0.2],
    tierPoints: [100, 250, 500],
    comboWindow: 3,
    comboStep: 0.25,
    comboMax: 3,
    maxAirTime: 1.0,
  },

  nitro: {
    start: 0.6,
    drainPerSec: 0.33,
    regenPerSec: 0.035,
    minToActivate: 0.12,
    accel: 22,
    speedMultiplier: 1.35,
  },

  boost: {
    accel: 34,
    speedMultiplier: 1.45,
  },

  air: {
    levelStrength: 9,
    angularDamping: 2.2,
    maxAngularSpeed: 4,
    yawControl: 1.4,
    minAirTimeForLanding: 0.35,
  },

  impact: {
    // Impact speed (m/s of velocity change) that interrupts a drift.
    breakDrift: 3.2,
    cooldown: 0.25,
  },

  recovery: {
    flipDot: 0.35,
    flipTime: 1.3,
    manualMaxSpeed: 4,
    cooldown: 1.2,
    lift: 1.5,
  },
};

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** A deep copy of `base` with `over` merged in (arrays are replaced, not merged). */
function merge(base, over) {
  const out = {};
  for (const [k, v] of Object.entries(base)) out[k] = isObject(v) ? merge(v, {}) : Array.isArray(v) ? v.slice() : v;
  for (const [k, v] of Object.entries(over)) out[k] = isObject(v) && isObject(out[k]) ? merge(out[k], v) : v;
  return out;
}

/**
 * A class built from the Phantom: `scale` sizes the chassis and the wheel mounts
 * (the client draws the shell at the same scale), `driftCharge` multiplies the charge
 * time of every drift tier, and everything else overrides the Phantom's numbers.
 */
function derive({ scale = 1, driftCharge = 1, ...over }) {
  const cfg = merge(PHANTOM, over);
  cfg.chassis.halfExtents = PHANTOM.chassis.halfExtents.map((h) => h * scale);
  for (const k of ['x', 'zFront', 'zRear']) cfg.wheels[k] = PHANTOM.wheels[k] * scale;
  cfg.drift.tierCharge = PHANTOM.drift.tierCharge.map((t) => Math.round(t * driftCharge * 100) / 100);
  cfg.model = { ...cfg.model, scale };
  return cfg;
}

const SPEEDSTER = derive({
  id: 'speedster',
  name: 'Speedster',
  vehicleClass: 'Speedster',
  description: 'A light, low dart with the highest top speed in the arena. Fragile: hit and run.',
  tagline: 'Fastest kart. Breaks easily.',
  unlockLevel: 2,
  scale: 0.95,
  driftCharge: 1.05,
  model: { kit: 'speedster' },
  combat: { health: 94, ramDealt: 0.85, ramTaken: 1.05 },
  chassis: { mass: 185 },
  wheels: { radius: 0.33, width: 0.28 },
  suspension: { restLength: 0.38, stiffness: 6100, damping: 590, maxForce: 25000 },
  engine: { maxSpeed: 29.5, accel: 23.5 },
  steering: { maxYawRate: 2.6, highSpeedFactor: 0.5 },
  grip: { lateral: 13 },
});

const BULLDOZER = derive({
  id: 'bulldozer',
  name: 'Bulldozer',
  vehicleClass: 'Bulldozer',
  description: 'A heavy brute with a ram blade. Slow to get going, but every hit lands hard and it shrugs off rams.',
  tagline: 'Hardest hitter. Slow to start.',
  unlockLevel: 4,
  scale: 1.1,
  driftCharge: 1.25,
  model: { kit: 'bulldozer' },
  combat: { health: 120, ramDealt: 1.5, ramTaken: 0.7 },
  chassis: { mass: 300 },
  wheels: { radius: 0.4, width: 0.36 },
  suspension: { restLength: 0.44, stiffness: 9800, damping: 950, maxForce: 40000 },
  engine: { maxSpeed: 23.5, accel: 16.5, brake: 44 },
  steering: { maxYawRate: 2.3, highSpeedFactor: 0.5, response: 10 },
  grip: { lateral: 15 },
  drift: { baseYawRate: 1.4 },
});

const HOVER_RUNNER = derive({
  id: 'hover-runner',
  name: 'Hover Runner',
  vehicleClass: 'Hover Runner',
  description: 'Floats on four thrusters instead of wheels. Turns on a coin at any speed and glides further off jumps, but slides more.',
  tagline: 'Most agile. Floats and glides.',
  unlockLevel: 6,
  driftCharge: 1.15,
  model: { kit: 'hover', hover: true },
  combat: { health: 78 },
  chassis: { mass: 200, gravityScale: 0.85 },
  // The "wheels" are the thruster pads: the rays reach a little further, the pads are small.
  wheels: { radius: 0.18, width: 0.3 },
  suspension: { restLength: 0.7, stiffness: 5200, damping: 480, maxForce: 26000 },
  engine: { maxSpeed: 25, accel: 22, airThrust: 0.4 },
  steering: { maxYawRate: 2.85, highSpeedFactor: 0.62, response: 12.5, inputRate: 7.5 },
  grip: { lateral: 11, redirect: 0.3 },
  drift: { grip: 3.2, baseYawRate: 1.65 },
  air: { levelStrength: 11, yawControl: 2 },
});

const SCRAP_BEAST = derive({
  id: 'scrap-beast',
  name: 'Scrap Beast',
  vehicleClass: 'Scrap Beast',
  description: 'Bolted-together armour on monster tyres. Every hit hurts it less, and it pulls hard from a standstill.',
  tagline: 'Toughest armour. Huge pull.',
  unlockLevel: 9,
  scale: 1.05,
  driftCharge: 1.2,
  model: { kit: 'scrap' },
  combat: { health: 112, damageTaken: 0.9, ramDealt: 1.15 },
  chassis: { mass: 275 },
  wheels: { radius: 0.43, width: 0.38 },
  suspension: { restLength: 0.44, stiffness: 9000, damping: 870, maxForce: 37000 },
  engine: { maxSpeed: 24.5, accel: 30, accelCurve: 0.45 },
  steering: { maxYawRate: 2.45, highSpeedFactor: 0.5 },
  grip: { lateral: 15 },
});

const deepFreeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
  return Object.freeze(o);
};

export const VEHICLES = Object.freeze({
  phantom: deepFreeze(PHANTOM),
  speedster: deepFreeze(SPEEDSTER),
  bulldozer: deepFreeze(BULLDOZER),
  'hover-runner': deepFreeze(HOVER_RUNNER),
  'scrap-beast': deepFreeze(SCRAP_BEAST),
});

/** Every class in the order the garage shows them (by the level that unlocks them). */
export const VEHICLE_LIST = Object.freeze(Object.values(VEHICLES).sort((a, b) => a.unlockLevel - b.unlockLevel));
export const VEHICLE_IDS = Object.freeze(VEHICLE_LIST.map((v) => v.id));

export const DEFAULT_VEHICLE_ID = 'phantom';

export function getVehicleConfig(id) {
  const cfg = VEHICLES[id];
  if (!cfg) throw new Error(`Unknown vehicle "${id}"`);
  return cfg;
}

/** A known class id, or the default for anything else (saves, join options). */
export function sanitizeVehicleId(id) {
  return typeof id === 'string' && Object.hasOwn(VEHICLES, id) ? id : DEFAULT_VEHICLE_ID;
}

/** The raw numbers the garage compares, one per stat. */
function rawStats(cfg) {
  const s = cfg.steering;
  return {
    speed: cfg.engine.maxSpeed,
    accel: cfg.engine.accel * (1.3 - cfg.engine.accelCurve * 0.4),
    // Turn rate, how much of it is left at speed, and how well the tyres hold the line.
    handling: s.maxYawRate * (0.5 + s.highSpeedFactor) * Math.sqrt(cfg.grip.lateral / PHANTOM.grip.lateral),
    drift: 1 / cfg.drift.tierCharge[0],
    armor: cfg.combat.health / cfg.combat.damageTaken,
    ram: (cfg.chassis.mass / PHANTOM.chassis.mass) * cfg.combat.ramDealt / cfg.combat.ramTaken ** 0.5,
  };
}

export const VEHICLE_STATS = Object.freeze([
  { id: 'speed', label: 'Top speed' },
  { id: 'accel', label: 'Acceleration' },
  { id: 'handling', label: 'Handling' },
  { id: 'drift', label: 'Drift charge' },
  { id: 'armor', label: 'Armour' },
  { id: 'ram', label: 'Ram power' },
]);

const RAW = VEHICLE_LIST.map(rawStats);

/**
 * Ratings from 1 to 5 for the garage, measured against the other classes from the
 * real numbers above, so the bars never disagree with how a kart drives.
 */
export function vehicleRatings(id) {
  const mine = rawStats(getVehicleConfig(id));
  const out = {};
  for (const { id: stat } of VEHICLE_STATS) {
    const values = RAW.map((r) => r[stat]);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    out[stat] = hi - lo < 1e-9 ? 3 : 1 + Math.round(((mine[stat] - lo) / (hi - lo)) * 4);
  }
  return out;
}
