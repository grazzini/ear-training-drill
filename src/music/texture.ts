// Realize harmony and lines as idiomatic notated textures (Score objects).
import {
  Key, Meter, Score, Voice, Ev, Role, Pitch, Rng, rand, weighted, midiOf, mod, pcOf, barTicks, beatTicks, isCompound, withRests, PPQ,
} from './core';
import { Chord, chordLabel, chordTones } from './harmony';
import { Voicing, VoicingSpec, SPECS } from './voicing';
import { HarmSlot, LineNote, genBass, genMelody, pickRhythm, planHarmony } from './melody';
import type { MelodyLevel } from './levels';

export type TextureId = 'chorale' | 'keyboard' | 'repeated' | 'waltz' | 'arpeggio';

export const TEXTURE_NAMES: Record<TextureId, string> = {
  chorale: 'Chorale', keyboard: 'Keyboard style', repeated: 'Repeated chords', waltz: 'Waltz', arpeggio: 'Broken chords',
};

export interface ChordPlan {
  texture: TextureId;
  meter: Meter;
  durs: number[]; // chord durations in ticks
  tempo: number;
  spec: VoicingSpec;
  roles: Role[];
  sub?: 'halves' | 'quarters' | 'hq';
}

/** Decide meter, rhythm and voicing spec for a chord-progression exercise. */
export function planChords(texture: TextureId, n: number, nVoices: 3 | 4, r: Rng = rand): ChordPlan {
  const four = nVoices === 4;
  let meter: Meter = { num: 4, den: 4 };
  let durs: number[] = [];
  let tempo = 72;
  let sub: ChordPlan['sub'];
  const fill = (slot: number[], bt: number) => {
    // cycle slot durations; extend the final chord to the end of its bar
    const out: number[] = [];
    let t = 0;
    for (let i = 0; i < n; i++) {
      const d = slot[i % slot.length];
      out.push(d); t += d;
    }
    const rem = (bt - (t % bt)) % bt;
    out[n - 1] += rem;
    if (out[n - 1] < bt / 2 && bt >= 72) out[n - 1] += bt; // let the final chord ring
    return out;
  };
  switch (texture) {
    case 'chorale':
    case 'keyboard': {
      sub = weighted([['halves', 3], ['quarters', 2], ['hq', 1.5]], r);
      if (sub === 'hq') { meter = { num: 3, den: 4 }; durs = fill([48, 24], 72); tempo = 76 + Math.floor(r() * 12); }
      else if (sub === 'quarters') { durs = fill([24], 96); tempo = 66 + Math.floor(r() * 10); }
      else { durs = fill([48], 96); tempo = 80 + Math.floor(r() * 14); }
      break;
    }
    case 'repeated':
      durs = fill([48], 96); tempo = 84 + Math.floor(r() * 12); break;
    case 'waltz':
      meter = { num: 3, den: 4 }; durs = fill([72], 72); tempo = 126 + Math.floor(r() * 18); break;
    case 'arpeggio': {
      const m = weighted([['44', 2], ['68', 1.5], ['34', 1]], r);
      if (m === '68') { meter = { num: 6, den: 8 }; durs = fill([72], 72); tempo = 56 + Math.floor(r() * 10); }
      else if (m === '34') { meter = { num: 3, den: 4 }; durs = fill([72], 72); tempo = 84 + Math.floor(r() * 12); }
      else { durs = fill([48], 96); tempo = 72 + Math.floor(r() * 12); }
      break;
    }
  }
  let spec: VoicingSpec, roles: Role[];
  if (four) {
    spec = texture === 'chorale' ? SPECS.chorale4 : SPECS.keyboard4;
    roles = ['S', 'A', 'T', 'B'];
  } else if (texture === 'chorale' && r() < 0.4) {
    spec = SPECS.low3; roles = ['S', 'T', 'B'];
  } else {
    spec = texture === 'chorale' ? SPECS.chorale3 : SPECS.keyboard3;
    roles = ['S', 'A', 'B'];
  }
  return { texture, meter, durs, tempo, spec, roles, sub };
}

const ev = (start: number, dur: number, ps: Pitch[], roles: Role[]): Ev => ({ start, dur, notes: ps.map((p, i) => ({ p, role: roles[i] })) });

/** Build the score for a voiced progression in a texture. Event structure is identical for any voicings of the same plan. */
export function realizeChords(k: Key, chords: Chord[], vs: Voicing[], plan: ChordPlan): Score {
  const { meter, durs, roles, texture } = plan;
  const n = vs[0].length;
  const total = durs.reduce((a, b) => a + b, 0);
  const bars = Math.ceil(total / barTicks(meter));
  const starts: number[] = [];
  durs.reduce((t, d) => { starts.push(t); return t + d; }, 0);
  const upperRoles = roles.slice(0, n - 1);
  const voices: Voice[] = [];
  const pedal: [number, number][] = [];
  const last = chords.length - 1;
  const ps = (i: number) => vs[i].map(x => x.p);

  if (texture === 'chorale') {
    const lay: { staff: number; stem: 1 | -1 | undefined; idx: number }[] = n === 4
      ? [{ staff: 0, stem: 1, idx: 0 }, { staff: 0, stem: -1, idx: 1 }, { staff: 1, stem: 1, idx: 2 }, { staff: 1, stem: -1, idx: 3 }]
      : roles[1] === 'T'
        ? [{ staff: 0, stem: undefined, idx: 0 }, { staff: 1, stem: 1, idx: 1 }, { staff: 1, stem: -1, idx: 2 }]
        : [{ staff: 0, stem: 1, idx: 0 }, { staff: 0, stem: -1, idx: 1 }, { staff: 1, stem: undefined, idx: 2 }];
    for (const l of lay) {
      voices.push({ id: roles[l.idx], staff: l.staff, stem: l.stem, events: vs.map((v, i) => ev(starts[i], durs[i], [v[l.idx].p], [roles[l.idx]])) });
    }
  } else {
    const rh: Ev[] = [], lh: Ev[] = [];
    vs.forEach((_, i) => {
      const s = starts[i], d = durs[i];
      const upper = ps(i).slice(0, n - 1), bass = ps(i)[n - 1];
      const final = i === last;
      if (texture === 'keyboard' || final) {
        rh.push(ev(s, d, upper, upperRoles));
        lh.push(ev(s, d, [bass], ['B']));
      } else if (texture === 'repeated') {
        const unit = d >= 48 ? 24 : 12;
        for (let t = 0; t < d; t += unit) rh.push(ev(s + t, unit, upper, upperRoles));
        lh.push(ev(s, d, [bass], ['B']));
      } else if (texture === 'waltz') {
        lh.push(ev(s, PPQ, [bass], ['B']));
        for (let t = PPQ; t < d; t += PPQ) rh.push(ev(s + t, PPQ, upper, upperRoles));
        pedal.push([s, s + d]);
      } else if (texture === 'arpeggio') {
        // broken chord in eighths over a held bass
        const order = n === 4 ? [2, 1, 0, 1] : [1, 0];
        const seq = n === 4 && isCompound(meter) ? [2, 1, 0, 1, 0, 1] : order;
        let j = 0;
        for (let t = 0; t < d; t += 12) {
          const vi = seq[j++ % seq.length];
          rh.push(ev(s + t, 12, [upper[vi]], [upperRoles[vi]]));
        }
        lh.push(ev(s, d, [bass], ['B']));
        pedal.push([s, s + d]);
      }
    });
    voices.push({ id: 'rh', staff: 0, events: rh });
    voices.push({ id: 'lh', staff: 1, events: lh });
  }
  for (const v of voices) v.events = withRests(v.events, bars * barTicks(meter), meter);
  const labels = chords.map((c, i) => chordLabel(k, c, starts[i]));
  return { key: k, meter, bars, staves: ['treble', 'bass'], voices, tempo: plan.tempo, pedal: pedal.length ? pedal : undefined, labels };
}

// ---------- Lines to score ----------
export function lineVoice(id: string, staff: number, notes: LineNote[], role: Role, stem?: 1 | -1): Voice {
  return { id, staff, stem, events: notes.map(n => ({ start: n.start, dur: n.dur, notes: [{ p: n.p, role }] })) };
}

export function linesScore(k: Key, meter: Meter, bars: number, parts: { id: string; notes: LineNote[]; role: Role; clef: 'treble' | 'bass' }[], tempo: number): Score {
  const total = bars * barTicks(meter);
  const staves = parts.map(p => p.clef);
  const voices = parts.map((p, i) => {
    const v = lineVoice(p.id, i, p.notes, p.role);
    v.events = withRests(v.events, total, meter);
    return v;
  });
  return { key: k, meter, bars, staves, voices, tempo };
}

// ---------- Piano texture (melody + inner voices + bass) ----------
export type PianoStyle = 'sustain' | 'pulse' | 'afterbeat';

export interface PianoPiece {
  score: Score;
  melody: LineNote[];
  bass: LineNote[];
  harm: HarmSlot[];
  style: PianoStyle;
}

export function pianoPiece(k: Key, meter: Meter, bars: number, lvl: MelodyLevel, r: Rng = rand): PianoPiece {
  const perBar: 1 | 2 = (meter.num === 4 || (isCompound(meter) && lvl.tier >= 4)) ? 2 : 1;
  const harm = planHarmony(meter, bars, lvl.harmony, k.mode, perBar, r);
  const bass = genBass(k, meter, harm, lvl, r, { lo: 36, hi: 57, walking: lvl.tier >= 3 ? 0.3 : 0.12 });
  const rhythm = pickRhythm(meter, bars, lvl.tier, r);
  const melody = genMelody({ key: k, meter, rhythm, harm, lvl, clef: 'treble', bass, r, window: windowFor(k) });
  const style: PianoStyle = meter.num === 2 ? weighted([['sustain', 1], ['pulse', 1]], r)
    : weighted([['sustain', 4], ['pulse', 3], ['afterbeat', isCompound(meter) ? 0 : 2]], r);
  const beat = beatTicks(meter);
  const melAt = (t: number) => melody.find(n => t >= n.start && t < n.start + n.dur)!;
  const bassAt = (t: number) => bass.find(n => t >= n.start && t < n.start + n.dur)!;

  // choose inner notes per harmony slot (DP for smoothness)
  type Inner = Pitch[];
  const options: Inner[][] = harm.map(s => {
    const mels = melody.filter(n => n.start < s.start + s.dur && n.start + n.dur > s.start).map(n => midiOf(n.p));
    const melLow = Math.min(...mels), melHigh = Math.max(...mels);
    const bassHigh = Math.max(...bass.filter(n => n.start < s.start + s.dur && n.start + n.dur > s.start).map(n => midiOf(n.p)));
    const ct = chordTones(k, s.chord);
    const lo = Math.max(bassHigh + 5, 52), hi = melLow - 3;
    const pool: { p: Pitch; ti: number }[] = [];
    ct.tones.forEach((t, ti) => {
      for (let o = 2; o <= 5; o++) {
        const p = { step: t.step, alter: t.alter, octave: o };
        const m = midiOf(p);
        if (m >= lo && m <= hi && melHigh - m <= 13) pool.push({ p, ti });
      }
    });
    const melStart = midiOf(melAt(s.start).p), bassStart = midiOf(bassAt(s.start).p);
    const present = new Set([mod(melStart, 12), mod(bassStart, 12)]);
    const lt = ct.leading.map(i => pcOf(ct.tones[i]));
    const res: { inner: Inner; c: number }[] = [];
    const evalSet = (set: { p: Pitch; ti: number }[]) => {
      const pcs = new Set(present);
      set.forEach(x => pcs.add(mod(midiOf(x.p), 12)));
      const tonesPc = ct.tones.map(pcOf);
      let c = 0;
      if (!pcs.has(tonesPc[1])) c += 5;
      if (!pcs.has(tonesPc[0])) c += 3;
      if (ct.tones[3] && !pcs.has(tonesPc[3])) c += 3;
      if (!pcs.has(tonesPc[2])) c += 0.7;
      const all = [melStart, bassStart, ...set.map(x => midiOf(x.p))];
      for (const l of lt) if (all.filter(m => mod(m, 12) === l).length > 1) c += 8;
      if (ct.tones[3]) { const s7 = pcOf(ct.tones[3]); if (all.filter(m => mod(m, 12) === s7).length > 1) c += 8; }
      if (set.length === 2 && midiOf(set[0].p) === midiOf(set[1].p)) c += 20;
      if (set.length === 2 && Math.abs(midiOf(set[0].p) - midiOf(set[1].p)) < 3) c += 2;
      return c;
    };
    for (let a = 0; a < pool.length; a++) {
      for (let b = a + 1; b < pool.length; b++) {
        const set = [pool[a], pool[b]].sort((x, y) => midiOf(y.p) - midiOf(x.p));
        res.push({ inner: set.map(x => x.p), c: evalSet(set) });
      }
      res.push({ inner: [pool[a].p], c: evalSet([pool[a]]) + 2.5 });
    }
    if (!res.length) res.push({ inner: [], c: 10 });
    res.sort((x, y) => x.c - y.c);
    return res.slice(0, 10).map(x => Object.assign(x.inner, { cost: x.c }) as Inner);
  });
  const costOf = (x: Inner) => (x as unknown as { cost: number }).cost ?? 0;
  const motion = (a: Inner, b: Inner, ia: number, ib: number) => {
    let c = 0;
    const ma = a.map(midiOf), mb = b.map(midiOf);
    for (let i = 0; i < Math.min(ma.length, mb.length); i++) {
      const d = Math.abs(ma[i] - mb[i]);
      c += d * 0.35 + (d > 4 ? 2 : 0);
    }
    if (ma.length !== mb.length) c += 1.5;
    // parallel perfects with melody or bass at slot onsets
    const outer = (i: number) => [midiOf(melAt(harm[i].start).p), midiOf(bassAt(harm[i].start).p)];
    const [ma0, ba0] = outer(ia), [mb0, bb0] = outer(ib);
    for (let i = 0; i < Math.min(ma.length, mb.length); i++) {
      for (const [x0, x1] of [[ma0, mb0], [ba0, bb0]]) {
        const i0 = mod(x0 - ma[i], 12), i1 = mod(x1 - mb[i], 12);
        if ((i0 === 0 || i0 === 7) && i0 === i1 && x0 !== x1 && ma[i] !== mb[i]) c += 12;
      }
    }
    return c;
  };
  const N = harm.length;
  const best: number[][] = [options[0].map(o => costOf(o) + r())];
  const back: number[][] = [options[0].map(() => -1)];
  for (let i = 1; i < N; i++) {
    best[i] = []; back[i] = [];
    options[i].forEach((o, oi) => {
      let bc = Infinity, bj = 0;
      options[i - 1].forEach((p, pj) => { const c = best[i - 1][pj] + motion(p, o, i - 1, i); if (c < bc) { bc = c; bj = pj; } });
      best[i][oi] = bc + costOf(o) + r() * 0.8; back[i][oi] = bj;
    });
  }
  let bi = 0; best[N - 1].forEach((c, i) => { if (c < best[N - 1][bi]) bi = i; });
  const inner: Inner[] = [];
  for (let i = N - 1; i >= 0; i--) { inner[i] = options[i][bi]; bi = back[i][bi]; }

  // rhythm of inner voices
  const innerEvs: Ev[] = [];
  const innerRoles = (len: number): Role[] => (len === 2 ? ['A', 'T'] : ['A']);
  const pedal: [number, number][] = [];
  harm.forEach((s, i) => {
    const notes = inner[i];
    if (!notes.length) return;
    const final = i === N - 1;
    const roles = innerRoles(notes.length);
    // never sound above the melody at any moment: inner top must stay below melody notes during each event
    const safe = (t0: number, d: number) => {
      const top = midiOf(notes[0]);
      return melody.filter(n => n.start < t0 + d && n.start + n.dur > t0).every(n => midiOf(n.p) > top);
    };
    if (style === 'sustain' || final) {
      // split at beat boundaries if the melody dips below the inner voice
      if (safe(s.start, s.dur)) innerEvs.push(ev(s.start, s.dur, notes, roles));
      else for (let t = s.start; t < s.start + s.dur; t += beat) if (safe(t, beat)) innerEvs.push(ev(t, beat, notes, roles));
    } else if (style === 'pulse') {
      for (let t = s.start; t < s.start + s.dur; t += beat) if (safe(t, beat)) innerEvs.push(ev(t, beat, notes, roles));
    } else {
      // afterbeat: rest on the chord's first beat, chords on the remaining beats
      for (let t = s.start + PPQ; t < s.start + s.dur; t += PPQ) if (safe(t, PPQ)) innerEvs.push(ev(t, PPQ, notes, roles));
      pedal.push([s.start, s.start + s.dur]);
    }
  });
  const total = bars * barTicks(meter);
  const voices: Voice[] = [
    { id: 'melody', staff: 0, stem: 1, events: withRests(melody.map(n => ev(n.start, n.dur, [n.p], ['S'])), total, meter) },
    { id: 'inner', staff: 0, stem: -1, events: withRests(innerEvs, total, meter) },
    { id: 'bass', staff: 1, events: withRests(bass.map(n => ev(n.start, n.dur, [n.p], ['B'])), total, meter) },
  ];
  const tempo = meter.den === 8 ? 54 + Math.floor(r() * 10) : 72 + Math.floor(r() * 16) - (lvl.tier >= 4 ? 8 : 0);
  const labels = harm.map(h => chordLabel(k, h.chord, h.start));
  return { score: { key: k, meter, bars, staves: ['treble', 'bass'], voices, tempo, pedal: pedal.length ? pedal : undefined, labels }, melody, bass, harm, style };
}

function windowFor(k: Key): [number, number] {
  // RH melody sits in the upper part of the treble staff to leave room for inner voices
  const tonicOct = k.tonic.step <= 4 ? 4 : 3;
  let a = 99, b = -99;
  for (let d = -14; d <= 21; d++) {
    const dia = tonicOct * 7 + k.tonic.step + d;
    const step = mod(dia, 7);
    const m = 12 * (Math.floor(dia / 7) + 1) + [0, 2, 4, 5, 7, 9, 11][step];
    if (m >= 64 && m <= 81) { a = Math.min(a, d); b = Math.max(b, d); }
  }
  return [a, b];
}

