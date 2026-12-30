import { h, svgIcon, fmtPct } from './dom';
import { navPage, shell, Page, standalone } from './app';
import { VISIBLE_TYPES, tile, TypeMeta } from './meta';
import { store, streakDays, today, recent } from '../store';
import { levelsFor } from '../music/levels';
import { exercisePage } from './exercise';
import { haptic } from './haptics';
import { piano } from '../audio/piano';

function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? 'Late-night practice' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
}

function ring(frac: number, color: string, size = 44) {
  const r = (size - 6) / 2, c = 2 * Math.PI * r;
  const el = document.createElement('div');
  el.className = 'ring';
  el.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--fill-3)" stroke-width="5" fill="none"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${color}" stroke-width="5" fill="none" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.max(0, Math.min(1, frac)))}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
  return el;
}

export function homePage(): Page {
  const nav = navPage({ title: 'Practice', large: true });
  const page: Page = { el: nav.el, onShow: () => render() };
  const sub = h('p', { class: 'greeting' });
  const stats = h('div', { class: 'stats-card card' });
  const sections = h('div');
  const loader = h('div', { class: 'loader-card card', hidden: true });
  const install = h('div');
  nav.content.append(sub, loader, stats, sections, install);

  // piano loading progress
  const bar = h('div', { class: 'progress-bar' }, h('div', { class: 'fill' }));
  const ltext = h('div', { class: 'loader-text' }, 'Tuning the piano…');
  loader.append(h('div', { class: 'loader-row' }, svgIcon('music', 18), ltext), bar);
  piano.onProgress(p => {
    (bar.firstChild as HTMLElement).style.width = `${Math.round(p * 100)}%`;
    loader.hidden = p >= 1;
    ltext.textContent = p < 1 ? `Tuning the piano… ${Math.round(p * 100)}%` : 'Piano ready';
  });

  const card = (t: TypeMeta) => {
    const lvl = store.level(t.id);
    const levels = levelsFor(t.id);
    const rec = recent(t.id, 8);
    const dots = h('div', { class: 'dots' }, ...Array.from({ length: 8 }, (_, i) => {
      const a = rec[i - (8 - rec.length)];
      return h('span', { class: 'dot ' + (!a ? '' : a.score >= 0.999 ? 'good' : a.score >= 0.6 ? 'mid' : 'bad') });
    }));
    return h('button', {
      class: 'type-card card pressable',
      onclick: () => { haptic.light(); piano.unlock(); shell.push(exercisePage(t.id)); },
    },
    tile(t, 44),
    h('div', { class: 'type-text' },
      h('div', { class: 'type-title' }, t.title),
      h('div', { class: 'type-sub' }, t.subtitle),
      h('div', { class: 'type-meta' }, h('span', { class: 'lvl-pill' }, `Level ${lvl}`), h('span', { class: 'lvl-name' }, levels[lvl - 1].name)),
      dots),
    svgIcon('chevron', 18, 'chev'));
  };

  function render() {
    sub.textContent = `${greeting()}. ${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`;
    const td = today();
    const streak = streakDays();
    const goal = 10;
    stats.replaceChildren(
      h('div', { class: 'stat' }, ring(td.count / goal, 'var(--accent)'), h('div', null, h('div', { class: 'stat-num' }, `${td.count}`, h('small', null, `/${goal}`)), h('div', { class: 'stat-label' }, 'Today'))),
      h('div', { class: 'stat' }, ring(td.acc, 'var(--good)'), h('div', null, h('div', { class: 'stat-num' }, td.count ? fmtPct(td.acc) : '—'), h('div', { class: 'stat-label' }, 'Accuracy'))),
      h('div', { class: 'stat' }, h('div', { class: 'flame' + (streak ? ' lit' : '') }, svgIcon('flame', 26)), h('div', null, h('div', { class: 'stat-num' }, `${streak}`), h('div', { class: 'stat-label' }, 'Streak'))),
    );
    sections.replaceChildren(
      ...(['Dictation', 'Harmony'] as const).filter(g => VISIBLE_TYPES.some(t => t.group === g)).map(g => h('section', { class: 'group' },
        h('h2', { class: 'section-title' }, g),
        h('div', { class: 'type-list' }, ...VISIBLE_TYPES.filter(t => t.group === g).map(card)))),
    );
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    install.replaceChildren(!standalone() && isIOS ? h('div', { class: 'install card' },
      h('div', { class: 'install-icon' }, svgIcon('plusSquare', 22)),
      h('div', null, h('div', { class: 'install-title' }, 'Install on your Home Screen'),
        h('div', { class: 'install-sub' }, 'Tap ', svgIcon('share', 15, 'inline'), ' Share, then “Add to Home Screen” for a full-screen app that works offline.'))) : '');
  }
  store.subscribe(() => { if (!nav.el.hidden) render(); });
  render();
  return page;
}
