import { h, svgIcon } from './dom';
import { navPage, Page, toast, sheet } from './app';
import { store, Settings } from '../store';
import { haptic } from './haptics';
import { piano, RoomKind } from '../audio/piano';
import { player } from '../audio/player';
import { cadenceScore } from '../music/exercise';
import { makeKey } from '../music/core';

function toggle(key: keyof Settings, label: string, sub?: string) {
  const input = h('input', { type: 'checkbox', switch: true, class: 'switch' }) as HTMLInputElement;
  input.checked = !!store.settings[key];
  input.addEventListener('change', () => { store.set(key, input.checked as never); });
  return h('label', { class: 'row' }, h('div', { class: 'row-text' }, h('div', { class: 'row-title' }, label), sub ? h('div', { class: 'row-sub' }, sub) : null), input);
}

function segmented<T extends string>(label: string, value: T, options: [T, string][], onPick: (v: T) => void, sub?: string) {
  const seg = h('div', { class: 'segmented' });
  const draw = (v: T) => seg.replaceChildren(...options.map(([val, text]) => h('button', { class: 'seg' + (val === v ? ' on' : ''), onclick: () => { haptic.select(); onPick(val); draw(val); } }, text)));
  draw(value);
  return h('div', { class: 'row stacked' }, h('div', { class: 'row-text' }, h('div', { class: 'row-title' }, label), sub ? h('div', { class: 'row-sub' }, sub) : null), seg);
}

export function settingsPage(): Page {
  const nav = navPage({ title: 'Settings', large: true });
  const s = store.settings;

  const tempoVal = h('span', { class: 'row-value' }, `${Math.round(s.tempo * 100)}%`);
  const tempo = h('input', { type: 'range', min: '50', max: '130', step: '5', value: String(Math.round(s.tempo * 100)), class: 'slider' }) as HTMLInputElement;
  tempo.addEventListener('input', () => { tempoVal.textContent = `${tempo.value}%`; });
  tempo.addEventListener('change', () => { store.set('tempo', Number(tempo.value) / 100); haptic.select(); });

  const group = (title: string, ...rows: (HTMLElement | null)[]) => h('section', { class: 'group' }, h('h2', { class: 'section-title' }, title), h('div', { class: 'card list settings-list' }, ...rows));

  nav.content.append(
    group('Playback',
      h('div', { class: 'row stacked' }, h('div', { class: 'row-text row-inline' }, h('div', { class: 'row-title' }, 'Tempo'), tempoVal), tempo),
      segmented<RoomKind>('Room', s.room, [['dry', 'Studio'], ['room', 'Room'], ['hall', 'Hall']], v => {
        store.set('room', v); piano.setRoom(v);
        player.play(cadenceScore(makeKey(0, 'major')), { tempoScale: s.tempo });
      }, 'Reverb around the piano'),
      toggle('orient', 'Play the key first', 'A short I–IV–V–I cadence before the first hearing'),
      toggle('countIn', 'Count-in', 'One bar of clicks before the music'),
      toggle('autoplay', 'Autoplay next exercise'),
    ),
    group('Exercises',
      segmented('Wrong answers focus on…', s.focus, [['any', 'Any'], ['inner', 'Inner'], ['S', 'S'], ['A', 'A'], ['T', 'T'], ['B', 'B']], v => store.set('focus', v),
        'For chord questions: which voice the incorrect choices change'),
      toggle('hintsBefore', 'Spotlight before answering', 'Lets you solo or emphasize a voice while you decide'),
      toggle('givenFirst', 'Give the first note', 'In written answers, the first pitch of each part is filled in'),
      toggle('keySounds', 'Sound keys while writing', 'Hear notes as you enter them'),
    ),
    group('Feel',
      toggle('haptics', 'Haptics'),
    ),
    group('Data',
      h('button', { class: 'row danger', onclick: () => confirmReset() }, h('div', { class: 'row-title' }, 'Reset progress…')),
    ),
    group('About',
      h('div', { class: 'row' }, h('div', { class: 'row-text' }, h('div', { class: 'row-title' }, 'Dictée'), h('div', { class: 'row-sub' }, 'Ear training for melodic and harmonic dictation'))),
      h('div', { class: 'row' }, h('div', { class: 'row-text' }, h('div', { class: 'row-title' }, 'Piano'), h('div', { class: 'row-sub' }, 'Salamander Grand Piano V3 by Alexander Holm — Yamaha C5, CC BY 3.0'))),
      h('div', { class: 'row' }, h('div', { class: 'row-text' }, h('div', { class: 'row-title' }, 'Notation'), h('div', { class: 'row-sub' }, 'VexFlow (MIT) with the Bravura music font (SIL OFL)'))),
    ),
  );

  function confirmReset() {
    haptic.light();
    const body = h('div', { class: 'confirm' },
      h('p', null, 'This clears your history, streak and levels on this device. Settings are kept.'),
      h('button', { class: 'btn destructive block', onclick: () => { store.reset(); haptic.success(); sh.dismiss(); toast('Progress reset'); } }, svgIcon('refresh', 18), ' Reset progress'));
    const sh = sheet({ title: 'Reset progress?', body });
  }
  return { el: nav.el };
}
