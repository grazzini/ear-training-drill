import type { Score, Role } from '../music/core';
import { renderScore, RenderOpts, RenderResult } from '../notation/render';
import { cssVar, h } from './dom';
import { roleColors } from './meta';

export interface ViewOpts {
  labels?: boolean;
  noteColor?: RenderOpts['noteColor'];
  spotlight?: Role | null;
  hideVoices?: Set<number>;
  selected?: { vi: number; ei: number } | null;
  scale?: number;
  dense?: boolean;
  onRender?: (r: RenderResult) => void;
}

const views = new Set<{ redraw: () => void }>();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => views.forEach(v => v.redraw()));

export function staffScale(width: number, dense = false) {
  const base = width < 360 ? 0.64 : width < 440 ? 0.7 : width < 700 ? 0.8 : 0.9;
  return dense ? base * 0.92 : base;
}

export function scoreView(score: Score, opts: ViewOpts = {}) {
  const el = h('div', { class: 'score' });
  let o = opts;
  let s = score;
  let lastW = 0;
  let result: RenderResult | null = null;
  const draw = () => {
    const w = el.clientWidth;
    if (!w) return;
    lastW = w;
    const rc = roleColors();
    const spot = o.spotlight;
    const noteColor: RenderOpts['noteColor'] = (vi, ei, ni) => {
      const c = o.noteColor?.(vi, ei, ni);
      if (c) return c;
      if (spot && ni >= 0) {
        const n = s.voices[vi]?.events[ei]?.notes[ni];
        if (n?.role === spot) return rc[spot];
        return cssVar('--ink-faint');
      }
      return undefined;
    };
    try {
      result = renderScore(el, s, {
        width: w, scale: o.scale ?? staffScale(w, o.dense), ink: cssVar('--ink'), labels: o.labels, labelColor: cssVar('--ink-2'),
        noteColor, hideVoices: o.hideVoices, selected: o.selected, selectColor: cssVar('--accent'),
      });
      o.onRender?.(result);
    } catch (e) {
      console.error(e);
      el.textContent = 'Could not draw this score.';
    }
  };
  const ro = new ResizeObserver(() => { if (Math.abs(el.clientWidth - lastW) > 2) draw(); });
  ro.observe(el);
  const handle = {
    el,
    get result() { return result; },
    redraw: () => draw(),
    update(next: Partial<ViewOpts>, sc?: Score) { o = { ...o, ...next }; if (sc) s = sc; draw(); },
    destroy() { ro.disconnect(); views.delete(handle); },
  };
  views.add(handle);
  requestAnimationFrame(draw);
  return handle;
}
export type ScoreView = ReturnType<typeof scoreView>;
