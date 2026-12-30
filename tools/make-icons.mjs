// Renders app icons and iOS launch images with headless Chrome.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const root = new URL('..', import.meta.url).pathname;
const tmp = join(process.argv[2] ?? tmpdir(), 'dictee-icons');
mkdirSync(tmp, { recursive: true });
mkdirSync(join(root, 'public/icons'), { recursive: true });
mkdirSync(join(root, 'public/splash'), { recursive: true });

const glyph = `
  <g fill="#fff">
    <ellipse cx="372" cy="688" rx="98" ry="74" transform="rotate(-22 372 688)"/>
    <ellipse cx="612" cy="620" rx="98" ry="74" transform="rotate(-22 612 620)"/>
    <rect x="440" y="300" width="30" height="392" rx="10"/>
    <rect x="680" y="236" width="30" height="388" rx="10"/>
    <path d="M440 300 L710 236 L710 318 L440 382 Z"/>
  </g>
  <g fill="none" stroke="#fff" stroke-linecap="round">
    <path d="M790 330 A150 150 0 0 1 790 560" stroke-width="30" opacity=".75"/>
    <path d="M850 260 A240 240 0 0 1 850 630" stroke-width="28" opacity=".42"/>
  </g>`;
const iconSvg = (scale = 0.9, radius = 0) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8471FF"/><stop offset=".55" stop-color="#5B45E6"/><stop offset="1" stop-color="#3A24B8"/></linearGradient>
    <radialGradient id="h" cx=".25" cy=".15" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1024" height="1024" rx="${radius}" fill="url(#g)"/><rect width="1024" height="1024" rx="${radius}" fill="url(#h)"/>
  <g transform="translate(${512 - 605 * scale} ${512 - 499 * scale}) scale(${scale})">${glyph}</g>
</svg>`;

function shot(html, w, h, out) {
  const f = join(tmp, 'page.html');
  writeFileSync(f, `<!doctype html><html><head><style>html,body{margin:0;padding:0;overflow:hidden;width:${w}px;height:${h}px}</style></head><body>${html}</body></html>`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${w},${h}`, `--screenshot=${out}`, 'file://' + f], { stdio: 'ignore' });
}
const img = (svg, w, h) => `<img style="display:block;width:${w}px;height:${h}px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`;

shot(img(iconSvg(), 512, 512), 512, 512, join(root, 'public/icons/icon-512.png'));
shot(img(iconSvg(), 192, 192), 192, 192, join(root, 'public/icons/icon-192.png'));
shot(img(iconSvg(), 180, 180), 180, 180, join(root, 'public/icons/apple-touch-icon.png'));
shot(img(iconSvg(0.7), 512, 512), 512, 512, join(root, 'public/icons/maskable-512.png'));
writeFileSync(join(root, 'public/icons/icon.svg'), iconSvg(0.9, 230));

const sizes = JSON.parse(readFileSync(join(root, 'tools/splash-sizes.json'), 'utf8'));
for (const [w, h, d] of sizes) {
  for (const scheme of ['light', 'dark']) {
    const bg = scheme === 'light' ? '#F4F1EC' : '#0F0E12';
    const W = w * d, H = h * d, s = 88 * d;
    const html = `<div style="width:${W}px;height:${H}px;background:${bg};display:grid;place-items:center">
      <div style="width:${s}px;height:${s}px;border-radius:${20 * d}px;overflow:hidden;box-shadow:0 ${10 * d}px ${30 * d}px -${10 * d}px rgba(60,40,160,.45)">${img(iconSvg(), s, s)}</div></div>`;
    shot(html, W, H, join(root, `public/splash/${scheme}-${W}x${H}.png`));
  }
}
console.log('icons done');
