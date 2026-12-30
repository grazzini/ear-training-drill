// Haptic feedback. iOS Safari (18+) produces a system haptic when a <input type=checkbox switch> toggles;
// we trigger one from inside user gestures. Elsewhere we fall back to the Vibration API.
import { store } from '../store';

let label: HTMLLabelElement | null = null;

function ensure() {
  if (label) return label;
  label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  label.appendChild(input);
  document.body.appendChild(label);
  return label;
}

function tick() {
  if (!store.settings.haptics) return;
  if (navigator.vibrate && !/iPhone|iPad|iPod/.test(navigator.userAgent)) { navigator.vibrate(8); return; }
  try { ensure().click(); } catch { /* ignore */ }
}

export const haptic = {
  light: tick,
  select: tick,
  success() {
    tick();
    if (navigator.vibrate && !/iPhone|iPad/.test(navigator.userAgent)) navigator.vibrate([8, 60, 12]);
    else setTimeout(tick, 110);
  },
  error() {
    tick();
    setTimeout(tick, 90);
    setTimeout(tick, 180);
  },
};
