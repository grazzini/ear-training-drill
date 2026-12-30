// Isolated chords. Every choice is the same chord with the same soprano and bass;
// only the inner part(s) differ, including whether there are one or two of them,
// so the listener has to hear how many voices there are and where they sit.
import { PC, Pitch, Score, Role, Rng, rand, pick, shuffle, makeKey, mod, STEP_PC, LETTERS, accidentalStr, midiOf, withRests } from './core';

export type QId = 'M' | 'm' | 'd' | 'A' | 'dom7' | 'M7' | 'm7' | 'hd7' | 'd7';

export const QUALITIES: Record<QId, { name: string; semis: number[] }> = {
  M: { name: 'major', semis: [0, 4, 7] },
  m: { name: 'minor', semis: [0, 3, 7] },
  d: { name: 'diminished', semis: [0, 3, 6] },
  A: { name: 'augmented', semis: [0, 4, 8] },
  dom7: { name: 'dominant 7th', semis: [0, 4, 7, 10] },
  M7: { name: 'major 7th', semis: [0, 4, 7, 11] },
  m7: { name: 'minor 7th', semis: [0, 3, 7, 10] },
  hd7: { name: 'half-diminished 7th', semis: [0, 3, 6, 10] },
  d7: { name: 'diminished 7th', semis: [0, 3, 6, 9] },
};

const INV_FULL = ['root position', 'first inversion', 'second inversion', 'third inversion'];

export interface SingleLevel { name: string; desc: string; qualities: QId[]; inversions: boolean }

export const SINGLE_LEVELS: SingleLevel[] = [
  { name: 'Major & minor', desc: 'Major and minor triads in root position, in 3 or 4 parts.', qualities: ['M', 'm'], inversions: false },
  { name: 'Triad inversions', desc: 'Major and minor triads in any inversion.', qualities: ['M', 'm'], inversions: true },
  { name: 'All triads', desc: 'Major, minor, diminished and augmented triads in any inversion.', qualities: ['M', 'm', 'd', 'A'], inversions: true },
  { name: 'Seventh chords', desc: 'Dominant, major, minor, half- and fully diminished 7ths in root position, mixed with triads.', qualities: ['M', 'm', 'dom7', 'M7', 'm7', 'hd7', 'd7'], inversions: false },
  { name: 'Everything', desc: 'All triads and seventh chords in any inversion.', qualities: ['M', 'm', 'd', 'A', 'dom7', 'M7', 'm7', 'hd7', 'd7'], inversions: true },
];

const ROOTS: PC[] = [
  { step: 0, alter: 0 }, { step: 1, alter: -1 }, { step: 1, alter: 0 }, { step: 2, alter: -1 }, { step: 2, alter: 0 }, { step: 3, alter: 0 },
  { step: 3, alter: 1 }, { step: 4, alter: 0 }, { step: 5, alter: -1 }, { step: 5, alter: 0 }, { step: 6, alter: -1 }, { step: 6, alter: 0 },
];

/** Spell a chord of quality q on root, as stacked thirds. */
export function spellChord(root: PC, q: QId): PC[] {
  return QUALITIES[q].semis.map((s, i) => {
    const step = mod(root.step + 2 * i, 7);
    let alter = mod(STEP_PC[root.step] + root.alter + s - STEP_PC[step], 12);
    if (alter > 6) alter -= 12;
    return { step, alter };
  });
}

export function chordName(root: PC, q: QId, inv: number) {
  return `${LETTERS[root.step]}${accidentalStr(root.alter)} ${QUALITIES[q].name}, ${INV_FULL[inv]}`;
}

interface N { p: Pitch; m: number; ti: number }

/** All pitches of chord tone ti within [lo, hi]. */
function tonePitches(t: PC, ti: number, lo: number, hi: number): N[] {
  const out: N[] = [];
  for (let oct = 1; oct <= 6; oct++) {
    const p = { step: t.step, alter: t.alter, octave: oct };
    const m = midiOf(p);
    if (m >= lo && m <= hi) out.push({ p, m, ti });
  }
  return out;
}

/** Chord must be recognisably complete: every tone present, except a 3-part 7th may drop its fifth. */
function complete(v: N[], nTones: number) {
  const has = new Set(v.map(x => x.ti));
  if (nTones === 3) return has.size === 3;
  if (v.length >= 4) return has.size === 4;
  return has.has(0) && has.has(1) && has.has(3);
}

/** Inner-part fillings (1 or 2 notes) between a fixed soprano and bass. */
function fillings(tones: PC[], s: N, b: N): N[][] {
  const pool = tones.flatMap((t, ti) => tonePitches(t, ti, b.m + 1, s.m - 1));
  const ok = (v: N[]) => {
    for (let i = 0; i < v.length - 1; i++) {
      const gap = v[i].m - v[i + 1].m;
      if (gap <= 0) return false; // no unisons or crossings
      if (i < v.length - 2 && gap > 12) return false; // upper voices within an octave
    }
    return v[v.length - 2].m - b.m <= 24 && complete(v, tones.length);
  };
  const out: N[][] = [];
  for (const x of pool) {
    if (ok([s, x, b])) out.push([x]);
    for (const y of pool) if (y.m < x.m && ok([s, x, y, b])) out.push([x, y]);
  }
  return out;
}

const ROLES3: Role[] = ['S', 'A', 'B'];
const ROLES4: Role[] = ['S', 'A', 'T', 'B'];

/** Keyboard layout: notes from middle C up in the treble, below it in the bass. */
export function chordScore(v: N[]): Score {
  const k = makeKey(0, 'major');
  const meter = { num: 4, den: 4 };
  const roles = v.length === 4 ? ROLES4 : ROLES3;
  const all = v.map((x, i) => ({ p: x.p, role: roles[i] }));
  const bassI = v.length - 1;
  const upper = all.filter((_, i) => i < bassI && v[i].m >= 60);
  const lower = all.filter((_, i) => i === bassI || v[i].m < 60);
  const ev = (notes: typeof all) => [{ start: 0, dur: 96, notes }];
  return {
    key: k, meter, bars: 1, staves: ['treble', 'bass'], tempo: 60, isolated: true,
    voices: [
      { id: 'rh', staff: 0, events: withRests(ev(upper), 96, meter) },
      { id: 'lh', staff: 1, events: withRests(ev(lower), 96, meter) },
    ],
  };
}

export const partsOf = (sc: Score) => sc.voices.reduce((n, v) => n + (v.events[0]?.notes.length ?? 0), 0);

/** Keys (vi:ei:ni) of notes in a whose pitches aren't sounded in b. */
export function midiDiff(a: Score, b: Score): Set<string> {
  const left = b.voices.flatMap(v => v.events[0].notes.map(n => midiOf(n.p)));
  const out = new Set<string>();
  a.voices.forEach((v, vi) => v.events[0].notes.forEach((n, ni) => {
    const j = left.indexOf(midiOf(n.p));
    if (j >= 0) left.splice(j, 1); else out.add(`${vi}:0:${ni}`);
  }));
  return out;
}

export interface SingleQ { root: PC; quality: QId; inv: number; parts: number }

export interface SingleBuild { q: SingleQ; score: Score; options: Score[]; correct: number }

export function buildSingle(level: number, r: Rng = rand): SingleBuild {
  const L = SINGLE_LEVELS[level - 1];
  for (let attempt = 0; attempt < 200; attempt++) {
    const quality = pick(L.qualities, r);
    const root = pick(ROOTS, r);
    const tones = spellChord(root, quality);
    if (tones.some(t => Math.abs(t.alter) > 1)) continue; // no double sharps/flats
    const inv = L.inversions ? Math.floor(r() * tones.length) : 0;
    const b = pick(tonePitches(tones[inv], inv, 40, 55), r);
    const sCands = tones.flatMap((t, ti) => tonePitches(t, ti, 64, 79)).filter(s => s.m - b.m >= 14 && s.m - b.m <= 34);
    if (!b || !sCands.length) continue;
    const s = pick(sCands, r);
    const fills = fillings(tones, s, b);
    const three = shuffle(fills.filter(f => f.length === 1), r);
    const four = shuffle(fills.filter(f => f.length === 2), r);
    if (!three.length || !four.length || three.length + four.length < 4) continue;
    const wantFour = r() < 0.5;
    const [same, other] = wantFour ? [four, three] : [three, four];
    const answer = same[0];
    // distractors: at least one with the other number of parts, and one with the same if possible
    const ds: N[][] = [other[0]];
    if (same.length > 1) ds.push(same[1]);
    for (const f of shuffle([...same.slice(2), ...other.slice(1)], r)) { if (ds.length >= 3) break; ds.push(f); }
    if (ds.length < 3) continue;
    const opts = shuffle([answer, ...ds], r);
    const options = opts.map(f => chordScore([s, ...f, b]));
    const correct = opts.indexOf(answer);
    return { q: { root, quality, inv, parts: answer.length + 2 }, score: options[correct], options, correct };
  }
  throw new Error('could not build single chord');
}
