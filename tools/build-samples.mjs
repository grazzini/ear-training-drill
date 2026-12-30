// Builds compressed piano samples from Salamander Grand Piano V3 (Alexander Holm, CC-BY 3.0).
// Usage: node tools/build-samples.mjs <path-to-SalamanderGrandPianoV3_44.1khz16bit>
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const src = process.argv[2];
const out = new URL('../public/samples/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const LAYERS = [3, 6, 9, 12, 15];
const sfz = readFileSync(join(src, 'SalamanderGrandPianoV3Retuned.sfz'), 'utf8');
const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const regions = [];
for (const line of sfz.split('\n')) {
  const m = line.match(/sample=44\.1khz16bit\\([A-G]#?)(\d)v(\d+)\.wav(.*)/);
  if (!m) continue;
  const [, name, oct, vel, rest] = m;
  const layer = +vel;
  if (!LAYERS.includes(layer)) continue;
  const midi = 12 * (+oct + 1) + NOTE[name];
  const tune = +(rest.match(/tune=(-?\d+)/)?.[1] ?? 0);
  regions.push({ name, oct: +oct, layer, midi, tune });
}
const manifest = [];
let total = 0;
for (const r of regions) {
  const inFile = join(src, '44.1khz16bit', `${r.name}${r.oct}v${r.layer}.wav`);
  const file = `${r.name.replace('#', 's')}${r.oct}v${r.layer}.m4a`;
  const len = r.midi < 45 ? 10 : r.midi < 60 ? 9 : r.midi < 76 ? 7 : r.midi < 88 ? 5 : 3.5;
  const fade = Math.min(2.5, len * 0.35);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', inFile, '-t', String(len),
    '-af', `afade=t=out:st=${len - fade}:d=${fade}`, '-c:a', 'aac_at', '-b:a', '112k', join(out, file)]);
  total += statSync(join(out, file)).size;
  manifest.push({ midi: r.midi, layer: LAYERS.indexOf(r.layer), file, tune: r.tune });
}
manifest.sort((a, b) => a.midi - b.midi || a.layer - b.layer);
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ layers: LAYERS.length, samples: manifest }));
console.log(manifest.length, 'samples', (total / 1e6).toFixed(1), 'MB');
