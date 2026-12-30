// Notation answer editor: tap-to-enter on a piano keyboard, duration palette, grading.
import { h, svgIcon, cssVar } from './dom';
import { haptic } from './haptics';
import { toast } from './app';
import { scoreView, ScoreView } from './scoreview';
import { roleColors } from './meta';
import { store } from '../store';
import { player, previewNote } from '../audio/player';
import { Exercise, AnswerPart } from '../music/exercise';
import { Score, Pitch, Role, midiOf, spellMidi, enharmonics, barTicks, diaOf, pitchFromDia, keySigAlter, mod, STD_DURS, withRests, beatTicks } from '../music/core';
import type { RenderResult } from '../notation/render';

export interface Grade {
  score: number;
  pitch: [number, number];
  rhythm: [number, number];
  marks: ('ok' | 'pitch' | 'rhythm' | 'both')[][];
}

export interface EditorHandle {
  el: HTMLElement;
  ready(): boolean;
  grade(): Grade;
  showResult(g: Grade): void;
  setSpotlight(r: Role | null): void;
  destroy(): void;
}

interface ENote { p: Pitch | null; dur: number; tie: boolean; locked?: boolean }

const DUR_BTNS: { d: number; glyph: string; label: string }[] = [
  { d: 96, glyph: '\uE1D2', label: 'Whole' },
  { d: 48, glyph: '\uE1D3', label: 'Half' },
  { d: 24, glyph: '\uE1D5', label: 'Quarter' },
  { d: 12, glyph: '\uE1D7', label: 'Eighth' },
  { d: 6, glyph: '\uE1D9', label: 'Sixteenth' },
];

export function createEditor(ex: Exercise, opts: { onChange: () => void; givenFirst: boolean }): EditorHandle {
  const parts = ex.parts!;
  const k = ex.key;
  const bt = barTicks(ex.meter);
  const cap = ex.bars * bt;
  const compound = beatTicks(ex.meter) === 36;
  const state = parts.map(p => ({
    notes: (opts.givenFirst ? [{ p: p.notes[0].p, dur: compound ? 36 : 24, tie: false, locked: true }] : []) as ENote[],
    sel: -1,
  }));
  let active = 0;
  let baseDur = compound ? 12 : 24;
  let dotted = false;
  let done = false;
  let view: ScoreView;
  let rendered: RenderResult | null = null;

  const curDur = () => (dotted ? baseDur * 1.5 : baseDur);
  const used = (pi: number) => state[pi].notes.reduce((s, n) => s + n.dur, 0);

  // ---------- score model ----------
  const userScore = (): Score => ({
    key: k, meter: ex.meter, bars: ex.bars, tempo: ex.score.tempo,
    staves: parts.map(p => p.clef),
    voices: parts.map((p, pi) => {
      let t = 0;
      const events = state[pi].notes.map(n => {
        const e = { start: t, dur: n.dur, notes: n.p ? [{ p: n.p, role: p.role }] : [], tie: n.tie };
        t += n.dur;
        return e;
      });
      return { id: p.id, staff: pi, events };
    }),
  });

  // ---------- UI ----------
  const partSeg = h('div', { class: 'segmented part-seg' });
  const scoreBox = h('div', { class: 'ed-score' });
  const caret = h('div', { class: 'caret' });
  const status = h('div', { class: 'ed-status' });
  const meter = h('div', { class: 'meter' }, h('div', { class: 'meter-fill' }));
  const durRow = h('div', { class: 'ed-row' });
  const editRow = h('div', { class: 'ed-row' });
  const kb = h('div', { class: 'keyboard' });
  const kbWrap = h('div', { class: 'kb-wrap' }, kb);
  const tools = h('div', { class: 'ed-tools' }, durRow, editRow);
  const resultBox = h('div', { class: 'ed-result', hidden: true });
  const el = h('div', { class: 'editor card' }, parts.length > 1 ? partSeg : null, scoreBox, h('div', { class: 'ed-status-row' }, status, meter), tools, kbWrap, resultBox);

  const marksColor = (marks: Grade['marks'] | null) => (vi: number, ei: number) => {
    if (marks) {
      const m = marks[vi]?.[ei];
      if (m === 'ok') return cssVar('--good');
      if (m === 'pitch' || m === 'both') return cssVar('--bad');
      if (m === 'rhythm') return cssVar('--warn');
    }
    if (state[vi]?.notes[ei]?.locked) return cssVar('--ink-3');
    return undefined;
  };

  const drawCaret = (r: RenderResult) => {
    rendered = r;
    const st = state[active];
    if (done || st.sel >= 0) { caret.hidden = true; return; }
    const end = used(active);
    if (end >= cap) { caret.hidden = true; return; }
    const bar = Math.floor(end / bt);
    const li = r.lines.findIndex(l => bar >= l.firstBar && bar <= l.lastBar);
    if (li < 0) { caret.hidden = true; return; }
    const line = r.lines[li];
    const before = r.pieces.filter(p => p.vi === active && p.start < end && Math.floor(p.start / bt) === bar).sort((a, b) => b.start - a.start)[0];
    const x = before ? before.x + 26 * r.scale : line.barNoteX[bar - line.firstBar] + 4 * r.scale;
    const y = line.staffY[active];
    caret.hidden = false;
    caret.style.transform = `translate(${x}px, ${y + line.lineTop - 8 * r.scale}px)`;
    caret.style.height = `${56 * r.scale}px`;
  };

  function redraw() {
    const st = state[active];
    view.update({
      noteColor: marksColor(null),
      selected: st.sel >= 0 ? { vi: active, ei: st.sel } : null,
    }, userScore());
    renderStatus();
    opts.onChange();
  }

  function renderStatus() {
    const u = used(active);
    const beat = beatTicks(ex.meter);
    status.textContent = u >= cap ? `${parts[active].label}: complete` : `${parts[active].label} · bar ${Math.floor(u / bt) + 1} of ${ex.bars}, beat ${Math.floor((u % bt) / beat) + 1}`;
    (meter.firstChild as HTMLElement).style.width = `${Math.min(100, (u / cap) * 100)}%`;
    meter.classList.toggle('full', u >= cap);
    durRow.querySelectorAll<HTMLButtonElement>('.dur').forEach(b => b.classList.toggle('on', Number(b.dataset.d) === baseDur));
    dotBtn.classList.toggle('on', dotted);
    partSeg.querySelectorAll('.seg').forEach((b, i) => b.classList.toggle('on', i === active));
    const sel = state[active].sel;
    tieBtn.classList.toggle('on', sel >= 0 ? state[active].notes[sel].tie : false);
  }

  const btn = (content: (Node | string)[], label: string, fn: () => void, cls = '') =>
    h('button', { class: `ed-btn ${cls}`, 'aria-label': label, onclick: () => { if (done) return; haptic.select(); fn(); } }, ...content);

  for (const d of DUR_BTNS) {
    const b = btn([h('span', { class: 'glyph' }, d.glyph)], d.label, () => setDur(d.d), 'dur');
    b.dataset.d = String(d.d);
    durRow.appendChild(b);
  }
  const dotBtn = btn([h('span', { class: 'glyph dot' }, '\uE1E7')], 'Dotted', () => { dotted = !dotted; applyDur(); }, 'toggle');
  const restBtn = btn([h('span', { class: 'glyph' }, compound ? '\uE4E6' : '\uE4E5')], 'Rest', () => enter(null));
  const tieBtn = btn([h('span', { class: 'tie-glyph' }, '‿')], 'Tie', () => toggleTie(), 'toggle');
  durRow.append(h('span', { class: 'ed-sep' }), dotBtn, tieBtn, restBtn);
  editRow.append(
    btn([svgIcon('left', 18)], 'Previous note', () => moveSel(-1)),
    btn([svgIcon('right', 18)], 'Next note', () => moveSel(1)),
    h('span', { class: 'ed-sep' }),
    btn([svgIcon('up', 18)], 'Up a step', () => stepPitch(1)),
    btn([svgIcon('down', 18)], 'Down a step', () => stepPitch(-1)),
    btn([svgIcon('swap', 17)], 'Respell', () => respell()),
    h('span', { class: 'ed-sep' }),
    btn([svgIcon('play', 15), h('span', { class: 'lbl' }, 'Mine')], 'Play my answer', () => player.play(userScore(), { tempoScale: store.settings.tempo })),
    btn([svgIcon('backspace', 19)], 'Delete', () => del(), 'del'),
  );

  if (parts.length > 1) {
    partSeg.append(...parts.map((p, i) => h('button', { class: 'seg', style: `--c:${roleColors()[p.role]}`, onclick: () => { haptic.select(); setActive(i); } }, h('span', { class: 'vdot' }), p.label)));
  }

  // ---------- keyboard ----------
  const LOW = 36, HIGH = 84; // C2..C6
  const whites: number[] = [];
  for (let m = LOW; m <= HIGH; m++) if (![1, 3, 6, 8, 10].includes(mod(m, 12))) whites.push(m);
  whites.forEach((m, i) => {
    const key = h('button', { class: 'wkey', 'aria-label': `key ${m}`, style: `left:${i * 44}px` }, mod(m, 12) === 0 ? h('span', { class: 'klabel' }, `C${m / 12 - 1}`) : null);
    key.dataset.m = String(m);
    kb.appendChild(key);
    if ([0, 2, 5, 7, 9].includes(mod(m, 12)) && m + 1 <= HIGH) {
      const bk = h('button', { class: 'bkey', 'aria-label': `key ${m + 1}`, style: `left:${i * 44 + 30}px` });
      bk.dataset.m = String(m + 1);
      kb.appendChild(bk);
    }
  });
  kb.style.width = `${whites.length * 44}px`;
  kb.addEventListener('pointerdown', e => {
    const t = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!t || done) return;
    e.preventDefault();
    t.classList.add('down');
    const up = () => { t.classList.remove('down'); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    haptic.light();
    const m = Number(t.dataset.m);
    if (store.settings.keySounds) previewNote(m);
    enter(spellMidi(k, m));
  });
  const scrollKeyboardTo = (midi: number) => {
    const idx = whites.findIndex(w => w >= midi);
    requestAnimationFrame(() => { kbWrap.scrollLeft = Math.max(0, idx * 44 - kbWrap.clientWidth / 2 + 22); });
  };

  // ---------- editing ops ----------
  function fits(pi: number, extraDelta: number) { return used(pi) + extraDelta <= cap; }

  function enter(p: Pitch | null) {
    const st = state[active];
    if (st.sel >= 0) {
      const n = st.notes[st.sel];
      if (n.locked && p && midiOf(p) !== midiOf(n.p!)) { toast('The first note is given'); shake(); return; }
      if (n.locked && !p) { toast('The first note is given'); shake(); return; }
      n.p = p;
      st.sel = st.sel + 1 < st.notes.length ? st.sel + 1 : -1;
    } else {
      let d = curDur();
      const room = cap - used(active);
      if (room <= 0) { toast(`${parts[active].label} is full — delete a note or tap one to change it`); shake(); return; }
      if (d > room) {
        if (STD_DURS.includes(room)) d = room;
        else { toast('That note is too long for the space left'); shake(); return; }
      }
      st.notes.push({ p, dur: d, tie: false });
    }
    redraw();
  }

  function setDur(d: number) {
    baseDur = d;
    if (dotted && d === 6) dotted = false;
    applyDur();
  }
  function applyDur() {
    const st = state[active];
    if (st.sel >= 0) {
      const n = st.notes[st.sel];
      const delta = curDur() - n.dur;
      if (!fits(active, delta)) { toast('Not enough room for that value'); shake(); renderStatus(); return; }
      n.dur = curDur();
      redraw();
    } else renderStatus();
  }
  function toggleTie() {
    const st = state[active];
    const i = st.sel >= 0 ? st.sel : st.notes.length - 1;
    const n = st.notes[i];
    if (!n || !n.p) return;
    n.tie = !n.tie;
    redraw();
  }
  function moveSel(dir: number) {
    const st = state[active];
    const n = st.notes.length;
    if (!n) return;
    if (st.sel < 0) st.sel = dir < 0 ? n - 1 : -1;
    else { st.sel += dir; if (st.sel >= n) st.sel = -1; if (st.sel < 0 && dir < 0) st.sel = 0; }
    const cur = st.notes[st.sel];
    if (cur?.p && store.settings.keySounds) previewNote(midiOf(cur.p));
    redraw();
  }
  function target() {
    const st = state[active];
    return st.sel >= 0 ? st.notes[st.sel] : st.notes[st.notes.length - 1];
  }
  function stepPitch(dir: number) {
    const n = target();
    if (!n || !n.p || n.locked) { if (n?.locked) toast('The first note is given'); return; }
    const dia = diaOf(n.p) + dir;
    n.p = pitchFromDia(dia, keySigAlter(k.fifths, mod(dia, 7)));
    if (store.settings.keySounds) previewNote(midiOf(n.p));
    redraw();
  }
  function respell() {
    const n = target();
    if (!n || !n.p) return;
    const opts2 = enharmonics(n.p).filter(p => Math.abs(p.alter) <= 2);
    const i = opts2.findIndex(p => p.step === n.p!.step && p.alter === n.p!.alter);
    n.p = opts2[(i + 1) % opts2.length];
    redraw();
  }
  function del() {
    const st = state[active];
    if (st.sel >= 0) {
      if (st.notes[st.sel].locked) { toast('The first note is given'); shake(); return; }
      st.notes.splice(st.sel, 1);
      if (st.sel >= st.notes.length) st.sel = -1;
    } else {
      const last = st.notes[st.notes.length - 1];
      if (!last) return;
      if (last.locked) { toast('The first note is given'); shake(); return; }
      st.notes.pop();
    }
    redraw();
  }
  function setActive(i: number) {
    active = i;
    state[i].sel = state[i].sel;
    const first = parts[i].notes[0];
    scrollKeyboardTo(midiOf(first.p) - 5);
    redraw();
  }
  function shake() { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); haptic.error(); }

  // tap on score: select a note or switch part
  scoreBox.addEventListener('click', e => {
    if (done || !rendered) return;
    const rect = scoreBox.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const r = rendered;
    const li = r.lines.findIndex(l => y >= l.y - 10 && y <= l.y + l.height + 10);
    if (li < 0) return;
    const line = r.lines[li];
    let staff = 0, best = Infinity;
    line.staffY.forEach((sy, i) => { const d = Math.abs(y - (sy + line.lineTop + 20 * r.scale)); if (d < best) { best = d; staff = i; } });
    if (staff !== active) { setActive(staff); haptic.select(); }
    const cands = r.pieces.filter(p => p.line === li && p.vi === staff);
    let hit: typeof cands[number] | null = null, hd = Infinity;
    for (const p of cands) { const d = Math.abs(p.x + 6 * r.scale - x); if (d < hd) { hd = d; hit = p; } }
    const st = state[staff];
    if (hit && hd < 24) {
      st.sel = st.sel === hit.ei ? -1 : hit.ei;
      const n = st.notes[hit.ei];
      if (n?.p && st.sel >= 0 && store.settings.keySounds) previewNote(midiOf(n.p));
      haptic.select();
    } else st.sel = -1;
    redraw();
  });

  view = scoreView(userScore(), { noteColor: marksColor(null), onRender: drawCaret });
  scoreBox.append(view.el, caret);
  setActive(0);

  // ---------- grading ----------
  function userSounding(pi: number) {
    const out: { start: number; dur: number; midi: number | null; idx: number[] }[] = [];
    let t = 0;
    state[pi].notes.forEach((n, i) => {
      const prev = out[out.length - 1];
      const m = n.p ? midiOf(n.p) : null;
      const prevNote = state[pi].notes[i - 1];
      if (prev && prevNote?.tie && m !== null && prev.midi === m && prev.start + prev.dur === t) { prev.dur += n.dur; prev.idx.push(i); }
      else if (prev && m === null && prev.midi === null && prev.start + prev.dur === t) { prev.dur += n.dur; prev.idx.push(i); }
      else out.push({ start: t, dur: n.dur, midi: m, idx: [i] });
      t += n.dur;
    });
    return out;
  }
  function correctSounding(p: AnswerPart) {
    return p.notes.map(n => ({ start: n.start, dur: n.dur, midi: midiOf(n.p) }));
  }

  function grade(): Grade {
    let ph = 0, pt = 0, rh = 0, rt = 0;
    const marks: Grade['marks'] = parts.map(() => []);
    parts.forEach((p, pi) => {
      const corr = correctSounding(p);
      const mine = userSounding(pi);
      corr.forEach((c, ci) => {
        const u = mine.find(x => x.start === c.start);
        const givenPitch = opts.givenFirst && ci === 0;
        if (!givenPitch) { pt++; if (u && u.midi === c.midi) ph++; }
        rt++; if (u && u.dur === c.dur) rh++;
      });
      mine.forEach(u => {
        const c = corr.find(x => x.start === u.start);
        const sound = corr.find(x => u.start >= x.start && u.start < x.start + x.dur);
        let m: Grade['marks'][number][number];
        if (c) m = c.midi === u.midi ? (c.dur === u.dur ? 'ok' : 'rhythm') : 'pitch';
        else m = sound && sound.midi === u.midi ? 'rhythm' : 'both';
        u.idx.forEach(i => (marks[pi][i] = m));
      });
    });
    // extra notes beyond the answer count against rhythm
    const extra = parts.reduce((s, _, pi) => s + userSounding(pi).filter(u => !correctSounding(parts[pi]).some(c => c.start === u.start)).length, 0);
    rt += extra;
    const score = (pt ? ph / pt : 1) * 0.5 + (rt ? rh / rt : 1) * 0.5;
    return { score, pitch: [ph, pt], rhythm: [rh, rt], marks };
  }

  function showResult(g: Grade) {
    done = true;
    caret.hidden = true;
    tools.hidden = true;
    kbWrap.hidden = true;
    partSeg.hidden = true;
    el.querySelector('.ed-status-row')!.remove();
    state.forEach(s => (s.sel = -1));
    view.update({ noteColor: marksColor(g.marks), selected: null }, userScore());
    const correct = {
      ...userScore(),
      voices: parts.map((p, pi) => ({ id: p.id, staff: pi, events: withRests(p.notes.map(n => ({ start: n.start, dur: n.dur, notes: [{ p: n.p, role: p.role }] })), cap, ex.meter) })),
    };
    const cv = scoreView(correct, {});
    const legend = h('div', { class: 'legend' },
      h('span', { class: 'lg good' }, 'Correct'), h('span', { class: 'lg bad' }, 'Wrong pitch'), h('span', { class: 'lg warn' }, 'Wrong rhythm'));
    resultBox.hidden = false;
    resultBox.replaceChildren(
      h('div', { class: 'ed-scores' },
        h('div', { class: 'stat-chip' }, h('b', null, `${g.pitch[0]}/${g.pitch[1]}`), ' pitches'),
        h('div', { class: 'stat-chip' }, h('b', null, `${g.rhythm[0]}/${g.rhythm[1]}`), ' rhythms')),
      legend,
      h('div', { class: 'ed-compare' },
        h('button', { class: 'btn tinted small', onclick: () => { haptic.light(); player.play(userScore(), { tempoScale: store.settings.tempo }); } }, svgIcon('play', 14), ' Mine'),
        h('button', { class: 'btn tinted small', onclick: () => { haptic.light(); player.play(correct, { tempoScale: store.settings.tempo }); } }, svgIcon('play', 14), ' Correct'),
        ex.type === 'piano' ? h('button', { class: 'btn tinted small', onclick: () => { haptic.light(); player.play(ex.score, { tempoScale: store.settings.tempo }); } }, svgIcon('play', 14), ' Full texture') : null),
      h('div', { class: 'answer-label' }, 'Correct answer'),
      cv.el,
    );
  }

  return {
    el,
    ready: () => state.some(s => s.notes.some(n => !n.locked)),
    grade,
    showResult,
    setSpotlight: () => {},
    destroy: () => view.destroy(),
  };
}
