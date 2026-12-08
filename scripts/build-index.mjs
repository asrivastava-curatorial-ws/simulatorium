#!/usr/bin/env node
/* Writes the generated lists the app reads at run time. Run it after adding or changing a simulation:
 *   web/sims/index.json        the built-in simulations, their manifests and files (in the order of web/sims/order.json)
 *   web/runtime/modules.json   the runtime's modules, for the sandboxed frame of installed packs
 *   web/docs/                  the pack guide and API types, so that the app can show them offline
 *   web/examples/              the example packs of packs/examples as .simpack files
 * `node scripts/build-index.mjs --check` exits with an error if any of them is out of date. */
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { checkManifest, checkFiles } from '../web/app/manifest.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
let stale = 0;
function put(path, data) {
  const file = join(root, path), buf = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data);
  if (existsSync(file) && readFileSync(file).equals(buf)) return;
  if (check) { console.error('out of date: ' + path); stale++; return; }
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, buf); console.log('wrote ' + path);
}
export function walk(dir, base = '') {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name), rel = base ? base + '/' + name : name;
    if (statSync(full).isDirectory()) out.push(...walk(full, rel)); else out.push(rel);
  }
  return out;
}
export function readPack(dir) {
  const files = walk(dir);
  const manifest = checkManifest(JSON.parse(readFileSync(join(dir, 'simulation.json'), 'utf8')), (p) => files.includes(p));
  const list = files.map((p) => ({ path: p, size: statSync(join(dir, p)).size }));
  checkFiles(list.map((f) => [f.path, f.size]));
  return { manifest, files: list, size: list.reduce((a, f) => a + f.size, 0) };
}

// ---- built-in simulations
const simsDir = join(root, 'web/sims');
const order = JSON.parse(readFileSync(join(simsDir, 'order.json'), 'utf8'));
const ids = readdirSync(simsDir).filter((d) => existsSync(join(simsDir, d, 'simulation.json')));
ids.sort((a, b) => (order.indexOf(a) < 0 ? 999 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 999 : order.indexOf(b)) || a.localeCompare(b));
const sims = [];
for (const id of ids) {
  try {
    const p = readPack(join(simsDir, id));
    if (p.manifest.id !== id) throw new Error(`the folder is "${id}" but simulation.json says "${p.manifest.id}"`);
    sims.push({ id, manifest: p.manifest, size: p.size, files: p.files });
  } catch (e) { console.error(`web/sims/${id}: ${e.message}`); process.exit(1); }
}
put('web/sims/index.json', JSON.stringify({ sims }) + '\n');

// ---- runtime modules
put('web/runtime/modules.json', JSON.stringify(readdirSync(join(root, 'web/runtime')).filter((f) => f.endsWith('.js') && f !== 'boot.js').sort()) + '\n');

// ---- documents shown inside the app
for (const f of ['SIMULATION-PACKS.md', 'simulatorium.d.ts']) if (existsSync(join(root, 'docs', f))) put('web/docs/' + f, readFileSync(join(root, 'docs', f)));

// ---- example packs
const exDir = join(root, 'packs/examples');
const packs = [];
if (existsSync(exDir)) {
  for (const id of readdirSync(exDir).sort()) {
    const dir = join(exDir, id);
    if (!existsSync(join(dir, 'simulation.json'))) continue;
    try {
      const p = readPack(dir);
      const files = Object.fromEntries(p.files.map((f) => [f.path, new Uint8Array(readFileSync(join(dir, f.path)))]));
      // a fixed date keeps the archive identical from one run to the next
      put(`web/examples/${p.manifest.id}.simpack`, zipSync(files, { level: 6, mtime: new Date('2026-01-01T00:00:00Z') }));
      packs.push(`${p.manifest.id}.simpack`);
    } catch (e) { console.error(`packs/examples/${id}: ${e.message}`); process.exit(1); }
  }
}
put('web/examples/index.json', JSON.stringify({ packs }) + '\n');
if (check && stale) { console.error('Run "npm run index".'); process.exit(1); }
console.log(`${sims.length} built-in simulations, ${packs.length} example packs.`);
