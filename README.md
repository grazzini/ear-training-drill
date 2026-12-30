# Dictée — ear training PWA

Melodic and harmonic dictation with a sampled grand piano, designed to feel like a native iPhone app.

**Exercises** (only Single Chords is switched on right now; see `ENABLED` in `src/ui/meta.ts`)

| Type | What you hear | How you answer |
|---|---|---|
| Melody | Single-line tonal melodies | Write it on the staff, or pick from 4 notated choices |
| Two Voices | Melody + independent bass | Write both lines, or choose |
| Piano Dictation | Melody and bass inside an idiomatic 4-part piano texture (inner voices in the RH) | Write melody + bass, or choose |
| Single Chords | One chord in 3 **or** 4 parts (triads → sevenths, all inversions) | Pick the right voicing out of 4: same chord, soprano and bass; only the inner part(s) differ, including how many there are |
| Chords · 3 / 4 Voices | Progressions realized in varied textures (chorale, keyboard style, repeated chords, waltz, broken chords) | Pick the right score out of 4 |
| Inner Voices | 4-part progressions where every wrong choice differs only in the alto or tenor | Pick the right score |

Every type has 5 adjustable levels. Wrong choices for chord questions are real voice-leading alternatives that differ in one
voice (or one chord), so a miss tells you *which voice you didn't hear*. **Spotlight** lets you emphasize or solo any voice
and highlights it in the notation; **Progress → Voice detective** tracks which voice trips you up most.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173 (also on your LAN for testing on a phone)
npm test           # generator stress test (all types × levels)
npm run build      # production build in dist/
npm run preview    # serve dist/ locally
```

## Deploy (HTTPS is required for install + offline)

- **GitHub Pages:** push to `main` on GitHub, then in *Settings → Pages* choose “GitHub Actions”. The included workflow builds and deploys.
- **Netlify / Cloudflare Pages:** build command `npm run build`, publish directory `dist`. (Or drag `dist/` onto Netlify Drop.)

The app uses relative paths, so it works from a sub-path such as `https://you.github.io/ear-trainer/`.

On iPhone: open the URL in Safari → Share → **Add to Home Screen**. After the first launch everything, including the
3 MB of piano samples, is cached for offline use.

## Native-feeling details

Standalone full-screen launch with icons and light/dark launch screens · safe-area layout · iOS-style navigation with
edge-swipe back · bottom sheets with drag-to-dismiss · haptics (iOS 18 switch haptic) · audio plays even with the silent
switch on (Audio Session API) · screen stays awake during exercises · lock-screen media info · dark mode · reduced-motion
support · offline service worker.

## Piano

Salamander Grand Piano V3 by Alexander Holm (Yamaha C5, **CC BY 3.0**): 30 pitches from a single velocity layer (v12 of 16),
encoded to AAC with per-sample tuning corrections (3 MB). Every note plays at the same loudness and exactly on time, so a
repeated example sounds identical; playback adds pedal, damper modelling, a final ritardando and a synthesized room reverb.
To rebuild the samples from the original 44.1 kHz set: `node tools/build-samples.mjs <path-to-SalamanderGrandPianoV3_44.1khz16bit>` (it writes all five layers; the app ships only v12, so delete the others and trim `manifest.json` as in commit history).

## Code map

- `src/music/` – theory core, progression grammar, SATB voice-leading solver (DP), melody/bass generators, textures, exercise + distractor builder
- `src/audio/` – sampler engine and expressive player
- `src/notation/render.ts` – VexFlow engraving with line breaking, ties, beams, Roman numerals, hit-testing
- `src/ui/` – app shell, screens, notation editor and grading
