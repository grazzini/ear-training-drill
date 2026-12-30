// Melody, bass-line and harmonic-plan generation for dictation exercises.
import {
  Key, Meter, Pitch, Rng, rand, pick, weighted, mod, midiOf, diaOf, degPitch, keySigAlter, barTicks, beatTicks, isCompound, PPQ,
} from './core';
import { Chord, chordTones, chordDegrees, generateProgression, parseToken, isDominantFn } from './harmony';
import type { MelodyLevel } from './levels';

// ---------- Rhythm library ----------
interface Pat { t: number; d: number[] }
const P = (t: number, ...d: number[]): Pat => ({ t, d });
const LIB: Record<string, { body: Pat[]; final: Pat[]; half: Pat[] }> = {
  '4/4': {
    body: [
      P(1, 24, 24, 24, 24), P(1, 48, 24, 24), P(1, 24, 24, 48), P(1, 48, 48), P(2, 24, 48, 24),
      P(2, 12, 12, 24, 24, 24), P(2, 24, 24, 12, 12, 24), P(2, 24, 12, 12, 24, 24), P(2, 12, 12, 12, 12, 24, 24), P(2, 24, 24, 24, 12, 12), P(2, 48, 12, 12, 24),
      P(3, 36, 12, 24, 24), P(3, 24, 36, 12, 24), P(3, 36, 12, 48), P(3, 36, 12, 36, 12), P(3, 24, 24, 36, 12),
      P(4, 24, 6, 6, 6, 6, 24, 24), P(4, 18, 6, 24, 24, 24), P(4, 24, 18, 6, 48), P(4, 12, 6, 6, 24, 48), P(4, 6, 6, 12, 24, 48), P(4, 24, 24, 6, 6, 12, 24),
      P(5, 12, 24, 12, 24, 24), P(5, 24, 12, 24, 12, 24), P(5, 12, 24, 12, 48), P(5, 24, 12, 24, 12, 12, 12),
    ],
    final: [P(1, 96), P(1, 48, 48), P(1, 24, 24, 48), P(2, 12, 12, 24, 48), P(3, 36, 12, 48)],
    half: [P(1, 48, 48), P(1, 24, 24, 48), P(1, 96), P(3, 36, 12, 48)],
  },
  '3/4': {
    body: [
      P(1, 24, 24, 24), P(1, 48, 24), P(1, 24, 48),
      P(2, 12, 12, 24, 24), P(2, 24, 12, 12, 24), P(2, 24, 24, 12, 12), P(2, 12, 12, 12, 12, 24),
      P(3, 36, 12, 24), P(3, 24, 36, 12),
      P(4, 18, 6, 24, 24), P(4, 24, 6, 6, 12, 24), P(4, 6, 6, 6, 6, 24, 24), P(4, 12, 6, 6, 48),
      P(5, 12, 24, 24, 12), P(5, 24, 12, 24, 12),
    ],
    final: [P(1, 72), P(1, 24, 48)],
    half: [P(1, 72), P(1, 24, 48)],
  },
  '2/4': {
    body: [P(1, 24, 24), P(1, 48), P(2, 12, 12, 24), P(2, 24, 12, 12), P(2, 12, 12, 12, 12), P(3, 36, 12), P(4, 6, 6, 12, 24), P(4, 18, 6, 24), P(4, 12, 6, 6, 24), P(4, 6, 6, 6, 6, 24), P(5, 12, 24, 12)],
    final: [P(1, 48)],
    half: [P(1, 48)],
  },
  '6/8': {
    body: [
      P(3, 36, 36), P(3, 24, 12, 36), P(3, 36, 24, 12), P(3, 24, 12, 24, 12), P(3, 12, 12, 12, 36), P(3, 12, 12, 12, 12, 12, 12), P(3, 36, 12, 12, 12),
      P(4, 18, 6, 12, 36), P(4, 36, 18, 6, 12), P(4, 12, 12, 12, 24, 12),
      P(5, 24, 12, 12, 24),
    ],
    final: [P(3, 72), P(3, 24, 12, 36)],
    half: [P(3, 72), P(3, 24, 12, 36)],
  },
};

export function meterKey(m: Meter) { return `${m.num}/${m.den}`; }

export function pickRhythm(meter: Meter, bars: number, tier: number, r: Rng = rand, simpler = 0): number[][] {
  const lib = LIB[meterKey(meter)];
  const bt = barTicks(meter);
  const maxT = Math.max(isCompound(meter) ? 3 : 1, tier - simpler);
  const body = lib.body.filter(p => p.t <= maxT && p.d.reduce((a, b) => a + b, 0) === bt);
  const pickBody = (avoid?: Pat) => weighted(body.filter(p => p !== avoid).map(p => [p, p.t === maxT ? 2 : 1] as [Pat, number]), r);
  const fin = weighted(lib.final.filter(p => p.t <= maxT).map(p => [p, 1] as [Pat, number]), r);
  const half = pick(lib.half.filter(p => p.t <= maxT), r);
  const A = pickBody(), B = pickBody(A), C = pickBody(A);
  let plan: Pat[];
  if (bars === 8) plan = [A, B, A, half, A, B, C, fin];
  else if (bars === 2) plan = [A, fin];
  else plan = [A, B, r() < 0.5 ? A : C, fin];
  return plan.map(p => p.d);
}

// ---------- Harmonic plan ----------
export interface HarmSlot { start: number; dur: number; chord: Chord }

export function planHarmony(meter: Meter, bars: number, harmonyLevel: number, mode: 'major' | 'minor', perBar: 1 | 2, r: Rng = rand): HarmSlot[] {
  const bt = barTicks(meter);
  const slot = bt / perBar;
  const phrase = (b: number, endHalf: boolean): string[] => {
    const n = b * perBar - (perBar === 2 ? 1 : 0); // final chord fills the last bar
    if (endHalf) return generateProgression(n + 1, harmonyLevel, mode, r).slice(0, n);
    return generateProgression(n, harmonyLevel, mode, r);
  };
  const toks = bars === 8 ? [...phrase(4, true), ...phrase(4, false)] : phrase(bars, false);
  const slots: HarmSlot[] = [];
  let t = 0;
  const phraseLen = bars === 8 ? 4 : bars;
  let idx = 0;
  for (let ph = 0; ph < bars / phraseLen; ph++) {
    const n = phraseLen * perBar - (perBar === 2 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const last = i === n - 1;
      const dur = last && perBar === 2 ? bt : slot;
      slots.push({ start: t, dur, chord: parseToken(toks[idx++]) });
      t += dur;
    }
  }
  return slots;
}

export const harmonyAt = (h: HarmSlot[], t: number) => h.find(s => t >= s.start && t < s.start + s.dur) ?? h[h.length - 1];

// ---------- Pitch windows ----------
export function tonicOctaveFor(k: Key, clef: 'treble' | 'bass') {
  const base = k.tonic.step <= 4 ? 4 : 3;
  return clef === 'treble' ? base : base - 2;
}
function degWindow(k: Key, tonicOct: number, lo: number, hi: number): [number, number] {
  let a = 99, b = -99;
  for (let d = -14; d <= 21; d++) {
    const m = midiOf(degPitch(k, tonicOct, d));
    if (m >= lo && m <= hi) { a = Math.min(a, d); b = Math.max(b, d); }
  }
  return [a, b];
}

// ---------- Bass line ----------
export interface LineNote { start: number; dur: number; p: Pitch }

export function genBass(k: Key, meter: Meter, harm: HarmSlot[], lvl: MelodyLevel, r: Rng = rand, opts: { lo?: number; hi?: number; walking?: number } = {}): LineNote[] {
  const lo = opts.lo ?? 40, hi = opts.hi ?? 60;
  const beat = beatTicks(meter);
  const walking = opts.walking ?? (lvl.tier >= 4 ? 0.45 : lvl.tier >= 2 ? 0.25 : 0);
  // pick octave per slot by DP on chord bass tones
  const opts2 = harm.map(s => {
    const ct = chordTones(k, s.chord);
    const t = ct.tones[ct.bassIndex];
    const list: Pitch[] = [];
    for (let o = 1; o <= 4; o++) { const p = { step: t.step, alter: t.alter, octave: o }; const m = midiOf(p); if (m >= lo && m <= hi) list.push(p); }
    return list;
  });
  const n = harm.length;
  const cost: number[][] = [], back: number[][] = [];
  const center = (lo + hi) / 2 - 2;
  opts2[0].forEach((p, i) => { (cost[0] ??= [])[i] = Math.abs(midiOf(p) - center) * 0.15 + r(); (back[0] ??= [])[i] = -1; });
  for (let s = 1; s < n; s++) {
    cost[s] = []; back[s] = [];
    opts2[s].forEach((p, i) => {
      let best = Infinity, bj = -1;
      opts2[s - 1].forEach((q, j) => {
        const leap = Math.abs(midiOf(p) - midiOf(q));
        const c = cost[s - 1][j] + leap * 0.25 + (leap === 6 ? 6 : 0) + (leap > 12 ? 10 : 0) + (leap === 0 ? 1 : 0);
        if (c < best) { best = c; bj = j; }
      });
      cost[s][i] = best + Math.abs(midiOf(p) - center) * 0.08 + r() * 1.2;
      back[s][i] = bj;
    });
  }
  let bi = 0; cost[n - 1].forEach((c, i) => { if (c < cost[n - 1][bi]) bi = i; });
  const chosen: Pitch[] = [];
  for (let s = n - 1; s >= 0; s--) { chosen[s] = opts2[s][bi]; bi = back[s][bi]; }
  // rhythm & figuration
  const out: LineNote[] = [];
  harm.forEach((s, i) => {
    const p = chosen[i];
    const last = i === n - 1;
    const beats = Math.round(s.dur / beat);
    if (last || beats < 2 || r() >= walking || s.chord.cad64) { out.push({ start: s.start, dur: s.dur, p }); return; }
    // figurate: split into beats; second half moves by octave, to another chord tone, or passes to next bass note
    const next = chosen[i + 1];
    const half = isCompound(meter) ? beat : beats % 2 === 0 ? s.dur / 2 : beat * (beats - 1);
    const moveDur = s.dur - half;
    const ct = chordTones(k, s.chord);
    const nd = diaOf(next) - diaOf(p);
    let q: Pitch | null = null;
    const choice = r();
    if (Math.abs(nd) === 2 && choice < 0.6) {
      // passing tone toward the next bass note
      const dia = diaOf(p) + Math.sign(nd);
      const step = mod(dia, 7);
      q = { step, octave: Math.floor(dia / 7), alter: keySigAlter(k.fifths, step) };
      if (k.mode === 'minor' && mod(step - k.tonic.step, 7) === 6 && isDominantFn(harm[i + 1].chord)) q.alter += 1;
    } else if (choice < 0.8) {
      const oct = { ...p, octave: p.octave + (midiOf(p) + 12 <= hi ? 1 : -1) };
      if (midiOf(oct) >= lo - 2) q = oct;
    } else {
      // another chord tone (root <-> fifth)
      const t = ct.tones[ct.bassIndex === 0 ? 2 : 0];
      for (const o of [p.octave - 1, p.octave, p.octave + 1]) {
        const cand = { step: t.step, alter: t.alter, octave: o };
        const m = midiOf(cand);
        if (m >= lo && m <= hi && Math.abs(m - midiOf(p)) <= 7) { q = cand; break; }
      }
    }
    if (!q || Math.abs(midiOf(q) - midiOf(p)) === 6 || midiOf(q) < lo - 2 || midiOf(q) > hi + 2) { out.push({ start: s.start, dur: s.dur, p }); return; }
    out.push({ start: s.start, dur: half, p });
    out.push({ start: s.start + half, dur: moveDur, p: q });
  });
  return out;
}

// ---------- Melody ----------
export interface MelodyOpts {
  key: Key; meter: Meter; rhythm: number[][]; harm: HarmSlot[]; lvl: MelodyLevel; clef: 'treble' | 'bass';
  bass?: LineNote[]; r?: Rng; window?: [number, number]; phraseEnds?: number[]; // tick positions of half-cadence notes
}

interface Slot { start: number; dur: number; strong: boolean; down: boolean; chord: Chord; cts: number[] }

function chromaFor(k: Key, deg: number, chord: Chord, nextDeg: number | undefined, isCt: boolean): number {
  const d7 = mod(deg, 7);
  if (isCt) {
    const ct = chordTones(k, chord);
    const idx = chordDegrees(chord).indexOf(d7);
    const t = ct.tones[idx];
    return t.alter - keySigAlter(k.fifths, t.step);
  }
  if (k.mode === 'minor') {
    if (d7 === 6) {
      if (nextDeg !== undefined && nextDeg > deg && mod(nextDeg, 7) === 0) return 1;
      if (isDominantFn(chord) && chord.of === undefined) return 1;
      return 0;
    }
    if (d7 === 5 && nextDeg !== undefined && nextDeg > deg && mod(nextDeg, 7) === 6 && isDominantFn(chord)) return 1;
  }
  return 0;
}

export function genMelody(o: MelodyOpts): LineNote[] {
  const r = o.r ?? rand;
  const { key: k, meter, lvl } = o;
  const bt = barTicks(meter), beat = beatTicks(meter);
  const slots: Slot[] = [];
  let t = 0;
  for (const bar of o.rhythm) for (const d of bar) {
    const chord = harmonyAt(o.harm, t).chord;
    slots.push({ start: t, dur: d, strong: t % beat === 0, down: t % bt === 0, chord, cts: chordDegrees(chord) });
    t += d;
  }
  const n = slots.length;
  const tonicOct = tonicOctaveFor(k, o.clef);
  const [wLo, wHi] = o.window ?? (o.clef === 'treble' ? degWindow(k, tonicOct, 59, 79) : degWindow(k, tonicOct, 40, 62));
  const bassAt = (tt: number) => o.bass?.find(b => tt >= b.start && tt < b.start + b.dur);
  const halfCad = new Set(o.phraseEnds ?? []);
  const leapW = (iv: number) => {
    const a = Math.abs(iv);
    if (a === 0) return 0.35;
    if (a === 1) return 3;
    if (a > lvl.maxLeap) return 0;
    const L = lvl.leapiness * 3;
    return [0, 0, 2.2, 1.3, 1.1, 0.45, 0.05, 0.4][a] * L;
  };
  const isCt = (s: Slot, d: number) => s.cts.includes(mod(d, 7));

  const gen = (): number[] | null => {
    const degs: number[] = [];
    let lo = 99, hi = -99;
    for (let i = 0; i < n; i++) {
      const s = slots[i];
      let cands: [number, number][] = [];
      if (i === 0) {
        for (let d = wLo; d <= wHi; d++) {
          const m7 = mod(d, 7);
          if (![0, 2, 4].includes(m7)) continue;
          let w = m7 === 0 ? 3 : m7 === 4 ? 2 : 1.5;
          if (lvl.tier === 1 && m7 === 4 && d > 4) w *= 0.3;
          // start between the tonic and the fifth above it, away from the window edges
          if (d < 0) w *= 0.25;
          if (d > 7) w *= 0.3;
          w *= d - wLo < 2 || wHi - d < 3 ? 0.4 : 1;
          cands.push([d, w]);
        }
      } else {
        const prev = degs[i - 1];
        const prevIv = i > 1 ? prev - degs[i - 2] : 0;
        for (let iv = -7; iv <= 7; iv++) {
          const d = prev + iv;
          if (d < wLo || d > wHi) continue;
          const nlo = Math.min(lo, d), nhi = Math.max(hi, d);
          if (nhi - nlo > lvl.range) continue;
          let w = leapW(iv);
          if (!w) continue;
          const ct = isCt(s, d);
          if (s.down) w *= ct ? 5 : 0.03;
          else if (s.strong) w *= ct ? 3 : 0.15;
          else w *= ct ? 1.3 : Math.abs(iv) === 1 ? 1 : 0.05;
          if (Math.abs(prevIv) >= 3) w *= Math.sign(iv) === -Math.sign(prevIv) && Math.abs(iv) <= 2 ? 3 : 0.3;
          if (iv === 0 && prevIv === 0) w *= 0.1;
          // targets
          if (i === n - 1) { if (mod(d, 7) !== 0 || Math.abs(iv) > 2) continue; }
          if (i === n - 2 && ![1, 6].includes(mod(d, 7))) continue;
          if (halfCad.has(s.start) && ![1, 4, 6].includes(mod(d, 7))) w *= 0.02;
          cands.push([d, w]);
        }
      }
      if (!cands.length) return null;
      const d = weighted(cands, r);
      degs.push(d); lo = Math.min(lo, d); hi = Math.max(hi, d);
    }
    return degs;
  };

  const toPitches = (degs: number[]) => degs.map((d, i) => {
    const s = slots[i];
    return degPitch(k, tonicOct, d, chromaFor(k, d, s.chord, degs[i + 1], isCt(s, d)));
  });

  const score = (degs: number[]): number => {
    const ps = toPitches(degs);
    const ms = ps.map(midiOf);
    let c = 0;
    for (let i = 0; i < n; i++) {
      const s = slots[i];
      const ct = isCt(s, degs[i]);
      const ivIn = i ? degs[i] - degs[i - 1] : 0;
      const ivOut = i < n - 1 ? degs[i + 1] - degs[i] : 0;
      if (!ct) {
        const stepIn = Math.abs(ivIn) === 1 || ivIn === 0, stepOut = Math.abs(ivOut) === 1;
        if (s.down) c += lvl.tier >= 4 && Math.abs(ivOut) === 1 && ivOut < 0 ? 2 : 6;
        else if (s.strong) c += stepIn && stepOut ? 1.5 : 5;
        else c += stepIn && stepOut ? 0.2 : 6;
      }
      if (i) {
        const semi = ms[i] - ms[i - 1];
        const as = Math.abs(semi), ad = Math.abs(ivIn);
        if (ad >= 2) c += (1 - lvl.leapiness) * 0.9 * Math.pow(ad - 1, 0.7);
        if (ad >= 2 && s.dur <= 6) c += 1.5; // leaps in sixteenths are awkward to sing
        if (as === 3 && ad === 1) c += 12; // augmented second
        if (as === 6) c += lvl.chromatic ? 3 : 8; // tritone
        if (ad === 1 && as === 0) c += 12;
        if (ad >= 3 && i < n - 1 && !(Math.sign(ivOut) === -Math.sign(ivIn) && Math.abs(ivOut) <= 2)) c += 1.5;
        if (i > 1) {
          const prevIv = degs[i - 1] - degs[i - 2];
          if (Math.abs(prevIv) >= 2 && ad >= 2 && Math.sign(prevIv) === Math.sign(ivIn)) {
            const span = Math.abs(prevIv + ivIn);
            const sameChord = slots[i].chord === slots[i - 1].chord && isCt(slots[i], degs[i]) && isCt(slots[i - 1], degs[i - 1]) && isCt(slots[i - 2], degs[i - 2]);
            c += span > 4 ? (sameChord ? 1 : 4) : 0.5;
          }
        }
        if (i > 1 && ivIn === 0 && degs[i - 1] === degs[i - 2]) c += 3;
        if (ivIn === 0) c += lvl.ties ? 0.4 : 0.9;
      }
      // leading tone in a dominant should rise
      if (ps[i].alter - keySigAlter(k.fifths, ps[i].step) === 1 && i < n - 1 && ms[i + 1] - ms[i] !== 1 && !lvl.chromatic) c += 1.5;
    }
    const max = Math.max(...degs), min = Math.min(...degs);
    const maxCount = degs.filter(d => d === max).length;
    if (maxCount > 2) c += 1.5;
    if (degs[0] === max && maxCount === 1) c += 1;
    if (max - min < 4) c += 2;
    // stepwise runs
    let run = 0, dir = 0;
    for (let i = 1; i < n; i++) {
      const iv = degs[i] - degs[i - 1];
      if (Math.abs(iv) === 1 && Math.sign(iv) === dir) run++; else { run = Math.abs(iv) === 1 ? 1 : 0; dir = Math.sign(iv); }
      if (run > 5) c += 1;
    }
    // motivic: bar 3 echoing bar 1 by sequence or repetition
    const barIdx = (b: number) => slots.map((s, i) => [s, i] as const).filter(([s]) => Math.floor(s.start / bt) === b).map(([, i]) => i);
    const b0 = barIdx(0), b2 = barIdx(2);
    if (b0.length > 1 && b0.length === b2.length) {
      const iv0 = b0.slice(1).map((x, j) => degs[x] - degs[b0[j]]);
      const iv2 = b2.slice(1).map((x, j) => degs[x] - degs[b2[j]]);
      if (iv0.every((v, j) => v === iv2[j])) c -= degs[b0[0]] === degs[b2[0]] ? 0.5 : 1.5;
    }
    // counterpoint against a bass line
    if (o.bass) {
      let prevInt: number | null = null, prevB: number | null = null;
      for (let i = 0; i < n; i++) {
        const b = bassAt(slots[i].start);
        if (!b) continue;
        const bm = midiOf(b.p);
        const int = ms[i] - bm;
        if (int <= 2) return Infinity;
        const ic = mod(int, 12);
        const dis = [1, 2, 5, 6, 10, 11].includes(ic);
        const ct = isCt(slots[i], degs[i]);
        if (dis && slots[i].strong && ct) c += 4; // e.g. a 4th above the bass
        if (dis && slots[i].strong && !ct) c += 2;
        if (prevInt !== null && prevB !== null && i) {
          const moved = ms[i] !== ms[i - 1] && bm !== prevB;
          if (moved && (ic === 0 || ic === 7) && mod(prevInt, 12) === ic) c += slots[i].strong ? 14 : 6;
          if (moved && (ic === 0 || ic === 7) && slots[i].down && Math.sign(ms[i] - ms[i - 1]) === Math.sign(bm - prevB) && Math.abs(degs[i] - degs[i - 1]) > 1) c += 3;
        }
        if (int > 31) c += 2;
        if (int < 7) c += 1;
        prevInt = int; prevB = bm;
      }
      const lastB = o.bass[o.bass.length - 1];
      if (mod(ms[n - 1] - midiOf(lastB.p), 12) !== 0) c += 3;
    }
    return c;
  };

  const found: { degs: number[]; c: number }[] = [];
  for (let a = 0; a < 500 && found.length < 160; a++) {
    const d = gen();
    if (!d) continue;
    const c = score(d);
    if (c < Infinity) found.push({ degs: d, c });
  }
  if (!found.length) throw new Error('melody generation failed');
  found.sort((a, b) => a.c - b.c);
  const chosen = pick(found.slice(0, Math.min(4, found.length)), r).degs;
  const ps = toPitches(chosen);

  // chromatic decoration
  if (lvl.chromatic) {
    let changes = 0;
    for (let i = 1; i < n - 2 && changes < 2; i++) {
      const s = slots[i];
      if (s.strong || isCt(s, chosen[i]) || r() < 0.4) continue;
      const m = midiOf(ps[i]), mn = midiOf(ps[i + 1]), mp = midiOf(ps[i - 1]);
      if (chosen[i + 1] - chosen[i] === 1 && mn - m === 2) {
        const np = { ...ps[i], alter: ps[i].alter + 1 };
        if (Math.abs(midiOf(np) - mp) !== 3) { ps[i] = np; changes++; }
      } else if (chosen[i + 1] - chosen[i] === -1 && mn - m === -2 && k.mode === 'major') {
        const np = { ...ps[i], alter: ps[i].alter - 1 };
        if (Math.abs(midiOf(np) - mp) !== 3) { ps[i] = np; changes++; }
      }
    }
  }
  let notes: LineNote[] = slots.map((s, i) => ({ start: s.start, dur: s.dur, p: ps[i] }));
  // ties across barlines when a pitch repeats (syncopation level)
  if (lvl.ties) {
    const merged: LineNote[] = [];
    for (const nt of notes) {
      const prev = merged[merged.length - 1];
      if (prev && midiOf(prev.p) === midiOf(nt.p) && nt.start % bt === 0 && prev.dur <= PPQ && nt.start < (o.rhythm.length - 1) * bt && r() < 0.8) {
        prev.dur += nt.dur;
      } else merged.push({ ...nt });
    }
    notes = merged;
  }
  return notes;
}
