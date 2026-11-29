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
| 9 | Daily system: seeded daily signals, urgent/timed signals, weather | next |
| 10 | Story + replies, branching, endings | partial: 3 senders, linear story chain, no replies yet |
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
1. Milestone 9: date-seeded daily signal set on top of the story chain, an urgent signal
   that decays (RadioState already supports `decay`), timed signals, weather affecting
   clarity + sky (`Sky.setCloudCover`, snow).
2. Milestone 10: replies (2–4 options after some decodes) stored in `progress.flags`,
   branching `after` conditions in signals.json, endings framework.
3. Milestone 11: spend parts on antenna tiers (band range), filters, decoder modules.
