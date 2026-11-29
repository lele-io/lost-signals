# Lost Signals — handoff notes for the next session / LLM

Read this first, then `docs/STATUS.md` (where things stand) and `docs/GAME_SPEC.md`
(the owner's full spec, the source of truth). `docs/IDEAS.md` holds wanted-but-not-scheduled ideas.

## What it is
A 3D browser game (desktop only): you are a lone radio operator at a mountaintop
listening station. Tune signals from space, clean the static, decode them (morse,
ciphers, pulse patterns, coordinates, pictures in the spectrogram), log them in a
notebook, plot sources on a star map, confirm them with the roof dish. Cozy, eerie,
no combat. Painterly anime-fantasy night look (toon shading, ink outlines, bloom).

## Run / build / deploy
- `npm install`, `npm run dev` (Vite), `npm run build` (tsc + vite), deploys to GitHub
  Pages (`lele-io/lost-signals`) from `.github/workflows`.
- Debug: `?debug` shows FPS and exposes `window.__ls` (world, rig, camera, session,
  player, book, settings, audio, `step(seconds)` to advance time in unfocused tabs,
  `startGame(slot, isNew)`, `standUp()`, `sitDown()`).
- Shortcuts: `?slot=N` loads a save slot directly (skips the title), `&new` starts it fresh.
  `?event=storm|shower|comet|eclipse|transit|cloudy` triggers sky events. `?time=ISO` fixes the sky time.
- Testing audio in Playwright: set `settings.volume.master = 0` first. The owner tests
  with headphones; never let output get loud (there is a trim + limiter in AudioEngine).

## Stack (fixed by the spec — ask before adding npm deps)
Vite + TypeScript, Three.js (+ examples/jsm), pmndrs `postprocessing`, Web Audio,
plain TS/HTML/CSS UI, localStorage saves. No React.

## Code map
- `src/main.ts` — wiring: renderer, world, camera rig, walking player, HUD, title menu,
  notebook, settings, save/load, modes (`title` | `seated` | `walking`), input, loop.
- `src/game/Session.ts` — one loaded save in play: signals on the band, reception,
  decoder, hints, log, star map plotting, roof dish sequence. **Most gameplay lives here.**
- `src/game/signals.ts` — story signal defs (from `src/data/signals.json`) → runtime
  signals (keying envelopes, cipher text, pulse patterns, spectrogram bitmaps), ciphers.
- `src/game/morse.ts` — morse table, keying timelines, answer normalisation.
- `src/radio/` — `RadioState` (pure receiver model: tuning, filters, gain, lock, keying,
  image rows), `RadioAudio` (procedural static + tone + spectrogram oscillator bank),
  `Console3D` (binds console-a.glb parts to the model; draws the oscilloscope and the
  TV scan strip + waterfall canvases), `crt.ts` (CRT shader), `consoleModels.ts`.
- `src/ui/` — `Hud` (edge chips, prompts, toasts, Esc hint), `MainMenu` (title + 3 slots),
  `NotebookReader` (flip-through pages + log), `Decoder` (green terminal), `StarMap`,
  `settingsMenu` (pause menu: settings, controls list, save/export/import/quit).
- `src/save/SaveStore.ts` — **save schema v1** (frozen after milestone 6: changing it needs
  the owner's approval; add optional fields with defaults in `migrate()`).
- `src/core/` — `CameraRig` (seated viewpoints, eased moves, free-look, zoom), `Player`
  (walking, pointer lock, collisions), `Interaction` (hover rim glow, drag/click/wheel),
  `viewNav` (A/D between `desk` and `window`; notebook is reached by clicking it).
- `src/world/` — `World` (sky, landscape, station), `Station` (loads station.glb, toon
  materials + tints, outlines, lights, lanterns, star chart, corkboard), `sky/` (hero sky shader).
- Data (edit these, not code, to add content): `src/data/signals.json`, `senders.json`,
  `notebook.json`, `radio.json`, `stars.json`, `corkboard.json`.

## Asset pipeline (Blender via BlenderMCP; `art/blender/station.blend` is gitignored)
Run inside Blender with `runpy.run_path(<script>)["run"]()`:
1. `tools/blender/rig_console_variants.py` — `art/generated/radio-console.glb` (Tripo) →
   rigged `public/models/console-a.glb` (cut parts, pivots, colour-matched caps, uncut
   outline hull `Console_Hull`). Part names are the contract with `Console3D`.
2. `tools/blender/place_props.py` — on station.blend scene "Station": widens the desk,
   places generated/sourced props, screens (`Screen_Oscilloscope`, `Screen_Spectrum`),
   lamp + bulb marker, star chart sheet, lanterns, roof deck with dish + telescope,
   viewpoints. Purges orphan data at the end.
3. `tools/blender/export_station.py` — exports `public/models/station.glb` (Draco + WebP,
   texture budget 1024 px). Keep the station under ~15 MB (it is ~5.4 MB).
- Raw sources: `art/generated/` (owner's Tripo models) and `art/sourced/` (Sketchfab
  CC-BY downloads) are gitignored (large). Credits for everything: `CREDITS.md`.
- Gotchas learned the hard way: glTF imports are in QUATERNION rotation mode (set
  `rotation_mode = "XYZ"` before using `rotation_euler`); export with
  `use_active_scene=True` or other scenes leak in; canvas textures on glTF-UV planes need
  `flipY = false`; any NaN in a shader blacks out the whole frame through bloom.

## The owner's preferences
- Don't stop for review between milestones; don't ask permission for routine work in a
  session; commit + push freely (`lele-io/lost-signals`, main branch).
- End-of-task reports: short bullets, no filler.
- Hard stops (ask first): new npm deps, deleting files you didn't create, art direction
  change, save schema change after milestone 6. Never build recreations of existing games.
- Visual quality matters most; check every visual change with Playwright screenshots.
- Do not build the roof stargazing idea in `docs/IDEAS.md` until asked.
