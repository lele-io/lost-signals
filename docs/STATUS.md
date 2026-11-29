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
| 11 | Upgrades + cosmetics with model tiers | not started (`progress.parts` is already earned) |
| 12 | Sky events (hooks exist in Sky.ts; `?event=`) | not started as gameplay |
| 13 | Polish: audio mix, loading/title, performance | title screen done; rest later |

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

## Known issues / rough edges
- Console A part cuts are from an AI mesh: edges are slightly jagged up close.
- The dish's facing is inferred from its geometry; slews correctly in tests but the mount
  only tilts a little (it's a single mesh).
- Desk props are AI-generated/sourced at mixed densities (25–50k faces each); fine at 60 fps
  on the dev machine, worth a perf pass in milestone 13.
- Walking: furniture collision uses bounding boxes (desk/bed/stove/bookshelf/ladder/chair).
- Spectrogram pictures need audio running for the real analyser; without audio a synthetic
  fallback draws them.

## Next steps
Milestone 11: spend parts on antenna tiers (band range), filters, decoder modules.
