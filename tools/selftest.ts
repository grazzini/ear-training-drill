// Stress-test the generators: build many exercises of every type and level and check invariants.
import { buildExercise } from '../src/music/exercise';
import { barTicks, midiOf } from '../src/music/core';
import type { ExType } from '../src/music/levels';

const types: ExType[] = ['single', 'melody1', 'melody2', 'chords3', 'chords4', 'inner', 'piano'];
let fails = 0;
const N = Number(process.argv[2] ?? 30);
for (const t of types) {
  for (let lvl = 1; lvl <= 5; lvl++) {
    const t0 = performance.now();
    let worst = 0;
    for (let i = 0; i < N; i++) {
      const s0 = performance.now();
      try {
        const ex = buildExercise(t, lvl, 'any');
        const total = ex.bars * barTicks(ex.meter);
        for (const sc of [ex.score, ...ex.options]) {
          for (const v of sc.voices) {
            let tt = 0;
            for (const e of v.events) {
              if (e.start !== tt) throw new Error(`gap/overlap in ${v.id} at ${e.start} (expected ${tt})`);
              tt += e.dur;
              for (const n of e.notes) if (midiOf(n.p) < 28 || midiOf(n.p) > 96) throw new Error('pitch out of range');
            }
            if (tt !== total) throw new Error(`voice ${v.id} length ${tt} != ${total}`);
          }
        }
        if (ex.options.length !== 4) throw new Error('options ' + ex.options.length);
        if (t === 'single') {
          const sig = ex.options.map(o => o.voices.map(v => v.events[0].notes.map(n => midiOf(n.p)).join(',')).join('|'));
          if (new Set(sig).size !== 4) throw new Error('duplicate options');
        } else if (ex.diffs.some((d, i) => (i === ex.correct) !== (d.size === 0))) throw new Error('diff mismatch');
      } catch (e) {
        fails++;
        console.log(`FAIL ${t} L${lvl}:`, (e as Error).message);
      }
      worst = Math.max(worst, performance.now() - s0);
    }
    console.log(`${t.padEnd(8)} L${lvl}  avg ${((performance.now() - t0) / N).toFixed(0)}ms  worst ${worst.toFixed(0)}ms`);
  }
}
console.log(fails ? `${fails} failures` : 'all good');
process.exit(fails ? 1 : 0);
