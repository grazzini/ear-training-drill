// SATB / 3-voice voice-leading solver: enumerates voicings and picks a smooth path with dynamic programming.
import { Key, Pitch, midiOf, diaOf, mod, pcOf, Rng, rand } from './core';
import { Chord, chordTones, isDominantFn } from './harmony';

export interface VoicingSpec {
  ranges: [number, number][]; // per voice, top -> bottom (MIDI)
  close?: boolean; // upper voices (all but bass) within an octave
  preferOpen?: boolean;
}

export interface VNote { p: Pitch; m: number; ti: number } // ti = chord tone index (0 root,1 third,2 fifth,3 seventh)
export type Voicing = VNote[]; // top -> bottom

export const SPECS = {
  chorale4: { ranges: [[60, 79], [55, 74], [48, 67], [40, 60]] } as VoicingSpec,
  keyboard4: { ranges: [[63, 81], [58, 76], [54, 72], [38, 57]], close: true } as VoicingSpec,
  chorale3: { ranges: [[60, 79], [55, 72], [40, 60]] } as VoicingSpec,
  keyboard3: { ranges: [[62, 81], [57, 76], [38, 57]], close: true } as VoicingSpec,
  low3: { ranges: [[62, 79], [48, 64], [38, 55]] } as VoicingSpec,
};

function tonePitches(t: { step: number; alter: number }, ti: number, lo: number, hi: number): VNote[] {
  const out: VNote[] = [];
  for (let octave = 0; octave <= 8; octave++) {
    const p = { step: t.step, alter: t.alter, octave };
    const m = midiOf(p);
    if (m >= lo && m <= hi) out.push({ p, m, ti });
  }
  return out;
}

interface Ctx { key: Key; chord: Chord; ct: ReturnType<typeof chordTones>; leadingPcs: Set<number> }

function staticCost(v: Voicing, c: Ctx, spec: VoicingSpec): number {
  const n = v.length;
  const { chord, ct } = c;
  const counts = [0, 0, 0, 0];
  for (const x of v) counts[x.ti]++;
  const rootOptional = n === 3 && chord.seventh && chord.inv === 2;
  if (!counts[0] && !rootOptional) return Infinity; // root required
  if (!counts[1]) return Infinity; // third required
  if (chord.seventh && !counts[3]) return Infinity;
  if (counts[3] > 1) return Infinity;
  // never double a leading tone (incl. temporary ones)
  for (const li of ct.leading) if (counts[li] > 1) return Infinity;
  let cost = 0;
  const hasFifth = counts[2] > 0;
  if (counts[1] > 2 || counts[2] > 2) return Infinity;
  if (!hasFifth) {
    if (n === 4 && !chord.seventh) { if (counts[0] < 3) return Infinity; cost += 2.5; } // tripled root
    if (n === 4 && chord.seventh && counts[0] !== 2) return Infinity;
    if (chord.inv === 2) return Infinity;
  }
  if (n === 4 && !chord.seventh) {
    const doubled = counts.findIndex(x => x >= 2);
    if (chord.cad64) cost += doubled === 2 ? 0 : 4;
    else if (chord.deg === 6 && chord.of === undefined) cost += doubled === 1 ? -0.5 : doubled === 0 ? 3 : 1;
    else if (doubled === 1) cost += (ct.quality === 'm' || ct.quality === 'd') ? 1 : 3;
    else if (doubled === 2) cost += chord.inv === 2 ? 0 : 1.2;
    else if (doubled === 0 && chord.inv === 2) cost += 2;
  }
  if (n === 3 && !chord.seventh && !hasFifth) cost += 0.6;
  if (n === 3 && chord.seventh && counts[2] && chord.inv !== 2) return Infinity;
  // spacing and register
  for (let i = 0; i < n - 1; i++) {
    const gap = v[i].m - v[i + 1].m;
    if (i < n - 2 && gap > 12) return Infinity;
    if (i === n - 2 && gap > 24) return Infinity;
    if (i === n - 2 && gap > 19) cost += 1;
    if (gap === 0) cost += i < n - 2 ? 3 : Infinity;
  }
  if (spec.close && v[0].m - v[n - 2].m > 12) return Infinity;
  if (spec.close && v[n - 2].m - v[n - 1].m < 5) cost += 2;
  if (spec.preferOpen && n === 4 && v[0].m - v[2].m <= 12) cost += 0.8;
  const [slo, shi] = spec.ranges[0];
  const mid = (slo + shi) / 2;
  cost += Math.abs(v[0].m - mid) * 0.05;
  return cost;
}

function isPerfect(int: number) { const m = mod(int, 12); return m === 0 || m === 7; }

function transitionCost(a: Voicing, b: Voicing, ca: Ctx, cb: Ctx): number {
  const n = a.length;
  let cost = 0;
  // parallel / contrary perfect intervals
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const ia = a[i].m - a[j].m, ib = b[i].m - b[j].m;
      const moved = a[i].m !== b[i].m || a[j].m !== b[j].m;
      if (!moved) continue;
      if (isPerfect(ia) && isPerfect(ib) && mod(ia, 12) === mod(ib, 12)) {
        const sameDir = Math.sign(b[i].m - a[i].m) === Math.sign(b[j].m - a[j].m);
        cost += sameDir ? 200 : 40;
      }
      // d5 -> P5 between outer voices
      if (i === 0 && j === n - 1 && mod(ia, 12) === 6 && mod(ib, 12) === 7) cost += 6;
    }
  }
  // direct (hidden) fifths/octaves in outer voices with a leap in the soprano
  {
    const sMove = b[0].m - a[0].m, bMove = b[n - 1].m - a[n - 1].m;
    const ib = b[0].m - b[n - 1].m;
    if (sMove && bMove && Math.sign(sMove) === Math.sign(bMove) && isPerfect(ib) && Math.abs(sMove) > 2) cost += 10;
  }
  // overlap and melodic motion
  let sameDirCount = 0, upCount = 0;
  for (let i = 0; i < n; i++) {
    const mv = b[i].m - a[i].m;
    if (mv > 0) upCount++;
    if (mv !== 0) sameDirCount++;
    if (i > 0 && b[i].m > a[i - 1].m) cost += 6;
    if (i < n - 1 && b[i].m < a[i + 1].m) cost += 6;
    const am = Math.abs(mv);
    const steps = Math.abs(diaOf(b[i].p) - diaOf(a[i].p));
    const isBass = i === n - 1, isSop = i === 0;
    if (am === 3 && steps === 1) cost += 12; // augmented second
    if (am === 6) cost += isBass ? 5 : 9; // tritone leap
    if (isBass) {
      cost += am * 0.12 + (am > 7 && am !== 12 ? 3 : 0) + (am > 12 ? 20 : 0);
    } else if (isSop) {
      cost += am * 0.35 + (am > 4 ? 2.5 : 0) + (am > 7 ? 6 : 0) + (am === 0 ? 1.2 : 0);
    } else {
      cost += am * 0.45 + (am > 4 ? 2 : 0) + (am > 7 ? 8 : 0);
      if (am === 0) cost -= 0.6; // common tone
    }
  }
  if (sameDirCount === n && (upCount === n || upCount === 0)) cost += 3;
  // tendency tones
  if (isDominantFn(ca.chord)) {
    const targetRoot = ca.chord.of !== undefined ? ca.chord.of : ca.chord.deg === 4 || ca.chord.deg === 6 ? 0 : -1;
    const resolves = cb.chord.deg === targetRoot || (ca.chord.of === undefined && cb.chord.deg === 5) || cb.chord.cad64;
    if (resolves) {
      for (const li of ca.ct.leading) {
        const lpc = pcOf(ca.ct.tones[li]);
        for (let i = 0; i < n; i++) {
          if (mod(a[i].m, 12) !== lpc) continue;
          const mv = b[i].m - a[i].m;
          if (mv !== 1) cost += i === 0 || i === n - 1 ? 14 : (ca.chord.seventh && cb.chord.inv === 0 && n === 4 ? 1.5 : 3);
        }
      }
    }
  }
  if (ca.chord.seventh) {
    const spc = pcOf(ca.ct.tones[3]);
    for (let i = 0; i < n; i++) {
      if (mod(a[i].m, 12) !== spc) continue;
      const mv = b[i].m - a[i].m;
      const okUp = ca.chord.inv === 2 && cb.chord.inv === 1 && mv > 0 && mv <= 2; // V43 -> I6 passing
      if (!((mv === -1 || mv === -2) || okUp || mv === 0)) cost += 14;
      if (mv === 0) cost += 4;
    }
  }
  if (ca.chord.cad64) {
    // the 6th and 4th above the bass should descend by step
    for (let i = 0; i < n - 1; i++) {
      if (a[i].ti === 0 || a[i].ti === 1) {
        const mv = b[i].m - a[i].m;
        if (!(mv === -1 || mv === -2)) cost += 6;
      }
    }
  }
  return cost;
}

function makeCtx(k: Key, chord: Chord, given?: ReturnType<typeof chordTones>): Ctx {
  const ct = given ?? chordTones(k, chord);
  return { key: k, chord, ct, leadingPcs: new Set(ct.leading.map(i => pcOf(ct.tones[i]))) };
}

export function candidates(k: Key, chord: Chord, spec: VoicingSpec, given?: ReturnType<typeof chordTones>): { ctx: Ctx; list: { v: Voicing; cost: number }[] } {
  const ctx = makeCtx(k, chord, given);
  const ct = ctx.ct;
  const n = spec.ranges.length;
  const per: VNote[][] = spec.ranges.map(([lo, hi], vi) =>
    vi === n - 1 ? tonePitches(ct.tones[ct.bassIndex], ct.bassIndex, lo, hi) : ct.tones.flatMap((t, ti) => tonePitches(t, ti, lo, hi)));
  const list: { v: Voicing; cost: number }[] = [];
  const rec = (vi: number, acc: VNote[]) => {
    if (vi < 0) {
      const v = [...acc].reverse();
      const cost = staticCost(v, ctx, spec);
      if (cost < Infinity) list.push({ v, cost });
      return;
    }
    for (const x of per[vi]) {
      if (acc.length && x.m < acc[acc.length - 1].m) continue;
      acc.push(x); rec(vi - 1, acc); acc.pop();
    }
  };
  rec(n - 1, []);
  return { ctx, list };
}

/** Choose a voicing for each chord. jitter adds randomness for variety. */
export function voiceProgression(k: Key, chords: Chord[], spec: VoicingSpec, r: Rng = rand, jitter = 1.5): Voicing[] {
  const cands = chords.map(c => candidates(k, c, spec));
  if (cands.some(c => !c.list.length)) throw new Error('no voicing for ' + chords.map(c => c.token).join(' '));
  const n = chords.length;
  const best: number[][] = [];
  const back: number[][] = [];
  best[0] = cands[0].list.map(x => x.cost + r() * jitter * 2);
  back[0] = best[0].map(() => -1);
  for (let i = 1; i < n; i++) {
    best[i] = []; back[i] = [];
    const prev = cands[i - 1], cur = cands[i];
    cur.list.forEach((b, bi) => {
      let bc = Infinity, bj = -1;
      prev.list.forEach((a, ai) => {
        if (best[i - 1][ai] === Infinity) return;
        const c = best[i - 1][ai] + transitionCost(a.v, b.v, prev.ctx, cur.ctx);
        if (c < bc) { bc = c; bj = ai; }
      });
      // ending: soprano on tonic is preferred for final chord
      let endBonus = 0;
      if (i === n - 1 && chords[i].deg === 0 && !chords[i].cad64) endBonus = b.v[0].ti === 0 ? 0 : 1.5;
      best[i][bi] = bc + b.cost + endBonus + r() * jitter;
      back[i][bi] = bj;
    });
  }
  let bi = 0;
  best[n - 1].forEach((c, i) => { if (c < best[n - 1][bi]) bi = i; });
  const out: Voicing[] = [];
  for (let i = n - 1; i >= 0; i--) { out[i] = cands[i].list[bi].v; bi = back[i][bi]; }
  return out;
}

/** Total voice-leading cost of a fixed sequence of voicings (used to vet distractors). */
export function pathCost(k: Key, chords: Chord[], vs: Voicing[], spec: VoicingSpec): number {
  let cost = 0;
  const ctxs = chords.map(c => makeCtx(k, c));
  vs.forEach((v, i) => {
    cost += staticCost(v, ctxs[i], spec);
    if (i) cost += transitionCost(vs[i - 1], v, ctxs[i - 1], ctxs[i]);
  });
  return cost;
}
