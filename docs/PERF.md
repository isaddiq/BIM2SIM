# Performance

This file has two parts: the finished app, and the baseline measured before and after Phase 1 of the conversion.

**Machine for all numbers:** Windows 11, integrated Intel UHD Graphics (0x9A60) through Direct3D 11, installed Chrome in headless mode, Node.js 26. They come from this one laptop and do not predict other hardware.

# Part 1: the finished app, 2026-12-23

## Against the limits set for the animation and the site

| Limit | Result | Met |
|---|---|---|
| Extra JavaScript 150 KB or less, gzipped | 51 KB for playback, site, address search and cost, plus 30 KB for video export (one muxer included) | Yes |
| Extra downloads 1 MB or less, no 3D model files | None. Crane, fence, scaffolding and truck are made in code. Map tiles load only after an address search. The cost data is 127 KB | Yes |
| Frame rate at least 90% of the plain model | Faster than the plain model on `ResearchCentre.ifc` and the generated model. Slower on the two small models, where a frame still takes about 4 ms (over 200 fps) | Partly |
| First load unchanged | 454 ms (before the conversion 469 ms, after Phase 1 404 ms; differences below about 200 ms are noise) | Yes |

All compiled JavaScript together is 275,599 bytes gzipped, of which 18,799 bytes load only when the site or the video dialog is opened. BIM2REUSE had 258,033 bytes.

## Playback

Median time per frame until the graphics card has finished, on a canvas of 1032 × 692 pixels. Repeat with `npm run bench`.

| Model | Elements | Plain model | Playback | With construction site | With site, surroundings and shadows | Generate the schedule |
|---|---|---|---|---|---|---|
| `Sample4D.ifc` | 115 | 1.8 ms (135 draw calls) | 1.2 ms (4) | 1.8 ms | 4.1 ms | 0.5 s |
| `LargeBuilding.ifc` | 114 | not recorded | 1.5 ms | 2.0 ms | 4.2 ms | not recorded |
| `ResearchCentre.ifc` | 680 | 6.2 ms (748) | 1.9 ms (4) | 2.3 ms | 4.9 ms | 0.3 s |
| Generated model | 5,328 | 20.6 ms (5,329) | 3.9 ms | 4.0 ms | 6.6 ms | 1.5 s |

- **Plain model** draws one mesh per element, as the IFC Viewer does. **Playback** draws one merged geometry whose colours and progress come from a small texture, so its cost hardly depends on the number of elements.
- `LargeBuilding.ifc` is a small model despite its name. The generated model stands in for a large project; real models of that size can have more complex shapes.
- Real playback in the app, with everything switched on, ran at about 130 fps on `ResearchCentre.ifc`.

## Video export

`ResearchCentre.ifc` with cost, construction site and real surroundings, encoded as H.264. Repeat with `node scripts/readme-media.mjs`.

| Video | Frames | Time to make | File size |
|---|---|---|---|
| 1280 × 720, 12 s, 30 fps | 360 | 4.4 s | 4.5 MB |
| 1920 × 1080, 30 s, 30 fps | 900 | 15.9 s | 20.9 MB |

# Part 2: before and after Phase 1

"Before" is the unmodified BIM2REUSE code (commit `e2b6625`), "after" is the code at the end of Phase 1. Both were measured one after the other in the same session. Repeat with `node scripts/measure-perf.mjs`.

The 3D canvas was 712 × 722 pixels in a 1600 × 1000 window. The frame rate is uncapped, so it can exceed the screen's refresh rate.

## Results, 2026-12-23

| Measure | Before | After |
|---|---|---|
| Compiled JavaScript | 1,030,393 bytes | 511,950 bytes |
| Compiled JavaScript, each file gzipped | 258,033 bytes | 127,438 bytes |
| First load to a usable start page, median of 5 | 469 ms (421 to 773 ms) | 404 ms (366 to 820 ms) |

| Model | Meshes | Draw calls | Triangles | | Open file | Frame rate, camera turning | Frame rate, camera turning and every element restyled |
|---|---|---|---|---|---|---|---|
| `ResearchCentre.ifc` | 736 | 753 | 18,718 | Before | 563 ms | 199 and 238 fps | 97 and 93 fps |
| | | | | After | 652 ms | 214 and 217 fps | 95 and 100 fps |
| `LargeBuilding.ifc` | 122 | 164 | 44,598 | Before | 421 ms | 260 and 409 fps | 391 and 366 fps |
| | | | | After | 375 ms | 521 and 489 fps | 440 and 421 fps |

Both frame-rate columns show two runs of 4 seconds each. Phase 1 removed code and did not change rendering, so differences between "before" and "after" in frame rate and opening time are noise.

An earlier version of this file gave 912 draw calls and 24,508 triangles for `ResearchCentre.ifc`. The script read those counters while some elements were still half-transparent, and three.js draws such elements twice. The script now waits first.

## What the baseline shows

- Restyling every element through `setColorOverrides` and `setOpacityOverrides` roughly halves the frame rate on `ResearchCentre.ifc`. 4D playback through that path would exceed the 10% limit, so playback needs its own update path.
- The first load ranges widely because React and the fonts come from the internet (before Phase 1 also three.js). Differences below about 200 ms are noise.
- Frame rates of the same code vary by more than 10% between runs, most on `LargeBuilding.ifc`. A 10% limit can only be checked by measuring both variants back to back in one session, several times.

## Limits for the animation and site context

| Limit | Value |
|---|---|
| Extra JavaScript, gzipped | 150 KB or less |
| Extra downloads | 1 MB or less, no 3D model files |
| Frame rate during playback | At least 90% of the "camera turning" rate measured in the same session |
| First load | Unchanged; the site context loads only when the simulation needs it |
