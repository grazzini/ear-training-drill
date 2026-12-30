import './styles.css';
import { shell } from './ui/app';
import { homePage } from './ui/home';
import { progressPage } from './ui/progress';
import { settingsPage } from './ui/settings';
import { piano } from './audio/piano';
import { store } from './store';

async function boot() {
  // wait for the music font so the first scores are engraved correctly
  try { await Promise.race([document.fonts.load('30px Bravura'), new Promise(r => setTimeout(r, 1500))]); } catch { /* ignore */ }
  const root = document.getElementById('app')!;
  shell.mount(root, [
    { id: 'practice', label: 'Practice', icon: 'music', page: homePage },
    { id: 'progress', label: 'Progress', icon: 'chart', page: progressPage },
    { id: 'settings', label: 'Settings', icon: 'gear', page: settingsPage },
  ]);
  piano.setRoom(store.settings.room);
  piano.load().catch(e => console.error('piano load failed', e));
  // unlock audio on the first touch anywhere (iOS)
  const unlock = () => { piano.unlock(); window.removeEventListener('pointerdown', unlock, true); };
  window.addEventListener('pointerdown', unlock, true);
  document.getElementById('splash')?.classList.add('gone');
  setTimeout(() => document.getElementById('splash')?.remove(), 600);
  // keep data even under storage pressure
  navigator.storage?.persist?.().catch(() => {});
}

boot();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(e => console.warn('SW registration failed', e));
  });
}

if (import.meta.env.DEV) {
  // debugging hooks for automated checks
  Promise.all([import('./audio/player'), import('./music/exercise')]).then(([pl, exm]) => {
    (window as unknown as Record<string, unknown>).__dictee = { piano, perform: pl.perform, player: pl.player, buildExercise: exm.buildExercise };
  });
}
