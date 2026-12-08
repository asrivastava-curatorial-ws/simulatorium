/** Starts a simulation inside its frame. The app (index.html or player.html) answers the frame's "hello"
 *  with a "boot" message; a frame opened on its own as sim.html?id=<id>&scene=<scene> boots itself. */
import { createSim } from './api.js';
import { themeOf, DEFAULT_SETTINGS } from './themes.js';

const host = window.parent !== window ? window.parent : null;
const KEY = 'simulatorium:';
const read = (k, fb) => { try { const v = localStorage.getItem(KEY + k); return v == null ? fb : JSON.parse(v); } catch { return fb; } };
const write = (k, v) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* storage is off or full */ } };

async function standalone() {
  const q = new URLSearchParams(location.search), id = q.get('id');
  if (!id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('Open this page as sim.html?id=<simulation id>');
  const base = new URL(`./sims/${id}/`, location.href).href;
  const r = await fetch(base + 'simulation.json');
  if (!r.ok) throw new Error(`There is no built-in simulation "${id}"`);
  const settings = { ...DEFAULT_SETTINGS, ...read('settings', {}) };
  if (q.get('theme')) settings.theme = q.get('theme');
  const manifest = await r.json();
  document.title = manifest.name || id;
  return { mode: 'url', base, manifest, settings, theme: themeOf(settings.theme), scene: q.get('scene'), saved: read('sim:' + id, {}), standalone: true, id };
}
function handshake() {
  return new Promise((resolve) => {
    const on = (e) => {
      if (e.source !== host || !e.data || e.data.sim !== 1 || e.data.t !== 'boot') return;
      removeEventListener('message', on); resolve(e.data);
    };
    addEventListener('message', on);
    host.postMessage({ sim: 1, t: 'hello' }, '*');
  });
}

let boot = globalThis.__SIM_BOOT__ || null;
let post;
try {
  if (!boot) boot = host ? await handshake() : await standalone();
  if (boot.standalone) {
    post = (m) => {
      if (m.t === 'store') { const all = read('sim:' + boot.id, {}); if (m.value == null) delete all[m.key]; else all[m.key] = m.value; write('sim:' + boot.id, all); }
      else if (m.t === 'restart') location.reload();
      else if (m.t === 'exit' && history.length > 1) history.back();
    };
  } else post = (m) => host.postMessage({ sim: 1, ...m }, '*');

  const sim = createSim(boot, post);
  globalThis.Simulatorium = sim;
  if (host) addEventListener('message', (e) => { if (e.source === host && e.data && e.data.sim === 1) sim._receive(e.data); });
  try {
    const entry = String(boot.manifest.entry || 'main.js').replace(/^\.?\//, '');
    const mod = await import(boot.mode === 'blob' ? '@pack/' + entry : new URL(entry, boot.base).href);
    const main = mod.default || mod.main;
    if (typeof main !== 'function') throw new Error(`"${entry}" must export a default function:  export default function (sim) { … }`);
    await main(sim);
    post({ t: 'ready' });
  } catch (e) { sim.fail(e); }
} catch (e) {
  const message = String((e && (e.stack || e.message)) || e);
  if (host) host.postMessage({ sim: 1, t: 'error', message }, '*');
  const box = document.createElement('pre');
  box.style.cssText = 'padding:24px;white-space:pre-wrap;color:#e2695e;font:14px monospace';
  box.textContent = message;
  document.body.append(box);
}
