// Runs every browser test at the same time, each in its own Chrome, and prints the results one after the other.
//
//   node tests/browser/all.mjs          software rendering, works on every machine
//   GPU=1 node tests/browser/all.mjs    with the graphics card, much faster
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const queue = ['export', 'smoke', 'schedule', 'simulation', 'place'];
const at = Math.max(1, Math.min(queue.length, Math.floor(cpus().length / 2)));
let failed = 0;
const run = (name) => new Promise(resolve => {
  const p = spawn(process.execPath, [path.join(here, `${name}.mjs`)], { env: process.env });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.stderr.on('data', d => { out += d; });
  p.on('close', code => { if (code) failed++; console.log(`\n=== ${name} ===\n${out.trim()}`); resolve(); });
});
await Promise.all(Array.from({ length: at }, async () => { while (queue.length) await run(queue.shift()); }));
if (failed) { console.error(`\n${failed} browser test file(s) failed.`); process.exitCode = 1; }
