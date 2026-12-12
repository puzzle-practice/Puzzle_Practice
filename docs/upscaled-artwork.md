# Global upscaled artwork and puzzle size

Open the local build at `http://127.0.0.1:5190/#/swordfight` and use **Settings → Global → Display**. **Upscaled pieces** and **Puzzle size** apply across every puzzle. New players start with upscaled artwork and **Fit window**. Saved choices persist, including original artwork and original size, and changes preserve the active game or replay. Earlier SF trial preferences migrate once without overwriting a global choice.

Restart this checkout with `npm run dev -- --host 127.0.0.1 --port 5190 --strictPort`.

## Coverage

The setting was moved first, followed by separate commits for each puzzle or its shared tutorial implementation.

| Puzzle | Artwork support |
| --- | --- |
| Swordfight | Pieces, breakers, swords, fragments, next pair, miniature boards and outlined falling piece |
| Bilging | Both piece sets, special pieces, bonus tokens and palette |
| Sailing | Wind, water, rope, platforms, glows and tokens |
| Navigation | Stars, wilds, ring artwork and palette |
| Dennav tutorial | Shares Navigation's assets and drawing code |
| Weaving | Threads, loom sprites and effects |
| Gunning | Pieces, cannon sprites, rails, smoke and explosions |
| Patching | Pipes, blockers, spools, bonuses and effects |
| Shipwrightery | Materials, highlights and miniature pattern cards |
| Distilling | Pieces, furnace, glows and cached quarter-mask composites |
| Forage | Pieces, crate sizes, ants, moon and werewolf effects |
| Rigging | Pieces, pulleys, effects and recoloured splice bands |
| Blacksmithing | Tiles, blended blades, hammer, tongs and glow sheets |
| Rumble | Balls, bruises, charged pieces, fists, impacts and previews |
| Treasure Haul | Coins, gems, chest variants, effects and tinted hands |
| Carpentry | Normal/vampirate wood, toolbox, putty and traced outlines |
| Alchemistry | Coloured tube shapes, drain masks, bottles, labels, bulbs and effects |

There are 364 optional PNGs, about 43.6 MB in total across the site. Each puzzle imports only its own asset URLs, and additional image requests/decoding happen when enabled artwork is drawn. Small PNGs may be inlined by Vite. Backgrounds, portraits and artwork without a matching 2× source retain their original assets. The custom Gunning ready label, Patching maneuver effects and two Lair miniature strips remain original resolution. Every puzzle supports the global option without requiring every secondary image to have a new source.

## Shared implementation

- `core/display-preferences.ts` owns the two preferences, migration and subscriptions.
- `core/display.ts` and the host own page sizing and the main backing resolution. Drawing and input coordinates remain logical. A late, cancelled puzzle cannot remove a new page's display layout.
- `core/assets.ts` registers optional images alongside each puzzle's original library.
- `core/artwork.ts` handles the three canvas image overloads, doubles source rectangles, preserves logical destination dimensions, validates optional image sizes, and rebuilds composed sprites and DOM icons when artwork changes or finishes loading. Drawing uses a cached preference instead of reading storage per piece.
- Each puzzle supplies its asset glob and uses the shared drawing/surface helpers. SF's trial-specific renderer and preference handling were removed.

Failed image loads retain original artwork and the active game. They are retried after switching the artwork option off and on. The global choice stays enabled so one missing image does not disable every other puzzle's artwork.

The canvas backing store is 2× in enabled mode, independent of displayed size. Composite sprites also use 2× backing stores, so glows, masks and tinting retain the extra detail. Carpentry's cell transforms preserve that base transform. Procedural masks such as Rumble's aim regions and Carpentry's hole geometry keep their existing representation.

## Asset provenance and adding puzzles

Source artwork comes from the installed Test Puzzle Pirates client, build `20261211153607`, under `app/rsrc_2x/media/yohoho/puzzle`, plus English UI and common puzzle resources. Blade files are mapped from `crafting/iron/blades` into existing local names.

Alchemistry requires ten coloured rows from each raw sprite. `scripts/artwork/ExportAlchemyArt.java` applies the original export's colour definitions. Its output was checked against all 40 corresponding original-resolution exports: every compared pixel matched. Applying that conversion to the 2× source produces the larger sheets without inventing colours or scaling the original pixels.

To reproduce it, compile the standalone Java file, then pass the raw apothecary source folder and a temporary output folder. Copy only files whose dimensions are exactly twice the corresponding application asset; localized UI files come from the matching language folder.

For a new puzzle, pass the optional glob as the second argument to `Images.load`, route images through `drawImage(ctx, image, ...)`, and use `artworkCanvas` or `paintArtwork` for cached sprites/icons. The host supplies global sizing and backing resolution automatically. Keep logical geometry unchanged and preserve the context's base transform.

## Size and density

Puzzle size offers Original size, Fit window, 100%, 125%, 150% and 200%. For a 450×600 puzzle, 150% is 675×900 and 200% is 900×1200 CSS pixels. Explicit sizes shrink to available width and can scroll vertically. Fit window limits height to viewport height minus 120px, capped at 200%. Controls move below the puzzle on narrow screens.

Larger artwork helps according to displayed puzzle scale and pixel density. A useful estimate is `(displayed width / native width) × devicePixelRatio`. Above 1, the 2× source has room to show more detail; above 2, it must itself be enlarged. Browser page zoom is already reflected in the pixel ratio. See [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio). Keep a manual preference rather than inferring quality solely from screen width.

## Verification

- Full suite: 2,407 tests passed across 126 files with `npm test -- --maxWorkers=4` including image-failure fallback and retry. Limiting workers avoids cold-import timeouts when every puzzle's asset module loads simultaneously.
- Production build and typecheck passed.
- Browser checks covered every puzzle with both artwork modes and all six sizes at 390×844, 1366×768 and 1920×1080: 612 combinations. No horizontal overflow, page errors or invalid upscaled source rectangles; Fit window respected its height limit and every main context retained the expected transform.
- Fresh defaults were checked on all 17 pages: upscaled artwork and Fit window were selected, while explicit original-art/original-size choices survived reload and navigation.
- Earlier SF checks covered pixel densities 1, 2 and 3 and real mouse painting at an enlarged size. Global choices were checked across navigation, and image failure/retry preserved the active SF match.
- Every optional asset was checked for matching 2× dimensions. Local screenshots and machine-readable results are in the untracked `local-checks` folder.

These checks do not establish sustained low-end mobile performance or subjective readability during fast play. Players can switch back to original artwork or choose a different puzzle size. Full MP4 export with the higher-resolution backing store has not been separately verified.
