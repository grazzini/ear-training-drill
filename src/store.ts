// Persistent settings, levels and history (localStorage).
import type { ExType } from './music/levels';
import type { Focus } from './music/exercise';
import type { RoomKind } from './audio/piano';
import type { Role } from './music/core';

export interface Settings {
  tempo: number; // multiplier
  room: RoomKind;
  orient: boolean; // play the key (cadence) before the first hearing
  countIn: boolean;
  autoplay: boolean;
  focus: Focus;
  colorVoices: boolean;
  hintsBefore: boolean; // allow spotlight before answering
  givenFirst: boolean;
  melodyMode: 'mc' | 'write';
  singleMode: 'name' | 'mc';
  haptics: boolean;
  keySounds: boolean;
}

export interface Attempt {
  ts: number;
  type: ExType;
  level: number;
  score: number; // 0..1
  hints: boolean;
  mode: 'mc' | 'write' | 'name';
  missed?: Role | 'harmony' | 'rhythm' | null; // for MC errors: what differed in the chosen option
  plays: number;
}

interface State { settings: Settings; levels: Partial<Record<ExType, number>>; history: Attempt[]; seenIntro: boolean }

const DEFAULTS: Settings = {
  tempo: 1, room: 'room', orient: true, countIn: false, autoplay: false, focus: 'any', colorVoices: true,
  hintsBefore: true, givenFirst: true, melodyMode: 'write', singleMode: 'name', haptics: true, keySounds: true,
};

const KEY = 'dictee.v1';

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      return { settings: { ...DEFAULTS, ...s.settings }, levels: s.levels ?? {}, history: s.history ?? [], seenIntro: !!s.seenIntro };
    }
  } catch { /* ignore */ }
  return { settings: { ...DEFAULTS }, levels: {}, history: [], seenIntro: false };
}

const state = load();
const listeners = new Set<() => void>();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota */ }
  listeners.forEach(f => f());
}

export const store = {
  get settings() { return state.settings; },
  set<K extends keyof Settings>(k: K, v: Settings[K]) { state.settings[k] = v; save(); },
  level(t: ExType) { return state.levels[t] ?? 1; },
  setLevel(t: ExType, l: number) { state.levels[t] = l; save(); },
  get history() { return state.history; },
  record(a: Attempt) { state.history.push(a); if (state.history.length > 3000) state.history.splice(0, state.history.length - 3000); save(); },
  reset() { state.history = []; state.levels = {}; save(); },
  get seenIntro() { return state.seenIntro; },
  markIntro() { state.seenIntro = true; save(); },
  subscribe(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); },
};

// ---------- derived stats ----------
const day = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

export function streakDays(): number {
  const days = new Set(state.history.map(a => day(a.ts)));
  let n = 0;
  const d = new Date();
  if (!days.has(day(d.getTime()))) d.setDate(d.getDate() - 1); // streak still alive if you practiced yesterday
  while (days.has(day(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export function today(): { count: number; acc: number } {
  const t = day(Date.now());
  const list = state.history.filter(a => day(a.ts) === t);
  return { count: list.length, acc: list.length ? list.reduce((s, a) => s + a.score, 0) / list.length : 0 };
}

export function recent(type: ExType, n = 10) { return state.history.filter(a => a.type === type).slice(-n); }

export function accuracy(list: Attempt[]) { return list.length ? list.reduce((s, a) => s + a.score, 0) / list.length : 0; }

/** Suggest a level change after a run of results at the current level. */
export function levelAdvice(type: ExType): 'up' | 'down' | null {
  const lvl = store.level(type);
  const r = state.history.filter(a => a.type === type && a.level === lvl).slice(-8);
  if (r.length < 8) return null;
  const acc = accuracy(r);
  if (acc >= 0.85 && lvl < 5) return 'up';
  if (acc < 0.4 && lvl > 1) return 'down';
  return null;
}
