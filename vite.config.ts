import { defineConfig, Plugin } from 'vite';
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/** After build: stamp the service worker with a build id and the list of files to precache. */
function precache(): Plugin {
  let outDir = 'dist';
  return {
    name: 'dictee-precache',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      const files: string[] = [];
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else files.push(relative(outDir, p).split('\\').join('/'));
        }
      };
      walk(outDir);
      const app = files.filter(f => !f.startsWith('samples/') && f !== 'sw.js' && !f.startsWith('splash/'));
      const samples = files.filter(f => f.startsWith('samples/'));
      const swPath = join(outDir, 'sw.js');
      const sw = readFileSync(swPath, 'utf8')
        .replace('__BUILD__', Date.now().toString(36))
        .replace('__APP_FILES__', JSON.stringify(['./', ...app]))
        .replace('__SAMPLE_FILES__', JSON.stringify(samples));
      writeFileSync(swPath, sw);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [precache()],
  build: { target: 'es2020', chunkSizeWarningLimit: 2000, assetsInlineLimit: 0 },
  server: { host: true },
});
