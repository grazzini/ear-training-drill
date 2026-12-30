import { h, svgIcon, cssVar } from './dom';
import { navPage, Page, sheet, toast } from './app';
import { typeMeta, roleColors } from './meta';
import { scoreView, ScoreView } from './scoreview';
import { haptic } from './haptics';
import { createEditor, EditorHandle } from './editor';
import { store, levelAdvice } from '../store';
import { levelsFor, ExType } from '../music/levels';
import { buildExercise, cadenceScore, diffLines, diffScores, Exercise } from '../music/exercise';
import { Role, ROLE_NAMES, midiOf, barTicks } from '../music/core';
import { player } from '../audio/player';
import { piano } from '../audio/piano';
import { chordName, midiDiff, partsOf } from '../music/single';

const LETTERS = ['A', 'B', 'C', 'D'];

export function exercisePage(type: ExType): Page {
  const meta = typeMeta(type);
  const levelBtn = h('button', { class: 'nav-pill', onclick: () => openLevels() });
  const nav = navPage({ title: meta.title, back: 'Practice', right: levelBtn });
  const info = h('div', { class: 'chips' });
  const content = nav.content;
  content.classList.add('exercise');

  // ----- listen card -----
  const R = 34, C = 2 * Math.PI * R;
  const ringFg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const playIcon = h('span', { class: 'play-icon' }, svgIcon('play', 30));
  const bigPlay = h('button', { class: 'big-play', 'aria-label': 'Play', onclick: () => playMain() });
  bigPlay.innerHTML = `<svg class="play-ring" viewBox="0 0 80 80" width="80" height="80"><circle cx="40" cy="40" r="${R}" class="ring-bg"/></svg>`;
  ringFg.setAttribute('cx', '40'); ringFg.setAttribute('cy', '40'); ringFg.setAttribute('r', String(R));
  ringFg.setAttribute('class', 'ring-fg'); ringFg.setAttribute('stroke-dasharray', String(C)); ringFg.setAttribute('stroke-dashoffset', String(C));
  ringFg.setAttribute('transform', 'rotate(-90 40 40)');
  bigPlay.querySelector('svg')!.appendChild(ringFg);
  bigPlay.appendChild(playIcon);
  const playsLabel = h('div', { class: 'plays' });
  const slowBtn = h('button', { class: 'tool toggle', onclick: () => { slow = !slow; slowBtn.classList.toggle('on', slow); haptic.select(); } }, svgIcon('turtle', 17), h('span', null, 'Slow'));
  const keyBtn = h('button', { class: 'tool', onclick: () => { haptic.light(); player.play(cadenceScore(ex.key), { tempoScale: store.settings.tempo }); } }, svgIcon('key', 17), h('span', null, 'Key'));
  const startBtn = h('button', { class: 'tool', onclick: () => { haptic.light(); playStart(); } }, svgIcon('music', 17), h('span', null, 'Start'));
  const isSingle = type === 'single';
  const listen = h('div', { class: 'listen card' },
    bigPlay,
    h('div', { class: 'listen-side' },
      h('div', { class: 'listen-head' }, h('div', { class: 'listen-title' }, 'Listen'), playsLabel),
      isSingle ? null : h('div', { class: 'tools' }, keyBtn, startBtn, slowBtn)));

  // ----- spotlight -----
  const spotSeg = h('div', { class: 'segmented spot-seg' });
  const soloBtn = h('button', { class: 'tool toggle small', onclick: () => { solo = !solo; soloBtn.classList.toggle('on', solo); haptic.select(); if (spotlight) playMain(true); } }, svgIcon('headphones', 15), h('span', null, 'Solo'));
  const spotCard = h('div', { class: 'spot card' },
    h('div', { class: 'spot-head' }, h('span', { class: 'spot-title' }, 'Spotlight a voice'), soloBtn), spotSeg);

  // ----- answer -----
  const answerTitle = h('div', { class: 'answer-title' });
  const modeSeg = h('div', { class: 'segmented mode-seg' });
  const answerHead = h('div', { class: 'answer-head' }, answerTitle, modeSeg);
  const answerBody = h('div', { class: 'answer-body' });
  const feedback = h('div', { class: 'feedback', hidden: true });
  content.append(info, listen, spotCard, answerHead, answerBody, feedback, h('div', { class: 'bottom-spacer' }));

  // ----- action bar -----
  const skipBtn = h('button', { class: 'btn ghost', onclick: () => next() }, 'Skip');
  const actionBtn = h('button', { class: 'btn primary', onclick: () => (checked ? next() : check()) }, 'Check');
  const result = h('div', { class: 'result-pill', hidden: true });
  const actionbar = h('div', { class: 'actionbar' }, skipBtn, result, actionBtn);
  nav.el.appendChild(actionbar);

  // ----- state -----
  let ex!: Exercise;
  let selected = -1;
  let checked = false;
  let plays = 0;
  let hints = false;
  let slow = false;
  let spotlight: Role | null = null;
  let solo = false;
  let mode: 'mc' | 'write' = meta.melodic ? store.settings.melodyMode : 'mc';
  let views: ScoreView[] = [];
  let editor: EditorHandle | null = null;
  let raf = 0;

  const tempoScale = () => store.settings.tempo * (slow ? 0.72 : 1);

  function playExercise() {
    player.play(ex.score, { tempoScale: tempoScale(), spotlight, solo, countIn: store.settings.countIn });
  }

  async function playMain(force = false) {
    if (player.playing && !force) { player.stop(); haptic.light(); return; }
    haptic.light();
    if (!piano.ready) { toast('Piano is still loading…'); await piano.load(); }
    const orient = plays === 0 && store.settings.orient && !force && !isSingle;
    plays++;
    playsLabel.textContent = `Played ${plays}×`;
    if (orient) player.play(cadenceScore(ex.key), { tempoScale: store.settings.tempo, onEnd: () => setTimeout(() => { if (!player.playing) playExercise(); }, 500) });
    else playExercise();
  }

  function playStart() {
    piano.unlock();
    const t = piano.now + 0.05;
    const firsts = ex.parts
      ? ex.parts.map(p => midiOf(p.notes[0].p))
      : ex.score.voices.flatMap(v => v.events.find(e => e.notes.length)?.start === 0 ? v.events[0].notes.map(n => midiOf(n.p)) : []);
    player.stop();
    firsts.forEach(m => piano.play(m, 0.5, t, 1.4));
  }

  const offPlayer = player.onChange(playing => {
    playIcon.replaceChildren(svgIcon(playing ? 'stop' : 'play', 30));
    bigPlay.classList.toggle('playing', playing);
    cancelAnimationFrame(raf);
    if (playing) {
      const loop = () => { ringFg.setAttribute('stroke-dashoffset', String(C * (1 - player.progress()))); raf = requestAnimationFrame(loop); };
      loop();
    } else ringFg.setAttribute('stroke-dashoffset', String(C));
  });

  function renderSpot() {
    const rc = roleColors();
    const opts: (Role | null)[] = [null, ...ex.roles];
    spotSeg.replaceChildren(...opts.map(r => h('button', {
      class: 'seg' + (spotlight === r ? ' on' : ''),
      style: r ? `--c:${rc[r]}` : '',
      onclick: () => setSpot(r),
    }, r ? h('span', { class: 'vdot' }) : null, r ? (ex.roles.length > 3 || window.innerWidth > 420 ? ROLE_NAMES[r] : ROLE_NAMES[r]) : 'All')));
  }

  function setSpot(r: Role | null) {
    if (r && !checked && !store.settings.hintsBefore) { toast('Spotlight unlocks after you answer'); return; }
    haptic.select();
    spotlight = r;
    if (r && !checked) hints = true;
    renderSpot();
    views.forEach(v => v.update({ spotlight: r }));
    editor?.setSpotlight(r);
    if (r) playMain(true); else player.stop();
  }

  function renderInfo() {
    info.replaceChildren(...ex.info.map(t => h('span', { class: 'chip' }, t)));
    levelBtn.replaceChildren(h('span', null, `Level ${ex.level}`), svgIcon('chevronDown', 14));
  }

  function renderModeSeg() {
    if (!meta.melodic) { modeSeg.hidden = true; return; }
    modeSeg.hidden = false;
    modeSeg.replaceChildren(...(['write', 'mc'] as const).map(m => h('button', {
      class: 'seg' + (mode === m ? ' on' : ''), disabled: checked,
      onclick: () => { if (checked || mode === m) return; haptic.select(); mode = m; store.set('melodyMode', m); renderModeSeg(); renderAnswer(); },
    }, m === 'write' ? 'Write' : 'Choices')));
  }

  function optionColor(i: number) {
    if (!checked) return undefined;
    const good = cssVar('--good'), bad = cssVar('--bad');
    const resolve = (c: string) => c;
    if (i === selected && i !== ex.correct) {
      const d = ex.diffs[i];
      return (vi: number, ei: number, ni: number) => (d.has(`${vi}:${ei}:${ni < 0 ? 'r' : ni}`) ? resolve(bad) : undefined);
    }
    if (i === ex.correct && selected !== ex.correct && selected >= 0) {
      const d = isSingle ? midiDiff(ex.options[i], ex.options[selected]) : meta.melodic ? diffLines(ex.options[i], ex.options[selected]) : diffScores(ex.options[i], ex.options[selected]);
      return (vi: number, ei: number, ni: number) => (d.has(`${vi}:${ei}:${ni < 0 ? 'r' : ni}`) ? resolve(good) : undefined);
    }
    return undefined;
  }

  function renderAnswer() {
    views.forEach(v => v.destroy()); views = [];
    editor?.destroy(); editor = null;
    answerBody.replaceChildren();
    if (mode === 'write' && ex.parts) {
      answerTitle.textContent = 'Your answer';
      editor = createEditor(ex, { onChange: updateAction, givenFirst: store.settings.givenFirst });
      answerBody.appendChild(editor.el);
      editor.setSpotlight(spotlight);
    } else {
      answerTitle.textContent = meta.melodic ? 'Which did you hear?' : 'Which did you hear?';
      const grid = h('div', { class: 'options' + (isSingle ? ' compact' : '') });
      ex.options.forEach((sc, i) => {
        const sv = scoreView(sc, { labels: false, spotlight, dense: true });
        views.push(sv);
        const tag = h('span', { class: 'opt-tag' });
        const hear = h('button', { class: 'opt-play', 'aria-label': `Play option ${LETTERS[i]}`, onclick: (e: Event) => { e.stopPropagation(); haptic.light(); player.play(sc, { tempoScale: tempoScale(), spotlight, solo }); } }, svgIcon('play', 14));
        const card = h('div', {
          class: 'option card', role: 'button', tabindex: '0', 'aria-label': `Option ${LETTERS[i]}`,
          onclick: () => { if (checked) return; haptic.select(); selected = i; grid.querySelectorAll('.option').forEach((c, j) => c.classList.toggle('selected', j === i)); updateAction(); },
        }, h('div', { class: 'opt-head' }, h('span', { class: 'letter' }, LETTERS[i]), tag, hear), sv.el);
        grid.appendChild(card);
      });
      answerBody.appendChild(grid);
    }
    updateAction();
  }

  function updateAction() {
    if (checked) return;
    const ready = mode === 'write' && editor ? editor.ready() : selected >= 0;
    actionBtn.disabled = !ready;
  }

  function describeSingle(perfect: boolean): string {
    const sq = ex.single!;
    const name = chordName(sq.root, sq.quality, sq.inv);
    const n = sq.parts;
    if (perfect) return `${pickPraise()} ${n} parts: ${name}.`;
    const mine = partsOf(ex.options[selected]);
    return mine !== n ? `You picked ${mine} parts, but there were ${n}. (${name})` : `Right, ${n} parts, but the inner voice${n === 4 ? 's were' : ' was'} different. (${name})`;
  }

  function describeMiss(): string {
    const tag = ex.optionTags[selected];
    const d = [...ex.diffs[selected]][0];
    let bar = '';
    if (d) {
      const [vi, ei] = d.split(':').map(Number);
      const e = ex.options[selected].voices[vi]?.events[ei];
      if (e) bar = ` in bar ${Math.floor(e.start / barTicks(ex.meter)) + 1}`;
    }
    if (tag === 'harmony') return `A chord was different${bar}.`;
    if (tag === 'rhythm') return `The rhythm was different${bar}.`;
    if (tag) return `The ${ROLE_NAMES[tag].toLowerCase()} was different${bar}.`;
    return '';
  }

  function check() {
    if (checked) return;
    player.stop();
    let score = 0;
    let missed: Exercise['optionTags'][number] = null;
    const isWrite = mode === 'write' && editor;
    if (isWrite) {
      const g = editor!.grade();
      score = g.score;
      editor!.showResult(g);
    } else {
      if (selected < 0) return;
      score = selected === ex.correct ? 1 : 0;
      if (!score) missed = ex.optionTags[selected];
    }
    checked = true;
    store.record({ ts: Date.now(), type, level: ex.level, score, hints, mode: isWrite ? 'write' : 'mc', missed, plays });
    const perfect = score >= 0.999;
    perfect ? haptic.success() : haptic.error();
    // option cards
    if (!isWrite) {
      answerBody.querySelectorAll('.option').forEach((c, i) => {
        c.classList.add('revealed');
        c.classList.toggle('correct', i === ex.correct);
        c.classList.toggle('wrong', i === selected && i !== ex.correct);
        const tag = c.querySelector('.opt-tag')!;
        tag.textContent = i === ex.correct ? 'Correct' : i === selected ? 'Your choice' : '';
        views[i].update({ labels: !meta.melodic && !isSingle, noteColor: optionColor(i) });
      });
    }
    // feedback card
    feedback.hidden = false;
    const msg = isSingle && !isWrite ? describeSingle(perfect) : perfect ? pickPraise() : isWrite ? `${Math.round(score * 100)}% — see the marked notes.` : describeMiss();
    const tips: HTMLElement[] = [];
    if (!perfect && missed && missed !== 'harmony' && missed !== 'rhythm') {
      tips.push(h('button', { class: 'btn tinted', onclick: () => { solo = true; soloBtn.classList.add('on'); setSpot(missed as Role); } }, svgIcon('headphones', 16), ` Hear the ${ROLE_NAMES[missed as Role].toLowerCase()} alone`));
    }
    const adv = levelAdvice(type);
    const maxL = levelsFor(type).length;
    if (adv === 'up' && ex.level < maxL) tips.push(h('button', { class: 'btn tinted', onclick: () => { store.setLevel(type, ex.level + 1); newExercise(); toast(`Level ${ex.level}: ${levelsFor(type)[ex.level - 1].name}`, 'good'); } }, svgIcon('sparkle', 16), ` You’re ready for Level ${ex.level + 1}`));
    if (adv === 'down' && ex.level > 1) tips.push(h('button', { class: 'btn tinted', onclick: () => { store.setLevel(type, ex.level - 1); newExercise(); } }, `Try Level ${ex.level - 1} for a bit`));
    feedback.className = 'feedback card ' + (perfect ? 'good' : 'bad');
    feedback.replaceChildren(
      h('div', { class: 'fb-icon' }, svgIcon(perfect ? 'check' : 'x', 20)),
      h('div', { class: 'fb-text' }, h('div', { class: 'fb-title' }, perfect ? 'Correct' : score > 0 ? 'Almost' : 'Not quite'), h('div', { class: 'fb-msg' }, msg),
        ex.chordTokens ? h('div', { class: 'fb-sub' }, hints ? 'Spotlight was used for this one.' : '') : null,
        tips.length ? h('div', { class: 'fb-tips' }, ...tips) : null),
    );
    result.hidden = false;
    result.className = 'result-pill ' + (perfect ? 'good' : 'bad');
    result.replaceChildren(svgIcon(perfect ? 'check' : 'x', 16), h('span', null, perfect ? 'Correct' : `${Math.round(score * 100)}%`));
    skipBtn.hidden = true;
    actionBtn.disabled = false;
    actionBtn.textContent = 'Next';
    renderModeSeg();
    requestAnimationFrame(() => feedback.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  const autoplay = () => store.settings.autoplay || isSingle;
  function next() { haptic.light(); newExercise(); if (autoplay()) setTimeout(() => playMain(), 250); }

  function newExercise() {
    player.stop();
    try {
      ex = buildExercise(type, store.level(type), store.settings.focus);
    } catch (e) {
      console.error(e);
      ex = buildExercise(type, 1, 'any');
    }
    selected = -1; checked = false; plays = 0; hints = false; spotlight = null; solo = false;
    soloBtn.classList.remove('on');
    playsLabel.textContent = 'Not played yet';
    feedback.hidden = true;
    result.hidden = true;
    skipBtn.hidden = false;
    actionBtn.textContent = 'Check';
    spotCard.hidden = ex.roles.length < 2 || isSingle;
    renderInfo(); renderSpot(); renderModeSeg(); renderAnswer();
    nav.scroll.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openLevels() {
    haptic.light();
    const levels = levelsFor(type);
    const cur = store.level(type);
    const body = h('div', { class: 'level-list' }, ...levels.map((l, i) => h('button', {
      class: 'level-row' + (i + 1 === cur ? ' on' : ''),
      onclick: () => { haptic.select(); store.setLevel(type, i + 1); s.dismiss(); newExercise(); },
    }, h('div', { class: 'level-num' }, String(i + 1)), h('div', { class: 'level-text' }, h('div', { class: 'level-name' }, l.name), h('div', { class: 'level-desc' }, l.desc)),
    i + 1 === cur ? svgIcon('check', 20, 'level-check') : null)));
    const s = sheet({ title: `${meta.title} · Levels`, body });
  }

  newExercise();
  return {
    el: nav.el,
    onDestroy: () => { offPlayer(); player.stop(); cancelAnimationFrame(raf); views.forEach(v => v.destroy()); editor?.destroy(); },
    onShow: () => { if (autoplay() && plays === 0) setTimeout(() => playMain(), 450); },
  };
}

const PRAISE = ['Nice ear!', 'Spot on.', 'Exactly right.', 'Beautiful listening.', 'You nailed it.', 'Perfect.'];
function pickPraise() { return PRAISE[Math.floor(Math.random() * PRAISE.length)]; }
