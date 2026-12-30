// Expressive playback of Score objects: tempo shaping, voicing balance, pedal, voice spotlight.
import { Score, Role, midiOf, barTicks, beatTicks, PPQ } from '../music/core';
import { piano } from './piano';

export interface PlayOpts {
  tempoScale?: number;
  spotlight?: Role | null;
  solo?: boolean;
  countIn?: boolean;
  humanize?: boolean;
  onEnd?: () => void;
}

interface PNoteEv { t: number; dur: number; midi: number; vel: number; /** velocity before humanizing: picks the sample layer, so repeats keep the same timbre */ base: number; gain: number; vi: number; ei: number; tick: number }

const ROLE_VEL: Record<Role, number> = { S: 0.6, A: 0.42, T: 0.42, B: 0.5 };

function smooth(x: number) { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); }

export function perform(score: Score, opts: PlayOpts = {}): { notes: PNoteEv[]; tickToSec: (t: number) => number; duration: number; offset: number } {
  const tempo = score.tempo * (opts.tempoScale ?? 1);
  const bt = barTicks(score.meter);
  const total = score.bars * bt;
  const spq = 60 / tempo;
  const ritStart = Math.max(0, total - bt);
  // integrate local tempo (gentle ritardando into the final bar)
  const STEP = 3;
  const table: number[] = [0];
  for (let t = STEP; t <= total + bt; t += STEP) {
    const slow = 1 + 0.2 * smooth((t - ritStart) / Math.max(1, total - ritStart - PPQ));
    table.push(table[table.length - 1] + (STEP / PPQ) * spq * slow);
  }
  const tickToSec = (t: number) => {
    const i = Math.floor(t / STEP);
    const f = (t - i * STEP) / STEP;
    const a = table[Math.min(i, table.length - 1)], b = table[Math.min(i + 1, table.length - 1)];
    return a + (b - a) * f;
  };
  const singleLine = score.voices.length === 1 || score.voices.every(v => v.events.every(e => e.notes.length <= 1));
  const multiVoice = new Set(score.voices.flatMap(v => v.events.flatMap(e => e.notes.map(n => n.role)))).size > 1;
  const human = opts.humanize ?? true;
  const notes: PNoteEv[] = [];
  const beat = beatTicks(score.meter);
  score.voices.forEach((v, vi) => {
    let pending = new Map<number, PNoteEv>(); // midi -> note awaiting tie continuation
    v.events.forEach((e, ei) => {
      const next = new Map<number, PNoteEv>();
      for (const n of e.notes) {
        const m = midiOf(n.p);
        const cont = pending.get(m);
        if (cont) {
          cont.dur = tickToSec(e.start + e.dur) - cont.t;
          if (e.tie) next.set(m, cont);
          continue;
        }
        let vel = multiVoice ? ROLE_VEL[n.role] : 0.56;
        if (singleLine && !multiVoice) vel = 0.56;
        if (e.start % bt === 0) vel += 0.06; else if (e.start % beat === 0) vel += 0.025; else vel -= 0.02;
        vel += 0.06 * Math.sin(Math.PI * Math.min(1, e.start / Math.max(1, total - bt)));
        if (e.start >= total - bt) vel -= 0.04;
        let gain = 1;
        if (opts.spotlight) {
          if (n.role === opts.spotlight) vel += 0.12;
          else gain = opts.solo ? 0 : 0.2;
        }
        const base = vel;
        if (human) vel += (Math.random() - 0.5) * 0.012;
        if (gain === 0) continue;
        const jitter = (human ? (Math.random() - 0.5) * 0.004 : 0) - (n.role === 'B' && !singleLine ? 0.006 : 0);
        const t = tickToSec(e.start) + jitter;
        const clampV = (x: number) => Math.max(0.12, Math.min(0.95, x));
        const pn: PNoteEv = { t, dur: tickToSec(e.start + e.dur) - tickToSec(e.start), midi: m, vel: clampV(vel), base: clampV(base), gain, vi, ei, tick: e.start };
        notes.push(pn);
        if (e.tie) next.set(m, pn);
      }
      pending = next;
    });
  });
  // articulation: legato overlap for lines, re-articulation gap for repeated notes, pedal sustain
  const byVoice = new Map<number, PNoteEv[]>();
  for (const n of notes) { if (!byVoice.has(n.vi)) byVoice.set(n.vi, []); byVoice.get(n.vi)!.push(n); }
  for (const list of byVoice.values()) {
    list.sort((a, b) => a.t - b.t);
    list.forEach((n, i) => {
      const nxt = list.slice(i + 1).find(x => x.t > n.t + 0.001);
      if (!nxt) { n.dur += 0.25; return; }
      const sameAgain = list.some(x => x.midi === n.midi && Math.abs(x.t - nxt.t) < 0.002);
      n.dur = sameAgain ? Math.min(n.dur, nxt.t - n.t - 0.035) : Math.max(n.dur, nxt.t - n.t) + 0.03;
    });
  }
  if (score.pedal) {
    for (const n of notes) {
      const seg = score.pedal.find(([a, b]) => n.tick >= a && n.tick < b);
      if (seg) n.dur = Math.max(n.dur, tickToSec(seg[1]) - n.t + 0.03);
    }
  }
  let offset = 0;
  if (opts.countIn) offset = (60 / tempo) * (bt / PPQ);
  for (const n of notes) n.t += offset;
  const duration = offset + tickToSec(total) + 1.2;
  return { notes, tickToSec: t => tickToSec(t) + offset, duration, offset };
}

class Player {
  private startTime = 0;
  private timer: number | null = null;
  private current: ReturnType<typeof perform> | null = null;
  private endCb: (() => void) | null = null;
  playing = false;
  private listeners = new Set<(playing: boolean) => void>();

  onChange(fn: (playing: boolean) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { this.listeners.forEach(f => f(this.playing)); }

  async play(score: Score, opts: PlayOpts = {}) {
    this.stop();
    await piano.unlock();
    const perf = perform(score, opts);
    const t0 = piano.now + 0.12;
    this.startTime = t0;
    this.current = perf;
    if (opts.countIn) {
      const bt = barTicks(score.meter), beat = beatTicks(score.meter);
      for (let t = 0; t < bt; t += beat) piano.click(t0 + (t / bt) * perf.offset, t === 0);
    }
    for (const n of perf.notes) piano.play(n.midi, n.vel, t0 + n.t, n.dur, n.gain, n.base);
    this.playing = true;
    this.endCb = opts.onEnd ?? null;
    this.emit();
    this.timer = window.setTimeout(() => this.finish(), perf.duration * 1000 + 150);
    updateMediaSession(true);
  }

  private finish() {
    this.timer = null;
    this.playing = false;
    this.current = null;
    const cb = this.endCb; this.endCb = null;
    this.emit();
    updateMediaSession(false);
    cb?.();
  }

  stop() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.playing) { piano.stopAll(); this.playing = false; this.current = null; this.emit(); updateMediaSession(false); }
    this.endCb = null;
  }

  /** Playback progress 0..1 */
  progress(): number {
    if (!this.current) return 0;
    return Math.max(0, Math.min(1, (piano.now - this.startTime) / this.current.duration));
  }

  /** Tick position of the playhead, or -1. */
  tick(): number {
    if (!this.current) return -1;
    const sec = piano.now - this.startTime;
    // invert tickToSec by search
    let lo = 0, hi = 100000;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (this.current.tickToSec(mid) < sec) lo = mid; else hi = mid; }
    return lo;
  }
}

function updateMediaSession(playing: boolean) {
  const ms = (navigator as Navigator).mediaSession;
  if (!ms) return;
  try {
    if (playing && typeof MediaMetadata !== 'undefined') ms.metadata = new MediaMetadata({ title: 'Dictation', artist: 'Dictée' });
    ms.playbackState = playing ? 'playing' : 'paused';
  } catch { /* ignore */ }
}

export const player = new Player();

/** Play single notes (for the answer keyboard). */
export function previewNote(midi: number) {
  piano.unlock();
  piano.play(midi, 0.5, piano.now + 0.01, 0.7);
}
