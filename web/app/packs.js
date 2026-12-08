/** Simulation packs: reading, checking, installing, removing and exporting them.
 *  A pack is a .simpack (a zip) or a folder holding simulation.json, the scripts and any other files. */
import { unzipSync, zipSync } from '../vendor/fflate/fflate.js';
import { checkManifest, checkFiles, PackError, PACK_LIMITS } from './manifest.js';
import { packDb } from './store.js';

const text = (b) => new TextDecoder().decode(b);
const IMG = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const ext = (p) => (p.split('.').pop() || '').toLowerCase();

/** remove one enclosing folder ("my-pack/simulation.json" → "simulation.json") and junk files */
function tidy(files) {
  let keys = Object.keys(files).filter((k) => !k.endsWith('/') && !/(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|\.git)(\/|$)/.test(k));
  if (!keys.includes('simulation.json')) {
    const hit = keys.find((k) => /^[^/]+\/simulation\.json$/.test(k));
    if (hit) { const prefix = hit.slice(0, hit.indexOf('/') + 1); keys = keys.filter((k) => k.startsWith(prefix)); return Object.fromEntries(keys.map((k) => [k.slice(prefix.length), files[k]])); }
  }
  return Object.fromEntries(keys.map((k) => [k, files[k]]));
}

/** Check a set of files ({ path: Uint8Array }) and describe the pack: { m, size, files, plate } */
export function inspect(rawFiles) {
  const files = tidy(rawFiles);
  if (!files['simulation.json']) throw new PackError('This is not a simulation pack: there is no simulation.json in it.');
  let raw;
  try { raw = JSON.parse(text(files['simulation.json'])); } catch (e) { throw new PackError('simulation.json is not valid JSON: ' + e.message); }
  const size = checkFiles(Object.entries(files).map(([p, b]) => [p, b.length]));
  const m = checkManifest(raw, (p) => p in files);
  let plate;
  if (m.plate) {
    if (files[m.plate].length > PACK_LIMITS.plate) throw new PackError(`The plate picture may be at most ${PACK_LIMITS.plate / 1024} KB.`);
    plate = { type: IMG[ext(m.plate)], data: files[m.plate] };
  }
  return { files, info: { m, size, files: Object.keys(files).length, added: Date.now() }, plate };
}
export function unzip(bytes) {
  try { return unzipSync(bytes); } catch (e) { throw new PackError('The file could not be opened as a zip archive (' + (e.message || e) + ').'); }
}
/** Install from the bytes of a .simpack/.zip. Returns the pack's info. */
export async function installZip(bytes) {
  const { files, info } = inspect(unzip(bytes));
  // store a tidy zip (no enclosing folder), uncompressed for speed: assets are mostly compressed already
  const zip = zipSync(files, { level: 0 });
  await packDb.put({ id: info.m.id, info, zip });
  return info;
}
/** Install from a folder picked with <input type="file" webkitdirectory>. */
export async function installFolder(fileList) {
  const files = {};
  for (const f of fileList) {
    const rel = (f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name;
    files[rel] = new Uint8Array(await f.arrayBuffer());
  }
  const { files: clean, info } = inspect(files);
  await packDb.put({ id: info.m.id, info, zip: zipSync(clean, { level: 0 }) });
  return info;
}
export const listPacks = () => packDb.list();
export const removePack = (id) => packDb.remove(id);
/** the files of an installed pack: { info, files } or null */
export async function loadPack(id) {
  const rec = await packDb.get(id);
  if (!rec) return null;
  return { info: rec.info, files: unzipSync(rec.zip) };
}
/** an object URL for the plate picture of an installed pack (or null) */
export function plateUrl(info, files) {
  const p = info.m.plate;
  if (!p || !files[p]) return null;
  return URL.createObjectURL(new Blob([files[p]], { type: IMG[ext(p)] || 'application/octet-stream' }));
}
/** the stored zip of an installed pack, to save as <id>.simpack */
export async function packZip(id) { const rec = await packDb.get(id); return rec ? rec.zip : null; }

/** Build a .simpack from a built-in simulation by fetching its listed files. */
export async function exportBuiltin(entry, onProgress) {
  const files = {};
  let done = 0;
  for (const f of entry.files) {
    const r = await fetch(entry.base + f.path);
    if (!r.ok) throw new Error(`Could not read ${f.path}`);
    files[f.path] = new Uint8Array(await r.arrayBuffer());
    if (onProgress) onProgress(++done, entry.files.length);
  }
  return zipSync(files, { level: 0 });
}
export { PackError };
