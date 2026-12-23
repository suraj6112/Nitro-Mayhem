// Data-driven vehicle handling. Tune these numbers to change how a kart drives;
// the simulation code reads everything from here.
//
// Units: metres, seconds, kilograms, metres per second. Rates marked "/s" are
// exponential rates: a grip of 14 removes about 21% of sideways speed per 60 Hz step.

const PHANTOM = {
  id: 'phantom',
  name: 'Phantom',
  vehicleClass: 'Phantom',
  description: 'Balanced all-rounder with razor-sharp handling and quick drift charge.',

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

export const VEHICLES = Object.freeze({
  phantom: PHANTOM,
});

export const DEFAULT_VEHICLE_ID = 'phantom';

export function getVehicleConfig(id) {
  const cfg = VEHICLES[id];
  if (!cfg) throw new Error(`Unknown vehicle "${id}"`);
  return cfg;
}
