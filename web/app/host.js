/** Runs a simulation in a frame and talks to it.
 *   - a built-in simulation runs in sim.html, loading its files by URL;
 *   - an installed pack runs in a sandboxed frame (opaque origin, no network) and receives its files in a message.
 *  Both see the same `sim` API (web/runtime). */
import { h } from '../runtime/dom.js';
import { themeOf } from '../runtime/themes.js';
import { rewriteImports } from './rewrite.js';
import { simData, setSimData } from './store.js';
import { PACK_LIMITS } from './manifest.js';

const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline' blob:; img-src blob: data:; media-src blob: data:; font-src blob: data:; connect-src blob: data:; worker-src blob:";
const VENDOR = {
  three: {
    root: 'vendor/three/', prefix: '@three/',
    files: ['three.module.js', 'three.core.js', 'addons/controls/OrbitControls.js', 'addons/loaders/GLTFLoader.js', 'addons/utils/BufferGeometryUtils.js', 'addons/utils/SkeletonUtils.js', 'addons/libs/meshopt_decoder.module.js'],
    alias: (p) => (p === 'three.module.js' ? ['three'] : p.startsWith('addons/') ? ['three/' + p] : []),
  },
  'astronomy-engine': { root: 'vendor/astronomy/', prefix: '@astronomy/', files: ['astronomy.js'], alias: () => ['astronomy-engine'] },
};
const FONTS = [['Gelasio', 400, 'normal', 'gelasio-400-normal'], ['Gelasio', 600, 'normal', 'gelasio-600-normal'], ['JetBrains Mono', 400, 'normal', 'jetbrains-mono-400-normal'], ['JetBrains Mono', 700, 'normal', 'jetbrains-mono-700-normal']];
const MODULE_TYPES = { json: 'application/json', css: 'text/css' };
const cache = new Map();
const once = (key, make) => { if (!cache.has(key)) cache.set(key, make().catch((e) => { cache.delete(key); throw e; })); return cache.get(key); };
const getText = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`Could not read ${url}`); return r.text(); };
const ext = (p) => (p.split('.').pop() || '').toLowerCase();

/** the document of the sandboxed frame: the runtime's styles and its start-up script, inline */
const sandboxDoc = () => once('doc', async () => {
  const [css, boot] = await Promise.all([getText('./runtime/runtime.css'), getText('./runtime/boot.js')]);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replace(/<\/style/gi, '<\\/style')}</style></head><body><div id="sim-root"></div><script>${boot.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
});
/** the runtime's own modules, rewritten to import each other as "simulatorium/<file>" */
const runtimeModules = () => once('runtime', async () => {
  const list = await (await fetch('./runtime/modules.json')).json();
  return Promise.all(list.map(async (file) => ({
    specs: file === 'index.js' ? ['simulatorium', 'simulatorium/index.js'] : ['simulatorium/' + file],
    code: rewriteImports(await getText('./runtime/' + file), file, 'simulatorium/').code,
  })));
});
const vendorModules = (name) => once('vendor:' + name, async () => {
  const v = VENDOR[name];
  return Promise.all(v.files.map(async (file) => ({ specs: [v.prefix + file, ...v.alias(file)], code: rewriteImports(await getText('./' + v.root + file), file, v.prefix).code })));
});
const fonts = () => once('fonts', async () => Promise.all(FONTS.map(async ([family, weight, style, file]) => {
  const r = await fetch(`./vendor/fonts/${file}.woff2`);
  return r.ok ? { family, weight, style, data: await r.arrayBuffer() } : null;
})).then((l) => l.filter(Boolean)));

/** the modules of a pack: every script, with relative imports rewritten to "@pack/<path>" */
function packModules(files) {
  const out = [], wanted = new Set();
  for (const [path, bytes] of Object.entries(files)) {
    if (!/\.m?js$/i.test(path)) continue;
    const { code, deps } = rewriteImports(new TextDecoder().decode(bytes), path, '@pack/');
    out.push({ specs: ['@pack/' + path], code });
    for (const d of deps) if (!/\.m?js$/i.test(d)) wanted.add(d);
  }
  for (const d of wanted) if (files[d] && MODULE_TYPES[ext(d)]) out.push({ specs: ['@pack/' + d], code: new TextDecoder().decode(files[d]), type: MODULE_TYPES[ext(d)] });
  return out;
}

/** Start a simulation inside `container`.
 *  entry: an item of the catalogue; for an installed pack, pass its files as opts.files ({ path: Uint8Array }).
 *  opts: { files, scene, settings, player, kiosk, on(type, data) } — `on` hears 'ready', 'error', 'title', 'scene',
 *        'exit', 'restart', 'activity', 'guide', 'xr' and 'escape'.
 *  Returns { frame, command(name), update(settings), pause(), resume(), destroy() }. */
export function mountSim(container, entry, opts = {}) {
  const sandboxed = entry.kind !== 'builtin';
  const frame = h('iframe.sim-frame', { title: entry.m.name, allow: 'xr-spatial-tracking; gamepad; autoplay; fullscreen' });
  if (sandboxed) frame.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
  const storeKey = entry.key;
  const emit = (type, data) => { try { opts.on && opts.on(type, data); } catch (e) { console.error(e); } };
  const post = (m, transfer) => frame.contentWindow && frame.contentWindow.postMessage({ sim: 1, ...m }, '*', transfer || []);
  let booted = false, dead = false;

  async function boot() {
    const settings = opts.settings;
    const base = { t: 'boot', manifest: entry.m, settings, theme: themeOf(settings.theme), scene: opts.scene || null, saved: simData(storeKey), player: !!opts.player, kiosk: !!opts.kiosk };
    if (!sandboxed) { post({ ...base, mode: 'url', base: entry.base }); return; }
    const modules = [...(await runtimeModules())];
    for (const lib of entry.m.uses || []) modules.push(...(await vendorModules(lib)));
    modules.push(...packModules(opts.files));
    // the frame gets copies of the files; the app keeps the originals for the next run
    const files = {}, transfer = [];
    for (const [path, b] of Object.entries(opts.files)) { const c = b.slice().buffer; files[path] = c; transfer.push(c); }
    const fontList = (await fonts()).map((f) => ({ ...f, data: f.data.slice(0) }));
    if (dead) return;
    post({ ...base, modules, files, fonts: fontList }, [...transfer, ...fontList.map((f) => f.data)]);
  }
  function onMessage(e) {
    if (e.source !== frame.contentWindow || !e.data || e.data.sim !== 1) return;
    const d = e.data;
    switch (d.t) {
      case 'hello': if (!booted) { booted = true; boot().catch((err) => emit('error', String(err.message || err))); } break;
      case 'ready': emit('ready'); break;
      case 'error': emit('error', String(d.message || 'Unknown error').slice(0, 4000)); break;
      case 'title': emit('title', typeof d.text === 'string' ? d.text.slice(0, 80) : ''); break;
      case 'scene': emit('scene', typeof d.id === 'string' ? d.id.slice(0, 40) : null); break;
      case 'xr': emit('xr', !!d.supported); break;
      case 'store': {
        if (typeof d.key !== 'string' || d.key.length > 80) break;
        const all = simData(storeKey);
        if (d.value == null) delete all[d.key]; else if (typeof d.value === 'string') all[d.key] = d.value;
        if (JSON.stringify(all).length <= PACK_LIMITS.saved) setSimData(storeKey, all);
        break;
      }
      case 'exit': case 'restart': case 'activity': case 'escape': case 'guide': emit(d.t); break;
    }
  }
  addEventListener('message', onMessage);
  container.append(frame);
  // set the address only now, so the frame's first message cannot arrive before we listen
  if (sandboxed) sandboxDoc().then((doc) => { if (!dead) frame.srcdoc = doc; }).catch((e) => emit('error', String(e.message || e)));
  else frame.src = './sim.html';

  return {
    frame,
    command(name) { post({ t: 'command', name }); },
    update(settings) { post({ t: 'event', name: 'settings', data: { settings, theme: themeOf(settings.theme) } }); },
    pause() { post({ t: 'event', name: 'pause' }); },
    resume() { post({ t: 'event', name: 'resume' }); },
    focus() { try { frame.focus(); } catch { /* not focusable yet */ } },
    destroy() { dead = true; removeEventListener('message', onMessage); frame.remove(); },
  };
}
