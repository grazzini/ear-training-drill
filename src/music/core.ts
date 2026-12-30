// Core music data types and pitch/key utilities.

export const PPQ = 24; // ticks per quarter note
export type Role = 'S' | 'A' | 'T' | 'B';
export const ROLES: Role[] = ['S', 'A', 'T', 'B'];
export const ROLE_NAMES: Record<Role, string> = { S: 'Soprano', A: 'Alto', T: 'Tenor', B: 'Bass' };

/** A spelled pitch. step: 0..6 = C..B, alter: -2..2, octave: scientific (C4 = middle C). */
export interface Pitch { step: number; alter: number; octave: number }
export interface PC { step: number; alter: number }

export const STEP_PC = [0, 2, 4, 5, 7, 9, 11];
export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

export const mod = (n: number, m: number) => ((n % m) + m) % m;
export const midiOf = (p: Pitch) => 12 * (p.octave + 1) + STEP_PC[p.step] + p.alter;
export const diaOf = (p: Pitch) => p.octave * 7 + p.step;
export const pcOf = (p: PC) => mod(STEP_PC[p.step] + p.alter, 12);
export const samePitch = (a: Pitch, b: Pitch) => midiOf(a) === midiOf(b);
export const pitchFromDia = (dia: number, alter: number): Pitch => ({ step: mod(dia, 7), octave: Math.floor(dia / 7), alter });

export function accidentalStr(alter: number) {
  return ['𝄫', '♭', '', '♯', '𝄪'][alter + 2];
}
export function pcName(p: PC, unicode = true) {
  return LETTERS[p.step] + (unicode ? accidentalStr(p.alter) : ['bb', 'b', '', '#', '##'][p.alter + 2]);
}
export function pitchName(p: Pitch) { return pcName(p) + p.octave; }
/** VexFlow key string, e.g. "c#/4". */
export function vfKey(p: Pitch) {
  return LETTERS[p.step].toLowerCase() + ['bb', 'b', '', '#', '##'][p.alter + 2] + '/' + p.octave;
}

// ---------- Keys ----------
export type Mode = 'major' | 'minor';
export interface Key {
  tonic: PC;
  mode: Mode;
  fifths: number; // key signature: + sharps, - flats
}

const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F

export function keySigAlter(fifths: number, step: number) {
  if (fifths > 0) return SHARP_ORDER.slice(0, fifths).includes(step) ? 1 : 0;
  if (fifths < 0) return FLAT_ORDER.slice(0, -fifths).includes(step) ? -1 : 0;
  return 0;
}

// Major tonics on the circle of fifths, index = fifths + 7
const MAJOR_TONICS: PC[] = [
  { step: 0, alter: -1 }, { step: 4, alter: -1 }, { step: 1, alter: -1 }, { step: 5, alter: -1 }, { step: 2, alter: -1 },
  { step: 6, alter: -1 }, { step: 3, alter: 0 }, { step: 0, alter: 0 }, { step: 4, alter: 0 }, { step: 1, alter: 0 },
  { step: 5, alter: 0 }, { step: 2, alter: 0 }, { step: 6, alter: 0 }, { step: 3, alter: 1 }, { step: 0, alter: 1 },
];

export function makeKey(fifths: number, mode: Mode): Key {
  const maj = MAJOR_TONICS[fifths + 7];
  if (mode === 'major') return { tonic: maj, mode, fifths };
  // relative minor: down a minor third (letter - 2)
  const step = mod(maj.step - 2, 7);
  return { tonic: { step, alter: keySigAlter(fifths, step) }, mode, fifths };
}

export function keyName(k: Key) { return `${pcName(k.tonic)} ${k.mode}`; }
/** VexFlow key signature spec. */
export function vfKeySpec(k: Key) {
  const maj = MAJOR_TONICS[k.fifths + 7];
  return LETTERS[maj.step] + ['bb', 'b', '', '#', '##'][maj.alter + 2];
}

/** Pitch for scale degree `deg` (0 = tonic, may be negative or > 6) relative to tonic in `tonicOctave`. */
export function degPitch(k: Key, tonicOctave: number, deg: number, chroma = 0): Pitch {
  const dia = tonicOctave * 7 + k.tonic.step + deg;
  const step = mod(dia, 7);
  return { step, octave: Math.floor(dia / 7), alter: keySigAlter(k.fifths, step) + chroma };
}
/** Scale degree (0..6) of a pitch's letter in key. */
export function degreeOf(k: Key, p: PC) { return mod(p.step - k.tonic.step, 7); }
/** Chroma of pitch relative to key signature. */
export function chromaOf(k: Key, p: PC) { return p.alter - keySigAlter(k.fifths, p.step); }

/** Spell a MIDI note sensibly in a key (used by the answer editor). */
export function spellMidi(k: Key, midi: number): Pitch {
  const pc = mod(midi, 12);
  const octaveOf = (step: number, alter: number) => Math.floor((midi - STEP_PC[step] - alter) / 12) - 1;
  // diatonic first
  for (let step = 0; step < 7; step++) {
    const alter = keySigAlter(k.fifths, step);
    if (pcOf({ step, alter }) === pc) return { step, alter, octave: octaveOf(step, alter) };
  }
  // in minor: raised 6 and 7
  if (k.mode === 'minor') {
    for (const d of [6, 5]) {
      const step = mod(k.tonic.step + d, 7);
      const alter = keySigAlter(k.fifths, step) + 1;
      if (pcOf({ step, alter }) === pc) return { step, alter, octave: octaveOf(step, alter) };
    }
  }
  // chromatic: sharps in sharp keys / C, flats in flat keys
  const preferSharp = k.fifths >= 0;
  for (let step = 0; step < 7; step++) {
    const base = keySigAlter(k.fifths, step);
    const alter = base + (preferSharp ? 1 : -1);
    if (pcOf({ step, alter }) === pc && Math.abs(alter) <= 1) return { step, alter, octave: octaveOf(step, alter) };
  }
  for (let step = 0; step < 7; step++) {
    for (const alter of [1, -1, 0, 2, -2]) {
      if (pcOf({ step, alter }) === pc) return { step, alter, octave: octaveOf(step, alter) };
    }
  }
  throw new Error('unspellable');
}

/** All enharmonic respellings of a pitch, simplest first. */
export function enharmonics(p: Pitch): Pitch[] {
  const midi = midiOf(p);
  const out: Pitch[] = [];
  for (let step = 0; step < 7; step++) {
    for (const alter of [0, 1, -1, 2, -2]) {
      if (mod(STEP_PC[step] + alter, 12) === mod(midi, 12)) {
        out.push({ step, alter, octave: Math.floor((midi - STEP_PC[step] - alter) / 12) - 1 });
      }
    }
  }
  return out.sort((a, b) => Math.abs(a.alter) - Math.abs(b.alter));
}

// ---------- Scores ----------
export interface Meter { num: number; den: number }
export const barTicks = (m: Meter) => m.num * (PPQ * 4 / m.den);
export const isCompound = (m: Meter) => m.den === 8 && m.num % 3 === 0 && m.num > 3;
export const beatTicks = (m: Meter) => (isCompound(m) ? PPQ * 1.5 : PPQ * 4 / m.den);

export interface PNote { p: Pitch; role: Role }
export interface Ev {
  start: number;
  dur: number;
  notes: PNote[]; // empty = rest
  tie?: boolean; // tie all notes into the next event of this voice
}
export type Clef = 'treble' | 'bass';
export interface Voice {
  id: string; // e.g. 'melody', 'bass', 'rh', 'inner'
  staff: number; // index into score.staves
  stem?: 1 | -1; // 1 up, -1 down, undefined auto
  events: Ev[];
}
export interface ChordLabel { start: number; numeral: string; figure: string; of?: string }
export interface Score {
  key: Key;
  meter: Meter;
  bars: number;
  staves: Clef[];
  voices: Voice[];
  tempo: number; // quarter notes per minute
  pedal?: [number, number][]; // tick ranges with sustain pedal down
  labels?: ChordLabel[];
  /** a lone sonority: no time signature, drawn narrow and centered */
  isolated?: boolean;
}

export const totalTicks = (s: Score) => s.bars * barTicks(s.meter);

/** Duration splitting into standard note values (respecting bar lines). */
export const STD_DURS = [96, 72, 48, 36, 24, 18, 12, 9, 6, 3];
export function splitDuration(start: number, dur: number, meter: Meter, isRest = false): number[] {
  const bt = barTicks(meter);
  const beat = beatTicks(meter);
  const out: number[] = [];
  let t = start;
  const end = start + dur;
  while (t < end) {
    const barEnd = (Math.floor(t / bt) + 1) * bt;
    const lim = Math.min(end, barEnd);
    let chosen = 0;
    for (const d of STD_DURS) {
      if (d > bt || t + d > lim) continue;
      const pos = t % bt;
      let ok: boolean;
      if (isRest) {
        // rests start on a multiple of their own value; dotted rests only on compound beats or as a full bar
        const dotted = d === 72 || d === 36 || d === 18 || d === 9;
        if (pos === 0 && d === bt) ok = true;
        else if (dotted) ok = isCompound(meter) && (d === 36 || d === 72) && pos % beat === 0;
        else ok = pos % d === 0;
      } else if (d >= 48) ok = pos % (isCompound(meter) ? beat : PPQ) === 0;
      else if (d === 36) ok = pos % 12 === 0;
      else ok = pos % 3 === 0;
      if (ok) { chosen = d; break; }
    }
    if (!chosen) chosen = Math.min(3, lim - t) || lim - t;
    out.push(chosen);
    t += chosen;
  }
  return out;
}

/** Fill gaps in a voice's events with rests so the voice spans [0,total). */
export function withRests(events: Ev[], total: number, meter: Meter): Ev[] {
  const sorted = [...events].sort((a, b) => a.start - b.start);
  const out: Ev[] = [];
  let t = 0;
  const pushRest = (from: number, to: number) => {
    let s = from;
    for (const d of splitDuration(from, to - from, meter, true)) { out.push({ start: s, dur: d, notes: [] }); s += d; }
  };
  for (const e of sorted) {
    if (e.start > t) pushRest(t, e.start);
    out.push(e);
    t = Math.max(t, e.start + e.dur);
  }
  if (t < total) pushRest(t, total);
  return out;
}

/** Split events that cross barlines or have non-standard durations into tied pieces. */
export function normalizeEvents(events: Ev[], meter: Meter): Ev[] {
  const out: Ev[] = [];
  for (const e of events) {
    const parts = splitDuration(e.start, e.dur, meter, e.notes.length === 0);
    let s = e.start;
    parts.forEach((d, i) => {
      const last = i === parts.length - 1;
      out.push({ start: s, dur: d, notes: e.notes, tie: e.notes.length ? (last ? e.tie : true) : undefined });
      s += d;
    });
  }
  return out;
}

// ---------- Random helpers ----------
export type Rng = () => number;
export const rand: Rng = Math.random;
export const pick = <T>(arr: readonly T[], r: Rng = rand): T => arr[Math.floor(r() * arr.length)];
export function weighted<T>(items: readonly [T, number][], r: Rng = rand): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [it, w] of items) { if ((x -= w) <= 0) return it; }
  return items[items.length - 1][0];
}
export function shuffle<T>(arr: T[], r: Rng = rand): T[] {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
