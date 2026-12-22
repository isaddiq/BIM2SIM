<div align="center">

<a href="https://isaddiq.github.io/BIM2SIM/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logos/bim2sim-wordmark-dark.svg" />
    <img src="assets/logos/bim2sim-wordmark-light.svg" alt="BIM2SIM: From IFC model to 4D simulation" width="312" />
  </picture>
</a>

**From IFC model to construction schedule and 4D simulation, entirely in the browser.**

[![Open the app](https://img.shields.io/badge/Open_the_app-1f5fbf)](https://isaddiq.github.io/BIM2SIM/)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-3a475c)](LICENSE)

<img src="assets/images/readme/simulation.gif" alt="A four-storey building going up on a city square with a tower crane and scaffolding, above its Gantt chart and progress curve" width="100%" />

<sub>A video exported by BIM2SIM: the bundled sample model, an automatically generated schedule, example cost rates and real surroundings from OpenStreetMap.</sub>

</div>

Open an IFC file and press **Auto-generate 4D**. BIM2SIM groups the elements into activities, links them, calculates durations and dates, and plays the result on the 3D model. You can edit everything by hand, and export a video, a Gantt chart, a report, or your IFC file with the schedule inside.

It is a static website: no server, no account and no paid service.

> **A planning aid, not a plan.** Schedules and costs from BIM2SIM do not replace the judgement of a planner, a structural engineer or a cost consultant. The built-in rates are examples; replace them with project data.

## Privacy

Your IFC file is read on your device and is **never uploaded**. Videos are also encoded on your device. Projects are saved in your browser only.

The page contacts other servers in two cases:

- **When it loads:** React comes from unpkg and the fonts from Google Fonts. A visitor counter from flagcounter.com sees your IP address and counts visits by country.
- **When you search for an address:** the address text goes to Nominatim or Photon, and its coordinates then go to OpenFreeMap, VersaTiles or an Overpass server. This step is optional. The result is saved with the project, so it is not requested again.

## Workflow

| Module | What you do there |
| --- | --- |
| **IFC Viewer** | Explore IFC2x3, IFC4 and IFC4.3 building models in 3D and as floor plans: model tree, search, section box, measuring, issues, saved views |
| **Quantities** | Check the volume, area, length or count of each element, and whether it comes from the file or the geometry |
| **Activities** | Adjust names, trades, production rates, crews and durations; merge or split activities |
| **Sequencing** | Review each automatic link: confirm it, reject it, or change the rules and generate again |
| **Gantt** | Drag bars, edit durations and links, set the calendar, enter actual dates, see the critical path |
| **4D Simulation** | Play the schedule in 3D with progress, installed quantities and cost to date |
| **Export & Reports** | Save the video, the chart, the IFC file, data files and a printable report |

<table>
<tr>
<td width="50%"><img src="assets/images/readme/gantt.webp" alt="Gantt chart below the 3D model, both coloured by trade" /><br /><sub>Gantt chart and model share colours and selection</sub></td>
<td width="50%"><img src="assets/images/readme/sequencing.webp" alt="Sequencing rules, critical path and the list of links to review" /><br /><sub>Every link names its rule and waits for review</sub></td>
</tr>
<tr>
<td><img src="assets/images/readme/simulation.webp" alt="4D simulation with running activities, S-curve and cost per month" /><br /><sub>Simulation with progress, cost and installed quantities</sub></td>
<td><img src="assets/images/readme/address.webp" alt="Map with the outline of the building placed on a square" /><br /><sub>The building placed at a real address</sub></td>
</tr>
</table>

## How the schedule is generated

The same model and settings always give the same schedule. No AI is involved.

1. **Quantities.** Each element gets one measured quantity. It comes from the base quantities in the IFC file, or else from the 3D geometry. If neither works, the element counts as one piece.
2. **Activities.** Elements are grouped by storey, trade and IFC class. The trade comes from `LoadBearing`, `IsExternal`, `PredefinedType`, a word in the name, or an editable class table.
3. **Links.** Four rules propose what comes first: the wall before its door or window, the support before what rests on it, the lower storey's structure before the next, and the order of trades within a storey.
4. **Durations.** Quantity ÷ production rate ÷ crews. Without a rate or quantity, the activity gets a default duration and a warning.
5. **Dates.** The critical path method calculates dates and float. A levelling step then keeps each trade within its number of crews.

Elements of an unknown class are not left out. They go into "Unassigned" activities at the end of the schedule and are listed as a warning.

If the file already contains a schedule, BIM2SIM can use that instead. It also imports CSV and Microsoft Project XML.

### Every value shows its origin

| Label | Meaning |
| --- | --- |
| IFC file | Read from the model |
| IFC geometry | Measured on the 3D shape in the file |
| Count | No measure available: the element counts as one piece |
| Rule | Derived by a named rule |
| Example default | A built-in example: replace it with project data |
| You | Entered or changed by you |

Imported values name their file type, and automatic links stay marked until you review them.

### Editing by hand

The Gantt chart, the links and the simulation update together after each edit. Undo and redo work across all of them. If you generate again, your own values are kept, and activities you deleted stay deleted.

## Cost (5D)

Each activity can carry a cost: quantity × unit rate, adjusted for country, price year and currency. Rates are yours (typed or CSV) or an example table. Adjustments use dated snapshots from the World Bank, Eurostat, the US Bureau of Labor Statistics and the European Central Bank.

*Indicative estimate. Country factors are economy-wide construction price levels, not project quotations.*

## Site and surroundings

The simulation can show a construction site with fence, crane, scaffolding, material storage and delivery truck. You can search for an address, then drag and turn the building on a map. Streets, green areas and neighbouring buildings then appear around it.

The site is an illustration, not a logistics plan. The ground is flat, and neighbours whose height is not on the map are drawn 7 m high. The crane's erection and removal are activities in the schedule and can affect its duration.

## Exports

| Export | Format |
| --- | --- |
| Video | MP4 or WebM, 720p to 4K, with a moving or fixed camera; also single frames (.zip) and pictures |
| Gantt chart | PNG, SVG, or PDF through the browser's print dialog |
| Model with schedule | A copy of your IFC file with the schedule added; the existing content is unchanged |
| Schedule | JSON, CSV, Microsoft Project XML, Graphviz DOT |
| Report | Printable page with schedule, critical path, cost, pictures, assumptions and data sources |
| Project | A .zip with the project, the IFC file, the schedule files and a manifest |

### Browser support

| Browser | Status |
| --- | --- |
| Chrome (desktop) | Tested, including MP4 video |
| Edge (desktop) | Tested, including MP4 video |
| Firefox, Safari, phones | Not tested |

Video export uses WebCodecs, which draws every frame exactly. Browsers without it record the animation in real time instead, usually as WebM. The 4D simulation needs WebGL 2.

## IFC entities

| | Read | Written to the copy |
| --- | --- | --- |
| Tasks and dates | `IfcTask`, `IfcTaskTime`; in IFC2x3 `IfcScheduleTimeControl` | Same |
| Links | `IfcRelSequence`, `IfcLagTime` | Same |
| Structure | `IfcWorkPlan`, `IfcWorkSchedule`, `IfcRelNests` | Same |
| Calendar | `IfcWorkCalendar`, `IfcWorkTime`, `IfcRecurrencePattern` | Same; in IFC2x3 as the property set `BIM2SIM_Calendar` |
| Elements of a task | `IfcRelAssignsToProcess`, `IfcRelAssignsToProduct` | `IfcRelAssignsToProcess` |
| Origin of values | | Property set `BIM2SIM_Activity` |

## Performance

Measured in Chrome on a laptop with integrated Intel UHD graphics:

| Model | Generate the schedule | One frame with site, surroundings and shadows |
| --- | --- | --- |
| Research centre sample, 680 elements | 0.3 s | 4.9 ms |
| Generated test model, 5,328 elements | 1.5 s | 6.6 ms |

A 30-second video in 1080p took 16 seconds to make.

## Limitations

- Temporary works, site logistics and safety are out of scope.
- The support rule compares bounding boxes. It is not a structural analysis, and it can miss hangers or link elements that only touch. Review the links.
- Levelling is a heuristic and does not prove the shortest duration.
- If the file already has a schedule, the exported copy contains both schedules.
- Crews and costs are not written into the IFC file.
- IFC4.3 infrastructure classes such as `IfcRoad` are not supported.
- Address search depends on free public map services. If one does not answer, the next is tried.
- Projects live in the browser's storage. Clearing site data deletes them, so export a project package as a backup.

## Run it locally

Serve the folder over HTTP. Opening `index.html` directly does not work, because browsers block WebAssembly on `file://`.

```bash
npx serve .
```

To change the code, edit the `.jsx` files in `assets/js/` and rebuild. The compiled files are committed, so GitHub Pages needs no build step.

```bash
npm install
npm run build
```

| Folder | Content |
| --- | --- |
| `assets/js/core/` | Logic without a user interface: parsing, quantities, activities, scheduling, cost, exports |
| `assets/js/viewer/` | three.js: model, playback, construction site, video |
| `assets/js/ui/` | React components, one file per module |
| `assets/data/` | Dated cost indices and country outlines |
| `scripts/` | Build, sample model and cost data |

The unit and browser tests are not part of this repository, so `npm test` does not work in a clone.

Each source file starts with a comment that says what it does and what it cannot do.

## Changes from BIM2REUSE

BIM2SIM is derived from [BIM2REUSE](https://github.com/isaddiq/BIM2Reuse) by the same author.

- **Kept:** the IFC loader, viewer, floor plans, project storage and quantities.
- **Reworked:** the deconstruction planner's dependency engine now works in construction order.
- **New:** activities, Gantt chart, calendar, levelling, cost, 4D simulation, site context, and the schedule and video exports.
- **Removed:** material bank, passports, reuse matching, carbon and the building survey.

BIM2REUSE projects cannot be opened; import their IFC file instead.

## Citation

Use the data in [CITATION.cff](CITATION.cff), or "Cite this repository" on GitHub.

## Licence

[MIT](LICENSE), including the two sample models in `assets/ifc/`.

| Third-party part | Licence |
| --- | --- |
| React, three.js, mp4-muxer, webm-muxer | MIT |
| web-ifc | MPL-2.0 |
| Map data | © OpenStreetMap contributors, ODbL; served by OpenFreeMap (© OpenMapTiles), VersaTiles or Overpass |
| Construction price levels | World Bank ICP 2021, CC BY 4.0 |
| Country outlines | Natural Earth, public domain |
