// Compile every .jsx module to its own IIFE under assets/js/compiled/.
// The compiled files are committed so GitHub Pages serves the site with no build step.
// SOURCES is also the load order in index.html (tests/unit/build.test.mjs checks they match).
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const SOURCES = [
  'core/schema.jsx',
  'core/ifcloader.jsx',
  'core/spatial.jsx',
  'core/plan.jsx',
  'core/zip.jsx',
  'core/text.jsx',
  'core/step.jsx',
  'core/scheduleimport.jsx',
  'core/registry.jsx',
  'core/project.jsx',
  'core/modelstats.jsx',
  'core/quantities.jsx',
  'core/takeoff.jsx',
  'core/sequencing.jsx',
  'core/calendar.jsx',
  'core/levelling.jsx',
  'core/activities.jsx',
  'core/autoplan.jsx',
  'core/cost.jsx',
  'core/simulation.jsx',
  'core/videoplan.jsx',
  'core/site.jsx',
  'core/mvt.jsx',
  'core/place.jsx',
  'core/scheduleexport.jsx',
  'core/ifcexport.jsx',
  'core/ganttlayout.jsx',
  'core/reports.jsx',
  'viewer/viewer.jsx',
  'viewer/viewcube.jsx',
  'viewer/playback.jsx',
  'ui/icons.jsx',
  'ui/panels.jsx',
  'ui/controls.jsx',
  'ui/planview.jsx',
  'ui/workspace.jsx',
  'ui/datatable.jsx',
  'ui/quantitiesui.jsx',
  'ui/reportsui.jsx',
  'ui/scheduleui.jsx',
  'ui/costui.jsx',
  'ui/ganttui.jsx',
  'ui/planningui.jsx',
  'ui/exportui.jsx',
  'ui/placeui.jsx',
  'ui/simulationui.jsx',
  'ui/modules.jsx',
  'ui/projectui.jsx',
  'app.jsx',
];

// Compiled too, but loaded only when a visitor uses them (loadLazy in ui/controls.jsx).
export const LAZY = [
  'viewer/sitescene.jsx',
  'viewer/videoexport.jsx',
  'ui/videoui.jsx',
];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const js = path.join(root, 'assets', 'js');

export async function compile({ outdir = path.join(js, 'compiled') } = {}) {
  await build({
    entryPoints: [...SOURCES, ...LAZY].map(s => path.join(js, s)),
    outbase: js,
    outdir,
    format: 'iife',
    target: 'es2018',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    logLevel: 'warning',
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  compile().then(() => console.log(`Compiled ${SOURCES.length + LAZY.length} modules to assets/js/compiled/`), err => { console.error(err.message || err); process.exit(1); });
}
