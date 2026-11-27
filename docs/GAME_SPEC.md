# Build "Lost Signals" — a 3D browser game

You are building a complete, polished 3D browser game called **Lost Signals**. Read this whole document before writing any code. It is the source of truth for what the game is, how it looks, how it plays, and how to build it. Save a copy of it as `docs/GAME_SPEC.md` in the repo so you can re-read it in later sessions.

## Context (carry forward)

- I build games with you (Claude Code). Tools available on my machine: **Blender with BlenderMCP**, **Playwright MCP**, **Node.js**, **VRoid Studio**, **Git + GitHub** (account: `lele-io`).
- **Project folder:** `C:\games\lost-signals` (Windows). Work only inside this folder. Concept images I made are in `C:\games\lost-signals\art\concepts\` (`radio-console.png`, `oscilloscope.png`, `desk.png`, `satellite-dish.png`, `telescope.png`, `kettle-mug.png`, `desk-lamp.png`, `notebook.png`, plus `room-mood.png` and `room-mood-2.png`, which are two look references for the whole room, not models to convert).
- Target: **desktop browsers only** (Chrome first, then Firefox/Edge). No mobile or touch controls.
- Visuals are the top priority. The game must look like a premium, art-directed indie title, not a tech demo.
- **Never use blocky low-poly asset packs (e.g. Kenney) or generic primitive-box art.** The look is painterly anime-fantasy at night, in the spirit of the night skies in Wuthering Waves.
- Players should want to come back every day and play for about an hour. It must not feel generic, repetitive, or like a fighting game. There is no combat at all.

## 1. The concept

You are a lone radio operator at a remote mountaintop listening station. Every night, strange transmissions arrive from space. You tune frequencies, clean static, and decode signals (morse, number ciphers, patterns, coordinates, images hidden in audio). Decoded signals piece together a branching story about who or what is sending them and why. Your replies change what comes back.

Tone: cozy, lonely, beautiful, slightly eerie. Think warm lamp light and hot tea inside, a vast glowing sky outside, and the feeling that something out there is listening back.

## 2. Tech stack (use exactly this unless I approve a change)

- **Vite + TypeScript** project.
- **Three.js** (latest stable) for rendering. Use `three/examples/jsm` for GLTFLoader, DRACOLoader, KTX2Loader, EffectComposer, and post passes.
- **postprocessing** (pmndrs) library for bloom, vignette, tone mapping, and film grain.
- **Web Audio API** for all signal audio (generate tones, morse, noise, and filters procedurally; do not rely only on prerecorded files).
- **Plain TypeScript UI** rendered as HTML/CSS overlays on top of the canvas (no React unless I approve it).
- **localStorage** (wrapped in try/catch) for save data, with a versioned save schema and an export/import save button.
- Assets as **.glb** (Draco-compressed), textures as **KTX2** or compressed WebP.
- Deploy target: **GitHub Pages** from the `lele-io` account, repo name `lost-signals`.

## 3. Art direction (follow strictly)

**Overall style:** painterly anime-fantasy. Stylized but rich: soft cel/toon shading, hand-painted-look textures, strong rim light, glowing emissive surfaces, bloom, atmospheric fog, and a dramatic sky. Every frame should look like a screenshot someone would post.

**Color palette:**
- Interior: warm ambers and oranges from the desk lamp (#EF9F27, #FAC775), deep plum and navy shadows (#2A2233, #141826).
- Screens: teal-green oscilloscope glow (#5DCAA5), amber spectrum bars, soft blue star map (#85B7EB).
- Sky: deep navy to violet gradient (#0B1230 to #3C3489), aurora in teal and violet, a large pale moon, dense stars with subtle twinkle.

**Lighting:**
- One warm key light (desk lamp, point light with soft shadows).
- Cool moonlight through the window (directional, blue-tinted).
- Emissive screens and dials that cast colored light on the desk (use small point lights or baked light).
- ACES or AgX tone mapping, bloom on emissives only, light vignette, very subtle film grain.

**Materials:** custom toon/cel shader (or MeshToonMaterial with a custom gradient map) for props and the room, with an outline pass or inverted-hull outlines on key props. Metal and glass get a stylized specular highlight, not photoreal PBR.

**The sky is the hero.** Build it as a custom shader dome:
- Procedural star field with twinkle and a faint milky-way band.
- Animated aurora (noise-driven ribbons) that can fade in and out.
- Moon with a soft halo.
- Shooting stars at random intervals.
- Hooks for scripted **sky events** (see section 6).

## 4. 3D models and how to make them

**IMPORTANT — read this first. In past projects, models you built in Blender by scripting shapes from scratch looked primitive: stacked cubes and cylinders, flat colors, toy-like proportions. Do NOT repeat that.** The good look of this game must come from **sourced or generated base meshes + strong shaders, lighting, and post-processing**, not from hand-scripting geometry out of primitives.

**Preferred pipeline for unique props (concept image → AI 3D → Blender cleanup):**
1. Use the concept images in `C:\games\lost-signals\art\concepts\`. Study both `room-mood.png` and `room-mood-2.png` before building the room and lighting. Combine the best parts of each, list in a few lines what you're taking from each one, and if they clash on something important (layout, palette, time of night), ask me which to follow. If you need an image that isn't there, ask me for it.
2. Turn each image into a mesh with image-to-3D: **Tripo** or **Meshy** through their APIs if the API key is set in `.env` (`TRIPO_API_KEY`, `MESHY_API_KEY`). Otherwise use **Rodin** through BlenderMCP. If none of these is available, tell me which image to upload by hand and where to put the downloaded `.glb` (`C:\games\lost-signals\art\generated\`).
3. Import it into Blender through BlenderMCP. Clean it up: fix scale and pivots, reduce polygons to a sensible count, split interactive parts into separate objects, and apply the shared toon shader.
4. Run the visual check below before moving on.

**Where each asset comes from (in this priority order):**
1. **Sourced assets through BlenderMCP's integrations.** Use BlenderMCP's **Poly Haven** integration (textures, HDRIs, CC0 models) and **Sketchfab** search/download for real, detailed props (desk, chair, books, kettle, mug, shelves, radio parts, telescope, dish). Prefer stylized or hand-painted models. Only use assets whose license allows use in a public game, and record each asset's name, author, license, and URL in `CREDITS.md`.
2. **AI-generated meshes** through BlenderMCP's **Hyper3D Rodin** or **Hunyuan3D** integration (if enabled) for unique props you can't find, like the custom radio console. Then clean them up in Blender.
3. **Scripting geometry in Blender only for simple architectural parts** (room walls, floor, window frame, ladder) and for **separating interactive parts** (knobs, sliders, switches, needles) from sourced models. Even then: bevel every edge, add wear and small detail, never leave raw primitives.
4. **Never** use blocky low-poly packs (Kenney, Quaternius, or similar).

If you can't find or generate a good-enough version of an asset, **stop and tell me** which asset is missing and show me the best candidates. Don't fall back to a primitive placeholder and call it done.

**How to make sourced assets match one style:**
- Re-material everything with the game's shared toon shader and palette (section 3) so mixed sources look like one world.
- Unify scale and proportions to the room. Add small story details (stickers, scratches, taped notes, cables) so it feels lived-in.
- Remember that most of the room sits in warm lamp light and deep shadow. Lighting, bloom, fog, and the sky carry the visuals. Spend effort there first.

**Visual check for every asset (mandatory):**
1. Before building, find 3 to 5 **reference images** of the target look (cozy night observatory, anime-style room interiors, retro radio gear) and describe what makes them look good.
2. After placing each asset, take a **BlenderMCP viewport screenshot**, then a **Playwright MCP** in-game screenshot.
3. Compare honestly against the references. If it looks flat, toy-like, blocky, or obviously made of simple shapes, it **fails**. Fix it or replace the source, and say so plainly instead of calling it good.

**Export rules:**
- Name objects clearly (e.g. `Desk`, `Dial_Frequency`, `Screen_Oscilloscope`). Interactive parts must be **separate named objects** with their pivot at the rotation point, so the game can rotate knobs and flip switches.
- Export as `.glb` to `public/models/`, Draco-compressed. Keep the whole station under ~15 MB total.

**Required assets:**
- **The station room:** a small round wooden-and-metal observatory room. Large arched window facing the sky, wooden desk, shelves with books and spare parts, cables, a kettle and mug, a corkboard, a small bed in the corner, a heater, a ladder to the roof hatch.
- **Radio console (main interactable):** frequency dial (big knob), fine-tune knob, gain knob, two filter sliders, toggle switches, signal-strength needle meter, a blinking "signal detected" lamp, and a morse key.
- **Screens:** oscilloscope (waveform), spectrum/spectrogram display, cipher terminal (green-on-black CRT text), star map screen. Screens are planes with live `CanvasTexture` or render-target content drawn by the game, with a curved CRT shader (scanlines, slight barrel distortion, glow).
- **Notebook:** an open notebook on the desk that the logbook UI opens from.
- **Roof area:** the antenna/satellite dish (rotatable to point at sky coordinates) and a telescope.
- **Upgrade variants:** 3 visual tiers for the antenna and dish (makeshift, improved, advanced) so upgrades are visible.
- **Outside view:** mountain silhouettes, a few distant pine trees, low clouds/fog layers, a far-off valley with tiny lights.

**Characters (optional, later):** the operator is never fully shown in first person, but use **VRoid Studio** to make the operator for the roof cutscenes and the title screen. **Never model characters in Blender from scratch.** I'll make the character in VRoid myself and give you the .vrm file. Export VRM, load with `@pixiv/three-vrm`, use toon shading that matches the room.

## 5. Core gameplay loop

Each play session follows this loop:

1. **Arrive at night.** The station boots up, the sky shows tonight's conditions, and new signals are waiting (shown as blips on a scan strip).
2. **Scan and tune.** Turn the frequency dial to find a blip. The signal-strength needle and audio respond in real time. Lock on when strength passes a threshold.
3. **Clean the signal.** Use filter sliders, gain, and fine-tune to reduce static. The waveform on the oscilloscope visibly cleans up. The audio goes from noise to clear.
4. **Decode.** Depending on the signal type, use the matching tool:
   - **Morse:** listen and/or read the blinking lamp, then translate with a morse reference card in the notebook.
   - **Number ciphers:** substitution, Caesar, keyword, and later book ciphers using items found in earlier messages.
   - **Patterns:** repeating pulse sequences (primes, Fibonacci, binary) that reveal a key.
   - **Coordinates:** right ascension and declination values that you plot on the star map.
   - **Hidden images:** a spectrogram view of the audio reveals a picture or symbol.
5. **Log it.** The decoded message is saved to the logbook with a timestamp, source, and transcript. Partial decodes can be saved and finished later.
6. **Locate it.** Plot the source on the star map. Point the roof dish at it (a short 3D roof sequence) to confirm and strengthen future signals.
7. **Reply (optional).** Choose a reply (from 2 to 4 options, sometimes a short code you compose). Replies change the story branch and what arrives in later days.
8. **Downtime between signals.** Make tea, read old logs, repair or upgrade gear, look through the telescope, decorate the station. This gives the session a calm rhythm.

Puzzles must be **logic-based and fair**. No pixel hunting and no guessing. Every puzzle has a progressive hint system (3 hints, the last one nearly solves it) so players never get stuck for long.

## 6. Daily systems (what brings players back)

- **Daily signal set:** 3 to 5 new signals per real day, generated from a **date-based seed** so the same day gives the same signals. Content scales to about 45 to 60 minutes of play per day.
- **Urgent signals:** 1 per day that fades if not decoded within 24 hours (it degrades visibly and audibly as time passes). Missing it changes the story, but never blocks progress.
- **Timed signals:** some appear only during certain real-world local hours (e.g. "the 3 AM signal"), or on certain weekdays.
- **Sky events:** rare scripted events that turn the window into a show: aurora storms, meteor showers, a comet, a lunar eclipse, and very rarely something enormous and unexplained moving across the moon. Some events carry their own special signals.
- **Weather:** clear, cloudy, snowfall, or storm. Weather affects signal clarity and the sky look.
- **Streak rewards:** cosmetic items for the station (posters, plants, lamps, mugs, cat on the windowsill) on consecutive days. No punishing streak loss.

## 7. Progression

- **Station upgrades** (paid with "parts" earned from decoding):
  - Antenna tiers: unlock farther frequency bands and deeper regions of the star map.
  - Decoder modules: unlock new puzzle types (spectrogram, book cipher, pattern analyzer).
  - Noise filters: make cleaning easier and unlock weaker signals.
  - Telescope: lets you see the located sources as real objects in the sky.
- **Logbook:** every decoded message, sortable by sender and date. It shows which story threads are open.
- **Star map:** an interactive 3D/2D sky chart that fills in as you locate sources. Connecting sources reveals constellations that matter to the story.
- **Story:** at least 3 distinct senders with their own voice and cipher style, and a central mystery about why they're contacting this station. Replies create branches; the story should have at least 3 endings, reached over weeks of play.

## 8. Controls, camera, and UI

- **Camera:** first person, seated at the desk by default. Smooth eased transitions (not teleports) between fixed viewpoints: desk, window, notebook, corkboard, roof (dish), roof (telescope). Small free-look within each viewpoint using the mouse.
- **Interaction:** hover highlights interactive objects with a soft rim glow and a cursor change. Click and drag to turn knobs (drag up and down or circularly), click to flip switches, hold the morse key with the spacebar.
- **Keyboard:** `WASD` or arrow keys to move between viewpoints, `L` logbook, `M` star map, `Esc` pause and settings.
- **UI style:** diegetic where possible (on the in-game screens and notebook). HTML overlays use a hand-written-notebook look for the logbook and a clean retro-terminal look for the cipher tools. No generic gray game-menu boxes.
- **Settings menu:** graphics quality (low, medium, high), bloom on/off, film grain on/off, master/music/static volume, text size, and toggles for each optional system (urgent signals, timed signals, sky events, weather).

## 9. Audio

- Procedural static with filtering that responds to the knobs in real time.
- Morse tones, data chirps, and eerie harmonic "voices" generated with Web Audio.
- Ambient bed: wind, heater hum, distant creaks, and a soft lo-fi piano/synth score that shifts during sky events.
- Spatial audio: the dish motor and the kettle sound from their actual 3D positions.

## 10. Build plan and milestones

Work in this order. **After each milestone: run the game, take Playwright MCP screenshots of the main views, list what was built, and stop for my review before starting the next milestone.**

1. **Project setup:** Vite + TS + Three.js skeleton, render loop, postprocessing, settings stub, GitHub repo `lele-io/lost-signals`, GitHub Pages deploy workflow.
2. **Sky shader + window view:** the hero sky (stars, aurora, moon, shooting stars) seen through a placeholder window. This must look stunning before anything else is built.
3. **Station room in Blender via BlenderMCP:** room, desk, window, shelves, lighting, toon materials, outlines. Camera viewpoints and transitions.
4. **Radio console + interaction:** interactive knobs, switches, needle meter, scan strip, live oscilloscope screen, procedural static audio.
5. **First decode type (morse)** end to end: tune → clean → decode → log, with hints.
6. **Logbook + save system.**
7. **More decode types:** number ciphers, patterns, coordinates, spectrogram images.
8. **Star map + roof dish sequence.**
9. **Daily system:** seeded daily signals, urgent and timed signals, weather.
10. **Story and replies:** sender data files, branching, endings framework.
11. **Upgrades and cosmetics** with visible model tiers.
12. **Sky events.**
13. **Polish:** audio mix, loading screen, title screen, performance pass.

Keep all story content, signal definitions, and cipher data in **JSON data files** under `src/data/`, not hard-coded, so I can add content later.

## 11. Quality bar and verification

- **Performance:** steady 60 fps on a mid-range laptop at "medium" settings. Initial load under ~10 seconds on a normal connection, with a styled loading screen.
- **Visual check:** after any visual change, use **Playwright MCP** to open the game, capture screenshots of the desk view, window view, and roof view, and look at them yourself. If anything looks flat, blocky, placeholder-ish, or generic, fix it before calling the step done.
- **Gameplay check:** each new puzzle type must be solvable using only in-game information. Test it yourself through Playwright before marking it done.
- **No console errors** in the browser.
- Report progress only from what you actually ran and saw (test output, screenshots), not assumptions.

## 12. Rules and stop conditions

- Only build what this spec describes. Do not add combat, multiplayer, accounts, monetization, or mobile support.
- **Stop and ask me before:** adding any npm dependency not listed in section 2, deleting any file you didn't create in this session, changing the art direction, changing the save schema after milestone 6, or pushing to GitHub for the first time.
- If a step fails 3 times in a row with the same error, stop and explain the problem instead of looping.
- If something in this spec is unclear or contradicts itself, ask before guessing.

Start with milestone 1. Confirm the plan in a few lines, then begin.
