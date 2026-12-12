# SF upscaled artwork trial

Local experiment based on main at `8333b63`, 12 December 2026. No deployment or public PR.

## Try it

Open `http://127.0.0.1:5190/#/swordfight`. In **Settings → Controls → SF display**, toggle **Upscaled pieces** and choose a **Puzzle size**. Both preferences persist for SF and can change during a fight, Freeplay, pause, or replay without abandoning it. Original artwork and the existing default size remain the initial choices.

To restart this checkout's server:

```powershell
npm run dev -- --host 127.0.0.1 --port 5190 --strictPort
```

The assets are copied unchanged from the installed Test Puzzle Pirates client, build `20261211153607`, under `app/rsrc_2x/media/yohoho/puzzle/sword`. The trial includes the four colours, metal, and strike sheets, plus their six miniature sheets. It uses the client's artwork, with no new image generation or browser-only smoothing substituted for it. Backgrounds, portraits, equipment icons and sparks still use their existing assets.

## What the rendering needs

The original main tiles are 27×40 pixels. The 2× sheets contain the same frame layout at 54×80. Board cells, collisions, timers, AI, input and replay coordinates remain at their original logical sizes.

Swapping the source PNG alone is insufficient: drawing it into the original 450×600 canvas discards its additional detail. The enabled mode therefore uses a 900×1200 backing canvas with a 2× coordinate transform. Every piece source rectangle is doubled, while its destination remains in logical pixels. Falling-piece outlines have matching 2× caches; fragments, next pairs, miniature boards and Freeplay palette icons also use the selected art.

The optional images decode when first enabled. A failed load leaves the original art and current match usable, resets the toggle, and permits retry. Switching off restores the original backing resolution. The higher intrinsic canvas resolution does not enlarge the page layout.

## Screen size, density, zoom and puzzle size

Screen diagonal is not a useful eligibility rule. Available browser space determines how large the puzzle fits; pixel density determines how much source detail can be displayed at that size. Browser page zoom and OS display scaling also affect the relationship between CSS pixels and physical pixels. See [MDN's devicePixelRatio documentation](https://developer.mozilla.org/en-US/docs/Web/API/Window/devicePixelRatio).

A useful estimate is:

`physical pixels per original artwork pixel = (displayed puzzle width / 450) × devicePixelRatio`

The browser's reported ratio already reflects page zoom; do not multiply that zoom in again. Values above 1 give 2× artwork more room to help. At or below 1, most extra detail is downsampled. Above 2, these sheets must themselves be enlarged, so additional scale cannot reveal further source detail. Small high-density displays can benefit even when a large low-density monitor at native size shows little difference.

For a possible future Auto artwork setting, use the displayed scale and current pixel density, and keep a manual override. This trial deliberately uses a manual toggle for comparison and a fixed 2× backing store when enabled.

Puzzle size is independent of artwork. The native SF puzzle is 450×600 CSS pixels at 100%, 562.5×750 at 125%, 675×900 at 150%, and 900×1200 at 200%. Explicit sizes shrink to available horizontal space and can require vertical scrolling. **Fit window** limits height to viewport height minus 120px and caps enlargement at 200%. On narrow screens the controls move below the puzzle. **Default** preserves the original SF layout. Browser zoom scales the surrounding interface too; this control only changes the puzzle layout.

On a 1920×1080 browser viewport, Fit window gives a 720×960 puzzle. At 1366×768 it gives 486×648. A 390px-wide viewport has 358px available after page padding, so all sizes are width-limited there. These are browser viewport measurements; browser toolbars reduce the viewport below the monitor resolution.

## Cost and acceptance

The twelve PNGs total **428,380 bytes** on disk. Their decoded RGBA area is about **1.70 MB**, in addition to retained original sheets. The main backing canvas grows from 1.08 MB to 4.32 MB of raw RGBA storage, plus small outline/icon caches and browser/GPU overhead. Canvas raster area increases fourfold; simulation work is unchanged. Disabled mode does not decode the optional sheets; Vite may inline small PNGs in the SF module.

A short headless Chrome run on this desktop sampled 433 animation callbacks per mode: mean JavaScript frame time was about 0.31ms in both modes, with p95 about 0.8ms. This is a smoke check on one desktop, not a mobile benchmark or a measurement of GPU/compositor cost.

The local 200% comparison shows visibly smoother piece edges and clearer internal details. Before making it a default, review colour and breaker recognition during fast play, fused block and sword seams, outline visibility, and the mixed appearance alongside original-resolution scenery. Check sustained play on lower-end hardware and real high-density displays. Manual opt-in is ready for that trial; automatic selection or a universal default needs that playtest evidence.

## Verification

- Production build and 520 targeted tests passed, covering SF rules, replay integration, steady buttons, source cropping and resolution-independent input.
- Headless Chrome checked all six size settings across 390×844, 768×1024, 1366×768, 1920×1080 and 2560×1440 viewports. No horizontal overflow; Fit window stayed within its height limit.
- Pixel densities 1, 2 and 3 preserved the displayed dimensions when toggling artwork.
- Real mouse painting aligned at 150%; toggling preserved the paused board and active match. Preferences survived reload, and navigating to Bilging removed SF layout overrides.
- Injected image failures fell back to original art and recovered on retry. Playback accepted artwork changes. The standard browser run reported no page errors, missing resources or out-of-bounds sprite crops.

Local screenshots and machine-readable browser results are in this checkout's untracked `local-checks` directory. Full MP4 export, prolonged mobile play and subjective fast-play comparison remain outside this initial test.
