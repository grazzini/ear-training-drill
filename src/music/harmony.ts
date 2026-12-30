// Chords, Roman numerals and functional progression generation.
import { Key, PC, pcOf, mod, keySigAlter, STEP_PC, Rng, rand, weighted, ChordLabel } from './core';

export interface Chord {
  deg: number; // root scale degree 0..6 (for applied chords: the root itself, e.g. V/V -> 1)
  inv: number; // 0 root, 1 first, 2 second, 3 third
  seventh: boolean;
  of?: number; // applied (secondary) chord: target degree
  cad64?: boolean;
  token: string;
}

export interface ChordTones {
  tones: PC[]; // root, third, fifth, (seventh)
  bassIndex: number; // index into tones of the bass note
  leading: number[]; // indexes of tones that are (temporary) leading tones
  quality: 'M' | 'm' | 'd' | 'A';
  seventhQ?: 'dom' | 'M7' | 'm7' | 'hd' | 'd7';
}

const semis = (a: PC, b: PC) => mod(pcOf(b) - pcOf(a), 12);

/** Spell the chord in a key. */
export function chordTones(k: Key, c: Chord): ChordTones {
  const letterAt = (deg: number) => mod(k.tonic.step + deg, 7);
  const diat = (deg: number): PC => {
    const step = letterAt(deg);
    return { step, alter: keySigAlter(k.fifths, step) };
  };
  const n = c.seventh ? 4 : 3;
  const tones: PC[] = [];
  let leading: number[] = [];
  if (c.of !== undefined) {
    // applied dominant: major triad (+ minor 7th) on c.deg
    const root = diat(c.deg);
    const want = [0, 4, 7, 10];
    for (let i = 0; i < n; i++) {
      const step = letterAt(c.deg + 2 * i);
      const nat = { step, alter: 0 };
      let alter = mod(STEP_PC[root.step] + root.alter + want[i] - STEP_PC[step], 12);
      if (alter > 6) alter -= 12;
      tones.push({ ...nat, alter });
    }
    leading = [1];
  } else {
    for (let i = 0; i < n; i++) {
      const d = c.deg + 2 * i;
      const t = diat(d);
      if (k.mode === 'minor' && mod(d, 7) === 6 && (c.deg === 4 || c.deg === 6)) t.alter += 1; // raised leading tone
      tones.push(t);
    }
    if (c.deg === 4) leading = [1];
    if (c.deg === 6) leading = [0];
  }
  const third = semis(tones[0], tones[1]);
  const fifth = semis(tones[0], tones[2]);
  const quality = third === 4 ? (fifth === 8 ? 'A' : 'M') : fifth === 6 ? 'd' : 'm';
  let seventhQ: ChordTones['seventhQ'];
  if (c.seventh) {
    const sv = semis(tones[0], tones[3]);
    seventhQ = quality === 'M' ? (sv === 10 ? 'dom' : 'M7') : quality === 'm' ? 'm7' : sv === 10 ? 'hd' : 'd7';
  }
  return { tones, bassIndex: c.inv, leading, quality, seventhQ };
}

const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export function chordLabel(k: Key, c: Chord, start = 0): ChordLabel {
  const ct = chordTones(k, c);
  let num = NUMERALS[c.of !== undefined ? 4 : c.deg];
  if (c.cad64) return { start, numeral: k.mode === 'minor' ? 'i' : 'I', figure: '64' };
  if (c.of === undefined && (ct.quality === 'm' || ct.quality === 'd')) num = num.toLowerCase();
  if (c.of === undefined) {
    if (ct.quality === 'd') num += ct.seventhQ === 'hd' ? 'ø' : '°';
    if (ct.quality === 'A') num += '+';
  }
  const figs = c.seventh ? ['7', '65', '43', '42'] : ['', '6', '64'];
  let of: string | undefined;
  if (c.of !== undefined) {
    const target = c.of;
    const tq = chordTones(k, { deg: target, inv: 0, seventh: false, token: '' }).quality;
    of = NUMERALS[target];
    if (tq === 'm' || tq === 'd') of = of.toLowerCase();
  }
  return { start, numeral: num, figure: figs[c.inv], of };
}

export function labelText(l: ChordLabel) {
  return l.numeral + (l.figure ? `<${l.figure}>` : '') + (l.of ? '/' + l.of : '');
}

// ---------- Token grammar ----------
// token: numeral (lowercase-insensitive) + figure + optional "/target"
const TOKEN_RE = /^(cad64|[iv]+o?)(7|65|43|42|6|64)?(?:\/([iv]+))?$/i;

export function parseToken(token: string): Chord {
  const m = token.match(TOKEN_RE);
  if (!m) throw new Error('bad token ' + token);
  if (m[1].toLowerCase() === 'cad64') return { deg: 0, inv: 2, seventh: false, cad64: true, token };
  const rn = m[1].replace(/o$/, '').toUpperCase();
  const deg = NUMERALS.indexOf(rn);
  const fig = m[2] ?? '';
  const seventh = ['7', '65', '43', '42'].includes(fig);
  const inv = seventh ? ['7', '65', '43', '42'].indexOf(fig) : ['', '6', '64'].indexOf(fig);
  if (m[3]) {
    const target = NUMERALS.indexOf(m[3].toUpperCase());
    return { deg: mod(target + 4, 7), inv, seventh, of: target, token };
  }
  return { deg, inv, seventh, token };
}

interface Rule { to: string; w: number; lvl: number }
// Transitions in major (minor reuses them; ii is replaced by ii6, iii avoided)
const T: Record<string, Rule[]> = {
  I: [
    { to: 'IV', w: 4, lvl: 1 }, { to: 'V', w: 3, lvl: 1 }, { to: 'vi', w: 2, lvl: 2 }, { to: 'ii6', w: 2, lvl: 2 },
    { to: 'I6', w: 1.5, lvl: 2 }, { to: 'ii', w: 1, lvl: 2 }, { to: 'IV6', w: 1, lvl: 3 }, { to: 'V6', w: 1.5, lvl: 3 },
    { to: 'vii6', w: 1, lvl: 3 }, { to: 'V43', w: 1, lvl: 3 }, { to: 'V65', w: 1, lvl: 3 }, { to: 'ii65', w: 1, lvl: 4 },
    { to: 'V7/IV', w: 1, lvl: 5 }, { to: 'V/vi', w: 0.6, lvl: 5 }, { to: 'V65/V', w: 0.6, lvl: 5 },
  ],
  I6: [
    { to: 'IV', w: 3, lvl: 2 }, { to: 'ii6', w: 2, lvl: 2 }, { to: 'ii', w: 1, lvl: 2 }, { to: 'V', w: 2, lvl: 2 },
    { to: 'ii65', w: 1.5, lvl: 4 }, { to: 'V43', w: 0.8, lvl: 3 }, { to: 'vii6', w: 0.8, lvl: 3 }, { to: 'V6/V', w: 0.8, lvl: 5 },
  ],
  IV: [
    { to: 'V', w: 4, lvl: 1 }, { to: 'I', w: 1.5, lvl: 1 }, { to: 'V7', w: 2, lvl: 3 }, { to: 'cad64', w: 2, lvl: 3 },
    { to: 'ii', w: 0.8, lvl: 2 }, { to: 'vii6', w: 1, lvl: 3 }, { to: 'I6', w: 0.6, lvl: 2 }, { to: 'V/V', w: 0.8, lvl: 5 },
  ],
  IV6: [{ to: 'V', w: 2, lvl: 3 }, { to: 'V6', w: 1, lvl: 3 }, { to: 'cad64', w: 1, lvl: 3 }],
  ii: [{ to: 'V', w: 4, lvl: 2 }, { to: 'V7', w: 2, lvl: 3 }, { to: 'cad64', w: 1.5, lvl: 3 }, { to: 'vii6', w: 0.7, lvl: 3 }],
  ii6: [{ to: 'V', w: 4, lvl: 2 }, { to: 'V7', w: 2, lvl: 3 }, { to: 'cad64', w: 2.5, lvl: 3 }, { to: 'vii6', w: 0.7, lvl: 3 }, { to: 'V/V', w: 0.6, lvl: 5 }],
  ii65: [{ to: 'V', w: 2, lvl: 4 }, { to: 'cad64', w: 2, lvl: 4 }, { to: 'V7', w: 2, lvl: 4 }],
  vi: [{ to: 'IV', w: 3, lvl: 2 }, { to: 'ii6', w: 2, lvl: 2 }, { to: 'ii', w: 2, lvl: 2 }, { to: 'IV6', w: 0.6, lvl: 3 }, { to: 'V', w: 0.6, lvl: 2 }, { to: 'ii65', w: 1, lvl: 4 }, { to: 'V65/V', w: 0.6, lvl: 5 }],
  V: [{ to: 'I', w: 5, lvl: 1 }, { to: 'vi', w: 1.2, lvl: 4 }, { to: 'I6', w: 0.5, lvl: 3 }],
  V7: [{ to: 'I', w: 5, lvl: 3 }, { to: 'vi', w: 1.5, lvl: 4 }],
  V6: [{ to: 'I', w: 4, lvl: 3 }],
  V65: [{ to: 'I', w: 4, lvl: 3 }],
  V43: [{ to: 'I', w: 2, lvl: 3 }, { to: 'I6', w: 3, lvl: 3 }],
  V42: [{ to: 'I6', w: 4, lvl: 4 }],
  vii6: [{ to: 'I', w: 3, lvl: 3 }, { to: 'I6', w: 2, lvl: 3 }],
  cad64: [{ to: 'V', w: 3, lvl: 3 }, { to: 'V7', w: 3, lvl: 3 }],
  'V7/IV': [{ to: 'IV', w: 4, lvl: 5 }],
  'V/vi': [{ to: 'vi', w: 4, lvl: 5 }],
  'V/V': [{ to: 'V', w: 3, lvl: 5 }, { to: 'cad64', w: 1, lvl: 5 }],
  'V65/V': [{ to: 'V', w: 3, lvl: 5 }, { to: 'cad64', w: 1, lvl: 5 }],
  'V6/V': [{ to: 'V', w: 3, lvl: 5 }],
};

const MINOR_FORBID = new Set(['ii', 'V/vi', 'V65/V']); // ii° in root position; V/VI rarely in this context

/**
 * Generate a progression of `n` chords, starting on I and ending with an authentic cadence.
 * `level` gates vocabulary. Returns tokens like "I", "ii6", "V65", "cad64", "V7/IV".
 */
export function generateProgression(n: number, level: number, mode: 'major' | 'minor', r: Rng = rand, opts: { allowDeceptive?: boolean } = {}): string[] {
  const allow = (rule: Rule) => rule.lvl <= level && !(mode === 'minor' && MINOR_FORBID.has(rule.to));
  const isPD = (t: string) => /^(IV|ii|V\/|V7\/|V65\/|V6\/)/.test(t) && !/^V7\/IV/.test(t);
  let best: string[] | null = null, bestScore = -Infinity;
  for (let attempt = 0; attempt < 400; attempt++) {
    const seq = ['I'];
    let ok = true;
    while (seq.length < n) {
      const remaining = n - seq.length;
      const cur = seq[seq.length - 1];
      let rules = (T[cur] ?? []).filter(allow).filter(x => x.to !== cur);
      if (!opts.allowDeceptive || remaining <= 2) rules = rules.filter(x => !(x.to === 'vi' && (cur === 'V' || cur === 'V7')));
      if (remaining === 1) rules = rules.filter(x => x.to === 'I' && (cur === 'V' || cur === 'V7'));
      else if (remaining === 2) rules = rules.filter(x => x.to === 'V' || x.to === 'V7');
      if (!rules.length) { ok = false; break; }
      seq.push(weighted(rules.map(x => [x.to, x.w] as [string, number]), r));
    }
    if (!ok || seq.length !== n) continue;
    // score the phrase shape
    let score = r() * 2;
    const mid = seq.slice(1, -1);
    score -= mid.filter(t => t === 'I').length * 2.5;
    score += new Set(seq).size * 0.8;
    if (n >= 4 && !seq.some(isPD)) score -= 6;
    if (isPD(seq[n - 3]) || seq[n - 3] === 'cad64') score += 2;
    if (level >= 3 && seq.some(t => t !== 'V' && t !== 'I' && t !== 'IV')) score += 1;
    // returning from dominant to predominant (retrogression) is weak
    for (let i = 1; i < n; i++) if (/^V/.test(seq[i - 1]) && !seq[i - 1].includes('/') && isPD(seq[i])) score -= 3;
    if (score > bestScore) { bestScore = score; best = seq; }
  }
  return best ?? ['I', 'IV', 'V', 'I'];
}

/** Chord tone indexes as scale-degree sets for melody generation: degrees mod 7 of the chord. */
export function chordDegrees(c: Chord): number[] {
  const n = c.seventh ? 4 : 3;
  return Array.from({ length: n }, (_, i) => mod(c.deg + 2 * i, 7));
}

export function isDominantFn(c: Chord) { return c.of !== undefined || c.deg === 4 || c.deg === 6; }
