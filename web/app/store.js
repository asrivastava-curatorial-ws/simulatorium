/** Settings and small saved values in localStorage (never throws), and installed packs in IndexedDB. */
import { DEFAULT_SETTINGS } from '../runtime/themes.js';

const KEY = 'simulatorium:';
export function read(key, fallback) {
  try { const v = localStorage.getItem(KEY + key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
}
export function write(key, value) {
  try { if (value === undefined) localStorage.removeItem(KEY + key); else localStorage.setItem(KEY + key, JSON.stringify(value)); return true; } catch { return false; }
}
export function getSettings() { return { ...DEFAULT_SETTINGS, ...read('settings', {}) }; }
export function setSettings(patch) { const s = { ...getSettings(), ...patch }; write('settings', s); return s; }
/** what a simulation saved with sim.store: an object of JSON strings */
export const simData = (key) => read('sim:' + key, {});
export function setSimData(key, all) { return write('sim:' + key, all); }
export function clearSimData() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY + 'sim:')) localStorage.removeItem(k); } catch { /* nothing to clear */ }
}

// ---- IndexedDB: one store, "packs", holding { id, info, zip } per installed pack. Falls back to memory.
const memory = new Map();
let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open('simulatorium', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('packs', { keyPath: 'id' });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  return dbPromise;
}
function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    if (!d) return resolve(undefined);
    const t = d.transaction('packs', mode), st = t.objectStore('packs');
    const req = fn(st);
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = t.onabort = () => reject(t.error || new Error('The pack store could not be written.'));
  }));
}
export const packDb = {
  /** false when packs can only be kept until the page is closed */
  async persistent() { return !!(await db()); },
  async list() { const rows = (await tx('readonly', (s) => s.getAll())) || [...memory.values()]; return rows.map((r) => r.info).sort((a, b) => a.m.name.localeCompare(b.m.name)); },
  async get(id) { return (await db()) ? tx('readonly', (s) => s.get(id)) : memory.get(id); },
  async put(rec) { if (await db()) await tx('readwrite', (s) => s.put(rec)); else memory.set(rec.id, rec); },
  async remove(id) { if (await db()) await tx('readwrite', (s) => s.delete(id)); else memory.delete(id); },
};
