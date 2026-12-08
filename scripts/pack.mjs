#!/usr/bin/env node
/* Tools for people who write simulation packs.
 *   node scripts/pack.mjs new <id> ["Name"]      copy the starter pack to packs/<id>
 *   node scripts/pack.mjs check <folder>         check simulation.json, the file list and every import
 *   node scripts/pack.mjs build <folder> [--out FILE]   check, then write <id>-<version>.simpack (a zip)
 * A .simpack is added to the app under "Your simulations". While writing, use:  node scripts/serve.mjs --pack <folder> */
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync, mkdirSync, cpSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from '../web/vendor/fflate/fflate.js';
import { checkManifest, checkFiles, LIBRARIES, PackError } from '../web/app/manifest.js';
import { parse } from '../web/vendor/es-module-lexer/lexer.asm.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const walk = (dir, base = '') => readdirSync(dir).sort().flatMap((name) => { if (name.startsWith('.')) return []; const full = join(dir, name), rel = base ? base + '/' + name : name; return statSync(full).isDirectory() ? walk(full, rel) : [rel]; });
const runtime = () => new Set(JSON.parse(readFileSync(join(root, 'web/runtime/modules.json'), 'utf8')));

/** Check a pack folder. Returns { manifest, files, size, warnings } or throws a PackError that says what is wrong. */
export function checkPack(dir) {
  if (!existsSync(join(dir, 'simulation.json'))) throw new PackError(`There is no simulation.json in ${dir}.`);
  const files = walk(dir), has = (p) => files.includes(p), warnings = []; let raw;
  try { raw = JSON.parse(readFileSync(join(dir, 'simulation.json'), 'utf8')); } catch (e) { throw new PackError(`simulation.json is not valid JSON: ${e.message}`); }
  const manifest = checkManifest(raw, has), size = checkFiles(files.map((p) => [p, statSync(join(dir, p)).size])), mods = runtime(), uses = new Set(manifest.uses || []);
  for (const f of files.filter((p) => /\.m?js$/.test(p))) {
    const src = readFileSync(join(dir, f), 'utf8'); let imports;
    try { [imports] = parse(src, f); } catch (e) { throw new PackError(`${f}: this is not valid JavaScript module code: ${e.message || e}`); }
    for (const im of imports) { const spec = im.specifier; if (im.type === 'import-meta') continue; if (typeof spec !== 'string') { warnings.push(`${f}: an import() whose name is worked out while running cannot be checked.`); continue; }
      if (spec.startsWith('.')) { const parts = f.split('/').slice(0, -1); for (const s of spec.split('/')) { if (s === '..') { if (!parts.length) throw new PackError(`${f}: the import "${spec}" leaves the pack.`); parts.pop(); } else if (s !== '.' && s !== '') parts.push(s); } if (!has(parts.join('/'))) throw new PackError(`${f}: imports "${spec}", but ${parts.join('/')} is not in the pack.`); }
      else if (spec.startsWith('simulatorium/')) { if (!mods.has(spec.slice(13))) throw new PackError(`${f}: "${spec}" is not a module of the runtime. There are: ${[...mods].map((m) => 'simulatorium/' + m).join(', ')}.`); }
      else if (spec === 'three' || spec.startsWith('three/addons/')) { if (!uses.has('three')) throw new PackError(`${f}: imports "${spec}". Add "uses": ["three"] to simulation.json.`); if (spec !== 'three' && !existsSync(join(root, 'web/vendor/three/addons', spec.slice(13)))) throw new PackError(`${f}: the add-on "${spec}" is not shipped with the app. Shipped: ${walk(join(root, 'web/vendor/three/addons')).join(', ')}.`); }
      else if (LIBRARIES.includes(spec)) { if (!uses.has(spec)) throw new PackError(`${f}: imports "${spec}". Add it to "uses" in simulation.json.`); }
      else if (/^(https?:)?\/\//.test(spec)) throw new PackError(`${f}: imports "${spec}" from the network. A pack must carry everything it needs: installed packs run without network access.`);
      else throw new PackError(`${f}: imports "${spec}", which the app does not provide. Use a relative path to a file of the pack, a runtime module (simulatorium/…), or one of: ${LIBRARIES.join(', ')}.`); }
    if (f === manifest.entry && !/export\s+default\b/.test(src)) throw new PackError(`${f} must have a default export: export default function (sim) { … }`);
    if (/\b(fetch|XMLHttpRequest|WebSocket)\s*\(\s*['"`]https?:/.test(src)) warnings.push(`${f}: seems to contact the network. That fails for an installed pack; put the data in the pack and read it with sim.json() or sim.text().`);
    if (/\blocalStorage\b|\bindexedDB\b|document\.cookie/.test(src)) warnings.push(`${f}: uses browser storage, which an installed pack does not have. Use sim.store.get() and sim.store.set().`);
  }
  if (!manifest.science) warnings.push('There is no "science" page. Say what the model is, what it leaves out, and where its numbers come from.');
  if (!manifest.plate) warnings.push('There is no "plate" (the picture on the card): a 16:9 .svg, .webp or .png.');
  return { manifest, files, size, warnings };
}
/** the bytes of a .simpack for a checked pack folder */
export function zipPack(dir, files) { const tree = {}; for (const f of files) tree[f] = [new Uint8Array(readFileSync(join(dir, f))), { level: /\.(webp|png|jpe?g|glb|woff2|zip)$/i.test(f) ? 0 : 9, mtime: new Date('2026-01-01T00:00:00Z') }]; return zipSync(tree); }

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, a, b] = process.argv.slice(2), out = (() => { const i = process.argv.indexOf('--out'); return i > 0 ? process.argv[i + 1] : null; })();
  const usage = () => { console.log('usage:\n  node scripts/pack.mjs new <id> ["Name"]\n  node scripts/pack.mjs check <folder>\n  node scripts/pack.mjs build <folder> [--out FILE]'); process.exit(cmd ? 2 : 0); };
  try {
    if (cmd === 'new') { if (!a || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(a)) throw new PackError('Give an id of 2 to 40 lower-case letters, digits or dashes, for example: node scripts/pack.mjs new tide-pool "Tide Pool"');
      const dest = join(root, 'packs', a); if (existsSync(dest)) throw new PackError(`packs/${a} already exists.`); mkdirSync(dirname(dest), { recursive: true }); cpSync(join(root, 'packs/examples/starter'), dest, { recursive: true });
      const mf = join(dest, 'simulation.json'), m = JSON.parse(readFileSync(mf, 'utf8')); Object.assign(m, { id: a, name: b || a.replace(/(^|-)(\w)/g, (x, d, c) => (d ? ' ' : '') + c.toUpperCase()), author: 'Your name', blurb: 'One sentence that says what the visitor can do.', description: 'Two or three sentences for the page behind the card.', tags: ['Guided'] }); writeFileSync(mf, JSON.stringify(m, null, 2) + '\n');
      console.log(`Made packs/${a}. Next:\n  node scripts/serve.mjs --pack packs/${a}      (open the address it prints; edit the files; press Restart in the app)\n  node scripts/pack.mjs build packs/${a}        (when it is ready to share)`); }
    else if (cmd === 'check' || cmd === 'build') { if (!a) usage(); const dir = resolve(a), r = checkPack(dir);
      for (const w of r.warnings) console.log('note: ' + w);
      console.log(`${r.manifest.name} ${r.manifest.version} (${r.manifest.id}): ${r.files.length} files, ${(r.size / 1024).toFixed(0)} kB. The pack is in order.`);
      if (cmd === 'build') { const file = out || `${r.manifest.id}-${r.manifest.version}.simpack`, zip = zipPack(dir, r.files); writeFileSync(file, zip); console.log(`Wrote ${file} (${(zip.length / 1024).toFixed(0)} kB). Add it in the app under "Your simulations".`); } }
    else usage();
  } catch (e) { if (e instanceof PackError) { console.error('error: ' + e.message); process.exit(1); } throw e; }
}
