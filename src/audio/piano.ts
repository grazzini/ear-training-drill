// Sampled grand piano (Salamander Grand Piano V3, Alexander Holm, CC-BY 3.0) on Web Audio.

interface SampleInfo { midi: number; layer: number; file: string; tune: number }
interface Manifest { layers: number; samples: SampleInfo[] }

// nominal velocity (0..1) of each layer (v3, v6, v9, v12, v15 of the original 16)
const LAYER_VEL = [0.26, 0.38, 0.54, 0.72, 0.9];
const BASE = import.meta.env.BASE_URL + 'samples/';

export interface NoteHandle { stop(at: number): void; src: AudioBufferSourceNode; gain: GainNode }

export type RoomKind = 'dry' | 'room' | 'hall';

class PianoEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: GainNode;
  private wet!: GainNode;
  private convolver!: ConvolverNode;
  private buffers = new Map<string, AudioBuffer>();
  private info: SampleInfo[] = [];
  private sampleMidis: number[] = [];
  private active = new Set<NoteHandle>();
  loaded = 0;
  total = 0;
  ready = false;
  private loadPromise: Promise<void> | null = null;
  private listeners = new Set<(p: number) => void>();
  private room: RoomKind = 'room';

  private ensureCtx() {
    if (this.ctx) return this.ctx;
    // iOS 17+: play through the silent switch like a media app
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    try { if (nav.audioSession) nav.audioSession.type = 'playback'; } catch { /* ignore */ }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC({ latencyHint: 'playback' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.bus = ctx.createGain();
    this.bus.gain.value = 1;
    this.convolver = ctx.createConvolver();
    this.wet = ctx.createGain();
    this.bus.connect(comp);
    this.bus.connect(this.convolver);
    this.convolver.connect(this.wet);
    this.wet.connect(comp);
    comp.connect(this.master);
    this.master.connect(ctx.destination);
    this.setRoom(this.room);
    return ctx;
  }

  setRoom(kind: RoomKind) {
    this.room = kind;
    if (!this.ctx) return;
    const [secs, wet] = kind === 'dry' ? [1.0, 0.06] : kind === 'room' ? [1.9, 0.2] : [3.2, 0.3];
    this.convolver.buffer = makeImpulse(this.ctx, secs);
    this.wet.gain.value = wet;
  }

  onProgress(fn: (p: number) => void) { this.listeners.add(fn); fn(this.total ? this.loaded / this.total : 0); return () => this.listeners.delete(fn); }

  /** Start downloading/decoding samples (safe to call before a user gesture). */
  load(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    const ctx = this.ensureCtx();
    this.loadPromise = (async () => {
      const man: Manifest = await (await fetch(BASE + 'manifest.json')).json();
      this.info = man.samples;
      this.sampleMidis = [...new Set(man.samples.map(s => s.midi))].sort((a, b) => a - b);
      this.total = man.samples.length;
      // middle layers first so the piano is usable quickly
      const order = [2, 1, 3, 0, 4];
      const queue = order.flatMap(l => man.samples.filter(s => s.layer === l).sort((a, b) => Math.abs(a.midi - 64) - Math.abs(b.midi - 64)));
      let firstLayerDone: () => void;
      const firstLayer = new Promise<void>(res => (firstLayerDone = res));
      const perLayer = man.samples.filter(s => s.layer === 2).length;
      let done = 0;
      const worker = async () => {
        while (queue.length) {
          const s = queue.shift()!;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const buf = await fetch(BASE + s.file).then(r => { if (!r.ok) throw new Error(r.statusText); return r.arrayBuffer(); });
              const audio = await new Promise<AudioBuffer>((res, rej) => ctx.decodeAudioData(buf, res, rej));
              this.buffers.set(`${s.midi}:${s.layer}`, audio);
              break;
            } catch (e) { if (attempt === 2) console.warn('sample failed', s.file, e); }
          }
          this.loaded++;
          if (s.layer === 2 && ++done === perLayer) firstLayerDone();
          this.listeners.forEach(f => f(this.loaded / this.total));
        }
      };
      const all = Promise.all(Array.from({ length: 6 }, worker));
      await firstLayer;
      this.ready = true;
      all.then(() => this.listeners.forEach(f => f(1)));
    })();
    return this.loadPromise;
  }

  /** Must be called from a user gesture on iOS. */
  async unlock() {
    const ctx = this.ensureCtx();
    if (ctx.state !== 'running') {
      try { await ctx.resume(); } catch { /* ignore */ }
      const b = ctx.createBuffer(1, 1, ctx.sampleRate);
      const s = ctx.createBufferSource();
      s.buffer = b; s.connect(ctx.destination); s.start();
    }
  }

  get now() { return this.ensureCtx().currentTime; }

  private pickSample(midi: number, vel: number): { buf: AudioBuffer; info: SampleInfo; layerVel: number } | null {
    // nearest sampled pitch
    let best = this.sampleMidis[0];
    for (const m of this.sampleMidis) if (Math.abs(m - midi) < Math.abs(best - midi)) best = m;
    // nearest loaded layer to the requested velocity
    const layers = LAYER_VEL.map((v, i) => [Math.abs(v - vel), i] as const).sort((a, b) => a[0] - b[0]);
    for (const [, l] of layers) {
      const buf = this.buffers.get(`${best}:${l}`);
      if (buf) return { buf, info: this.info.find(s => s.midi === best && s.layer === l)!, layerVel: LAYER_VEL[l] };
    }
    return null;
  }

  /** Schedule a note. vel 0..1; gain multiplies amplitude (for voice spotlighting). */
  play(midi: number, vel: number, when: number, dur: number, gain = 1, layerVel = vel): NoteHandle | null {
    const ctx = this.ensureCtx();
    const s = this.pickSample(midi, layerVel);
    if (!s) return null;
    const src = ctx.createBufferSource();
    src.buffer = s.buf;
    src.playbackRate.value = Math.pow(2, ((midi - s.info.midi) * 100 + s.info.tune) / 1200);
    const g = ctx.createGain();
    // fine velocity within a layer, plus overall level
    const amp = Math.pow(Math.max(0.05, vel) / s.layerVel, 1.3) * 0.72 * gain;
    const t0 = Math.max(when, ctx.currentTime);
    g.gain.setValueAtTime(Math.min(amp, 1.4), t0);
    src.connect(g);
    g.connect(this.bus);
    src.start(t0);
    const handle: NoteHandle = {
      src, gain: g,
      stop: (at: number) => {
        // dampers: faster in the treble; the top octave and a half has no dampers
        const t = Math.max(at, ctx.currentTime);
        const tc = midi >= 89 ? 0.6 : Math.max(0.045, Math.min(0.22, 0.1 + (60 - midi) * 0.003));
        try {
          g.gain.cancelScheduledValues(t);
          g.gain.setTargetAtTime(0, t, tc);
          src.stop(t + tc * 7);
        } catch { /* already stopped */ }
      },
    };
    this.active.add(handle);
    src.onended = () => { this.active.delete(handle); g.disconnect(); };
    if (dur < Infinity) handle.stop(t0 + dur);
    return handle;
  }

  stopAll(fade = 0.06) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const h of this.active) {
      try {
        h.gain.gain.cancelScheduledValues(t);
        h.gain.gain.setValueAtTime(h.gain.gain.value, t);
        h.gain.gain.setTargetAtTime(0, t, fade / 3);
        h.src.stop(t + fade * 2);
      } catch { /* ignore */ }
    }
    this.active.clear();
  }

  /** A soft click for count-ins. */
  click(when: number, accent: boolean) {
    const ctx = this.ensureCtx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = accent ? 1760 : 1320;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(accent ? 0.22 : 0.14, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.06);
    o.connect(g); g.connect(this.master);
    o.start(when); o.stop(when + 0.08);
  }
}

/** Synthesized stereo hall impulse response with early reflections and frequency-dependent decay. */
function makeImpulse(ctx: BaseAudioContext, secs: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * secs);
  const buf = ctx.createBuffer(2, len, rate);
  const pre = Math.floor(rate * 0.012);
  const early = [[0.007, 0.5], [0.013, 0.38], [0.019, 0.3], [0.027, 0.22], [0.034, 0.18], [0.043, 0.14]];
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    let seed = ch ? 1234567 : 7654321;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const env = Math.exp(-6.9 * t / secs) * Math.min(1, t / 0.03);
      // darker as it decays
      const a = 0.55 * Math.exp(-t * 2.2) + 0.08;
      lp += a * (rnd() - lp);
      d[i] = i < pre ? 0 : lp * env * 0.6;
    }
    for (const [tt, gg] of early) {
      const i = Math.floor((tt + (ch ? 0.0017 : 0)) * rate) + pre;
      if (i < len) d[i] += gg * (ch ? 0.9 : 1);
    }
  }
  return buf;
}

export const piano = new PianoEngine();
