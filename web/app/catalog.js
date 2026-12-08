/** The catalogue: the built-in simulations (sims/index.json, written by scripts/build-index.mjs)
 *  and the packs installed on this device. */
import { listPacks, loadPack, plateUrl } from './packs.js';
import { CATEGORIES } from './manifest.js';

let builtins = null;
export async function loadBuiltins() {
  if (!builtins) {
    const r = await fetch('./sims/index.json');
    if (!r.ok) throw new Error('The list of simulations (sims/index.json) is missing. Run "npm run index".');
    const idx = await r.json();
    builtins = idx.sims.map((s) => {
      const base = new URL(`./sims/${s.id}/`, location.href).href;
      return { key: s.id, kind: 'builtin', id: s.id, m: s.manifest, base, files: s.files, size: s.size, plate: s.manifest.plate ? base + s.manifest.plate : null };
    });
  }
  return builtins;
}
const plates = new Map();
export async function loadInstalled() {
  const infos = await listPacks();
  const out = [];
  for (const info of infos) {
    const key = 'pack~' + info.m.id;
    if (info.m.plate && !plates.has(key + info.added)) {
      const rec = await loadPack(info.m.id);
      plates.set(key + info.added, rec ? plateUrl(info, rec.files) : null);
    }
    out.push({ key, kind: 'pack', id: info.m.id, m: info.m, size: info.size, fileCount: info.files, added: info.added, plate: plates.get(key + info.added) || null });
  }
  return out;
}
export async function loadCatalog() { return [...(await loadBuiltins()), ...(await loadInstalled())]; }
export async function findEntry(key) { return (await loadCatalog()).find((e) => e.key === key) || null; }
export const categoryLabel = (id) => (CATEGORIES.find((c) => c[0] === id) || [id, id])[1];
export const sceneOf = (entry, id) => (entry.m.scenes || []).find((s) => s.id === id) || null;
