# Lost Signals — handoff notes for the next session / LLM

Read this first, then `docs/STATUS.md` (where things stand) and `docs/GAME_SPEC.md`
(the owner's full spec, the source of truth). `docs/IDEAS.md` holds wanted-but-not-scheduled ideas.

## What it is
A 3D browser game (desktop only): you are a lone radio operator at a mountaintop
listening station. Tune signals from space, clean the static, decode them (morse,
ciphers, pulse patterns, coordinates, pictures in the spectrogram), log them in a
notebook, plot sources on a star map, confirm them with the roof dish. Cozy, eerie,
no combat. Painterly anime-fantasy night look (toon shading, ink outlines, bloom).

## Where to pick up

- Milestones 1–10 are in Git history. Commit `876f107` added the daily schedule and
  story branches. The follow-up work covers milestones 11–13 plus the owner's room and
  Morse usability feedback. Read `docs/STATUS.md` for verification and open issues.
- Title → **Tutorial** walks a new player through power, BFO, tuning, lock, reception and decoding (unsaved slot 0).
  Drag (left on empty space / right anywhere) to look; the view holds. Settings → Radio console swaps A/B.
- At the desk, **U** opens the workbench, **H** pins the Morse card, **C** looks at
  the corkboard, and **R** reopens a story exchange. The Morse tab in the notebook
  and the Morse/coordinate decoder can also pin the card.
- The stock radio still plays the full original story. Upgrades unlock optional
  transmissions in `src/data/signals.json`. Workbench prices, finishes, and the
  book cipher's almanac live in `src/data/workbench.json`. The event calendar and
  its optional carriers are in `src/data/skyEvents.json`.
- Save v1 remains the format. Gear levels and the lamp finish use
  `progress.upgrades`. Replies, endings, dish confirmations, and the pinned Morse
  card use `progress.flags`. The longest daily watch is reconstructed from logged
  `daily:YYYY-MM-DD:slot` IDs. Older v1 saves are compatible.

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
- The game uses actual local dates for the daily and sky calendars. `?time=ISO`
  overrides sidereal time for the sky and optics only. Mock the browser's clock
  before load to test date/hour transitions. `?event=storm` previews the aurora
  and enables its event carrier when sky events are enabled.

## Stack (fixed by the spec — ask before adding npm deps)
Vite + TypeScript, Three.js (+ examples/jsm), pmndrs `postprocessing`, Web Audio,
plain TS/HTML/CSS UI, localStorage saves. No React.

## Code map
- `src/main.ts` — wiring: renderer, world, camera rig, walking player, HUD, title menu,
  notebook, settings, save/load, modes (`title` | `seated` | `walking`), input, loop.
- `src/game/Session.ts` — one loaded save in play: signals on the band, reception,
  decoder, hints, log, equipment, dated events, star map plotting, dish and telescope.
  `daily.ts`, `skyEvents.ts` and `workbench.ts` hold scheduling/catalog logic.
- `src/game/signals.ts` — story signal defs (from `src/data/signals.json`) → runtime
  signals (keying envelopes, cipher text, pulse patterns, spectrogram bitmaps), ciphers.
- `src/game/morse.ts` — morse table, keying timelines, answer normalisation.
- `src/radio/` — `RadioState` (pure receiver model: tuning, filters, gain, lock, keying,
  image rows), `RadioAudio` (procedural static + tone + spectrogram oscillator bank),
  `Console3D` (binds console-a.glb parts to the model; draws the oscilloscope and the
  TV scan strip + waterfall canvases), `crt.ts` (CRT shader), `consoleModels.ts`.
- `src/ui/` — `Hud` (edge chips, prompts, toasts, Esc hint), `MainMenu` (title + 3 slots + tutorial), `Tutorial`,
  `NotebookReader` (flip-through pages + log), `Decoder` (green terminal), `StarMap`,
  `MorseCard` (physical and on-screen reference), `Workbench`,
  `settingsMenu` (pause menu: settings, controls list, save/export/import/quit).
- `src/audio/StationAudio.ts` — procedural wind, heater, piano, creaks, and the spatial kettle.
- `src/save/SaveStore.ts` — **save schema v1** (frozen after milestone 6: changing it needs
  the owner's approval; add optional fields with defaults in `migrate()`).
- `src/core/` — `CameraRig` (seated viewpoints, eased moves, free-look, zoom), `Player`
  (walking, pointer lock, collisions), `Interaction` (hover rim glow, drag/click/wheel),
  `viewNav` (A/D between `desk` and `window`; notebook is reached by clicking it).
- `src/world/` — `World` (sky, landscape, station), `Station` (loads station.glb, toon
  materials + tints, outlines, lights, lanterns, star chart, corkboard), `Tea` (kettle pour + mug sips), `RoofTerrace` (walkable outer roof), `sky/` (hero sky shader).
- Data (edit these, not code, to add content): `src/data/signals.json`, `senders.json`,
  `notebook.json`, `radio.json`, `stars.json`, `corkboard.json`.

## Asset pipeline (Blender via BlenderMCP; `art/blender/station.blend` is gitignored)
Run inside Blender with `runpy.run_path(<script>)["run"]()`:
1. `tools/blender/rig_console_variants.py` — `art/generated/radio-console.glb` / `radio-console2.glb` (Tripo) →
   rigged `public/models/console-a.glb` / `console-b.glb` (headless: `blender -b --factory-startup --python <script> -- b`) (cut parts, pivots, colour-matched caps, uncut
   outline hull `Console_Hull`). Part names are the contract with `Console3D`.
2. `tools/blender/place_props.py` — on station.blend scene "Station": widens the desk,
   places generated/sourced props, screens (`Screen_Oscilloscope`, `Screen_Spectrum`),
   lamp + bulb marker, star chart sheet, lanterns, roof deck with dish + telescope,
   viewpoints. Purges orphan data at the end.
3. `tools/blender/export_station.py` — exports `public/models/station.glb` (Draco + WebP,
   texture budget 1024 px, with two wood textures allowed up to 2048 px). Keep the
   station under ~15 MB (the refined export is ~5.7 MB).
4. For the finished room layout, use
   `blender -b --factory-startup art/blender/station.blend --python tools/blender/refine_station.py`
   (optional `-- path/to/output.glb` to export a separate preview). This moves the board,
   adds its new viewpoint, dresses the existing bed, widens and rearranges the desk,
   and exports with the source blend intact.
- Raw sources: `art/generated/` (owner's Tripo models) and `art/sourced/` (Sketchfab
  CC-BY downloads) are gitignored (large). Credits for everything: `CREDITS.md`.
- Gotchas learned the hard way: glTF imports are in QUATERNION rotation mode (set
  `rotation_mode = "XYZ"` before using `rotation_euler`); export with
  `use_active_scene=True` or other scenes leak in; canvas textures on glTF-UV planes need
  `flipY = false`; any NaN in a shader blacks out the whole frame through bloom.

## The owner's preferences
- Don't stop for review between milestones or ask permission for routine work in a
  session. Commit and push completed work to `lele-io/lost-signals` on `main`.
- End-of-task reports: short bullets, no filler.
- Hard stops (ask first): new npm deps, deleting files you didn't create, art direction
  change, save schema change after milestone 6. Never build recreations of existing games.
- Visual quality matters most; check every visual change with Playwright screenshots.
- Do not build the roof stargazing idea in `docs/IDEAS.md` until asked.
