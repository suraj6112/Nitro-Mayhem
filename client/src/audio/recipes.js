// Synthesized sound effects. Each recipe builds a short Web Audio graph into `out`,
// starting at time `t`, and returns how long it lasts. `a` is the AudioEngine, which
// provides the shared noise buffer and small helpers. All sounds are original.

/** An oscillator note with an attack-decay envelope, an optional pitch glide and filter. */
function tone(a, out, t, {
  type = 'sine', freq, to = null, glide = 0.1, attack = 0.005, decay = 0.2, peak = 0.3, detune = 0,
  filter = null, cutoff = 2000, q = 1,
}) {
  const o = a.osc(type, freq);
  if (detune) o.detune.value = detune;
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + glide);
  const g = a.gain();
  a.envelope(g.gain, t, attack, peak, decay);
  if (filter) o.connect(a.filter(filter, cutoff, q)).connect(g);
  else o.connect(g);
  g.connect(out);
  o.start(t);
  o.stop(t + attack + decay + 0.05);
  return attack + decay;
}

/** Filtered noise with an envelope and an optional filter sweep. */
function noise(a, out, t, {
  type = 'lowpass', freq = 1000, to = null, glide = 0.2, q = 1, attack = 0.002, decay = 0.2, peak = 0.3,
}) {
  const s = a.noiseSource();
  const f = a.filter(type, freq, q);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + glide);
  const g = a.gain();
  a.envelope(g.gain, t, attack, peak, decay);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 0.5);
  s.stop(t + attack + decay + 0.05);
  return attack + decay;
}

/** Quick notes one after another. */
function arpeggio(a, out, t, freqs, step, opts) {
  let end = 0;
  freqs.forEach((freq, i) => {
    end = Math.max(end, i * step + tone(a, out, t + i * step, { ...opts, freq }));
  });
  return end;
}

/** Short random clicks of bright noise: electric crackle. */
function crackle(a, out, t, count, span, peak = 0.2) {
  for (let i = 0; i < count; i++) {
    const at = t + Math.random() * span;
    noise(a, out, at, { type: 'highpass', freq: 3000 + Math.random() * 3000, decay: 0.015 + Math.random() * 0.03, peak: peak * (0.5 + Math.random() * 0.5) });
  }
  return span + 0.05;
}

let distortion = null;
function distortionCurve() {
  if (distortion) return distortion;
  distortion = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * 2 - 1;
    distortion[i] = Math.tanh(x * 3.2);
  }
  return distortion;
}

export const RECIPES = {
  // --------------------------------------------------------------- interface
  uiHover: (a, o, t) => tone(a, o, t, { freq: 1750, attack: 0.002, decay: 0.045, peak: 0.07 }),
  uiClick: (a, o, t) => Math.max(
    tone(a, o, t, { type: 'square', freq: 620, to: 1240, glide: 0.05, decay: 0.09, peak: 0.09, filter: 'lowpass', cutoff: 3500 }),
    noise(a, o, t, { type: 'highpass', freq: 4000, decay: 0.03, peak: 0.06 }),
  ),
  uiBack: (a, o, t) => tone(a, o, t, { type: 'square', freq: 700, to: 420, glide: 0.06, decay: 0.09, peak: 0.08, filter: 'lowpass', cutoff: 3000 }),
  countdown: (a, o, t) => Math.max(
    tone(a, o, t, { type: 'square', freq: 660, decay: 0.24, peak: 0.13, filter: 'lowpass', cutoff: 2600 }),
    tone(a, o, t, { type: 'triangle', freq: 1320, decay: 0.2, peak: 0.08 }),
  ),
  go: (a, o, t) => Math.max(
    arpeggio(a, o, t, [880, 1109, 1319], 0, { type: 'square', decay: 0.7, peak: 0.07, filter: 'lowpass', cutoff: 3200 }),
    tone(a, o, t, { type: 'triangle', freq: 1760, decay: 0.6, peak: 0.1 }),
    noise(a, o, t, { type: 'bandpass', freq: 600, to: 4000, glide: 0.3, q: 1.5, decay: 0.45, peak: 0.2 }),
  ),
  finalTick: (a, o, t) => tone(a, o, t, { type: 'triangle', freq: 990, decay: 0.14, peak: 0.18 }),
  // The stadium crowd: noise through vowel-like bands swells in and dies away, with a
  // few whistles on top. `amount` (0 to 1) is how big the moment was.
  crowd: (a, o, t, { amount = 1 }) => {
    let end = 0;
    for (const [freq, q, peak] of [[430, 1.3, 0.24], [980, 1.8, 0.17], [2400, 2.4, 0.08]]) {
      end = Math.max(end, noise(a, o, t, { type: 'bandpass', freq, to: freq * 1.18, glide: 0.45, q, attack: 0.2, decay: 0.75 + amount * 0.35, peak: peak * amount }));
    }
    const whistles = Math.round(amount * 3);
    for (let i = 0; i < whistles; i++) {
      const at = 0.08 + Math.random() * 0.5;
      const f = 1500 + Math.random() * 900;
      end = Math.max(end, at + tone(a, o, t + at, { freq: f, to: f * 1.35, glide: 0.22, attack: 0.03, decay: 0.32, peak: 0.03 * amount }));
    }
    return end;
  },

  // ----------------------------------------------------------------- driving
  impact: (a, o, t, { strength = 0.5 }) => Math.max(
    noise(a, o, t, { freq: 600 + strength * 3400, decay: 0.08 + strength * 0.12, peak: 0.25 + strength * 0.35 }),
    tone(a, o, t, { freq: 110, to: 45, glide: 0.1, decay: 0.16, peak: 0.45 * strength }),
  ),
  ram: (a, o, t) => Math.max(
    RECIPES.impact(a, o, t, { strength: 1 }),
    tone(a, o, t, { type: 'square', freq: 310, decay: 0.35, peak: 0.08, filter: 'bandpass', cutoff: 1300, q: 3 }),
    tone(a, o, t, { type: 'square', freq: 467, decay: 0.3, peak: 0.06, filter: 'bandpass', cutoff: 1300, q: 3 }),
  ),
  land: (a, o, t, { strength = 0.5 }) => Math.max(
    tone(a, o, t, { freq: 80, to: 40, glide: 0.12, decay: 0.2, peak: 0.45 * strength }),
    noise(a, o, t, { freq: 500, decay: 0.12, peak: 0.25 * strength }),
  ),
  boostPad: (a, o, t) => Math.max(
    noise(a, o, t, { type: 'bandpass', freq: 400, to: 3000, glide: 0.35, q: 2, attack: 0.02, decay: 0.42, peak: 0.45 }),
    tone(a, o, t, { type: 'triangle', freq: 180, to: 520, glide: 0.3, decay: 0.36, peak: 0.1 }),
  ),
  gate: (a, o, t) => arpeggio(a, o, t, [880, 1109, 1319, 1760], 0.05, { decay: 0.35, peak: 0.12 }),
  nitro: (a, o, t) => Math.max(
    noise(a, o, t, { type: 'bandpass', freq: 200, to: 1500, glide: 0.25, q: 1.5, attack: 0.01, decay: 0.5, peak: 0.4 }),
    tone(a, o, t, { type: 'sawtooth', freq: 90, to: 220, glide: 0.3, decay: 0.42, peak: 0.1, filter: 'lowpass', cutoff: 1500 }),
  ),
  driftTier: (a, o, t, { tier = 1 }) => {
    const f = [0, 880, 1175, 1568][Math.min(3, tier)];
    return Math.max(
      tone(a, o, t, { freq: f, decay: 0.5, peak: 0.16 }),
      tone(a, o, t, { freq: f * 2.76, decay: 0.25, peak: 0.05 }),
    );
  },
  driftBoost: (a, o, t, { tier = 1 }) => Math.max(
    tone(a, o, t, { type: 'sawtooth', freq: 100 + tier * 15, to: 300 + tier * 60, glide: 0.3, decay: 0.45, peak: 0.14, filter: 'lowpass', cutoff: 2200 }),
    noise(a, o, t, { type: 'bandpass', freq: 800, to: 2400, glide: 0.3, q: 1.5, decay: 0.4, peak: 0.22 }),
  ),
  comboBroken: (a, o, t) => tone(a, o, t, { type: 'square', freq: 440, to: 200, glide: 0.22, decay: 0.26, peak: 0.08, filter: 'lowpass', cutoff: 2000 }),
  barrier: (a, o, t) => {
    let end = tone(a, o, t, { freq: 90, to: 40, glide: 0.2, decay: 0.28, peak: 0.4 });
    for (let i = 0; i < 4; i++) end = Math.max(end, i * 0.035 + noise(a, o, t + i * 0.035, { freq: 2500 - i * 300, decay: 0.12, peak: 0.32 }));
    return end;
  },
  nearMiss: (a, o, t) => noise(a, o, t, { type: 'bandpass', freq: 2600, to: 600, glide: 0.3, q: 3, attack: 0.03, decay: 0.3, peak: 0.3 }),
  // ------------------------------------------------------------- volcano
  // Molten rock: a hiss with bubbling pops.
  lavaSplash: (a, o, t) => Math.max(
    noise(a, o, t, { type: 'highpass', freq: 2200, to: 900, glide: 0.5, attack: 0.01, decay: 0.6, peak: 0.32 }),
    tone(a, o, t, { freq: 120, to: 50, glide: 0.2, decay: 0.25, peak: 0.3 }),
    0.05 + crackle(a, o, t + 0.05, 6, 0.4, 0.12),
  ),
  lavaBurn: (a, o, t) => Math.max(
    noise(a, o, t, { type: 'bandpass', freq: 3200, to: 1800, glide: 0.15, q: 1.2, decay: 0.16, peak: 0.16 }),
    tone(a, o, t, { freq: 95, to: 70, glide: 0.1, decay: 0.12, peak: 0.12 }),
  ),
  // A vent about to blow: a deep rumble that swells.
  ventRumble: (a, o, t) => Math.max(
    noise(a, o, t, { type: 'lowpass', freq: 140, to: 320, glide: 1.8, q: 2, attack: 1.2, decay: 0.8, peak: 0.55 }),
    tone(a, o, t, { type: 'sawtooth', freq: 38, to: 52, glide: 1.8, attack: 1.2, decay: 0.8, peak: 0.12, filter: 'lowpass', cutoff: 200 }),
  ),
  ventBlast: (a, o, t) => Math.max(
    noise(a, o, t, { freq: 2400, to: 300, glide: 1.4, attack: 0.01, decay: 1.8, peak: 0.6 }),
    tone(a, o, t, { freq: 70, to: 30, glide: 0.8, decay: 1.1, peak: 0.6 }),
    0.15 + crackle(a, o, t + 0.15, 10, 1.2, 0.1),
  ),
  tileCrack: (a, o, t) => {
    let end = 0;
    for (let i = 0; i < 3; i++) end = Math.max(end, i * 0.07 + noise(a, o, t + i * 0.07, { type: 'bandpass', freq: 1800 - i * 400, q: 2, decay: 0.07, peak: 0.28 }));
    return Math.max(end, tone(a, o, t, { freq: 160, to: 90, glide: 0.2, decay: 0.2, peak: 0.18 }));
  },
  tileFall: (a, o, t) => Math.max(
    tone(a, o, t, { freq: 90, to: 35, glide: 0.5, decay: 0.6, peak: 0.4 }),
    noise(a, o, t, { freq: 800, to: 200, glide: 0.5, decay: 0.55, peak: 0.3 }),
    0.35 + noise(a, o, t + 0.35, { type: 'highpass', freq: 2000, to: 900, glide: 0.4, decay: 0.5, peak: 0.2 }),
  ),

  respawn: (a, o, t) => Math.max(
    tone(a, o, t, { freq: 300, to: 1200, glide: 0.5, attack: 0.05, decay: 0.6, peak: 0.14 }),
    tone(a, o, t, { type: 'triangle', freq: 600, to: 2400, glide: 0.5, attack: 0.05, decay: 0.55, peak: 0.05 }),
  ),

  // ------------------------------------------------------------- pickups
  pickupEnergy: (a, o, t) => arpeggio(a, o, t, [1047, 1319, 1568, 2093], 0.045, { type: 'triangle', decay: 0.18, peak: 0.13 }),
  pickupAbility: (a, o, t) => Math.max(
    tone(a, o, t, { type: 'square', freq: 330, to: 990, glide: 0.25, decay: 0.34, peak: 0.08, filter: 'lowpass', cutoff: 2600 }),
    0.2 + arpeggio(a, o, t + 0.2, [1319, 1760], 0.07, { decay: 0.3, peak: 0.12 }),
  ),

  // ------------------------------------------------------------- combat feedback
  abilityDenied: (a, o, t) => Math.max(
    tone(a, o, t, { type: 'square', freq: 150, decay: 0.12, peak: 0.1, filter: 'lowpass', cutoff: 900 }),
    0.07 + tone(a, o, t + 0.07, { type: 'square', freq: 112, decay: 0.12, peak: 0.1, filter: 'lowpass', cutoff: 900 }),
  ),
  hitConfirm: (a, o, t) => Math.max(
    tone(a, o, t, { type: 'triangle', freq: 1800, decay: 0.06, peak: 0.18 }),
    tone(a, o, t, { freq: 2600, decay: 0.04, peak: 0.08 }),
  ),
  takedown: (a, o, t) => Math.max(
    arpeggio(a, o, t, [523, 659, 784, 1047], 0.04, { type: 'square', decay: 0.6, peak: 0.06, filter: 'lowpass', cutoff: 3000 }),
    noise(a, o, t, { type: 'highpass', freq: 5000, decay: 0.5, peak: 0.1 }),
  ),
  damage: (a, o, t) => Math.max(
    tone(a, o, t, { freq: 140, to: 60, glide: 0.15, decay: 0.26, peak: 0.45 }),
    noise(a, o, t, { freq: 900, decay: 0.2, peak: 0.35 }),
  ),
  explosion: (a, o, t) => Math.max(
    noise(a, o, t, { freq: 3000, to: 200, glide: 0.9, decay: 1.15, peak: 0.8 }),
    tone(a, o, t, { freq: 100, to: 28, glide: 0.7, decay: 0.95, peak: 0.7 }),
    0.1 + crackle(a, o, t + 0.1, 7, 0.55, 0.14),
  ),
  shieldHit: (a, o, t) => Math.max(
    tone(a, o, t, { freq: 2100, decay: 0.25, peak: 0.14 }),
    tone(a, o, t, { freq: 2950, decay: 0.18, peak: 0.08 }),
  ),
  shieldBreak: (a, o, t) => Math.max(
    noise(a, o, t, { type: 'highpass', freq: 2500, decay: 0.38, peak: 0.35 }),
    tone(a, o, t, { freq: 1500, to: 300, glide: 0.3, decay: 0.42, peak: 0.16 }),
  ),
  zap: (a, o, t) => crackle(a, o, t, 5, 0.18, 0.22),

  // ------------------------------------------------------------- abilities
  plasmaOrb: (a, o, t) => Math.max(
    tone(a, o, t, { type: 'sawtooth', freq: 1400, to: 220, glide: 0.22, decay: 0.3, peak: 0.24, filter: 'bandpass', cutoff: 1500, q: 2 }),
    tone(a, o, t, { freq: 220, to: 110, glide: 0.2, decay: 0.25, peak: 0.25 }),
  ),
  orbBurst: (a, o, t) => Math.max(
    noise(a, o, t, { freq: 2500, to: 300, glide: 0.4, decay: 0.55, peak: 0.55 }),
    tone(a, o, t, { freq: 160, to: 50, glide: 0.3, decay: 0.42, peak: 0.45 }),
    tone(a, o, t, { type: 'triangle', freq: 900, to: 300, glide: 0.25, decay: 0.3, peak: 0.08 }),
  ),
  orbFizzle: (a, o, t) => Math.max(
    noise(a, o, t, { type: 'bandpass', freq: 1200, decay: 0.15, peak: 0.16 }),
    tone(a, o, t, { freq: 600, to: 200, glide: 0.14, decay: 0.15, peak: 0.08 }),
  ),
  shockwave: (a, o, t) => Math.max(
    tone(a, o, t, { freq: 90, to: 28, glide: 0.5, decay: 0.8, peak: 0.85 }),
    noise(a, o, t, { freq: 1500, to: 120, glide: 0.6, decay: 0.7, peak: 0.55 }),
    tone(a, o, t, { type: 'triangle', freq: 520, to: 260, glide: 0.5, decay: 0.6, peak: 0.07 }),
  ),
  magneticPulse: (a, o, t) => {
    const base = a.osc('square', 110);
    const f = a.filter('lowpass', 700, 6);
    const lfo = a.osc('sine', 14);
    const depth = a.gain(500);
    lfo.connect(depth).connect(f.frequency);
    const g = a.gain();
    a.envelope(g.gain, t, 0.03, 0.2, 0.8);
    base.connect(f).connect(g).connect(o);
    base.start(t);
    lfo.start(t);
    base.stop(t + 0.9);
    lfo.stop(t + 0.9);
    return Math.max(0.83, tone(a, o, t, { freq: 900, to: 180, glide: 0.6, decay: 0.65, peak: 0.13 }));
  },
  gravityFlip: (a, o, t) => Math.max(
    tone(a, o, t, { freq: 180, to: 1400, glide: 0.55, decay: 0.62, peak: 0.26 }),
    tone(a, o, t, { type: 'triangle', freq: 360, to: 2800, glide: 0.55, decay: 0.6, peak: 0.08 }),
    noise(a, o, t, { type: 'highpass', freq: 3000, decay: 0.4, peak: 0.1 }),
  ),
  nitroRam: (a, o, t) => {
    const src = a.osc('sawtooth', 60);
    src.frequency.exponentialRampToValueAtTime(170, t + 0.5);
    const shaper = a.ctx.createWaveShaper();
    shaper.curve = distortionCurve();
    const f = a.filter('lowpass', 1800);
    const g = a.gain();
    a.envelope(g.gain, t, 0.02, 0.22, 0.9);
    src.connect(shaper).connect(f).connect(g).connect(o);
    src.start(t);
    src.stop(t + 1);
    return Math.max(0.92, noise(a, o, t, { type: 'bandpass', freq: 300, to: 900, glide: 0.5, decay: 0.8, peak: 0.32 }));
  },
  electricTrail: (a, o, t) => Math.max(
    tone(a, o, t, { type: 'sawtooth', freq: 58, decay: 0.7, peak: 0.16, filter: 'bandpass', cutoff: 900, q: 3 }),
    tone(a, o, t, { type: 'sawtooth', freq: 117, decay: 0.6, peak: 0.1, filter: 'bandpass', cutoff: 900, q: 3 }),
    crackle(a, o, t, 10, 0.7, 0.18),
  ),
  phaseShift: (a, o, t) => {
    let end = 0;
    [660, 990, 1320].forEach((f, i) => {
      end = Math.max(end, tone(a, o, t, { freq: f, to: f * 0.75, glide: 0.6, attack: 0.04, decay: 0.68, peak: 0.08, detune: i * 7 }));
    });
    return end;
  },
  energyShield: (a, o, t) => Math.max(
    tone(a, o, t, { type: 'triangle', freq: 220, to: 440, glide: 0.3, attack: 0.03, decay: 0.7, peak: 0.13 }),
    tone(a, o, t, { type: 'triangle', freq: 330, to: 660, glide: 0.3, attack: 0.03, decay: 0.7, peak: 0.1 }),
    tone(a, o, t, { freq: 1320, attack: 0.08, decay: 0.5, peak: 0.05 }),
    noise(a, o, t, { type: 'bandpass', freq: 1800, q: 2, decay: 0.4, peak: 0.1 }),
  ),
};

export const RECIPE_NAMES = Object.freeze(Object.keys(RECIPES));
