// Original music for Nitro Mayhem, written as data for the synthesizer in Music.js.
// Each song loops 8 bars of 16 steps (sixteenth notes). Sections of 8 bars turn
// instrument layers on and off so the loop does not wear out.

const NOTE_INDEX = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

/** MIDI note number for a name such as 'A4' or 'Bb1'. */
export function midi(name) {
  const m = /^([A-G](?:#|b)?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Bad note "${name}"`);
  return 12 * (Number(m[2]) + 1) + NOTE_INDEX[m[1]];
}

export function mtof(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

const QUALITY = { m: [0, 3, 7], M: [0, 4, 7] };

/** Chord tones as MIDI notes: root, third, fifth, then the same an octave up. */
export function chordTones([root, quality]) {
  const r = midi(root);
  const t = QUALITY[quality].map((i) => r + i);
  return [...t, ...t.map((n) => n + 12)];
}

export const SONGS = {
  // Title screen and Free Drive: unhurried, warm.
  menu: {
    id: 'menu',
    title: 'Neon Idle',
    bpm: 100,
    chords: [['A2', 'm'], ['F2', 'M'], ['C3', 'M'], ['G2', 'M'], ['A2', 'm'], ['F2', 'M'], ['G2', 'M'], ['E2', 'M']],
    drums: {
      kick: 'x.......x.....x.',
      snare: '....x.......x...',
      hat: '..x...x...x...x.',
      hatFast: 'x.x.x.x.x.x.x.x.',
    },
    // Semitones above the chord root (octave 2), or null for a rest.
    bass: [0, null, null, 12, null, null, 0, null, 7, null, null, 12, null, null, 7, null],
    // Indexes into chordTones, played two octaves up.
    arp: [0, 1, 2, 1, 3, 2, 1, 2, 0, 1, 2, 1, 3, 2, 4, 2],
    arpOctave: 24,
    lead: [
      [[0, 'E5', 6], [6, 'D5', 2], [8, 'C5', 4], [12, 'D5', 4]],
      [[0, 'C5', 6], [6, 'A4', 2], [8, 'C5', 8]],
      [[0, 'G5', 4], [4, 'E5', 4], [8, 'D5', 4], [12, 'C5', 4]],
      [[0, 'D5', 8], [8, 'B4', 4], [12, 'D5', 4]],
      [[0, 'E5', 4], [4, 'A5', 4], [8, 'G5', 4], [12, 'E5', 4]],
      [[0, 'F5', 6], [6, 'E5', 2], [8, 'C5', 8]],
      [[0, 'D5', 4], [4, 'G5', 4], [8, 'F5', 4], [12, 'D5', 4]],
      [[0, 'E5', 8], [8, 'G#4', 4], [12, 'B4', 4]],
    ],
    sections: [
      ['pad', 'bass', 'arp', 'hat'],
      ['pad', 'bass', 'arp', 'hat', 'kick', 'snare', 'lead'],
      ['pad', 'arp', 'kick', 'hat'],
      ['pad', 'bass', 'arp', 'hat', 'kick', 'snare', 'lead'],
    ],
  },

  // Bot Battle: driving four-on-the-floor.
  battle: {
    id: 'battle',
    title: 'Mayhem Rush',
    bpm: 128,
    chords: [['D2', 'm'], ['Bb1', 'M'], ['F2', 'M'], ['C2', 'M'], ['D2', 'm'], ['Bb1', 'M'], ['C2', 'M'], ['A1', 'M']],
    drums: {
      kick: 'x...x...x...x...',
      snare: '....x.......x...',
      hat: '..x...x...x...x.',
      hatFast: 'xxxxxxxxxxxxxxxx',
    },
    bass: [0, null, 12, 0, null, 0, 12, null, 0, null, 12, 0, null, 0, 12, 7],
    arp: [0, 1, 2, 3, 2, 1, 0, 1, 0, 1, 2, 3, 4, 3, 2, 1],
    arpOctave: 24,
    lead: [
      [[0, 'D5', 2], [3, 'F5', 1], [4, 'A5', 2], [6, 'G5', 2], [8, 'F5', 2], [10, 'E5', 2], [12, 'D5', 4]],
      [[0, 'D5', 2], [2, 'F5', 2], [4, 'Bb5', 3], [8, 'A5', 2], [10, 'F5', 2], [12, 'D5', 2], [14, 'F5', 2]],
      [[0, 'C5', 2], [3, 'F5', 1], [4, 'A5', 2], [6, 'C6', 2], [8, 'A5', 2], [10, 'G5', 2], [12, 'F5', 4]],
      [[0, 'E5', 3], [4, 'G5', 2], [6, 'E5', 2], [8, 'C5', 4], [12, 'E5', 2], [14, 'G5', 2]],
      [[0, 'A5', 2], [2, 'G5', 1], [3, 'F5', 1], [4, 'E5', 2], [6, 'D5', 2], [8, 'F5', 2], [10, 'A5', 2], [12, 'D6', 4]],
      [[0, 'D6', 2], [2, 'C6', 2], [4, 'Bb5', 2], [6, 'A5', 2], [8, 'F5', 4], [12, 'D5', 4]],
      [[0, 'E5', 2], [2, 'G5', 2], [4, 'C6', 4], [8, 'Bb5', 2], [10, 'G5', 2], [12, 'E5', 4]],
      [[0, 'C#5', 4], [4, 'E5', 4], [8, 'A5', 6], [14, 'E5', 2]],
    ],
    sections: [
      ['kick', 'hat', 'bass', 'arp'],
      ['kick', 'snare', 'hat', 'bass', 'arp', 'pad', 'lead'],
      ['kick', 'snare', 'hat', 'bass', 'pad', 'arp'],
      ['kick', 'snare', 'hat', 'bass', 'arp', 'pad', 'lead'],
    ],
  },
};

// The final seconds of a match play every layer plus fast hats.
export const INTENSE_LAYERS = ['kick', 'snare', 'hat', 'hatFast', 'bass', 'arp', 'pad', 'lead'];

/** Which instruments play in a given bar (counted from the start of the song). */
export function layersFor(song, bar, intense = false) {
  if (intense) return INTENSE_LAYERS;
  return song.sections[Math.floor(bar / 8) % song.sections.length];
}

// Short tunes for the end of a match. Times in seconds; notes as [time, name, length].
export const STINGERS = {
  victory: {
    lead: [[0, 'C5', 0.12], [0.1, 'E5', 0.12], [0.2, 'G5', 0.12], [0.3, 'C6', 1.1]],
    chord: { at: 0.3, notes: ['C4', 'E4', 'G4', 'C5'], length: 1.3 },
    drums: [[0, 'kick'], [0.3, 'kick'], [0.3, 'snare']],
  },
  defeat: {
    lead: [[0, 'E5', 0.28], [0.28, 'C5', 0.28], [0.56, 'A4', 0.36], [0.92, 'E4', 1.0]],
    chord: { at: 0.92, notes: ['A2', 'E3', 'A3', 'C4'], length: 1.4 },
    drums: [[0.92, 'kick']],
  },
};
