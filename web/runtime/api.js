/** The object every simulation receives: `export default function (sim) { … }`.
 *  See docs/SIMULATION-PACKS.md for the guide and docs/simulatorium.d.ts for the types. */
import { h } from './dom.js';
import { buildUi } from './ui.js';
import { createGuide } from './guide.js';
import { applyTheme, themeColors, themeOf } from './themes.js';

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function createSim(boot, post) {
  const root = document.getElementById('sim-root');
  const stage = h('div.sim-stage');
  root.append(stage);
  const handlers = new Map();
  const fire = (name, data) => { for (const f of [...(handlers.get(name) || [])]) { try { f(data); } catch (e) { fail(e); } } };
  const norm = (p) => String(p).replace(/^\.?\//, '');
  const saved = {};
  for (const [k, v] of Object.entries(boot.saved || {})) { try { saved[k] = JSON.parse(v); } catch { /* ignore a damaged value */ } }

  let settings = { ...boot.settings };
  let theme = boot.theme || themeOf(settings.theme);
  let colors = themeColors(theme);
  applyTheme(document.documentElement, theme, settings.textScale || 1);
  let scene = boot.scene || null;

  // ---------------------------------------------------------------- errors
  let failed = false;
  function fail(err) {
    const message = String((err && (err.stack || err.message)) || err).slice(0, 4000);
    console.error(err);
    post({ t: 'error', message });
    if (failed) return;
    failed = true;
    stage.append(h('div.sim-error', { role: 'alert' }, h('div', h('h3', 'This simulation has stopped'), h('p.muted', 'It reported an error. Restart it to try again.'), h('pre', message), h('button.primary', { onclick: () => post({ t: 'restart' }) }, 'Restart'))));
  }
  addEventListener('error', (e) => fail(e.error || e.message));
  addEventListener('unhandledrejection', (e) => fail(e.reason));

  // ---------------------------------------------------------------- frame loop
  const loops = [];
  let last = 0, paused = false, external = false, raf = 0;
  function tick(time) {
    const now = time ?? performance.now();
    let dt = last ? (now - last) / 1000 : 0;
    last = now;
    if (dt > 0.1) dt = 0.1; // a slow frame, or the page was in the background
    if (paused || failed) return;
    for (const f of loops.slice()) { try { f(dt, now / 1000); } catch (e) { fail(e); return; } }
  }
  const frame = (time) => { raf = 0; if (external) return; tick(time); schedule(); };
  const schedule = () => { if (!raf && !external && loops.length) raf = requestAnimationFrame(frame); };
  document.addEventListener('visibilitychange', () => { last = 0; fire(document.hidden ? 'pause' : 'resume'); });

  // ---------------------------------------------------------------- status line and toasts
  const over = {};
  const overlay = (pos) => over[pos] || (over[pos] = stage.appendChild(h(`div.sim-over.${pos}`)));
  let statusEl = null;
  const toasts = h('div.sim-toasts', { 'aria-live': 'polite' });
  stage.append(toasts);

  // ---------------------------------------------------------------- sound
  let ac = null, master = null;
  const volume = () => (settings.sound === false ? 0 : Math.max(0, Math.min(1, settings.volume ?? 0.6)));
  function audio() {
    if (!ac) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return null;
      ac = new AC(); master = ac.createGain(); master.gain.value = volume(); master.connect(ac.destination);
    }
    return { ctx: ac, out: master };
  }
  const wake = () => { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); };
  const TONES = { click: [660, 0.04, 'square', 0.08], ok: [880, 0.14, 'sine', 0.16], error: [180, 0.22, 'sawtooth', 0.14], alarm: [740, 0.32, 'square', 0.12], tick: [1200, 0.02, 'square', 0.05] };
  function beep(kind = 'click') {
    const a = audio(); if (!a || volume() === 0) return;
    const [f, d, type, g] = TONES[kind] || TONES.click, t = a.ctx.currentTime;
    const o = a.ctx.createOscillator(), gn = a.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (kind === 'ok') o.frequency.setValueAtTime(f * 1.5, t + d / 2);
    gn.gain.setValueAtTime(g, t); gn.gain.exponentialRampToValueAtTime(0.0008, t + d);
    o.connect(gn).connect(a.out); o.start(t); o.stop(t + d + 0.02);
  }

  if (boot.kiosk) addEventListener('contextmenu', (e) => { if (!(e.target instanceof Element && e.target.closest('input, textarea'))) e.preventDefault(); });
  // ---------------------------------------------------------------- keys and activity
  const keys = new Set();
  let lastActive = 0;
  const active = () => { const now = performance.now(); if (now - lastActive > 1000) { lastActive = now; post({ t: 'activity' }); } };
  addEventListener('keydown', (e) => {
    active(); wake();
    if (TYPING.has(e.target.tagName) || e.target.isContentEditable) return;
    keys.add(e.code);
    if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'PageUp' || e.code === 'PageDown') e.preventDefault();
    if (e.code === 'Escape') post({ t: 'escape' });
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'touchstart']) addEventListener(ev, () => { active(); if (ev !== 'pointermove') wake(); }, { passive: true, capture: true });

  // ---------------------------------------------------------------- files of the simulation
  function asset(path) {
    const p = norm(path);
    if (boot.mode === 'blob') { const u = boot.urls[p]; if (!u) throw new Error(`There is no file "${path}" in this simulation`); return u; }
    return new URL(p, boot.base).href;
  }
  async function load(path) { const r = await fetch(asset(path)); if (!r.ok) throw new Error(`Could not read "${path}" (${r.status})`); return r; }

  const sim = {
    /** the pack API version */
    api: 1,
    manifest: boot.manifest,
    /** true when the simulation runs in the Player (one simulation, kiosk) rather than the portal */
    player: !!boot.player,
    kiosk: !!boot.kiosk,
    root, stage,
    get scene() { return scene; },
    /** tell the app which scene (variant) is showing, so that links and the Player can reopen it */
    setScene(id) { scene = id || null; post({ t: 'scene', id: scene }); },
    get settings() { return { ...settings }; },
    /** the current colours: bg, stage, panel, card, line, ink, muted, accent, good, warn, bad, info, series[] and fonts */
    get theme() { return colors; },
    get paused() { return paused; },
    keys,
    /** listen for 'pause', 'resume', 'theme', 'settings', 'command'. Returns a function that stops listening. */
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); return () => handlers.get(name).delete(fn); },
    /** a URL for a file of this simulation: use it for <img>, fetch(), loaders, Audio, Worker … */
    asset,
    text: async (path) => (await load(path)).text(),
    json: async (path) => (await load(path)).json(),
    bytes: async (path) => new Uint8Array(await (await load(path)).arrayBuffer()),
    /** A canvas filling the stage (or opts.parent), sharp on high-density screens. Draw in CSS pixels. */
    canvas(opts = {}) {
      const parent = opts.parent || stage;
      const c = h('canvas', { tabIndex: opts.focusable ? 0 : undefined });
      if (parent !== stage) Object.assign(c.style, { display: 'block', width: '100%', height: '100%', touchAction: opts.touchAction || 'none' });
      parent.append(c);
      const ctx = c.getContext(opts.context || '2d', opts.attributes);
      const fns = [];
      const view = { canvas: c, ctx, width: 0, height: 0, dpr: 1, onResize(fn) { fns.push(fn); if (view.width) fn(view); return view; } };
      const fit = () => {
        const r = parent.getBoundingClientRect(), dpr = Math.min(opts.maxDpr || 2, devicePixelRatio || 1);
        const w = Math.max(1, Math.round(r.width)), hh = Math.max(1, Math.round(r.height));
        if (w === view.width && hh === view.height && dpr === view.dpr) return;
        c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr);
        Object.assign(view, { width: w, height: hh, dpr });
        if (ctx && ctx.setTransform) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        for (const f of fns) { try { f(view); } catch (e) { fail(e); } }
      };
      new ResizeObserver(fit).observe(parent);
      fit();
      return view;
    },
    /** Call fn(dt, t) every frame; dt is in seconds and never more than 0.1. Returns a function that stops it. */
    loop(fn) { loops.push(fn); schedule(); return () => { const i = loops.indexOf(fn); if (i >= 0) loops.splice(i, 1); }; },
    /** small values kept on this device for this simulation (JSON, 512 KB in all) */
    store: {
      get(key, fallback = null) { return key in saved ? structuredClone(saved[key]) : fallback; },
      set(key, value) { saved[key] = structuredClone(value); post({ t: 'store', key: String(key), value: JSON.stringify(value) }); },
      remove(key) { delete saved[key]; post({ t: 'store', key: String(key), value: null }); },
    },
    /** a line of text at the top of the stage, e.g. 'Loading model…'; an empty string hides it */
    status(text) { if (!statusEl) statusEl = overlay('tc').appendChild(h('div.sim-status', { role: 'status' })); statusEl.textContent = text || ''; },
    /** a short message that fades after a few seconds; kind is 'good', 'warn' or 'bad' */
    toast(text, kind = '', seconds = 4) {
      const el = h('div.sim-toast' + (kind ? '.' + kind : ''), text);
      toasts.append(el); while (toasts.children.length > 3) toasts.firstChild.remove();
      setTimeout(() => el.remove(), seconds * 1000);
    },
    /** text shown beside the simulation's name in the app's title bar */
    title(text) { post({ t: 'title', text: String(text || '').slice(0, 80) }); },
    /** the shared AudioContext and the output node that follows the app's volume: { ctx, out } (or null) */
    audio,
    /** one of the app's small sounds: 'click', 'ok', 'error', 'alarm', 'tick' */
    beep,
    /** leave the simulation (the portal goes back to the catalogue; the Player ignores it) */
    exit() { post({ t: 'exit' }); },
    restart() { post({ t: 'restart' }); },
    /** stop with a message, as an uncaught error would */
    fail,
    // used by three-kit.js: the renderer's animation loop drives the simulation, so that it also runs in VR
    _external(on) { external = on; last = 0; if (!on) schedule(); },
    _tick: tick,
    _overlay: overlay,
    _post: post,
  };
  sim.ui = buildUi(sim, root, stage, overlay);
  /** guided experiments: sim.guide({ intro, experiments: [{ id, title, steps: [{ text, done }] }] }) */
  sim.guide = (def) => createGuide(sim, def, overlay('bl'));
  /** three.js, set up: const kit = await sim.three({ controls: 'orbit', xr: true }) */
  sim.three = async (opts) => (await import('./three-kit.js')).createThree(sim, opts || {});

  // messages from the app
  sim._receive = (d) => {
    if (d.t === 'event') {
      if (d.name === 'pause') { paused = true; fire('pause'); }
      else if (d.name === 'resume') { paused = false; last = 0; fire('resume'); }
      else if (d.name === 'settings') {
        settings = { ...settings, ...d.data.settings };
        if (d.data.theme) { theme = d.data.theme; colors = themeColors(theme); }
        applyTheme(document.documentElement, theme, settings.textScale || 1);
        if (master) master.gain.value = volume();
        fire('settings', sim.settings); fire('theme', colors);
      }
    } else if (d.t === 'command') fire('command', d.name);
  };
  return sim;
}
