# Conversion audit: BIM2REUSE → BIM2SIM

Phase 0 of the conversion. It records what each file does today, what happens to it, and why. It describes the state before Phase 1; file names refer to that state. It also covers the two follow-up requests: automatic quantities with 5D cost, and the realistic animation with site context (section 5).

Performance before the conversion is recorded in [PERF.md](PERF.md).

- **Source:** `isaddiq/BIM2REUSE`, branch `main`, commit `e2b6625`. The full history is kept; the BIM2REUSE remote is named `upstream` and pushing to it is disabled.
- **Decisions:** **KEEP** (no functional change; comments or branding strings may change), **ADAPT** (kept, with functional changes or a new name), **REMOVE**.
- **References** were found by searching for every symbol a file exports, and for every asset by file name. Compiled output is left out because it mirrors the sources.

## 1. Baseline before any change

| Check | Result |
|---|---|
| `npm run build` | Passes, 36 modules |
| `npm test` | 76 of 76 pass |
| `npm run test:browser` | 92 of 95 pass |
| Compiled JavaScript (`assets/js/compiled`) | 1,030,393 bytes, of which 445,318 bytes are modules to be removed or replaced |

The three failing browser checks all follow the HiGHS matching run, which reached its 20 s limit without proving optimality on this machine:

1. "HiGHS solves the matching in a Web Worker and proves optimality"
2. "the combined report covers every module, with matching, carbon and deconstruction results"
3. "bank, requirements and the last run survive save and reopen"

The first is the time limit itself. The third shows the same "not proved optimal" status. The cause of the second was not investigated. All three test features that Phase 1 removes.

## 2. Findings that affect the plan

These were checked against the code or by running it.

| # | Finding | Evidence | Effect |
|---|---|---|---|
| F1 | The viewer has **no batched path**. Each element is one mesh with its own material, and changing any colour refreshes every material. | `viewer.jsx`: `_createMesh`, `setColorOverrides`, `_refreshAllMaterials` | Restyling every element each frame cuts the frame rate on `ResearchCentre.ifc` from about 190 to 87 fps, so playback needs a new path. Geometry is still never rebuilt. |
| F2 | web-ifc 0.0.35 can write `IfcTask` and `IfcTaskTime`, but its export **changed the file header from IFC4 to IFC2X3**. | Tested on `ResearchCentre.ifc`: two entities added, exported, reopened | Phase 8.3 cannot rely on `ExportFileAsIFC` alone. See decision D2. |
| F3 | `LargeBuilding.ifc` is small: 115 physical elements, 2 storeys, IFC2X3. `ResearchCentre.ifc` has 680 elements and 4 storeys. | Parsed with the existing loader | Frame rate on `LargeBuilding.ifc` says little about large models. See decision D4. |
| F4 | `ResearchCentre.ifc` contains circular-economy data: 676 `BIM2REUSE_ReuseSurvey` property sets. | Text search of the file | Conflicts with "no samples from the removed modules remain". See decision D1. |
| F5 | `mp4-muxer` and `webm-muxer` are MIT but deprecated. Their successor, Mediabunny, is **MPL-2.0**. | npm registry, 2026-12-23 | Mediabunny does not meet the MIT, BSD or Apache-2.0 rule. See decision D3. |
| F6 | Helpers that BIM2SIM needs are defined in files marked REMOVE. | Section 3 | They must be moved before those files are deleted. |
| F7 | BIM2KnowledgeGraph reads task dates from `IfcTaskTime` only, which does not exist in IFC2X3. | `studio/model.js`, `IfcTask` branch | For IFC2X3, Phase 2 must also read `IfcScheduleTimeControl` through `IfcRelAssignsTasks`. |
| F8 | three.js is loaded from unpkg by an ES module import **without an integrity hash**. React has one. | `index.html` | Vendor three.js in Phase 1 to meet the SRI rule. |
| F9 | The page loads a visitor counter from `flagcounter.com`, a third party that receives each visitor's IP address. | `index.html`, `#vc-popover` | No model data is sent, but it sits badly beside the privacy statement. See decision D5. |
| F10 | web-ifc 0.0.35 does not define some IFC4.3 infrastructure classes, for example `IfcRoad`. | `web-ifc-api-node.js` | IFC4.3 building models are in scope; infrastructure classes are a limitation to document. |
| F11 | Suggested dependencies have the status `suggested`, and only `confirmed` ones are used in the sequence. | `deconstruction.jsx`: `mergeSuggestions`, `analysePlan` | `auto` is a new status that does count in the schedule, so `analysePlan` changes its edge filter in Phase 3. |
| F12 | web-ifc itself is MPL-2.0. | npm registry | Allowed, since the licence rule covers new libraries. The README licence section should state it. |
| F13 | `BatchedMesh` in the current three.js (r160) has no colour per element. A later release (checked: r170) has `setColorAt`. | three.js builds | Either upgrade three.js or use the data-texture shader, which works with r160. Measure both, as asked. |
| F14 | The quantity code rejects an IFC volume that differs from the geometry by more than about 20%. It never computes area or length from the geometry. | `materials.jsx`: `elementQuantities` | The new take-off needs geometry-based area and length, a count fallback, and a flag at 5% that does not discard the value. |
| F15 | Only `LargeBuilding.ifc` has coordinates in `IfcSite` (Boston). `ResearchCentre.ifc` has none. | Text search of both files | The country often has to be picked by the user. |

## 3. Helpers to move before deleting

| Helper | Defined in | Needed by | New home |
|---|---|---|---|
| `escHtml` | `core/passports.jsx` | `core/reports.jsx` | `core/text.jsx` (new) |
| `parseCsv`, `csvObjects` | `core/bank.jsx` | Phase 2 CSV import | `core/text.jsx` |
| `csvCellPlain` | `core/materials.jsx` | `core/deconstruction.jsx` and all CSV exports | `core/text.jsx` |
| `ImportReportDialog`, `readTextFile` | `ui/bankui.jsx` | Phase 2 import dialog | `ui/controls.jsx` (new) |
| `BankField` | `ui/bankui.jsx` | Duration and crew fields | `ui/controls.jsx`, renamed `Field` |
| `NumField` | `ui/assessmentui.jsx` | Rule parameters | `ui/controls.jsx` |

`core/project.jsx`, `core/reports.jsx`, `ui/modules.jsx` and `app.jsx` also call survey functions (`createSurvey`, `normaliseSurvey`, `surveyFileRefs`, `surveyStats`, `buildSurveyModel`, `combineModels`). Those calls are deleted, not moved.

## 4. File decisions

Every source module is also listed in `index.html` and `scripts/build.mjs`, and every core module in `tests/unit/_load.mjs`. Those three references are not repeated below. "app" means `assets/js/app.jsx`.

### `assets/js/core`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `assessment.jsx` | Rule-based reuse screening | REMOVE | Circular-economy feature | `reports`, `assessmentui`, app; tests: deconstruction, passports, survey |
| `bank.jsx` | Material bank, CSV parser | REMOVE | Circular-economy feature. Move `parseCsv` and `csvObjects` first | `matching`, `carbon`, `survey`, `reports`, `bankui`, `matchingui`, app; tests: matching, survey |
| `carbon.jsx` | Carbon and cost scenarios | REMOVE | Its costs are per kg for reuse scenarios, so 5D cost gets a new `cost.jsx`. The CSV factor import with row errors is a useful pattern to follow | `matching`, `carbonui`, app; tests: carbon, deconstruction, survey |
| `deconstruction.jsx` | Dependency rules, stages, cycles, critical path, exports | ADAPT → `sequencing.jsx` | The engine BIM2SIM is built on; edges are reversed and extended in Phase 3 | `reports`, `deconstructionui`, app; tests: deconstruction, survey |
| `ifcloader.jsx` | Parses IFC with web-ifc: elements, geometry, relations, properties | ADAPT | Kept as the loader. Phase 2 needs access to the open model to read schedules; zones are not read today. One branded log line | `matchingui`, app; `_load.mjs` |
| `matching.jsx` | Reuse matching as an integer programme | REMOVE | Circular-economy feature | `reports`, `matchingui`, app; tests: carbon, deconstruction, matching, survey |
| `materials.jsx` | Quantities, materials, densities and mass with sources | ADAPT → `quantities.jsx` | Supplies quantities for durations and cost. Extended for the automatic take-off (F14). Drop `surveyQ`, `surveyDensity`, `surveyCategory`; relabel sources to the BIM2SIM provenance set | `assessment`, `bank`, `carbon`, `deconstruction`, `matching`, `passports`, `survey`, `bankui`, `carbonui`, `datatable`, `matchingui`, `materialsui`, `surveyui`, app; tests: deconstruction, materials, passports, survey |
| `modelstats.jsx` | Model counts and data readiness | ADAPT | Drop the survey counts | `deconstruction`, `matching`, `materials`, `bankui`, `matchingui`, `passportsui`, `surveyui`, app; tests: deconstruction, ifc, passports, survey |
| `passports.jsx` | Material passports and approval | REMOVE | Circular-economy feature. Move `escHtml` first | `assessment`, `carbon`, `matching`, `reports`, `bankui`, `passportsui`, `surveyui`, app; tests: deconstruction, passports, survey |
| `plan.jsx` | 2D floor plans cut from the geometry | KEEP | Used by the IFC Viewer | `planview`; test: ifc |
| `project.jsx` | Project format, packages, IndexedDB store | ADAPT | New `DB_NAME`, format name and version; drop surveys and evidence files; clear message for BIM2REUSE projects | `reports`, `bankui`, `modules`, `projectui`, `reportsui`, `surveyui`, app; tests: deconstruction, passports, project, survey, smoke |
| `registry.jsx` | Stable element identity by GlobalId | ADAPT | Identity scheme unchanged; drop the survey ID branch | `deconstruction`, `matching`, `materials`, `passports`, `bankui`, `deconstructionui`, `matchingui`, `passportsui`, app; tests: ifc, project, survey |
| `reports.jsx` | Combined report and module status figures | ADAPT | Drop removed sections; new sections in Phase 8.4 | `reportsui`, app; tests: deconstruction, survey |
| `schema.jsx` | IFC class catalogue, colours and groups | KEEP | Shared IFC knowledge; branding in a comment only | `ifcloader`, `modelstats`, `deconstruction`, `deconstructionui`, `modules`, `panels`, `surveyui`, `workspace`, `viewer`, app |
| `spatial.jsx` | Storeys, rooms, doors, stairs | KEEP | Storey elevations feed the storey rule | app; test: ifc |
| `survey.jsx` | Building survey (Workflow 2) and its model adapter | REMOVE | Buildings without BIM are out of scope | `assessment`, `passports`, `project`, `reports`, `bankui`, `modules`, `surveyui`, app; test: survey |
| `zip.jsx` | Zip reader and writer | KEEP | Project packages and the PNG sequence export | `project`; test: project |

### `assets/js/ui`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `assessmentui.jsx` | Reuse assessment screens | REMOVE | Circular-economy feature. Move `NumField` first | `matchingui`, app |
| `bankui.jsx` | Material bank screens and import dialog | REMOVE | Circular-economy feature. Move the shared controls first | `carbonui`, `deconstructionui`, `matchingui`, `surveyui`, app |
| `carbonui.jsx` | Carbon and cost page | REMOVE | Circular-economy feature | app |
| `datatable.jsx` | Virtualised sortable table | KEEP | Used by quantities, activities and dependency lists | `assessmentui`, `bankui`, `carbonui`, `deconstructionui`, `matchingui`, `materialsui`, `modules`, `passportsui`, `surveyui` |
| `deconstructionui.jsx` | Deconstruction planner screens | REMOVE | Replaced by the Sequencing, Gantt and Simulation modules. Its stage colours and playback are the reference for the first Sequencing view | app |
| `icons.jsx` | Inline SVG icons | ADAPT | Drop unused circular-economy icons, add schedule and playback icons | Every UI file, app |
| `matchingui.jsx` | Reuse matching screens | REMOVE | Circular-economy feature | app |
| `materialsui.jsx` | Material inventory screens | ADAPT → `quantitiesui.jsx` | Drop the Passport and Reuse columns and the `passportOf` and `assessmentOf` props; rename the exports | app |
| `modules.jsx` | Module list, start page, Overview, Settings | ADAPT | New module list and workflow; drop Workflow 2 and `SurveyDashboard` | `bankui`, `carbonui`, `matchingui`, `passportsui`, `projectui`, `reportsui`, `surveyui`, app |
| `panels.jsx` | Side panels, inspector, model checks, exports | ADAPT | Drop survey labels and checks; rename export files | Most UI files, app |
| `passportsui.jsx` | Passport studio | REMOVE | Circular-economy feature | app |
| `planview.jsx` | Interactive 2D floor plan | KEEP | IFC Viewer and zone drawing. The survey tracing tools are in `surveyui.jsx`, not here | app |
| `projectui.jsx` | Project title, dialogs, export menu, help | ADAPT | Rewrite the help text and shortcuts; drop survey rows | `carbonui`, `deconstructionui`, `matchingui`, app |
| `reportsui.jsx` | Reports page and Overview module cards | ADAPT | Sections follow `reports.jsx` | `modules`, app |
| `surveyui.jsx` | Building survey workspace and plan tracing | REMOVE | Buildings without BIM are out of scope | app |
| `workspace.jsx` | Shared viewer workspace, search, layers, colour modes | ADAPT | Rename the screenshot file; drop the in-place survey update | `passportsui`, `surveyui`, app; test: smoke |

### `assets/js/viewer`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `viewcube.jsx` | Navigation cube | KEEP | No link to removed features | `workspace` |
| `viewer.jsx` | three.js engine: rendering, picking, section box, measuring | ADAPT | Drop `setPlacementMode`, `updateModel` and the `isSurvey` branch, used only by the survey. Phase 7 adds state updates for changed elements only (F1); Phase 8 adds offscreen rendering | `workspace`; test: smoke |

### `tests`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `unit/_load.mjs` | Loads the compiled core and parses samples in Node | ADAPT | Shorter core list | All unit tests, smoke |
| `unit/build.test.mjs` | Compiled files match sources; banned words | ADAPT | Extend the banned words to the removed features, so the clean-up stays checked | `scripts/build.mjs` (comment) |
| `unit/carbon.test.mjs` | Carbon and cost | REMOVE | Tests removed code | none |
| `unit/deconstruction.test.mjs` | Stages, cycles, critical path, suggestions, report | ADAPT → `sequencing.test.mjs` | Covers the engine that is kept; drop its passport, assessment, carbon and matching parts | none |
| `unit/ifc.test.mjs` | Parsing, registry, spatial index, summary | KEEP | Covers kept code only | none |
| `unit/matching.test.mjs` | Matching, bank and CSV parsing | REMOVE | Tests removed code. Move the CSV parsing test to `text.test.mjs` | none |
| `unit/materials.test.mjs` | Quantities, volumes, densities | ADAPT → `quantities.test.mjs` | Follows the module name | none |
| `unit/passports.test.mjs` | Passports and screening | REMOVE | Tests removed code | none |
| `unit/project.test.mjs` | Project format, packages, zip | ADAPT | New format name; add a test that BIM2REUSE projects are refused clearly | none |
| `unit/survey.test.mjs` | Building survey | REMOVE | Tests removed code | none |
| `unit/vendor.test.mjs` | Vendored HiGHS matches npm | REMOVE | HiGHS is removed. The same check returns for vendored three.js and the muxers | `vendor/highs/README.md` |
| `browser/chrome.mjs` | Finds an installed browser | KEEP | Harness | smoke, `render-icons.mjs`, `render-og.mjs` |
| `browser/smoke.mjs` | Browser test of the whole app; README screenshots | ADAPT | Keep the harness and the viewer and project checks; drop checks of removed modules | `package.json`, `render-og.mjs` (comment) |
| `fixtures/LargeBuilding.ifc` | IFC2X3 test model | KEEP | Required by the plan. Small despite its name (F3) | tests: deconstruction, ifc, materials, passports |
| `fixtures/LICENSE-LargeBuilding.txt` | Licence of that model | KEEP | Must travel with the model | none |

### `scripts`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `build.mjs` | Compiles each module with esbuild | ADAPT | New source list | `package.json`, `index.html` (comment), test: build |
| `measure-perf.mjs` | Measures load time, script size and frame rate | KEEP | New in Phase 0; needed for the before and after numbers | none (run by hand) |
| `render-icons.mjs` | Renders PNG icons from the mark | ADAPT | New mark file name | none (run by hand) |
| `render-og.mjs` | Renders the social preview image | ADAPT | New wordmark and text | none (run by hand) |

### `assets/samples`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `demo-survey.bim2reuse.zip` | Demo building survey | REMOVE | Removed feature | app, README, test: survey |
| `research-centre-bank.csv` | Example stock | REMOVE | Removed feature | `bankui`, README |
| `research-centre-carbon-factors.csv` | Example carbon factors | REMOVE | Removed feature | `carbonui`, README |
| `research-centre-requirements.csv` | Example requirements | REMOVE | Removed feature | `matchingui`, README |
| `survey-example-inventory.csv` | Example survey inventory | REMOVE | Removed feature | `surveyui`, README, test: survey |

### `assets/ifc`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `ResearchCentre.ifc` | Bundled sample, IFC4 | ADAPT | Required by the plan, but holds 676 reuse survey property sets (F4, D1) | app; tests: ifc, materials, passports, project, survey |

### `assets/images`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `og-image.png` | Social preview | ADAPT | Regenerate with BIM2SIM branding | `index.html`, `sitemap.xml`, `render-og.mjs` |
| `readme/assessment.webp` | README screenshot | REMOVE | Shows a removed module | README, smoke |
| `readme/bank.webp` | README screenshot | REMOVE | Shows a removed module | README, smoke |
| `readme/carbon.webp` | README screenshot | REMOVE | Shows a removed module | README, smoke |
| `readme/deconstruction.webp` | README screenshot | REMOVE | Shows a removed module | README, smoke |
| `readme/demo-survey.webp` | README screenshot | REMOVE | Shows a removed module | README, smoke |
| `readme/matching.webp` | README screenshot | REMOVE | Shows a removed module | README, smoke |
| `readme/materials.webp` | README screenshot | REMOVE | Old branding and columns; retaken in Phase 9 | README, smoke |
| `readme/overview.webp` | README screenshot | REMOVE | Old branding; retaken in Phase 9 | README, smoke |
| `readme/overview-dark.webp` | README screenshot | REMOVE | Old branding; retaken in Phase 9 | README, smoke |
| `readme/passport.webp` | README screenshot | REMOVE | Shows a removed module | README, smoke |
| `readme/reports.webp` | README screenshot | REMOVE | Old branding; retaken in Phase 9 | README, smoke |
| `readme/research-centre-dark.webp` | Picture of the sample | REMOVE | Not referenced anywhere | none |
| `readme/research-centre-light.webp` | Picture of the sample | REMOVE | Not referenced anywhere | none |
| `readme/start.webp` | Screenshot | REMOVE | Old branding; retaken in Phase 9 | smoke |
| `readme/survey.webp` | README screenshot | REMOVE | Shows a removed module | README, smoke |
| `readme/viewer.webp` | README screenshot | REMOVE | Old branding; retaken before the social image is rendered | README, smoke, `render-og.mjs` |

### `assets/logos`

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `bim2reuse-mark.svg` | App mark | REMOVE | Replaced by `bim2sim-mark.svg` | app, `index.html`, `render-icons.mjs` |
| `bim2reuse-wordmark-dark.svg` | README wordmark | REMOVE | Replaced by a BIM2SIM wordmark | README |
| `bim2reuse-wordmark-light.svg` | README wordmark | REMOVE | Replaced by a BIM2SIM wordmark | README, `render-og.mjs` |
| `apple-touch-icon.png` | iOS icon | ADAPT | Render again from the new mark | `index.html`, `render-icons.mjs` |
| `icon-192.png` | App icon | ADAPT | Render again from the new mark | `index.html`, `site.webmanifest`, `render-icons.mjs` |
| `icon-512.png` | App icon | ADAPT | Render again from the new mark | `site.webmanifest`, `render-icons.mjs` |
| `icon-maskable-512.png` | App icon | ADAPT | Render again from the new mark | `site.webmanifest`, `render-icons.mjs` |
| `ifc-logo.png` | IFC logo | REMOVE | Not referenced anywhere | none |

### Other files (outside the folders requested)

| File | Current purpose | Decision | Reason | Referenced by |
|---|---|---|---|---|
| `assets/js/app.jsx` | Application shell, project state, module switching | ADAPT | Drop removed state and modes; rename the four `bim2reuse-*` localStorage keys | `index.html`, `build.mjs` |
| `assets/js/workers/optimizer.js` | Runs HiGHS in a worker | REMOVE | Only matching uses it; the levelling method in Phase 4 needs no solver | `matchingui`; tests: build, vendor |
| `assets/vendor/highs/*` | HiGHS solver, about 4 MB | REMOVE | As above; also drop the `highs` devDependency | `optimizer.js`, test: vendor, README |
| `assets/js/ifc-loader-bundle.js`, `assets/js/web-ifc-0.0.35/*` | IFC parser and its WASM | KEEP | Current stack | `index.html`, `ifcloader` |
| `assets/js/compiled/*` | Build output | ADAPT | Regenerated; files of removed modules deleted | `index.html`, `_load.mjs` |
| `assets/css/main.css` | All styles | ADAPT | New accent colour; drop the styles of removed modules | `index.html` |
| `assets/icons/flaticon/*` | PNG icons | REMOVE | The app never loads them; it uses `icons.jsx` | their own `ATTRIBUTION.md`, README |
| `index.html` | Entry page, metadata, script list | ADAPT | Rebrand, new script list, vendored three.js, theme storage key | none |
| `package.json`, `package-lock.json` | Package metadata | ADAPT | New name, description and links; drop `highs` | npm, CI |
| `site.webmanifest`, `sitemap.xml` | Install and search metadata | ADAPT | Rebrand | `index.html`, test: build |
| `README.md` | Documentation | ADAPT | Short interim version in Phase 1, full version in Phase 9 | none |
| `.github/workflows/ci.yml` | Tests on push | KEEP | Still valid | none |
| `LICENSE`, `.nojekyll`, `.gitignore` | Licence and repository settings | KEEP | MIT stays | none |

## 5. Follow-up requests

### Where the work goes

| Request | Phase | New files |
|---|---|---|
| Automatic quantity take-off | New step after Phase 1, because durations and cost depend on it | extends `quantities.jsx`, `quantitiesui.jsx` |
| Unit rates, country factor, escalation, currency | After Phase 4, once activities exist | `core/cost.jsx`, `ui/costui.jsx`, `assets/data/*.json`, a refresh script |
| 5D overlay, cost S-curve, colour by cost | Phase 7 | part of the simulation |
| Smooth animation | Phase 7, built into the playback from the start | `viewer/playback.jsx` |
| Crane, road and site, scaffolding | After Phase 7, in the priority order given | `viewer/sitecontext.jsx`, loaded on demand |
| Cost and site layers in exports | Phase 8 | part of the exports |

### Data sources, tested 2026-12-23

"Browser access" means the response allowed requests from another website (CORS).

| Source | Browser access without a key | Result |
|---|---|---|
| World Bank ICP 2021 (source 90) | **No** | The construction price level index exists (series `1501200`, classification `PX.WL`, World = 100). Germany returned 211.8 for 2021. The data response has no CORS header, and uncached requests took longer than 15 s. Ship a dated snapshot with a refresh script, and record the data licence in it |
| Eurostat `sts_copi_q`, `sts_copi_a` | Yes | Covers **new residential buildings** only, so it is an approximation for other types. Germany, Norway and Switzerland returned values; Iceland and Liechtenstein returned none |
| US BLS producer price index | Yes, v1 and v2 | A test series returned November 2026, marked preliminary |
| Exchange rates: Frankfurter | Yes | Returned rates for 2026-12-22 |
| Exchange rates: ECB | Not confirmed | The server answered with a gateway timeout. Frankfurter is enough |
| DDC CWICR rate catalogue | Not applicable | Data is **CC BY-NC 4.0**. The non-commercial condition does not fit an MIT repository, so by your rule it is not bundled. Users can import it themselves |

### Points to settle in the design

- **Country factor.** The index compares countries, so each base rate needs its own country and price date. The factor is then the index of the project country divided by the index of the rate's country.
- **Exchange rates.** The price level index already contains 2021 market exchange rates. Currency conversion and escalation must be ordered so that exchange-rate changes are not counted twice. The method will be written down and tested with a worked example.
- **"Actual" cost.** The file and the schedule give actual dates, not actual spending. The actual curve will therefore be labelled as work done valued at planned rates.
- **Privacy.** Live requests (Eurostat, BLS, exchange rates) send only a country, series or currency code. The country is found from the `IfcSite` coordinates on the device, with bundled country outlines. No coordinates are sent. The privacy text must say that these requests happen.
- **Look of work in progress.** The first brief asks for semi-transparent elements in the trade colour, the follow-up for build effects. The Basic level will use the first, Construction and Full the second.
- **Scope statement.** Temporary works stay out of scope for planning. The crane and scaffolding are labelled as illustrations.

## 6. Decisions

All recommendations below were approved on 2026-12-23. D5 was reversed later that day: the counter is back at the owner's request, in Settings, and the privacy texts name it.

| # | Question | Recommendation |
|---|---|---|
| D1 | What to do with the reuse data inside `ResearchCentre.ifc`? | Remove the `BIM2REUSE_ReuseSurvey` property sets with an IfcOpenShell script kept in `scripts/`, and rename the "BIM2REUSE" labels. Geometry, GlobalIds and quantities stay the same. |
| D2 | How to write the schedule back to IFC, given F2? | Add the new entities as text to a copy of the original file, so its header and every existing line stay unchanged. Then reopen the copy with web-ifc for the round-trip test. This departs from "written with web-ifc". |
| D3 | Which video muxer? | Vendor `mp4-muxer` 5.2.2 and `webm-muxer` 5.1.4 (MIT). They are deprecated, so they will get no fixes. Mediabunny is maintained, but needs the licence rule relaxed to allow MPL-2.0. |
| D4 | How to measure performance on a large model, given F3? | Report `LargeBuilding.ifc` as asked, and also measure a generated model of several thousand elements. |
| D5 | Keep the visitor counter? | Remove it, so the page sends no visitor data to a counter service. |
| D6 | Should the crane's erection and removal activities change the project duration? | Yes, because you asked for them to be editable like any other. They are added when the schedule is generated, with source `auto-default`. Hiding the crane in 3D will not change the schedule. |
