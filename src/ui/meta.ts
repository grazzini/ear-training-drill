import type { ExType } from '../music/levels';
import type { Role } from '../music/core';
import { cssVar } from './dom';

export interface TypeMeta {
  id: ExType;
  title: string;
  short: string;
  subtitle: string;
  group: 'Dictation' | 'Harmony';
  art: string; // inline SVG content for the 28x28 tile
  tint: [string, string];
  melodic: boolean;
}

const head = (cx: number, cy: number, fill = 'white') => `<ellipse cx="${cx}" cy="${cy}" rx="3.6" ry="2.7" transform="rotate(-20 ${cx} ${cy})" fill="${fill}"/>`;

export const TYPES: TypeMeta[] = [
  {
    id: 'melody1', title: 'Melody', short: 'Melody', subtitle: 'Single-line melodic dictation', group: 'Dictation', melodic: true,
    tint: ['#FF8A5C', '#F0466E'],
    art: `${head(9, 19)}<path d="M12.3 18.4V6.5c2.6 1.4 5.8 2.6 6.4 6.3" stroke="white" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
  },
  {
    id: 'melody2', title: 'Two Voices', short: '2 Voices', subtitle: 'Melody and bass together', group: 'Dictation', melodic: true,
    tint: ['#FFC24B', '#FF7A3D'],
    art: `${head(8, 10.5)}<path d="M11.3 9.8V3.5" stroke="white" stroke-width="1.7" stroke-linecap="round"/>${head(16.5, 21)}<path d="M13.2 21.7v6" stroke="white" stroke-width="1.7" stroke-linecap="round"/>`,
  },
  {
    id: 'piano', title: 'Piano Dictation', short: 'Piano', subtitle: 'Melody & bass inside a 4-part piano texture', group: 'Dictation', melodic: true,
    tint: ['#43D6B5', '#1A8FD6'],
    art: `<rect x="3.5" y="6" width="21" height="16" rx="2.5" fill="white"/><g fill="rgba(0,0,0,.55)"><rect x="7.3" y="6" width="2.4" height="9" rx=".6"/><rect x="11.4" y="6" width="2.4" height="9" rx=".6"/><rect x="17.2" y="6" width="2.4" height="9" rx=".6"/></g><g stroke="rgba(0,0,0,.25)" stroke-width=".8"><path d="M9.5 15v7M14 15v7M18.4 15v7M6.4 6v16M21.6 6v16" /></g>`,
  },
  {
    id: 'single', title: 'Single Chords', short: 'Single Chords', subtitle: 'Three or four parts? Hear the inner voices', group: 'Harmony', melodic: false,
    tint: ['#FF7EB3', '#D93A7E'],
    art: `${head(14, 7.5, 'none')}${head(14, 14, 'none')}${head(14, 20.5, 'none')}`.replace(/fill="none"/g, 'fill="none" stroke="white" stroke-width="2"'),
  },
  {
    id: 'chords3', title: 'Chords · 3 Voices', short: '3-Voice Chords', subtitle: 'Three-part progressions', group: 'Harmony', melodic: false,
    tint: ['#8F7CFF', '#5A4BDB'],
    art: `${head(14, 7.5)}${head(14, 14)}${head(14, 20.5)}<path d="M17.4 6.8V21" stroke="white" stroke-width="1.6" stroke-linecap="round" opacity=".0"/>`,
  },
  {
    id: 'chords4', title: 'Chords · 4 Voices', short: '4-Voice Chords', subtitle: 'Four-part progressions in varied textures', group: 'Harmony', melodic: false,
    tint: ['#5C8CFF', '#3554D1'],
    art: `${head(14, 5.5)}${head(14, 11)}${head(14, 16.5)}${head(14, 22)}`,
  },
  {
    id: 'inner', title: 'Inner Voices', short: 'Inner Voices', subtitle: 'Focused drill: hear the alto and tenor lines', group: 'Harmony', melodic: false,
    tint: ['#3BC77E', '#14936B'],
    art: `<g opacity=".55">${head(14, 5.5)}${head(14, 22)}</g>${head(14, 11)}${head(14, 16.5)}<circle cx="14" cy="13.8" r="7.6" stroke="white" stroke-width="1.5" fill="none"/>`,
  },
];

/** Exercise types currently offered in the app (the others stay in the code). */
export const ENABLED: ExType[] = ['single'];
export const VISIBLE_TYPES = TYPES.filter(t => ENABLED.includes(t.id));

export const typeMeta = (t: ExType) => TYPES.find(x => x.id === t)!;

export function tile(t: TypeMeta, size = 30) {
  const el = document.createElement('div');
  el.className = 'tile';
  el.style.background = `linear-gradient(145deg, ${t.tint[0]}, ${t.tint[1]})`;
  el.style.width = el.style.height = `${size}px`;
  el.innerHTML = `<svg viewBox="0 0 28 28" width="${size * 0.82}" height="${size * 0.82}">${t.art}</svg>`;
  return el;
}

export function roleColors(): Record<Role, string> {
  return { S: cssVar('--v-s'), A: cssVar('--v-a'), T: cssVar('--v-t'), B: cssVar('--v-b') };
}
