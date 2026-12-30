// Isolated chords: quality / inversion identification and voicing (which notes are where).
import { PC, Score, Role, Rng, rand, pick, shuffle, makeKey, mod, STEP_PC, LETTERS, accidentalStr, midiOf, withRests } from './core';
import type { Chord, ChordTones } from './harmony';
import { candidates, Voicing, VoicingSpec } from './voicing';

export type QId = 'M' | 'm' | 'd' | 'A' | 'dom7' | 'M7' | 'm7' | 'hd7' | 'd7';

export const QUALITIES: Record<QId, { name: string; short: string; semis: number[] }> = {
  M: { name: 'Major', short: 'Major', semis: [0, 4, 7] },
  m: { name: 'Minor', short: 'Minor', semis: [0, 3, 7] },
  d: { name: 'Diminished', short: 'Diminished', semis: [0, 3, 6] },
  A: { name: 'Augmented', short: 'Augmented', semis: [0, 4, 8] },
  dom7: { name: 'Dominant 7th', short: 'Dom 7', semis: [0, 4, 7, 10] },
  M7: { name: 'Major 7th', short: 'Maj 7', semis: [0, 4, 7, 11] },
  m7: { name: 'Minor 7th', short: 'Min 7', semis: [0, 3, 7, 10] },
  hd7: { name: 'Half-diminished 7th', short: 'Half-dim 7', semis: [0, 3, 6, 10] },
  d7: { name: 'Diminished 7th', short: 'Dim 7', semis: [0, 3, 6, 9] },
};

/** Inversions that can't be told apart by ear (symmetric chords). */
export const symmetric = (q: QId) => q === 'A' || q === 'd7';

export const INV_NAMES = ['Root', '1st inv', '2nd inv', '3rd inv'];
export const INV_FULL = ['root position', 'first inversion', 'second inversion', 'third inversion'];

export interface SingleLevel {
  name: string; desc: string;
  qualities: QId[]; inversions: boolean; voices: (3 | 4)[]; open: boolean;
}

export const SINGLE_LEVELS: SingleLevel[] = [
  { name: 'Major & minor', desc: 'Major and minor triads in root position.', qualities: ['M', 'm'], inversions: false, voices: [3, 4], open: false },
  { name: 'Diminished & augmented', desc: 'All four triad qualities, root position.', qualities: ['M', 'm', 'd', 'A'], inversions: false, voices: [3, 4], open: false },
  { name: 'Triad inversions', desc: 'All four triads in root position, first and second inversion.', qualities: ['M', 'm', 'd', 'A'], inversions: true, voices: [3, 4], open: false },
  { name: 'Seventh chords', desc: 'Dominant, major, minor, half- and fully diminished 7ths in root position, plus triads.', qualities: ['M', 'm', 'd', 'dom7', 'M7', 'm7', 'hd7', 'd7'], inversions: false, voices: [4], open: true },
  { name: 'Sevenths in inversion', desc: 'Every quality and inversion, close and open spacing.', qualities: ['M', 'm', 'd', 'A', 'dom7', 'M7', 'm7', 'hd7', 'd7'], inversions: true, voices: [4], open: true },
];

/** Semitone inflections (by chord-tone index) that turn one quality into another real chord. */
const INFLECT: Record<QId, Record<number, number[]>> = {
  M: { 1: [-1], 2: [1] }, m: { 1: [1], 2: [-1] }, d: { 2: [1] }, A: { 2: [-1] },
  dom7: { 1: [-1], 3: [1] }, M7: { 3: [-1] }, m7: { 1: [1], 2: [-1] }, hd7: { 2: [1], 3: [-1] }, d7: { 3: [1] },
};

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
  const r = LETTERS[root.step] + accidentalStr(root.alter);
  return `${r} ${QUALITIES[q].name.toLowerCase()}${symmetric(q) ? '' : ', ' + INV_FULL[inv]}`;
}

export interface SingleQ {
  root: PC; quality: QId; inv: number; qualities: QId[]; askInv: boolean; invCount: number; voicing: Voicing; roles: Role[];
}

const SPEC3: VoicingSpec = { ranges: [[62, 81], [57, 76], [40, 60]] };
const SPEC4_CLOSE: VoicingSpec = { ranges: [[62, 81], [57, 77], [53, 72], [38, 57]], close: true };
const SPEC4_OPEN: VoicingSpec = { ranges: [[60, 79], [55, 74], [48, 67], [40, 60]] };

function voicingsFor(tones: PC[], q: QId, inv: number, n: 3 | 4, spec: VoicingSpec) {
  const seventh = tones.length === 4;
  const ct: ChordTones = { tones, bassIndex: inv, leading: [], quality: seventh ? 'M' : (q === 'M' ? 'M' : q === 'm' ? 'm' : q === 'd' ? 'd' : 'A') };
  const chord: Chord = { deg: 0, inv, seventh, token: '' };
  const k = makeKey(0, 'major');
  const clean = candidates(k, chord, spec, ct).list.filter(c => {
    if (c.v.length !== n) return false;
    for (let i = 0; i < n - 1; i++) if (c.v[i].m === c.v[i + 1].m) return false; // no unisons
    return c.v[n - 2].m - c.v[n - 1].m >= (c.v[n - 1].m < 48 ? 5 : 3); // no mud above a low bass
  });
  // the answer must be complete so the quality is unambiguous; distractors may omit/double tones
  return { complete: clean.filter(c => new Set(c.v.map(x => x.ti)).size === tones.length), all: clean };
}

export function chordScore(v: Voicing, roles: Role[], tempo = 60): Score {
  const k = makeKey(0, 'major');
  const meter = { num: 4, den: 4 };
  const upper = v.slice(0, -1), bass = v[v.length - 1];
  const ev = (ps: typeof v, rs: Role[]) => ({ start: 0, dur: 96, notes: ps.map((x, i) => ({ p: x.p, role: rs[i] })) });
  return {
    key: k, meter, bars: 1, staves: ['treble', 'bass'], tempo, isolated: true,
    voices: [
      { id: 'rh', staff: 0, events: withRests([ev(upper, roles.slice(0, -1))], 96, meter) },
      { id: 'lh', staff: 1, events: withRests([ev([bass], ['B'])], 96, meter) },
    ],
  };
}

export interface SingleBuild {
  q: SingleQ;
  score: Score;
  options: Score[]; correct: number; optionTags: (Role | 'harmony' | null)[];
}

export function buildSingle(level: number, focus: string, r: Rng = rand): SingleBuild {
  const L = SINGLE_LEVELS[level - 1];
  for (let attempt = 0; attempt < 60; attempt++) {
    const quality = pick(L.qualities, r);
    const root = pick(ROOTS, r);
    const tones = spellChord(root, quality);
    if (tones.some(t => Math.abs(t.alter) > 1)) continue; // avoid double sharps/flats
    const seventh = tones.length === 4;
    const n: 3 | 4 = seventh ? 4 : pick(L.voices, r);
    const invCount = seventh ? 4 : 3;
    const inv = L.inversions && !symmetric(quality) ? Math.floor(r() * invCount) : 0;
    const spec = n === 3 ? SPEC3 : L.open && r() < 0.5 ? SPEC4_OPEN : SPEC4_CLOSE;
    const { complete: list, all: allV } = voicingsFor(tones, quality, inv, n, spec);
    if (list.length < 2) continue;
    list.sort((a, b) => a.cost - b.cost);
    const v = pick(list.slice(0, Math.min(6, list.length)), r).v;
    const roles: Role[] = n === 4 ? ['S', 'A', 'T', 'B'] : ['S', 'A', 'B'];
    const score = chordScore(v, roles);
    // voicing choices: same chord with one upper voice moved, or one tone altered (quality change)
    const key = (x: Voicing) => x.map(y => y.m).join(',');
    const seen = new Set([key(v)]);
    const opts: { s: Score; tag: Role | 'harmony' }[] = [];
    const sameBass = allV.filter(c => c.v[n - 1].m === v[n - 1].m);
    const upperIdx = roles.map((x, i) => [x, i] as const).filter(([x]) => x !== 'B').map(([, i]) => i);
    const innerIdx = upperIdx.filter(i => roles[i] === 'A' || roles[i] === 'T');
    const order = focus === 'inner' && innerIdx.length ? innerIdx : focus.length === 1 && roles.includes(focus as Role) && focus !== 'B' ? [roles.indexOf(focus as Role)] : upperIdx;
    for (const vi of shuffle([...order, ...order, ...upperIdx], r)) {
      if (opts.length >= 2) break;
      // differs from the answer in exactly voice vi, or (fallback) in vi plus one more upper voice
      const exact = shuffle(sameBass.filter(c => c.v.every((x, j) => (j === vi ? x.m !== v[j].m : x.m === v[j].m))), r);
      const c = exact.find(x => !seen.has(key(x.v)));
      if (!c) continue;
      seen.add(key(c.v));
      opts.push({ s: chordScore(c.v, roles), tag: roles[vi] });
    }
    // fallback: an upper-voice rearrangement touching two voices (tagged by the inner one)
    for (const c of shuffle(sameBass.slice(), r)) {
      if (opts.length >= 2) break;
      const diff = c.v.map((x, j) => (x.m !== v[j].m ? j : -1)).filter(j => j >= 0);
      if (diff.length !== 2 || seen.has(key(c.v))) continue;
      seen.add(key(c.v));
      opts.push({ s: chordScore(c.v, roles), tag: roles[diff.find(j => roles[j] === 'A' || roles[j] === 'T') ?? diff[0]] });
    }
    // an inversion change (bass moves) when inversions are being tested
    if (L.inversions && !symmetric(quality) && opts.length < 3 && r() < 0.6) {
      const others = Array.from({ length: invCount }, (_, i) => i).filter(i => i !== inv);
      const alts = others.flatMap(i => voicingsFor(tones, quality, i, n, spec).complete)
        .map(c => ({ c, d: c.v.slice(0, -1).filter((x, j) => x.m !== v[j].m).length }))
        .filter(x => !seen.has(key(x.c.v))).sort((a, b) => a.d - b.d);
      if (alts.length) { seen.add(key(alts[0].c.v)); opts.push({ s: chordScore(alts[0].c.v, roles), tag: 'B' }); }
    }
    // a quality change: inflect the third, fifth or seventh (never the root) by a semitone
    for (const vi of shuffle([...upperIdx, ...upperIdx], r)) {
      if (opts.length >= 3) break;
      if (v[vi].ti === 0) continue;
      for (const d of shuffle([1, -1], r)) {
        const alt = v.map(x => ({ ...x, p: { ...x.p } }));
        const x = alt[vi];
        if (!(INFLECT[quality][x.ti] ?? []).includes(d)) continue;
        x.p = { ...x.p, alter: x.p.alter + d };
        x.m = midiOf(x.p);
        if (Math.abs(x.p.alter) > 1 || seen.has(key(alt))) continue;
        if (vi > 0 && alt[vi].m >= alt[vi - 1].m) continue;
        if (vi < n - 1 && alt[vi].m <= alt[vi + 1].m) continue;
        seen.add(key(alt));
        opts.push({ s: chordScore(alt, roles), tag: 'harmony' });
        break;
      }
    }
    if (opts.length < 3) continue;
    const all = shuffle([{ s: score, tag: null as Role | 'harmony' | null }, ...opts.slice(0, 3)], r);
    return {
      q: { root, quality, inv, qualities: L.qualities, askInv: L.inversions, invCount: L.qualities.some(q => QUALITIES[q].semis.length === 4) && L.inversions ? 4 : 3, voicing: v, roles },
      score, options: all.map(o => o.s), correct: all.findIndex(o => o.s === score), optionTags: all.map(o => o.tag),
    };
  }
  throw new Error('could not build single chord');
}
