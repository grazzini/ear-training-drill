// Score -> SVG engraving with VexFlow, with automatic system breaks and hit-testing data.
import {
  Renderer, Stave, StaveNote, Voice as VFVoice, Formatter, Accidental, Beam, Dot, StaveConnector, StaveTie, BarlineType, Stem,
} from 'vexflow/bravura';
import { Score, Ev, Role, barTicks, vfKey, vfKeySpec, midiOf, normalizeEvents, ChordLabel } from '../music/core';

export interface RenderOpts {
  width: number; // CSS px
  scale?: number;
  ink: string;
  muted?: string; // color for de-emphasized notes
  noteColor?: (vi: number, ei: number, ni: number) => string | undefined;
  roleColors?: Partial<Record<Role, string>> | null;
  labels?: boolean;
  labelColor?: string;
  hideVoices?: Set<number>;
  selected?: { vi: number; ei: number } | null;
  selectColor?: string;
  padding?: number;
}

export interface PieceInfo { vi: number; ei: number; piece: number; start: number; dur: number; x: number; line: number; staff: number; el?: SVGElement; note: StaveNote }
export interface LineInfo { /** y of the top staff line of each staff is staffY[i] + lineTop */ lineTop: number; y: number; height: number; staffY: number[]; firstBar: number; lastBar: number; x0: number; x1: number; barX: number[]; barNoteX: number[] }
export interface RenderResult {
  svg: SVGSVGElement;
  width: number;
  height: number;
  scale: number;
  pieces: PieceInfo[];
  lines: LineInfo[];
  /** x (CSS px) for a tick position on a staff, and the line index */
  tickPos: (tick: number) => { x: number; line: number };
}

const DUR: Record<number, [string, number]> = {
  96: ['w', 0], 72: ['h', 1], 48: ['h', 0], 36: ['q', 1], 24: ['q', 0], 18: ['8', 1], 12: ['8', 0], 9: ['16', 1], 6: ['16', 0], 3: ['32', 0],
};

interface Piece { ev: Ev; ei: number; piece: number; start: number; dur: number; tie: boolean }

function piecesOf(events: Ev[], meter: Score['meter']): Piece[] {
  const out: Piece[] = [];
  events.forEach((e, ei) => {
    const parts = normalizeEvents([e], meter);
    parts.forEach((p, pi) => out.push({ ev: e, ei, piece: pi, start: p.start, dur: p.dur, tie: !!p.tie && p.notes.length > 0 }));
  });
  return out;
}

const STAFF_SPACING = 96; // distance between staff tops of a grand staff
const SYSTEM_GAP = 10;
const SPACE_ABOVE = 3; // staff spaces above the top line

export function renderScore(host: HTMLElement, score: Score, o: RenderOpts): RenderResult {
  host.innerHTML = '';
  const scale = o.scale ?? 1;
  const pad = o.padding ?? (score.staves.length > 1 ? 14 : 4);
  const W = o.width / scale;
  const meter = score.meter;
  const bt = barTicks(meter);
  const keySpec = vfKeySpec(score.key);
  const nStaves = score.staves.length;
  const voices = score.voices.map((v, vi) => ({ v, vi, pieces: piecesOf(v.events, meter) })).filter(x => !o.hideVoices?.has(x.vi));
  const multiOnStaff = (s: number) => voices.filter(x => x.v.staff === s).length > 1;

  // build VexFlow notes for one bar
  const buildBar = (b: number) => {
    const staffVoices: VFVoice[][] = score.staves.map(() => []);
    const beams: Beam[] = [];
    const meta: { p: Piece; vi: number; staff: number; note: StaveNote; order: number[] }[] = [];
    for (const { v, vi, pieces } of voices) {
      const inBar = pieces.filter(p => p.start >= b * bt && p.start < (b + 1) * bt);
      if (!inBar.length) continue;
      const clef = score.staves[v.staff];
      const multi = multiOnStaff(v.staff);
      const notes: StaveNote[] = [];
      for (const p of inBar) {
        const [code, dots] = DUR[p.dur] ?? ['q', 0];
        const isRest = p.ev.notes.length === 0;
        let note: StaveNote;
        let order: number[] = [];
        if (isRest) {
          const key = clef === 'treble' ? (multi ? (v.stem === -1 ? 'e/4' : 'f/5') : 'b/4') : multi ? (v.stem === -1 ? 'g/2' : 'a/3') : 'd/3';
          note = new StaveNote({ keys: [key], duration: code + 'r', dots, clef });
          if (p.dur === bt && !multi) note = new StaveNote({ keys: [key], duration: bt === 96 ? 'wr' : code + 'r', dots: bt === 96 ? 0 : dots, clef, alignCenter: false });
        } else {
          order = p.ev.notes.map((_, i) => i).sort((a, c) => midiOf(p.ev.notes[a].p) - midiOf(p.ev.notes[c].p));
          const keys = order.map(i => vfKey(p.ev.notes[i].p));
          const struct: ConstructorParameters<typeof StaveNote>[0] = { keys, duration: code, dots, clef };
          if (v.stem) struct.stemDirection = v.stem === 1 ? Stem.UP : Stem.DOWN; else struct.autoStem = true;
          note = new StaveNote(struct);
        }
        if (dots) Dot.buildAndAttach([note], { all: true });
        notes.push(note);
        meta.push({ p, vi, staff: v.staff, note, order });
      }
      const voice = new VFVoice({ numBeats: meter.num, beatValue: meter.den }).setMode(VFVoice.Mode.SOFT);
      voice.addTickables(notes);
      staffVoices[v.staff].push(voice);
      const beamable = notes;
      try {
        beams.push(...Beam.generateBeams(beamable, {
          groups: Beam.getDefaultBeamGroups(`${meter.num}/${meter.den}`),
          ...(v.stem ? { stemDirection: v.stem === 1 ? Stem.UP : Stem.DOWN, maintainStemDirections: true } : {}),
        }));
      } catch { /* beaming is cosmetic */ }
    }
    staffVoices.forEach(vs => { if (vs.length) Accidental.applyAccidentals(vs, keySpec); });
    return { staffVoices, beams, meta };
  };

  // pass 1: minimum widths
  const dummy = new Stave(0, 0, 500);
  const minW: number[] = [];
  for (let b = 0; b < score.bars; b++) {
    const { staffVoices } = buildBar(b);
    const all = staffVoices.flat();
    all.forEach(v => v.setStave(dummy));
    const f = new Formatter();
    staffVoices.forEach(vs => { if (vs.length) f.joinVoices(vs); });
    const w = all.length ? f.preCalculateMinTotalWidth(all) : 40;
    const count = Math.max(...staffVoices.flat().map(v => v.getTickables().length), 1);
    minW.push(w * 1.25 + 22 + count * 2);
  }
  const header = (first: boolean) => {
    const s = new Stave(0, 0, 400).addClef('treble').addKeySignature(keySpec);
    if (first && !score.isolated) s.addTimeSignature(`${meter.num}/${meter.den}`);
    return s.getNoteStartX() + 6;
  };
  const h0 = header(true), h1 = header(false);
  // pass 2: line breaking
  const linesBars: number[][] = [];
  let cur: number[] = [], used = 0;
  for (let b = 0; b < score.bars; b++) {
    const extra = cur.length === 0 ? (linesBars.length === 0 ? h0 : h1) : 0;
    if (cur.length && used + minW[b] > W - pad * 2) { linesBars.push(cur); cur = []; used = 0; b--; continue; }
    cur.push(b); used += minW[b] + extra;
  }
  if (cur.length) linesBars.push(cur);
  // balance: avoid a lonely final bar
  if (linesBars.length > 1 && linesBars[linesBars.length - 1].length === 1 && linesBars[linesBars.length - 2].length > 2) {
    linesBars[linesBars.length - 1].unshift(linesBars[linesBars.length - 2].pop()!);
  }

  const labelSpace = o.labels && score.labels?.length ? 30 : 0;
  const systemH = (nStaves - 1) * STAFF_SPACING + SPACE_ABOVE * 10 + 40 + 36 + labelSpace;
  const top = 4;
  const totalH = top + linesBars.length * (systemH + SYSTEM_GAP) - SYSTEM_GAP + 16;

  const renderer = new Renderer(host as HTMLDivElement, Renderer.Backends.SVG);
  renderer.resize(o.width, totalH * scale);
  const ctx = renderer.getContext();
  ctx.scale(scale, scale);
  ctx.setFillStyle(o.ink);
  ctx.setStrokeStyle(o.ink);
  const svg = host.querySelector('svg') as SVGSVGElement;
  svg.style.overflow = 'visible';

  const pieces: PieceInfo[] = [];
  const lines: LineInfo[] = [];
  const tieQueue: { a: { note: StaveNote; idx: number[] }; bNote?: StaveNote; bIdx?: number[]; lineA: number; lineB: number; vi: number; ei: number }[] = [];
  const pendingTies = new Map<number, { note: StaveNote; idx: number[]; line: number; ei: number; midis: number[] }>();

  linesBars.forEach((bars, li) => {
    const y = top + li * (systemH + SYSTEM_GAP);
    const head0 = li === 0 ? h0 : h1;
    const need = bars.reduce((s, b) => s + minW[b], 0);
    const avail = W - pad * 2 - head0;
    const isLast = li === linesBars.length - 1;
    let stretch = isLast && need < avail * 0.75 && linesBars.length > 1 ? Math.min(avail / need, 1.25) : avail / need;
    let x = pad;
    if (score.isolated) { stretch = Math.min(stretch, 90 / need); x = pad + (avail - need * stretch) / 2; }
    const staffY = score.staves.map((_, s) => y + s * STAFF_SPACING);
    const barX: number[] = [];
    const barNoteX: number[] = [];
    let firstStaves: Stave[] = [];
    bars.forEach((b, bi) => {
      const head = bi === 0 ? (li === 0 ? h0 : h1) : 0;
      const w = minW[b] * stretch + head;
      barX.push(x);
      const staves = score.staves.map((clef, s) => {
        const st = new Stave(x, staffY[s], w, { spaceAboveStaffLn: SPACE_ABOVE });
        if (bi === 0) { st.addClef(clef).addKeySignature(keySpec); if (li === 0 && !score.isolated) st.addTimeSignature(`${meter.num}/${meter.den}`); }
        if (b === score.bars - 1) st.setEndBarType(BarlineType.END);
        return st;
      });
      const startX = Math.max(...staves.map(s => s.getNoteStartX()));
      staves.forEach(s => s.setNoteStartX(startX));
      barNoteX.push(startX * scale);
      staves.forEach(s => s.setContext(ctx).draw());
      if (bi === 0) firstStaves = staves;
      if (nStaves > 1) {
        new StaveConnector(staves[0], staves[nStaves - 1]).setType(b === score.bars - 1 ? 'boldDoubleRight' : 'singleRight').setContext(ctx).draw();
      }
      const { staffVoices, beams, meta } = buildBar(b);
      // colors
      for (const m of meta) {
        const e = m.p.ev;
        if (!e.notes.length) {
          const c = o.noteColor?.(m.vi, m.p.ei, -1);
          if (c) m.note.setStyle({ fillStyle: c, strokeStyle: c });
          continue;
        }
        const sel = o.selected && o.selected.vi === m.vi && o.selected.ei === m.p.ei;
        let whole: string | undefined;
        m.order.forEach((ni, sortedIdx) => {
          let c = o.noteColor?.(m.vi, m.p.ei, ni);
          if (!c && o.roleColors) c = o.roleColors[e.notes[ni].role];
          if (sel) c = o.selectColor;
          if (c) { m.note.setKeyStyle(sortedIdx, { fillStyle: c, strokeStyle: c }); whole = whole ?? c; }
        });
        if (sel && o.selectColor) m.note.setStyle({ fillStyle: o.selectColor, strokeStyle: o.selectColor });
        else if (whole && m.order.length === 1) m.note.setStemStyle?.({ fillStyle: whole, strokeStyle: whole });
      }
      const all = staffVoices.flat();
      const f = new Formatter();
      staffVoices.forEach((vs, s) => { if (vs.length) { f.joinVoices(vs); vs.forEach(v => v.setStave(staves[s])); } });
      if (all.length) {
        const justify = Math.max(20, staves[0].getNoteEndX() - startX - 12);
        f.format(all, justify);
        staffVoices.forEach((vs, s) => vs.forEach(v => v.draw(ctx, staves[s])));
        beams.forEach(bm => bm.setContext(ctx).draw());
      }
      for (const m of meta) {
        let el: SVGElement | undefined;
        try { el = m.note.getSVGElement() ?? undefined; } catch { el = undefined; }
        if (el) { el.dataset.vi = String(m.vi); el.dataset.ei = String(m.p.ei); el.classList.add('vf-note'); }
        pieces.push({ vi: m.vi, ei: m.p.ei, piece: m.p.piece, start: m.p.start, dur: m.p.dur, x: m.note.getAbsoluteX() * scale, line: li, staff: m.staff, el, note: m.note });
        // ties
        const prev = pendingTies.get(m.vi);
        if (prev && m.p.ev.notes.length) {
          const midis = m.order.map(i => midiOf(m.p.ev.notes[i].p));
          const fi: number[] = [], la: number[] = [];
          prev.midis.forEach((mm, i) => { const j = midis.indexOf(mm); if (j >= 0) { fi.push(i); la.push(j); } });
          if (fi.length) tieQueue.push({ a: { note: prev.note, idx: fi }, bNote: m.note, bIdx: la, lineA: prev.line, lineB: li, vi: m.vi, ei: m.p.ei });
          pendingTies.delete(m.vi);
        } else if (prev) pendingTies.delete(m.vi);
        if (m.p.tie) pendingTies.set(m.vi, { note: m.note, idx: [], line: li, ei: m.p.ei, midis: m.order.map(i => midiOf(m.p.ev.notes[i].p)) });
      }
      x += w;
    });
    if (nStaves > 1) {
      new StaveConnector(firstStaves[0], firstStaves[nStaves - 1]).setType('brace').setContext(ctx).draw();
      new StaveConnector(firstStaves[0], firstStaves[nStaves - 1]).setType('singleLeft').setContext(ctx).draw();
    }
    lines.push({ lineTop: SPACE_ABOVE * 10 * scale, y: y * scale, height: systemH * scale, staffY: staffY.map(v => v * scale), firstBar: bars[0], lastBar: bars[bars.length - 1], x0: pad * scale, x1: x * scale, barX: barX.map(v => v * scale), barNoteX });
  });
  for (const t of tieQueue) {
    try {
      if (t.lineA === t.lineB) new StaveTie({ firstNote: t.a.note, lastNote: t.bNote, firstIndexes: t.a.idx, lastIndexes: t.bIdx }).setContext(ctx).draw();
      else {
        new StaveTie({ firstNote: t.a.note, firstIndexes: t.a.idx, lastIndexes: t.a.idx }).setContext(ctx).draw();
        new StaveTie({ lastNote: t.bNote, firstIndexes: t.bIdx, lastIndexes: t.bIdx }).setContext(ctx).draw();
      }
    } catch { /* ignore */ }
  }

  // Roman numerals under the bottom staff
  if (o.labels && score.labels) {
    for (const lab of score.labels) {
      const p = pieces.find(pc => pc.start === lab.start && pc.staff === nStaves - 1) ?? pieces.find(pc => pc.start === lab.start);
      if (!p) continue;
      const line = lines[p.line];
      drawLabel(svg, lab, (p.note.getAbsoluteX() + 3), (line.staffY[nStaves - 1] / scale) + SPACE_ABOVE * 10 + 40 + 48, o.labelColor ?? o.ink);
    }
  }

  const tickPos = (tick: number) => {
    const sorted = pieces.slice().sort((a, b) => a.start - b.start);
    const at = sorted.find(p => p.start >= tick);
    if (at) return { x: at.x, line: at.line };
    const last = lines[lines.length - 1];
    return { x: last.x1 - 10 * scale, line: lines.length - 1 };
  };

  return { svg, width: o.width, height: totalH * scale, scale, pieces, lines, tickPos };
}

function drawLabel(svg: SVGSVGElement, lab: ChordLabel, x: number, y: number, color: string) {
  // The SVG has a scale transform applied on an inner group by VexFlow? VexFlow scales via viewBox, so use unscaled coords.
  const NS = 'http://www.w3.org/2000/svg';
  const g = document.createElementNS(NS, 'text');
  g.setAttribute('x', String(x));
  g.setAttribute('y', String(y));
  g.setAttribute('fill', color);
  g.setAttribute('class', 'rn');
  g.setAttribute('font-size', '15');
  const add = (txt: string, attrs: Record<string, string> = {}) => {
    const t = document.createElementNS(NS, 'tspan');
    t.textContent = txt;
    for (const [k, v] of Object.entries(attrs)) t.setAttribute(k, v);
    g.appendChild(t);
    return t;
  };
  add(lab.numeral);
  const f = lab.figure;
  if (f.length === 1) add(f, { 'font-size': '10', dy: '-7' });
  else if (f.length === 2) {
    add(f[0], { 'font-size': '10', dy: '-7' });
    add(f[1], { 'font-size': '10', dx: '-5.6', dy: '9' });
  }
  if (lab.of) add('/' + lab.of, { dy: f.length === 2 ? '-2' : f.length === 1 ? '7' : '0' });
  svg.appendChild(g);
}
