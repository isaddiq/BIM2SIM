<div align="center">

<a href="https://isaddiq.github.io/BIM2SIM/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logos/bim2sim-wordmark-dark.svg" />
    <img src="assets/logos/bim2sim-wordmark-light.svg" alt="BIM2SIM: From IFC model to 4D simulation" width="312" />
  </picture>
</a>

**Turn an IFC model into a construction schedule and a 4D simulation, entirely in your browser.**

[![Open the app](https://img.shields.io/badge/Open_the_app-1f5fbf)](https://isaddiq.github.io/BIM2SIM/)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-3a475c)](LICENSE)

<img src="assets/images/readme/simulation.gif" alt="A four-storey building going up on a city square with a tower crane and scaffolding, above its Gantt chart and progress curve" width="100%" />

<sub>A video exported from BIM2SIM, showing the bundled sample model with an automatically generated schedule, example cost rates and real surroundings from OpenStreetMap.</sub>

</div>

Open an IFC file and press **Auto-generate 4D**. BIM2SIM groups the building elements into activities, links them, calculates durations and dates, and plays the result on the 3D model. You can edit any of it by hand, then export a video, a Gantt chart, a report or a copy of your IFC file with the schedule inside.

BIM2SIM is a static website. It needs no server, account or paid service.

> **A planning aid, not a plan.** BIM2SIM's schedules and costs do not replace the judgement of a planner, structural engineer or cost consultant. The built-in rates are only examples, so replace them with your project data.

## Privacy

Your IFC file is read on your device and is **never uploaded**. Videos are also encoded on your device, and projects are saved only in your browser.

The page contacts other servers in two cases:

- **When it loads:** React comes from unpkg and the fonts from Google Fonts. A visitor counter from flagcounter.com sees your IP address and counts visits by country.
- **When you search for an address:** the address text is sent to Nominatim or Photon, and the resulting coordinates to OpenFreeMap, VersaTiles or an Overpass server. This step is optional. The result is saved with the project, so it is not requested again.

## Workflow

| Module | What you do there |
| --- | --- |
| **IFC Viewer** | Explore IFC2x3, IFC4 and IFC4.3 building models in 3D and as floor plans, with a model tree, search, section box, measuring, issues and saved views |
| **Quantities** | Check the volume, area, length or count of each element, and see whether it comes from the file or the geometry |
| **Activities** | Adjust names, trades, production rates, crews and durations, and merge or split activities |
| **Sequencing** | Review each automatic link and confirm or reject it, or change the rules and generate again |
| **Gantt** | Drag bars, edit durations and links, set the calendar, enter actual dates and see the critical path |
| **4D Simulation** | Play the schedule in 3D and follow progress, installed quantities and cost to date |
| **Export & Reports** | Save the video, chart, IFC file, data files and a printable report |

<table>
<tr>
<td width="50%"><img src="assets/images/readme/gantt.webp" alt="Gantt chart below the 3D model, both coloured by trade" /><br /><sub>The Gantt chart and model share colours and selection</sub></td>
<td width="50%"><img src="assets/images/readme/sequencing.webp" alt="Sequencing rules, critical path and the list of links to review" /><br /><sub>Every link names its rule and waits for your review</sub></td>
</tr>
<tr>
<td><img src="assets/images/readme/simulation.webp" alt="4D simulation with running activities, S-curve and cost per month" /><br /><sub>The simulation tracks progress, cost and installed quantities</sub></td>
<td><img src="assets/images/readme/address.webp" alt="Map with the outline of the building placed on a square" /><br /><sub>The building can be placed at a real address</sub></td>
</tr>
</table>

## How the schedule is generated

No AI is involved: the same model and settings always produce the same schedule.

1. **Quantities.** Each element gets one measured quantity, taken from the base quantities in the IFC file or, failing that, from the 3D geometry. If neither is available, the element counts as one piece.
2. **Activities.** Elements are grouped by storey, trade and IFC class. The trade is determined from `LoadBearing`, `IsExternal`, `PredefinedType`, a word in the name or an editable class table.
3. **Links.** Four rules propose what comes first: a wall before its doors and windows, a support before what rests on it, one storey's structure before the next, and the trades within a storey in order.
4. **Durations.** Each duration is quantity ÷ production rate ÷ number of crews. An activity without a rate or quantity gets a default duration and a warning.
5. **Dates.** The critical path method calculates dates and float. A levelling step then keeps each trade within its number of crews.

Elements of an unknown class are not left out. They are placed in "Unassigned" activities at the end of the schedule and listed in a warning.

If the file already contains a schedule, you can use that instead. BIM2SIM also imports schedules from CSV and Microsoft Project XML.

### Every value shows its origin

| Label | Meaning |
| --- | --- |
| IFC file | Read from the model |
| IFC geometry | Measured on the 3D shape in the file |
| Count | No measure is available, so the element counts as one piece |
| Rule | Derived by a named rule |
| Example default | A built-in example, to be replaced with project data |
| You | Entered or changed by you |

Imported values name their file type, and automatic links stay marked until you review them.

### Editing by hand

The Gantt chart, links and simulation update together after each edit, and undo and redo work across all three. If you generate the schedule again, your own values are kept and deleted activities stay deleted.

## Cost (5D)

Each activity can carry a cost, calculated as quantity × unit rate and adjusted for country, price year and currency. You can type in your own rates, import them from CSV or use the example table. The adjustments use dated snapshots from the World Bank, Eurostat, the US Bureau of Labor Statistics and the European Central Bank.

*The result is an indicative estimate. Country factors are economy-wide construction price levels, not project quotations.*

## Site and surroundings

The simulation can show a construction site with a fence, crane, scaffolding, material storage and delivery truck. Search for an address, then drag and turn the building on the map, and the neighbouring streets, green areas and buildings appear around it.

The site is an illustration, not a logistics plan. The ground is flat, and neighbouring buildings with no height on the map are drawn 7 m high. Erecting and removing the crane are activities in the schedule, so they can affect its duration.

## Exports

| Export | Format |
| --- | --- |
| Video | MP4 or WebM from 720p to 4K, with a moving or fixed camera, plus single frames (.zip) and pictures |
| Gantt chart | PNG, SVG, or PDF through the browser's print dialog |
| Model with schedule | A copy of your IFC file with the schedule added and the existing content unchanged |
| Schedule | JSON, CSV, Microsoft Project XML, Graphviz DOT |
| Report | A printable page with the schedule, critical path, cost, pictures, assumptions and data sources |
| Project | A .zip with the project, IFC file, schedule files and a manifest |

### Browser support

| Browser | Status |
| --- | --- |
| Chrome (desktop) | Tested, including MP4 video |
| Edge (desktop) | Tested, including MP4 video |
| Firefox, Safari, phones | Not tested |

Video export uses WebCodecs to draw every frame exactly. Browsers without it record the animation in real time instead, usually as WebM. The 4D simulation needs WebGL 2.

## IFC entities

| | Read | Written to the copy |
| --- | --- | --- |
| Tasks and dates | `IfcTask`, `IfcTaskTime`; in IFC2x3, `IfcScheduleTimeControl` | Same |
| Links | `IfcRelSequence`, `IfcLagTime` | Same |
| Structure | `IfcWorkPlan`, `IfcWorkSchedule`, `IfcRelNests` | Same |
| Calendar | `IfcWorkCalendar`, `IfcWorkTime`, `IfcRecurrencePattern` | Same; in IFC2x3, as the property set `BIM2SIM_Calendar` |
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
- The support rule compares bounding boxes. It is not a structural analysis, and it can miss hangers or link elements that only touch, so review the links.
- Levelling is a heuristic and does not guarantee the shortest duration.
- If the file already has a schedule, the exported copy contains both schedules.
- Crews and costs are not written to the IFC file.
- IFC4.3 infrastructure classes such as `IfcRoad` are not supported.
- Address search depends on free public map services. If one does not answer, the next is tried.
- Projects are kept in the browser's storage, and clearing site data deletes them. Export a project package as a backup.

## Run it locally

Serve the folder over HTTP. Opening `index.html` directly does not work, because browsers block WebAssembly on `file://`.

```bash
npx serve .
```

To change the code, edit the `.jsx` files in `assets/js/` and rebuild:

```bash
npm install
npm run build
```

The compiled files are committed, so GitHub Pages needs no build step.

| Folder | Content |
| --- | --- |
| `assets/js/core/` | Logic without a user interface: parsing, quantities, activities, scheduling, cost, exports |
| `assets/js/viewer/` | The three.js code for the model, playback, construction site and video |
| `assets/js/ui/` | React components, one file per module |
| `assets/data/` | Dated cost indices and country outlines |
| `scripts/` | Scripts for the build, sample model and cost data |

Each source file starts with a comment that says what it does and what it cannot do.

The unit and browser tests are not part of this repository, so `npm test` does not work in a clone.

## Changes from BIM2REUSE

BIM2SIM is derived from [BIM2REUSE](https://github.com/isaddiq/BIM2Reuse), by the same author.

- **Kept:** the IFC loader, viewer, floor plans, project storage and quantities.
- **Reworked:** the dependency engine of the deconstruction planner now works in construction order.
- **New:** activities, Gantt chart, calendar, levelling, cost, 4D simulation, site context, and schedule and video exports.
- **Removed:** material bank, passports, reuse matching, carbon and the building survey.

BIM2REUSE projects cannot be opened, but you can import their IFC files.

## Citation

Use the data in [CITATION.cff](CITATION.cff), or "Cite this repository" on GitHub.

## Licence

BIM2SIM is released under the [MIT Licence](LICENSE), which also covers the two sample models in `assets/ifc/`.
