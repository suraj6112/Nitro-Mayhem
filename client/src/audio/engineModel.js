// Pure mapping from a kart's state to engine sound parameters. No Web Audio here,
// so the shape of the engine note can be unit tested in Node.

// Upshift speeds in m/s. The Phantom tops out at 26 m/s, about 37 m/s with nitro.
export const GEAR_SPEEDS = [0, 6, 12, 18, 24, 30, 40];

/** Gear index (0-based) for a forward speed. */
export function gearOf(speed) {
  const s = Math.abs(speed);
  for (let g = GEAR_SPEEDS.length - 2; g >= 0; g--) {
    if (s >= GEAR_SPEEDS[g]) return g;
  }
  return 0;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * Engine speed from 0 (idle) to 1 (red line). It climbs through each gear and drops
 * at every upshift, the saw-tooth that makes an engine read as "accelerating".
 * In the air the wheels are free, so the engine revs towards the throttle.
 */
export function engineRpm(speed, throttle, grounded) {
  const s = Math.abs(speed);
  const t = clamp01(Math.abs(throttle));
  const g = gearOf(s);
  const lo = GEAR_SPEEDS[g];
  const hi = GEAR_SPEEDS[g + 1];
  const frac = clamp01((s - lo) / (hi - lo));
  let rpm = g === 0 ? 0.16 + 0.62 * frac : 0.34 + 0.6 * frac;
  // Revving against the brakes or from a standstill.
  if (s < 1.5) rpm = Math.max(rpm, 0.16 + 0.34 * t);
  if (!grounded) rpm = Math.max(rpm, 0.5 + 0.45 * t);
  return clamp01(rpm);
}

/** Oscillator pitch, filter cutoff and loudness for the player's engine. */
export function engineParams({ speed, throttle, grounded = true, boosting = false }) {
  const t = clamp01(Math.abs(throttle));
  const rpm = engineRpm(speed, throttle, grounded);
  const boost = boosting ? 1 : 0;
  return {
    rpm,
    gear: gearOf(speed),
    freq: (44 + rpm * 150) * (1 + boost * 0.1),
    cutoff: 420 + rpm * 1700 + t * 1300 + boost * 1400,
    gain: 0.04 + rpm * 0.06 + t * 0.06 + boost * 0.03,
  };
}

/** Loudness of the tyre squeal for a drift or a hard slide. */
export function squealLevel({ drifting, slip, speed, grounded }) {
  if (!grounded || Math.abs(speed) < 4) return 0;
  const slide = clamp01((Math.abs(slip) - 0.18) / 0.5);
  return clamp01((drifting ? 0.55 : 0) + slide * 0.6) * clamp01(Math.abs(speed) / 14);
}

/** Simple distance falloff for positional sounds: 1 up close, about 0.2 at 28 m. */
export function distanceGain(distance, reference = 14) {
  const d = Math.max(0, distance) / reference;
  return 1 / (1 + d * d);
}

/** Stereo position from -1 (left) to 1 (right), softened so nothing is hard-panned. */
export function stereoPan(dx, dz, rightX, rightZ) {
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return 0;
  return Math.max(-1, Math.min(1, (dx * rightX + dz * rightZ) / d)) * 0.75;
}
