/** Simulatorium Player — plays one simulation and nothing else. Made for a kiosk or an exhibit station:
 *    player.html?sim=<id>[&scene=<id>][&kiosk=1][&idle=180][&attract=0][&chrome=0][&pin=1234]
 *    player.html?pack=<address of a .simpack>
 *  In the desktop app the same options come from the command line (see docs/PLAYER-AND-KIOSK.md).
 *  Without a simulation it asks which one this station should play and remembers the answer. */
import { h, clear, setTheme, toast, openDialog, closeDialogs, toggleFullscreen, scienceDialog, runSim, sizeText } from './shell.js';
import { getSettings, read, write } from './store.js';
import { loadCatalog, sceneOf } from './catalog.js';
import { inspect, unzip } from './packs.js';
import { native } from './native.js';
import { startOffline } from './offline.js';

const $ = (s) => document.querySelector(s);
const page = $('#page'), actions = $('#actions'), crumb = $('#crumb'), title = $('#ptitle');
const q = new URLSearchParams(location.search);
const settings = getSettings();
setTheme(settings);
const cfg = { sim: q.get('sim'), scene: q.get('scene'), pack: q.get('pack'), kiosk: q.get('kiosk') === '1', idle: q.has('idle') ? +q.get('idle') : null, attract: q.get('attract') !== '0', chrome: q.get('chrome') !== '0', pin: q.get('pin') };
let run = null, entry = null, hostEl = null, attractEl = null, used = false, idleAt = performance.now();

const touched = () => { idleAt = performance.now(); used = true; };
for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, touched, { passive: true, capture: true });
setInterval(() => {
  const idle = cfg.idle ?? (cfg.kiosk ? 180 : 0);
  if (!idle || !run || !used || performance.now() - idleAt < idle * 1000) return;
  used = false; closeDialogs(); run.restart(cfg.scene || null); attract();
}, 2000);

function attract() {
  if (!cfg.attract || !cfg.kiosk || !entry || attractEl) return;
  attractEl = h('div.attract', { role: 'button', tabIndex: 0 }, entry.plate ? h('img', { src: entry.plate, alt: '' }) : null, h('h1', entry.m.name), h('p', entry.m.blurb), h('div.go', 'Touch the screen to begin'));
  const stop = () => { if (attractEl) { attractEl.remove(); attractEl = null; run && run.ctl && run.ctl.focus(); } };
  attractEl.addEventListener('pointerdown', stop); attractEl.addEventListener('keydown', stop);
  hostEl.append(attractEl);
}
function paintBar(sub) {
  clear(actions);
  const add = (label, onClick, opts = {}) => actions.append(h('button', { type: 'button', id: opts.id, hidden: opts.hidden, title: label, onclick: onClick }, opts.short ? [h('span.long', label), h('span.short', opts.short)] : label));
  if (q.get('from') === 'portal' && !cfg.kiosk) add('← All simulations', () => { location.href = 'index.html'; }, { short: '←' });
  if (entry) {
    add('Guide', () => run.ctl.command('guide'), { id: 'btn-guide', hidden: !run || !run.hasGuide });
    add('Science and sources', () => { run.ctl.pause(); scienceDialog(entry, run.files, { links: !cfg.kiosk, onClose: () => run && run.ctl && run.ctl.resume() }); }, { short: 'Science' });
    add('Start again', () => run.restart(cfg.scene || null), { short: 'Restart' });
  }
  if (!(cfg.kiosk && native.available)) add('Full screen', toggleFullscreen, { short: 'Full' });
  title.textContent = entry ? entry.m.name : 'Simulatorium Player';
  const sc = entry && run && run.scene && sceneOf(entry, run.scene);
  const text = sub || (sc ? sc.name : '');
  crumb.hidden = !text; crumb.textContent = text;
  document.title = entry ? entry.m.name : 'Simulatorium Player';
}

async function play(e, scene) {
  entry = e; cfg.scene = scene || null;
  document.body.classList.add('in-sim');
  document.body.classList.toggle('nobar', !cfg.chrome);
  hostEl = h('div#simview');
  clear(page).append(hostEl);
  run = await runSim(hostEl, e, {
    scene, settings: () => settings, player: true, kiosk: cfg.kiosk,
    on(type, data) {
      if (type === 'activity') touched();
      else if (type === 'scene') paintBar();
      else if (type === 'title') paintBar(data);
      else if (type === 'guide') { run.hasGuide = true; const b = document.getElementById('btn-guide'); if (b) b.hidden = false; }
      else if (type === 'ready') paintBar();
      else if (type === 'escape' && document.fullscreenElement && !cfg.kiosk) document.exitFullscreen().catch(() => {});
    },
  });
  paintBar();
  attract();
}

async function chooser(message) {
  entry = null; if (run) { run.destroy(); run = null; }
  document.body.classList.remove('in-sim', 'nobar');
  paintBar();
  const catalog = await loadCatalog();
  const remember = h('input', { type: 'checkbox', checked: true });
  const fileIn = h('input', { type: 'file', accept: '.simpack,.zip,application/zip', hidden: true, onchange: async () => {
    const f = fileIn.files[0]; if (!f) return;
    try { await play(fromBytes(new Uint8Array(await f.arrayBuffer()))); } catch (e) { toast(String(e.message || e), 'bad', 8); }
  } });
  const list = h('div.list', catalog.map((e) => h('div.item', e.plate ? h('img', { src: e.plate, alt: '' }) : h('div.noplate', '◈'), h('div', h('b', e.m.name), h('small', { style: { display: 'block' } }, e.m.blurb),
    e.m.scenes && e.m.scenes.length > 1 ? h('div.scenes', e.m.scenes.map((s) => h('button', { type: 'button', onclick: () => choose(e, s.id) }, s.name))) : null),
    h('button.primary', { type: 'button', onclick: () => choose(e, null) }, 'Play'))));
  function choose(e, scene) { if (remember.checked) write('player.station', { sim: e.key, scene }); play(e, scene); }
  clear(page).append(h('div.page', h('h1', 'Which simulation should this station play?'),
    h('p.intro', message || 'The Player shows one simulation and nothing else. Visitors cannot leave it or reach other simulations.'),
    h('div.row', h('label', { style: { display: 'flex', gap: '10px', alignItems: 'center', color: 'inherit' } }, remember, 'Remember the choice on this device'), h('div.btns', h('button', { onclick: () => fileIn.click() }, 'Play a pack file (.simpack)…'), fileIn)),
    list,
    h('section', h('h2', 'Starting a station directly'), h('p.muted', 'Add the simulation to the address or the command line, e.g. player.html?sim=nuclear-plant&kiosk=1 in a browser, or simulatorium-player --sim nuclear-plant --kiosk for the desktop app. Press and hold the title for three seconds to open the station menu.'))));
}
function fromBytes(bytes) {
  const { files, info } = inspect(unzip(bytes));
  return { key: 'file~' + info.m.id, kind: 'file', id: info.m.id, m: info.m, packFiles: files, size: info.size, plate: info.m.plate ? URL.createObjectURL(new Blob([files[info.m.plate]])) : null };
}

/** the station menu, behind a long press on the title (and an optional PIN) */
function stationMenu() {
  const open = () => openDialog({
    title: 'Station menu',
    body: h('div', h('p', entry ? `This station plays ${entry.m.name}${cfg.scene ? ' (' + cfg.scene + ')' : ''} — ${sizeText(entry.size || 0)}.` : 'No simulation is chosen yet.'), h('p.muted', cfg.kiosk ? 'Kiosk mode is on: the simulation restarts when nobody has touched the screen for a while.' : 'Kiosk mode is off.')),
    actions: [
      { label: 'Choose another simulation', onClick: () => { write('player.station', undefined); chooser(); } },
      { label: 'Full screen', onClick: toggleFullscreen },
      native.available ? { label: 'Quit the Player', kind: 'danger', onClick: () => native.quit() } : null,
      { label: 'Close', kind: 'primary' },
    ].filter(Boolean),
  });
  if (!cfg.pin) return open();
  const input = h('input', { type: 'password', inputMode: 'numeric', autocomplete: 'off', 'aria-label': 'PIN' });
  openDialog({ title: 'Staff PIN', body: input, actions: [{ label: 'Open', kind: 'primary', onClick: () => { if (input.value === String(cfg.pin)) setTimeout(open, 50); else toast('Wrong PIN', 'bad'); } }] });
}
let press = 0;
const brand = $('#brand');
brand.addEventListener('pointerdown', () => { press = setTimeout(stationMenu, 3000); });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) brand.addEventListener(ev, () => clearTimeout(press));
addEventListener('keydown', (e) => { if (e.ctrlKey && e.shiftKey && e.code === 'KeyM') stationMenu(); });

startOffline();
(async () => {
  Object.assign(cfg, Object.fromEntries(Object.entries(await native.options()).filter(([, v]) => v != null)));
  document.body.classList.toggle('kiosk', !!cfg.kiosk);
  try {
    if (cfg.pack) {
      const bytes = native.available && !/^https?:|^\.|^\//.test(cfg.pack) || (native.available && cfg.packIsPath) ? await native.readFile(cfg.pack) : new Uint8Array(await (await fetch(cfg.pack)).arrayBuffer());
      return await play(fromBytes(bytes), cfg.scene);
    }
    const want = cfg.sim ? { sim: cfg.sim, scene: cfg.scene } : read('player.station', null);
    if (want && want.sim) {
      const catalog = await loadCatalog();
      const e = catalog.find((x) => x.key === want.sim) || catalog.find((x) => x.id === want.sim);
      if (e) return await play(e, want.scene);
      return await chooser(`The simulation “${want.sim}” is not available on this device. Choose another one.`);
    }
    await chooser();
  } catch (e) {
    console.error(e);
    clear(page).append(h('div.page', h('div.notice.bad', h('h3', 'The Player could not start'), h('pre', String(e.message || e)), h('button', { onclick: () => chooser() }, 'Choose a simulation'))));
  }
})();
