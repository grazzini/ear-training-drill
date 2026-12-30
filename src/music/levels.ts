import type { Meter } from './core';
import { SINGLE_LEVELS, SingleLevel } from './single';

export type ExType = 'melody1' | 'melody2' | 'single' | 'chords3' | 'chords4' | 'inner' | 'piano';

export interface MelodyLevel {
  name: string;
  desc: string;
  keys: number[]; // key signatures (fifths)
  minor: number; // probability of minor
  meters: Meter[];
  bars: number[];
  tier: number; // rhythm vocabulary tier
  maxLeap: number; // in diatonic steps (2 = third, 4 = fifth, 7 = octave)
  leapiness: number; // 0..1
  range: number; // max span in diatonic steps
  chromatic: boolean;
  ties: boolean;
  bassClef: number; // probability (1-part only)
  harmony: number; // harmony vocabulary level
}

export interface ChordLevel {
  name: string;
  desc: string;
  keys: number[];
  minor: number;
  chords: [number, number];
  harmony: number;
  textures: string[];
}

const M = (num: number, den: number): Meter => ({ num, den });
const K = (n: number) => Array.from({ length: 2 * n + 1 }, (_, i) => i - n);

export const MELODY_LEVELS: MelodyLevel[] = [
  { name: 'Steps & simple skips', desc: 'Major keys, quarter and half notes, mostly stepwise.', keys: [0, 1, -1], minor: 0, meters: [M(4, 4), M(3, 4)], bars: [4], tier: 1, maxLeap: 2, leapiness: 0.15, range: 6, chromatic: false, ties: false, bassClef: 0, harmony: 1 },
  { name: 'Leaps & eighth notes', desc: 'Leaps within the tonic and dominant chords, eighth-note pairs, 2/4 time.', keys: K(2), minor: 0.15, meters: [M(4, 4), M(3, 4), M(2, 4)], bars: [4], tier: 2, maxLeap: 4, leapiness: 0.25, range: 8, chromatic: false, ties: false, bassClef: 0.1, harmony: 2 },
  { name: 'Minor keys & dotted rhythms', desc: 'Harmonic/melodic minor, dotted quarters, compound 6/8.', keys: K(3), minor: 0.45, meters: [M(4, 4), M(3, 4), M(2, 4), M(6, 8)], bars: [4], tier: 3, maxLeap: 5, leapiness: 0.3, range: 9, chromatic: false, ties: false, bassClef: 0.2, harmony: 3 },
  { name: 'Longer phrases & sixteenths', desc: 'Up to four accidentals, sixteenth notes, leaps up to an octave, 8-bar periods.', keys: K(4), minor: 0.45, meters: [M(4, 4), M(3, 4), M(2, 4), M(6, 8)], bars: [4, 4, 8], tier: 4, maxLeap: 7, leapiness: 0.35, range: 10, chromatic: false, ties: false, bassClef: 0.25, harmony: 4 },
  { name: 'Chromatic & syncopated', desc: 'Chromatic neighbors and passing tones, ties and syncopation, secondary dominants.', keys: K(5), minor: 0.45, meters: [M(4, 4), M(3, 4), M(2, 4), M(6, 8)], bars: [4, 8], tier: 5, maxLeap: 7, leapiness: 0.35, range: 11, chromatic: true, ties: true, bassClef: 0.25, harmony: 5 },
];

export const TWO_PART_LEVELS: MelodyLevel[] = [
  { ...MELODY_LEVELS[0], name: 'Note against note', desc: 'Major keys; melody and bass in simple rhythms, bass mostly on roots.' },
  { ...MELODY_LEVELS[1], name: 'Moving melody over bass', desc: 'Eighth notes over a slower bass, bass inversions.', bassClef: 0 },
  { ...MELODY_LEVELS[2], name: 'Minor & compound', desc: 'Minor keys, 6/8, dotted rhythms in both voices.', bassClef: 0 },
  { ...MELODY_LEVELS[3], name: 'Independent lines', desc: 'Walking bass, passing tones, wider keys.', bars: [4], bassClef: 0 },
  { ...MELODY_LEVELS[4], name: 'Chromatic counterpoint', desc: 'Chromatic tones and secondary dominants.', bars: [4], bassClef: 0 },
];

export const PIANO_LEVELS: MelodyLevel[] = [
  { ...MELODY_LEVELS[0], name: 'Hymn-style', desc: 'Melody with inner voices and bass, primary chords.', meters: [M(4, 4), M(3, 4)] },
  { ...MELODY_LEVELS[1], name: 'Melody over chords', desc: 'Inversions, ii and vi; eighth notes in the melody.', meters: [M(4, 4), M(3, 4)] },
  { ...MELODY_LEVELS[2], name: 'Minor & dotted', desc: 'Minor keys, V7, cadential 6/4, dotted rhythms.' },
  { ...MELODY_LEVELS[3], name: 'Richer harmony', desc: 'ii7, deceptive motion, sixteenth notes.', bars: [4] },
  { ...MELODY_LEVELS[4], name: 'Chromatic harmony', desc: 'Secondary dominants, chromatic lines.', bars: [4] },
];

export const CHORD_LEVELS: ChordLevel[] = [
  { name: 'Primary chords', desc: 'I, IV and V in root position, major keys.', keys: [0, 1, -1, 2, -2], minor: 0, chords: [4, 5], harmony: 1, textures: ['chorale', 'keyboard', 'repeated'] },
  { name: 'Adding ii, vi and I6', desc: 'Minor keys, first-inversion chords.', keys: K(3), minor: 0.35, chords: [4, 6], harmony: 2, textures: ['chorale', 'keyboard', 'repeated', 'waltz'] },
  { name: 'V7, inversions & cadential 6/4', desc: 'Dominant seventh and its inversions, vii°6, cadential 6/4.', keys: K(3), minor: 0.4, chords: [5, 7], harmony: 3, textures: ['chorale', 'keyboard', 'repeated', 'waltz', 'arpeggio'] },
  { name: 'Predominant sevenths & deception', desc: 'ii7 and its inversions, deceptive cadence, longer progressions.', keys: K(4), minor: 0.4, chords: [6, 8], harmony: 4, textures: ['chorale', 'keyboard', 'repeated', 'waltz', 'arpeggio'] },
  { name: 'Secondary dominants', desc: 'V/V, V7/IV, V/vi and friends.', keys: K(4), minor: 0.35, chords: [6, 8], harmony: 5, textures: ['chorale', 'keyboard', 'repeated', 'waltz', 'arpeggio'] },
];

export function levelsFor(t: ExType): (MelodyLevel | ChordLevel | SingleLevel)[] {
  switch (t) {
    case 'single': return SINGLE_LEVELS;
    case 'melody1': return MELODY_LEVELS;
    case 'melody2': return TWO_PART_LEVELS;
    case 'piano': return PIANO_LEVELS;
    default: return CHORD_LEVELS;
  }
}
