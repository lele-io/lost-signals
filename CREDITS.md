# Credits

Third-party assets used in Lost Signals. Every entry lists name, author, license and source URL.
All models were re-materialed with the game's shared toon shader and palette; modifications are noted.

## 3D models (Sketchfab)

| Asset | Author | License | URL | Notes |
|-------|--------|---------|-----|-------|
| Old Wooden Desk | Aleeckhart | CC BY 4.0 | https://sketchfab.com/3d-models/19ee1bf8f7b944e486735a00ab172a63 | rescaled |
| Stylized Wood Chair | Pasindu.Anjana | CC BY 4.0 | https://sketchfab.com/3d-models/20c87aa516f3449db342291a8f9f493f | |
| Vintage Cast Iron Wood Burning Stove | mah.in | CC BY 4.0 | https://sketchfab.com/3d-models/c98a16111c7d4ff68aecf1eb4ed4ea57 | flue pipe added |
| Vintage Wooden Bookshelf with Decor | mah.in | CC BY 4.0 | https://sketchfab.com/3d-models/69c81da7e5e5436baf086fae4e44ec8a | built-in floor patch removed |
| Stylized Medieval Bed | RipeR | CC BY 4.0 | https://sketchfab.com/3d-models/d958bb9c5df448bd81d72bab7a2d3de4 | |
| Old Books Stack / Spell Books | wallstreetgoat | CC BY 4.0 | https://sketchfab.com/3d-models/9c333216a8de4b3699a81c88db1904f0 | |
| Stylized Potted Ivy | Meemoe_ | CC BY 4.0 | https://sketchfab.com/3d-models/b7442c395ff943e19f3bbad32f6fa02f | |
| vintage wooden television with antennas | harishvinakollu | CC BY 4.0 | https://sketchfab.com/3d-models/4b2714474b694dc8894d923b1e2ba066 | scan / spectrogram monitor; decimated |
| 1950s Lantern | titaniumammas69 | CC BY 4.0 | https://sketchfab.com/3d-models/3af0bcc904094f5fb745d7bd1885a9d9 | decimated, flat palette colours |
| Headphones stylized | marcinc53 | CC BY 4.0 | https://sketchfab.com/3d-models/2081cee4281d449a824b70c5e7af69ad | darkened |
| Armillary Sphere | chloerobyn | CC BY 4.0 | https://sketchfab.com/3d-models/22e92fc349eb4f8f9091d9d081d57177 | decimated |

## Textures (Poly Haven, CC0)

| Asset | Author | URL |
|-------|--------|-----|
| Wood Planks | Amal Kumar | https://polyhaven.com/a/wood_planks |
| Raw Plank Wall | Dimitrios Savva | https://polyhaven.com/a/raw_plank_wall |

## AI-generated from our own concept art

Generated with Tripo (tripo3d.ai) from the concept images in `art/concepts/`, then decimated,
re-materialed with the toon shader and (for the console) cut into moving parts in Blender
(`tools/blender/rig_console_variants.py`, `tools/blender/place_props.py`).

| Asset | Source image | Used as |
|-------|--------------|---------|
| Radio console | radio-console.png | `public/models/console-a.glb` |
| Radio console B | (owner's Tripo generation, radio-console2.glb) | `public/models/console-b.glb` (big dial knob replaced by a turned knob) |
| Oscilloscope | oscilloscope.png | station.glb `Scope_Unit` |
| Desk lamp | (owner's Tripo generation) | station.glb `DeskLamp` |
| Kettle and mug | kettle-mug.png | station.glb `KettleMug` |
| Notebook | notebook.png | station.glb `Notebook` |
| Satellite dish, telescope | satellite-dish.png, telescope.png | station.glb `Dish`, `Telescope` on the roof deck |

## Made for this game

Room shell, window, mullions, sill, roof, beams, ladder, shelves, corkboard, rug (and its plaid texture), stove flue,
the console's meter face, needle and dial pointer, the rooftop terrace and its props (bench, antenna mast,
weather station, deck chair, crates, lantern, string lights), the tea pour and steam:
scripted in Blender (`tools/blender/`). Sky, stars, aurora, terrain, trees, lake, town lights and clouds are procedural.
Star positions come from public astronomical catalogue values (RA/Dec/magnitude).

## Fonts (Google Fonts)

| Font | Author | License |
|------|--------|---------|
| IBM Plex Mono | IBM | SIL OFL 1.1 |
| Caveat | Impallari Type | SIL OFL 1.1 |
| Cormorant Garamond | Christian Thalmann | SIL OFL 1.1 |
