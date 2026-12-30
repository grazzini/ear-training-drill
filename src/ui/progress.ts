import { h, svgIcon, fmtPct } from './dom';
import { navPage, Page } from './app';
import { TYPES, tile, roleColors } from './meta';
import { store, streakDays, accuracy } from '../store';
import { ROLE_NAMES, Role } from '../music/core';

export function progressPage(): Page {
  const nav = navPage({ title: 'Progress', large: true });
  const body = h('div');
  nav.content.appendChild(body);

  function render() {
    const hist = store.history;
    if (!hist.length) {
      body.replaceChildren(h('div', { class: 'empty card' },
        h('div', { class: 'empty-icon' }, svgIcon('chart', 34)),
        h('div', { class: 'empty-title' }, 'No exercises yet'),
        h('div', { class: 'empty-sub' }, 'Your accuracy, streaks and a breakdown of which voices are hardest to hear will show up here.')));
      return;
    }
    const days = new Set(hist.map(a => new Date(a.ts).toDateString())).size;
    const summary = h('div', { class: 'summary card' },
      h('div', { class: 'sum' }, h('div', { class: 'sum-num' }, String(hist.length)), h('div', { class: 'sum-label' }, 'Exercises')),
      h('div', { class: 'sum' }, h('div', { class: 'sum-num' }, fmtPct(accuracy(hist.slice(-50)))), h('div', { class: 'sum-label' }, 'Accuracy')),
      h('div', { class: 'sum' }, h('div', { class: 'sum-num' }, String(streakDays())), h('div', { class: 'sum-label' }, 'Day streak')),
      h('div', { class: 'sum' }, h('div', { class: 'sum-num' }, String(days)), h('div', { class: 'sum-label' }, 'Days practiced')),
    );

    // 14-day activity chart
    const dayKeys: { label: string; count: number; acc: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
      const list = hist.filter(a => a.ts >= d.getTime() && a.ts < d.getTime() + 86400000);
      dayKeys.push({ label: d.toLocaleDateString(undefined, { weekday: 'narrow' }), count: list.length, acc: accuracy(list) });
    }
    const max = Math.max(5, ...dayKeys.map(d => d.count));
    const chart = h('div', { class: 'activity card' },
      h('div', { class: 'card-title' }, 'Last two weeks'),
      h('div', { class: 'bars' }, ...dayKeys.map((d, i) => h('div', { class: 'bar-col', title: `${d.count} exercises` },
        h('div', { class: 'bar-track' }, h('div', { class: 'bar' + (i === 13 ? ' today' : ''), style: `height:${(d.count / max) * 100}%` })),
        h('div', { class: 'bar-label' }, d.label)))));

    // voice detective: which voice differed in wrongly chosen chord options
    const misses = hist.filter(a => a.mode === 'mc' && a.score < 1 && a.missed && (a.type === 'chords3' || a.type === 'chords4' || a.type === 'inner' || a.type === 'single'));
    const chordTotal = hist.filter(a => a.mode === 'mc' && (a.type === 'chords3' || a.type === 'chords4' || a.type === 'inner' || a.type === 'single')).length;
    const rc = roleColors();
    const counts: Record<string, number> = { S: 0, A: 0, T: 0, B: 0, harmony: 0 };
    misses.forEach(a => { counts[a.missed as string] = (counts[a.missed as string] ?? 0) + 1; });
    const worst = (['S', 'A', 'T', 'B'] as Role[]).sort((a, b) => counts[b] - counts[a])[0];
    const vmax = Math.max(1, ...Object.values(counts));
    const detective = chordTotal ? h('div', { class: 'detective card' },
      h('div', { class: 'card-title' }, 'Voice detective'),
      h('div', { class: 'card-sub' }, misses.length
        ? `When you pick a wrong chord answer, this is where the difference was. ${counts[worst] ? `The ${ROLE_NAMES[worst].toLowerCase()} trips you up most — ${worst === 'A' || worst === 'T' ? 'try the Inner Voices drill with Spotlight.' : `try spotlighting the ${ROLE_NAMES[worst].toLowerCase()} while you listen.`}` : ''}`
        : 'No chord mistakes yet. Nice!'),
      h('div', { class: 'hbars' }, ...(['S', 'A', 'T', 'B', 'harmony'] as const).map(k => h('div', { class: 'hbar-row' },
        h('div', { class: 'hbar-label' }, k === 'harmony' ? 'Chord' : ROLE_NAMES[k]),
        h('div', { class: 'hbar-track' }, h('div', { class: 'hbar', style: `width:${(counts[k] / vmax) * 100}%; background:${k === 'harmony' ? 'var(--ink-3)' : rc[k]}` })),
        h('div', { class: 'hbar-num' }, String(counts[k]))))),
    ) : null;

    const perType = h('div', { class: 'card list' }, ...TYPES.map(t => {
      const list = hist.filter(a => a.type === t.id);
      const lv = store.level(t.id);
      return h('div', { class: 'list-row' }, tile(t, 30),
        h('div', { class: 'list-text' }, h('div', { class: 'list-title' }, t.title), h('div', { class: 'list-sub' }, list.length ? `${list.length} done · level ${lv}` : `Not started · level ${lv}`)),
        h('div', { class: 'list-value' + (list.length ? '' : ' faint') }, list.length ? fmtPct(accuracy(list.slice(-20))) : '—'));
    }));

    const recentList = h('div', { class: 'card list' }, ...hist.slice(-12).reverse().map(a => {
      const t = TYPES.find(x => x.id === a.type)!;
      const when = new Date(a.ts);
      return h('div', { class: 'list-row compact' },
        h('span', { class: 'res-dot ' + (a.score >= 0.999 ? 'good' : a.score >= 0.6 ? 'mid' : 'bad') }),
        h('div', { class: 'list-text' }, h('div', { class: 'list-title' }, `${t.short} · L${a.level}`), h('div', { class: 'list-sub' }, `${when.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}${a.mode === 'write' ? ' · written' : ''}${a.hints ? ' · spotlight' : ''}`)),
        h('div', { class: 'list-value' }, fmtPct(a.score)));
    }));

    body.replaceChildren(summary, chart, detective ?? '', h('h2', { class: 'section-title' }, 'By exercise'), perType, h('h2', { class: 'section-title' }, 'Recent'), recentList);
  }
  store.subscribe(() => { if (!nav.el.hidden) render(); });
  render();
  return { el: nav.el, onShow: render };
}
