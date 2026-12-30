// Builds complete exercises (played score + answer + multiple-choice options).
import {
  Key, Meter, Score, Role, Pitch, Rng, rand, pick, shuffle, weighted, makeKey, midiOf, diaOf, pitchFromDia, keySigAlter, mod, barTicks,
  keyName, beatTicks, isCompound,
} from './core';
import { Chord, parseToken, generateProgression, chordLabel } from './harmony';
import { candidates, voiceProgression, pathCost, Voicing } from './voicing';
import { planChords, realizeChords, ChordPlan, TextureId, TEXTURE_NAMES, linesScore, pianoPiece } from './texture';
import { genBass, genMelody, pickRhythm, planHarmony, LineNote } from './melody';
import { buildSingle, SingleQ } from './single';
import { ExType, MELODY_LEVELS, TWO_PART_LEVELS, PIANO_LEVELS, CHORD_LEVELS, MelodyLevel } from './levels';

export type Focus = 'any' | 'inner' | Role;

export interface AnswerPart { id: string; label: string; role: Role; clef: 'treble' | 'bass'; notes: LineNote[] }

export interface Exercise {
  id: string;
  type: ExType;
  level: number;
  score: Score; // what is played
  key: Key;
  meter: Meter;
  bars: number;
  roles: Role[]; // voices present, for spotlight
  info: string[]; // e.g. ["D minor", "3/4", "4 bars"]
  texture?: string;
  // melodic answers (editor + MC)
  parts?: AnswerPart[];
  // multiple choice
  options: Score[];
  correct: number;
  optionTags: (Role | 'harmony' | 'rhythm' | null)[]; // what differs in each option
  diffs: Set<string>[]; // per option: keys "voiceIdx:evIdx:noteIdx" differing from the correct option
  chordTokens?: string[];
  single?: SingleQ;
}

let counter = 0;
const uid = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

function chooseKey(keys: number[], minorP: number, r: Rng): Key {
  const mode = r() < minorP ? 'minor' : 'major';
  let fifths = pick(keys, r);
  // keep minor keys within reasonable signatures
  if (mode === 'minor' && Math.abs(fifths) > 4) fifths = Math.sign(fifths) * 4;
  return makeKey(fifths, mode);
}

function meterStr(m: Meter) { return `${m.num}/${m.den}`; }

// ---------- Diffing of scores with identical event structure ----------
export function diffScores(a: Score, b: Score): Set<string> {
  const out = new Set<string>();
  a.voices.forEach((v, vi) => {
    const w = b.voices[vi];
    v.events.forEach((e, ei) => {
      const f = w?.events[ei];
      if (!f || f.start !== e.start || f.dur !== e.dur || f.notes.length !== e.notes.length) {
        e.notes.forEach((_, ni) => out.add(`${vi}:${ei}:${ni}`));
        if (!e.notes.length) out.add(`${vi}:${ei}:r`);
        return;
      }
      e.notes.forEach((n, ni) => { if (midiOf(n.p) !== midiOf(f.notes[ni].p)) out.add(`${vi}:${ei}:${ni}`); });
    });
  });
  return out;
}

/** Diff two line-based answers by onset: marks notes of `a` not matched in `b`. */
export function diffLines(a: Score, b: Score): Set<string> {
  const out = new Set<string>();
  a.voices.forEach((v, vi) => {
    const w = b.voices[vi];
    v.events.forEach((e, ei) => {
      const f = w?.events.find(x => x.start === e.start);
      const same = f && f.dur === e.dur && f.notes.length === e.notes.length && e.notes.every((n, ni) => midiOf(n.p) === midiOf(f.notes[ni].p));
      if (!same) { if (e.notes.length) e.notes.forEach((_, ni) => out.add(`${vi}:${ei}:${ni}`)); else out.add(`${vi}:${ei}:r`); }
    });
  });
  return out;
}

const fingerprint = (s: Score) => s.voices.map(v => v.events.map(e => `${e.start}/${e.dur}/${e.notes.map(n => midiOf(n.p)).join(',')}`).join(' ')).join('|');

// ---------- Chord exercises ----------
const SUBS: Record<string, string[]> = {
  I: ['vi', 'I6', 'iii'], I6: ['I', 'vi', 'IV6'], IV: ['ii6', 'ii', 'IV6', 'vi'], ii6: ['IV', 'ii', 'ii65'], ii: ['IV', 'ii6', 'vi'],
  ii65: ['IV', 'ii6', 'ii7'], vi: ['I', 'IV', 'I6'], V: ['V7', 'V6', 'vii6', 'I'], V7: ['V', 'V65', 'vii6'], V6: ['vii6', 'V65', 'V'],
  V65: ['V6', 'vii6', 'V7'], V43: ['vii6', 'V6', 'I6'], V42: ['IV6', 'V43'], vii6: ['V6', 'V43', 'ii6'], IV6: ['ii', 'I6', 'IV'],
  cad64: ['IV', 'ii6', 'I'], 'V7/IV': ['I', 'I6'], 'V/vi': ['iii', 'I6', 'V6'], 'V/V': ['ii', 'IV', 'ii6'], 'V65/V': ['IV', 'ii6', 'IV6'],
  'V6/V': ['IV', 'ii6'], iii: ['I', 'V'],
};

interface ChordState { k: Key; chords: Chord[]; vs: Voicing[]; plan: ChordPlan }

function altVoiceChange(st: ChordState, vi: number, chordIdxs: number[], r: Rng): { vs: Voicing[]; idx: number[] } | null {
  const { k, chords, vs, plan } = st;
  const out = vs.map(v => v.slice());
  const changed: number[] = [];
  for (const i of chordIdxs) {
    const { list } = candidates(k, chords[i], plan.spec);
    // alternatives that differ only in voice vi
    const alts = list.filter(c => c.v.every((x, j) => (j === vi ? x.m !== out[i][j].m : x.m === out[i][j].m)));
    if (!alts.length) continue;
    const scored = alts.map(a => {
      const trial = out.slice(); trial[i] = a.v;
      return { v: a.v, c: pathCost(k, chords, trial, plan.spec) + r() * 4 };
    }).filter(x => x.c < 150).sort((a, b) => a.c - b.c);
    if (!scored.length) continue;
    out[i] = scored[0].v;
    changed.push(i);
  }
  return changed.length ? { vs: out, idx: changed } : null;
}

function altHarmony(st: ChordState, i: number, level: number, sameBass: boolean | null, r: Rng): { chords: Chord[]; vs: Voicing[]; tokens: string[] } | null {
  const { k, chords, vs, plan } = st;
  const tok = chords[i].token;
  let subs = (SUBS[tok] ?? []).filter(s => !(k.mode === 'minor' && (s === 'ii' || s === 'iii')));
  if (level <= 1) subs = subs.filter(s => ['I', 'IV', 'V', 'vi', 'ii', 'V7', 'ii6'].includes(s));
  shuffle(subs, r);
  for (const s of subs) {
    const c = parseToken(s);
    const { list } = candidates(k, c, plan.spec);
    const bassM = vs[i][vs[i].length - 1].m;
    const filtered = list.filter(x => sameBass === null || (x.v[x.v.length - 1].m === bassM) === sameBass);
    if (!filtered.length) continue;
    const newChords = chords.slice(); newChords[i] = c;
    const scored = filtered.map(x => {
      const trial = vs.slice(); trial[i] = x.v;
      // prefer keeping the upper voices close to the original (subtle, but audible difference)
      const keep = x.v.reduce((acc, n, j) => acc + Math.abs(n.m - vs[i][j].m), 0);
      return { v: x.v, c: pathCost(k, newChords, trial, plan.spec) + keep * 0.3 + r() * 3 };
    }).filter(x => x.c < 150).sort((a, b) => a.c - b.c);
    if (!scored.length) continue;
    const newVs = vs.slice(); newVs[i] = scored[0].v;
    return { chords: newChords, vs: newVs, tokens: newChords.map(x => x.token) };
  }
  return null;
}

export function buildChordExercise(type: 'chords3' | 'chords4' | 'inner', level: number, focus: Focus, r: Rng = rand): Exercise {
  const L = CHORD_LEVELS[level - 1];
  const nVoices: 3 | 4 = type === 'chords3' ? 3 : 4;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const k = chooseKey(L.keys, L.minor, r);
      const n = L.chords[0] + Math.floor(r() * (L.chords[1] - L.chords[0] + 1));
      const tokens = generateProgression(n, L.harmony, k.mode, r, { allowDeceptive: L.harmony >= 4 });
      const chords = tokens.map(parseToken);
      let textures = L.textures as TextureId[];
      if (type === 'inner') textures = textures.filter(t => t !== 'arpeggio');
      const texture = pick(textures, r);
      const plan = planChords(texture, n, nVoices, r);
      const vs = voiceProgression(k, chords, plan.spec, r);
      const st: ChordState = { k, chords, vs, plan };
      const correctScore = realizeChords(k, chords, vs, plan);
      const innerIdx = plan.roles.map((x, i) => [x, i] as const).filter(([x]) => x === 'A' || x === 'T').map(([, i]) => i);
      const effFocus: Focus = type === 'inner' ? 'inner' : focus;
      // distractor recipes
      const recipes: ('inner' | 'S' | 'B' | 'harmony' | Role)[] = [];
      if (effFocus === 'inner') recipes.push('inner', 'inner', 'inner', 'harmony');
      else if (effFocus === 'any') recipes.push(...shuffle(['inner', 'S', 'harmony', 'B', 'inner'] as const, r).slice(0, 4) as ('inner' | 'S' | 'B' | 'harmony')[]);
      else recipes.push(effFocus, effFocus, effFocus === 'B' ? 'harmony' : 'inner', 'harmony');
      const opts: { score: Score; tag: Role | 'harmony'; tokens: string[] }[] = [];
      const seen = new Set([fingerprint(correctScore)]);
      const multi = level <= 2 ? 2 : level <= 3 ? (r() < 0.5 ? 2 : 1) : 1; // number of chords altered
      const middle = Array.from({ length: n - 1 }, (_, i) => i + 1); // keep first chord as a reference
      for (const rec of [...recipes, ...recipes]) {
        if (opts.length >= 3) break;
        let res: { chords: Chord[]; vs: Voicing[]; tag: Role | 'harmony' } | null = null;
        if (rec === 'harmony' || rec === 'B') {
          const order = shuffle(middle.slice(0, -1), r);
          for (const i of order) {
            const h = altHarmony(st, i, level, rec === 'B' ? false : null, r);
            if (h) { res = { chords: h.chords, vs: h.vs, tag: rec === 'B' ? 'B' : 'harmony' }; break; }
          }
        } else {
          const vIdxs = rec === 'inner' ? shuffle(innerIdx.slice(), r) : [plan.roles.indexOf(rec as Role)];
          for (const vi of vIdxs) {
            if (vi < 0) continue;
            const startPos = shuffle(middle.slice(), r);
            for (const s of startPos) {
              const idxs = multi === 2 && s + 1 < n ? [s, s + 1] : [s];
              const v = altVoiceChange(st, vi, idxs, r);
              if (v) { res = { chords, vs: v.vs, tag: plan.roles[vi] }; break; }
            }
            if (res) break;
          }
        }
        if (!res) continue;
        const sc = realizeChords(k, res.chords, res.vs, plan);
        const fp = fingerprint(sc);
        if (seen.has(fp)) continue;
        const dk = [...diffScores(sc, correctScore)].sort().join(' ');
        if (opts.some(o => [...diffScores(o.score, correctScore)].sort().join(' ') === dk)) continue;
        seen.add(fp);
        opts.push({ score: sc, tag: res.tag, tokens: res.chords.map(c => c.token) });
      }
      if (opts.length < 3) continue;
      const all = shuffle([{ score: correctScore, tag: null as Role | 'harmony' | null, tokens }, ...opts], r);
      const correct = all.findIndex(o => o.score === correctScore);
      const texName = TEXTURE_NAMES[texture];
      return {
        id: uid(), type, level, score: correctScore, key: k, meter: plan.meter, bars: correctScore.bars, roles: plan.roles,
        info: [keyName(k), meterStr(plan.meter), `${n} chords`, texName], texture: texName,
        options: all.map(o => o.score), correct, optionTags: all.map(o => o.tag),
        diffs: all.map(o => diffScores(o.score, correctScore)), chordTokens: tokens,
      };
    } catch (e) {
      if (attempt === 19) throw e;
    }
  }
  throw new Error('could not build chord exercise');
}

// ---------- Melodic exercises ----------
function changePitch(notes: LineNote[], k: Key, j: number, delta: number, lo: number, hi: number): LineNote[] | null {
  const p = notes[j].p;
  const dia = diaOf(p) + delta;
  const step = mod(dia, 7);
  let alter = keySigAlter(k.fifths, step);
  if (k.mode === 'minor' && mod(step - k.tonic.step, 7) === 6 && notes[j + 1] && mod(diaOf(notes[j + 1].p) - k.tonic.step, 7) === 0) alter += 1;
  const np: Pitch = pitchFromDia(dia, alter);
  const m = midiOf(np);
  if (m < lo || m > hi) return null;
  if (notes[j - 1] && midiOf(notes[j - 1].p) === m) return null; // avoid creating a repeated note (subtle rhythm confusion)
  const out = notes.map(n => ({ ...n }));
  out[j].p = np;
  return out;
}

function changeRhythm(notes: LineNote[], meter: Meter, r: Rng): LineNote[] | null {
  const bt = barTicks(meter);
  const beat = beatTicks(meter);
  const idxs = shuffle(Array.from({ length: notes.length - 2 }, (_, i) => i + 1), r);
  for (const j of idxs) {
    const a = notes[j], b = notes[j + 1];
    if (!b || Math.floor(a.start / bt) !== Math.floor(b.start / bt) || Math.floor((b.start + b.dur - 1) / bt) !== Math.floor(a.start / bt)) continue;
    const out = notes.map(n => ({ ...n }));
    if (a.dur !== b.dur) {
      // swap durations if the new boundary lands on a sensible position
      const nb = a.start + b.dur;
      const okPos = nb % (Math.min(a.dur, b.dur) >= 24 ? (isCompound(meter) ? 12 : 24) : 6) === 0;
      if (!okPos) continue;
      out[j].dur = b.dur; out[j + 1].dur = a.dur; out[j + 1].start = nb;
      return out;
    }
    if (a.dur === 24 && a.start % beat === 0 && !isCompound(meter)) {
      out[j].dur = 36; out[j + 1].dur = 12; out[j + 1].start = a.start + 36; return out;
    }
    if (a.dur === 12 && a.start % 24 === 0 && !isCompound(meter) && r() < 0.5) {
      out[j].dur = 18; out[j + 1].dur = 6; out[j + 1].start = a.start + 18; return out;
    }
  }
  return null;
}

function lineDistractor(parts: AnswerPart[], which: number, k: Key, meter: Meter, level: number, r: Rng): { parts: AnswerPart[]; tag: Role | 'rhythm' } | null {
  const part = parts[which];
  const lo = part.clef === 'treble' ? 55 : 33, hi = part.clef === 'treble' ? 84 : 64;
  let notes = part.notes;
  const ops = level <= 2 ? 2 : 1;
  let tag: Role | 'rhythm' = part.role;
  for (let o = 0; o < ops; o++) {
    const kind = weighted([['pitch', 3], ['rhythm', level >= 2 && o === 0 ? 1 : 0.0001]], r);
    let res: LineNote[] | null = null;
    if (kind === 'rhythm') { res = changeRhythm(notes, meter, r); if (res) tag = 'rhythm'; }
    for (let tries = 0; !res && tries < 12; tries++) {
      const j = 1 + Math.floor(r() * (notes.length - 2));
      const delta = weighted([[1, 3], [-1, 3], [2, level <= 2 ? 2 : 1], [-2, level <= 2 ? 2 : 1]], r);
      res = changePitch(notes, k, j, delta, lo, hi);
    }
    if (res) notes = res;
  }
  if (notes === part.notes) return null;
  const out = parts.map((p, i) => (i === which ? { ...p, notes } : p));
  return { parts: out, tag };
}

function partsScore(k: Key, meter: Meter, bars: number, parts: AnswerPart[], tempo: number): Score {
  return linesScore(k, meter, bars, parts.map(p => ({ id: p.id, notes: p.notes, role: p.role, clef: p.clef })), tempo);
}

function melodicMC(k: Key, meter: Meter, bars: number, parts: AnswerPart[], tempo: number, level: number, focus: Focus, r: Rng) {
  const correctScore = partsScore(k, meter, bars, parts, tempo);
  const seen = new Set([fingerprint(correctScore)]);
  const opts: { score: Score; tag: Role | 'rhythm' | null }[] = [];
  for (let a = 0; a < 40 && opts.length < 3; a++) {
    let which = Math.floor(r() * parts.length);
    if (parts.length > 1 && (focus === 'S' || focus === 'B')) which = parts.findIndex(p => p.role === focus) >= 0 && r() < 0.75 ? parts.findIndex(p => p.role === focus) : which;
    const d = lineDistractor(parts, which, k, meter, level, r);
    if (!d) continue;
    const sc = partsScore(k, meter, bars, d.parts, tempo);
    const fp = fingerprint(sc);
    if (seen.has(fp)) continue;
    seen.add(fp);
    opts.push({ score: sc, tag: d.tag });
  }
  const all = shuffle([{ score: correctScore, tag: null as Role | 'rhythm' | null }, ...opts], r);
  return {
    answer: correctScore,
    options: all.map(o => o.score), correct: all.findIndex(o => o.score === correctScore), optionTags: all.map(o => o.tag),
    diffs: all.map(o => diffLines(o.score, correctScore)),
  };
}

export function buildMelodyExercise(type: 'melody1' | 'melody2', level: number, focus: Focus, r: Rng = rand): Exercise {
  const L: MelodyLevel = (type === 'melody1' ? MELODY_LEVELS : TWO_PART_LEVELS)[level - 1];
  for (let attempt = 0; ; attempt++) {
    try {
      const k = chooseKey(L.keys, L.minor, r);
      const meter = pick(L.meters, r);
      const bars = pick(L.bars, r);
      const harm = planHarmony(meter, bars, L.harmony, k.mode, 1, r);
      const bt = barTicks(meter);
      const rhythm = pickRhythm(meter, bars, L.tier, r);
      const phraseEnds = bars === 8 ? [3 * bt + rhythm[3].slice(0, -1).reduce((a, b) => a + b, 0)] : [];
      let parts: AnswerPart[];
      let tempo: number;
      const quick = rhythm.flat().some(d => d < 12);
      if (type === 'melody1') {
        const clef = r() < L.bassClef ? 'bass' : 'treble';
        const notes = genMelody({ key: k, meter, rhythm, harm, lvl: L, clef, r, phraseEnds });
        parts = [{ id: 'melody', label: 'Melody', role: clef === 'bass' ? 'B' : 'S', clef, notes }];
        tempo = meter.den === 8 ? 50 + Math.floor(r() * 12) : (quick ? 66 : 76) + Math.floor(r() * 14);
      } else {
        const bass = genBass(k, meter, harm, L, r);
        const mRhythm = L.tier <= 1 ? rhythm : pickRhythm(meter, bars, L.tier, r);
        const notes = genMelody({ key: k, meter, rhythm: mRhythm, harm, lvl: L, clef: 'treble', bass, r, phraseEnds });
        parts = [
          { id: 'melody', label: 'Upper voice', role: 'S', clef: 'treble', notes },
          { id: 'bass', label: 'Bass', role: 'B', clef: 'bass', notes: bass },
        ];
        tempo = meter.den === 8 ? 48 + Math.floor(r() * 10) : (quick ? 62 : 72) + Math.floor(r() * 12);
      }
      const mc = melodicMC(k, meter, bars, parts, tempo, level, focus, r);
      if (mc.options.length < 4) continue;
      return {
        id: uid(), type, level, score: mc.answer, key: k, meter, bars, roles: parts.map(p => p.role),
        info: [keyName(k), meterStr(meter), `${bars} bars`], parts,
        options: mc.options, correct: mc.correct, optionTags: mc.optionTags, diffs: mc.diffs,
      };
    } catch (e) {
      if (attempt > 25) throw e;
    }
  }
}

export function buildPianoExercise(level: number, focus: Focus, r: Rng = rand): Exercise {
  const L = PIANO_LEVELS[level - 1];
  for (let attempt = 0; ; attempt++) {
    try {
      const k = chooseKey(L.keys, L.minor, r);
      const meter = pick(L.meters, r);
      const bars = pick(L.bars, r);
      const pc = pianoPiece(k, meter, bars, L, r);
      const parts: AnswerPart[] = [
        { id: 'melody', label: 'Melody', role: 'S', clef: 'treble', notes: pc.melody },
        { id: 'bass', label: 'Bass', role: 'B', clef: 'bass', notes: pc.bass },
      ];
      const mc = melodicMC(k, meter, bars, parts, pc.score.tempo, level, focus, r);
      if (mc.options.length < 4) continue;
      const hasInner2 = pc.score.voices[1].events.some(e => e.notes.length === 2);
      return {
        id: uid(), type: 'piano', level, score: pc.score, key: k, meter, bars,
        roles: hasInner2 ? ['S', 'A', 'T', 'B'] : ['S', 'A', 'B'],
        info: [keyName(k), meterStr(meter), `${bars} bars`, { sustain: 'Sustained', pulse: 'Pulsing', afterbeat: 'Afterbeat' }[pc.style]],
        texture: 'Piano', parts, options: mc.options, correct: mc.correct, optionTags: mc.optionTags, diffs: mc.diffs,
      };
    } catch (e) {
      if (attempt > 25) throw e;
    }
  }
}

export function buildSingleExercise(level: number, focus: Focus, r: Rng = rand): Exercise {
  const b = buildSingle(level, focus, r);
  return {
    id: uid(), type: 'single', level, score: b.score, key: b.score.key, meter: b.score.meter, bars: 1, roles: b.q.roles,
    info: [`${b.q.roles.length} voices`],
    options: b.options, correct: b.correct, optionTags: b.optionTags,
    diffs: b.options.map(o => diffScores(o, b.score)), single: b.q,
  };
}

export function buildExercise(type: ExType, level: number, focus: Focus, r: Rng = rand): Exercise {
  if (type === 'single') return buildSingleExercise(level, focus, r);
  if (type === 'melody1' || type === 'melody2') return buildMelodyExercise(type, level, focus, r);
  if (type === 'piano') return buildPianoExercise(level, focus, r);
  return buildChordExercise(type, level, focus, r);
}

/** Orientation: I–IV–V7–I cadence in the exercise key, in keyboard style. */
export function cadenceScore(k: Key): Score {
  const toks = ['I', 'IV', 'V7', 'I'];
  const chords = toks.map(parseToken);
  const plan: ChordPlan = { texture: 'keyboard', meter: { num: 4, den: 4 }, durs: [24, 24, 24, 72], tempo: 92, spec: { ranges: [[64, 79], [58, 74], [53, 70], [40, 55]], close: true }, roles: ['S', 'A', 'T', 'B'] };
  const vs = voiceProgression(k, chords, plan.spec, () => 0.5, 0);
  const s = realizeChords(k, chords, vs, plan);
  s.labels = chords.map((c, i) => chordLabel(k, c, i * 24));
  return s;
}

