# Status (updated 2026-11-29)

## Milestones (spec §10)
| # | Milestone | State |
|---|---|---|
| 1 | Project setup, post chain, settings, Pages deploy | done |
| 2 | Hero sky shader + window view | done |
| 3 | Station room in Blender, toon look, viewpoints | done |
| 4 | Radio console + interaction + procedural audio | done (generated console A) |
| 5 | Morse end to end: tune → clean → decode → log, hints | done |
| 6 | Logbook + save system | done (3 slots, autosave, export/import, log sort + threads) |
| 7 | More decode types: ciphers, patterns, coordinates, spectrogram images | done (one+ of each in signals.json) |
| 8 | Star map + roof dish sequence | done |
| 9 | Daily system: seeded daily signals, urgent/timed signals, weather | implemented |
| 10 | Story + replies, branching, endings | implemented |
| 11 | Upgrades + cosmetics with model tiers | implemented |
| 12 | Dated sky events and event transmissions | implemented |
| 13 | Audio, loading/title, room usability, and performance pass | implemented |

## How a play session works now
Title → slot → seated at the desk. Story signals (`src/data/signals.json`) unlock in a
chain; up to 3 are on the band. Tune (big dial, circular drag), BFO for keyed signals,
filters/gain to clean, lock (lamp steady) → keep it clean for one full pass → Enter opens
the decoder → type the transcript / use the cipher tools → check (wrong words are marked)
→ logged, parts awarded, next signal unlocks. Coordinates → M (star map) → pencil mark →
assign → "point the dish" → roof sequence → confirmed (that sender's signals get stronger).

Each local date adds three seeded transmissions to the story band. The urgent carrier
weakens over 24 hours. A scheduled carrier appears during the local hours shown in the
HUD, with a different window for each weekday. Clear, cloudy, snowy and stormy nights
change the sky and receiver noise. The optional systems can be toggled from Settings.

After the original story chain, the relay asks for a reply and offers three routes.
Press R at the desk to return to the exchange. Silence eventually selects the open-channel
route. Follow-ups arrive on later dates, and the final broadcast arrives thirteen nights
after the branch transmission is logged. Missing an urgent carrier can change the ending
text without gating a route. Daily content is in `src/data/daily.json` and story content
is in `src/data/signals.json`. Both use the existing v1 save fields.

## Equipment and room

- **U** opens the workbench. The antenna progresses through 30, 36, and 44 MHz
  with visibly different roof dish finishes and sizes. Filters reduce the noise
  floor with FLT enabled. The decoder adds a pattern analyzer and a book reader,
  and upgraded gear unlocks three optional signals. After buying the eyepiece,
  use **Observe** on a confirmed star-map source while it is above the horizon.
- The lamp finishes unlock after 2 and 4 consecutive dates with a daily signal
  logged. The best streak is calculated from the log, so unlocks survive gaps.
- **C** takes you to the relocated corkboard from a seated view. The frame and
  its mounts are part of the exported Blender station. The bed uses the same
  palette as the room, with a plaid quilt and a nearby lantern.
- **H** or the Morse card button pins a reference on the desk. You can also pin
  it from the notebook’s Morse tab or the decoder. The card stays visible beside
  Morse and coordinate transcripts while you type and is remembered per slot.
- Walking uses prop-shaped footprints and a rounded player radius. Controls,
  the notebook, and the kettle have a soft edge highlight at the desk.
- The widened desk supports both the kettle and mug and gives the right screen
  its own sightline from the chair. The radio guide and controls use names such
  as Morse Sound, Noise Filter, and Boost Signal.

## Events and presentation

Sky events are seeded per local date. The HUD shows the scheduled window when
one is due. Auroras and transits can carry extra signals. The optional system
toggle applies to the visual event, event carrier, and score variation together.
Wind and heater audio respond to the room and weather, and the kettle is spatial.

Boot shows progress for the station and console and offers a reload on failure.
Static light shadow maps are reused and the CRTs skip canvas uploads when out of
view. The Draco/WebP station is about 5.7 MB. Desktop hardware performance and
the 45–60 minute daily playtime target still need a playtest on the target setup.

## Owner feedback pass (2026-11-29, evening)

- **Tutorial** on the title screen. It runs on a fresh, unsaved log (slot 0;
  `saves.write` ignores slot 0). It has ten steps (`src/ui/Tutorial.ts`), and
  each action step only advances when it's done, with no skip. The control a step
  names pulses gold (`Interaction.spotlight`). A new real log also gets the gold
  glow on PWR → BFO → dial until its first decode.
- **Tutorial meters:** the find, lock and hear steps show live tuning closeness, strength and clarity
  against the lock thresholds, plus percent received. Each comes with a tip, and the gold glow
  follows the tip (dial → Gain → Fine tune). "Find a signal" completes within ~1.3 bandwidths of a carrier.
- **Audio:** the radio static mix is about 45% quieter. The radio fades with distance from the console
  (full volume from the chair, faint on the roof). There's a Wind slider in Settings (0.5 = standard;
  the roof wind is softer than before).
- **Tuning:** the dial is back to its original feel: direct 4 MHz per turn, no speed curve, no auto-pull,
  normal grab area. Signals are 60× wider on the receiver instead (`radio.json` `band.signalWidth`).
- **Glow:** the original pushed-shell halo (teal hover, faint idle, gold fill for the guide). Its normals are
  blended toward the control's bounding-ellipsoid direction (flat sheets excluded), so it stays round
  instead of breaking into shards on the AI meshes (`shellGeometry` in Interaction.ts).
- **Easier lock:** thresholds are strength 0.4 and clarity 0.4 for 1 s (`radio.json` `lock`). Once locked, it holds
  down to half those values within 1.5 bandwidths and fades over ~3 s, so it no longer drops a second after
  "Press Enter". Boost only overloads past 88%. FLT on cuts static 30% by itself. Narrower sliders cut more,
  and the beeps only fade when the band misses them by more than 150 Hz. Reception and the live tape follow
  the hold threshold.
- **Lock advice:** when the dial sits on a signal that won't lock, the desk prompt names the one thing to
  change: BFO, Noise Filter on, narrow or widen the sliders, or more Boost (`Session.lockAdvice`). Enter
  without a lock toasts the same advice. Faded carriers (urgent late in its window) need FLT narrowed
  around the tone plus some Boost; before this, nothing told the player.
- **Beep pitch vs filter:** the beat note slides at most ±250 Hz across a signal's width (it was 140 Hz per kHz,
  which with wide signals pushed the beeps outside any slider setting). Filter advice names one slider and
  a direction, and shows the beep pitch and passband. A scripted follow-the-advice run locked 90 of 90
  times (6 signals × 3 offsets × 5 bad starts).
- **Clicks:** one-click controls act on release over the same control. Sliding off before release cancels.
  Drag and press controls (knobs, sliders, Morse key) still act on press.
- **Live tape:** while locked, the decoder writes each dot and dash as it's sent (morse/coords), each pulse
  (pattern counts as dots, binary as 1/0), and each cipher character once its three bursts are heard. Unheard symbols
  show as faint underscores until the next pass. A decode toasts "Logged in notebook!".
- **Radio power starts off** (`radio.json`). Existing saves keep their stored switch.
- **Drag to look** (seated): left-drag on empty space or right-drag anywhere (grab-style: drag right to look left).
  The view holds where it's left and recentres on a new viewpoint. Mouse movement
  alone no longer turns the view, and knob drags never reset it.
- **Controls:** invisible hit boxes 30% plus about 6 mm larger. The glow is a
  smoothed, screen-constant halo shell (wider on hover).
- **Console B is back** (Settings → Radio console a/b, live swap). Re-rigged
  headless with the current cut/cap/hull pipeline:
  `blender -b --factory-startup --python tools/blender/rig_console_variants.py -- b`.
  Its low-poly dial knob is replaced by a turned knob.
- **Tea:** the kettle and mug are split at runtime (`src/world/Tea.ts`). Click
  the kettle to pour (lift, turn, tilt, stream, rising tea, steam), then click
  the mug for five sips.
- **Desk star chart** opens the star map.
- **Roof terrace** (`src/world/RoofTerrace.ts`): the cone roof around the deck
  is now a plank terrace (r ≈ 3 m) on a boarded drum. Two gates through the deck
  rail lead out to a bench, an antenna mast with a beacon, a weather station
  (spinning cups), a deck chair, crates with a lantern, and string lights. The
  player collides with the deck rail as wall segments (`Player.setWalls`).

## Known issues / rough edges
- Console A part cuts are from an AI mesh: edges are slightly jagged up close. Console B keeps the source's
  painted pointer stub on the dial ring beside the added moving pointer.
- The kettle/mug split is a geometric heuristic on the generated mesh; a few kettle-wall triangles near the mug
  may ride with the mug.
- The dish's facing is inferred from its geometry; slews correctly in tests but the mount
  only tilts a little (it's a single mesh).
- Furniture collision uses a convex footprint per prop. An open-backed prop is
  still solid within that footprint.
- Spectrogram pictures need audio running for the real analyser; without audio a synthetic
  fallback draws them.

## Release checks

Run `npm run build` and see `CLAUDE.md` for the browser controls, debug hooks,
calendar testing, and station export command. Chromium coverage included the
cabinet and bed clearance, the desk and decoder Morse card, workbench price
and save persistence, the almanac transmission, the telescope, and the event
toggle. A calendar check exercised opening and closing times for all five sky
events. Browser tests used software WebGL and stubbed Google Fonts requests.
The room also has a Blender background render because the live Blender
connector could not establish a session.

Screenshots and the local browser harnesses are in `.playwright-mcp/`. Look
for `finish-*.png`, `finish-check.cjs`, and `final-room-check.cjs`.
