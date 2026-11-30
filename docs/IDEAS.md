# Ideas backlog (not scheduled yet)

Ideas from the project owner that are wanted but **not to be built until asked**.

## Roof observatory and stargazing (requested 2026-11-29)

> "i want smth where you can climb a ladder from the room onto a roof or observatory on top
> and just stargaze with different events and interactive stargazing stuff."

- Walk in first person to the ladder in the room, climb through the roof hatch,
  and climb back down when ready to return to the radio.
- A roof deck / small observatory on top of the conical roof: the generated satellite dish
  (`art/generated/satellite-disk2.glb`) and brass telescope (`art/generated/telescope2.glb`)
  live here.
- Free stargazing: look around the full sky, sky events (aurora storms, meteor showers,
  comet, eclipse, the thing crossing the moon) play here, interactive stargazing
  (telescope view, naming constellations, spotting located sources).
- The current roof visits come from the dish sequence and the star-map eyepiece.
  The requested addition is free access by ladder and time to stargaze without
  selecting a signal or a confirmed source first.

## Story cutscenes (requested 2026-11-30)

> "make cutscene at the beginning of a save and tutorial with an option to skip it after you've
> already gone thru the cutscene one time. the cutscene will be like the origin of how you got here
> and what you are doing like objective of the game and what to do. add occasional other cutscenes
> after certain events like"

- An opening cutscene at the start of every new save and of the tutorial. It covers how the operator
  came to this station and the objective: what you're listening for and what to do.
- Skippable only after the player has watched it once. That needs a "seen intro" flag, kept across
  saves (settings or a separate key), not per slot.
- Occasional cutscenes after certain story events. The owner's message stopped mid-sentence
  ("after certain events like"); ask which events before building.

## In-game days instead of real-time days (requested 2026-11-30)

> "instead of daily stuff being real time days, make it in game days so ppl don't have to wait
> 24 hours to play the game again."

- Daily signals, the urgent carrier's 24 h fade, scheduled broadcast hours, weather, sky events, streaks
  (lamp finishes), and the story's dated follow-ups and 13-night ending all key off the local date today
  (`daily.ts`, `skyEvents.ts`, `workbench.ts`, `Session`). Move them onto an in-game clock that advances
  with play (and/or a "sleep until next night" action at the bed).
- The longest watch is reconstructed from logged `daily:YYYY-MM-DD:slot` ids. In-game days need an
  in-save day counter (optional field with a default; save schema v1 rule applies).

## New activities (requested 2026-11-30)

> "add new activites."

- More to do per session beyond logging the three dailies and the story chain. Not specified yet: ask
  the owner what kinds before building.

## Bigger roof / bridge to a second area (requested 2026-11-30)

> "make roof observatory bigger and/or connected by a bridge to a separate part with more
> stuff/activites."

- The walkable plank terrace around the deck exists already (`RoofTerrace.ts`, radius ≈ 3 m, bench,
  mast, weather station, deck chair, crates, string lights). The request goes further: a larger
  observatory and/or a bridge out to a separate structure with more things to do there.
