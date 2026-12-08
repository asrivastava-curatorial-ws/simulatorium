/** Simulatorium — the portal: catalogue, simulation view, settings and "Your simulations". */
import { h, clear, setTheme, toast, openDialog, closeDialogs, download, sizeText, toggleFullscreen, scienceDialog, runSim } from './shell.js';
import { getSettings, setSettings, clearSimData, packDb } from './store.js';
import { loadCatalog, loadBuiltins, findEntry, categoryLabel, sceneOf } from './catalog.js';
import { installZip, installFolder, removePack, packZip, exportBuiltin, loadPack } from './packs.js';
import { CATEGORIES } from './manifest.js';
import { THEMES } from '../runtime/themes.js';
import { render } from '../runtime/md.js';
import { native } from './native.js';
import { startOffline, offlineStatus, keepEverything, installApp } from './offline.js';
import { VERSION, REPOSITORY } from './version.js';

const $ = (s) => document.querySelector(s);
const page = $('#page'), actions = $('#actions'), crumb = $('#crumb');
let settings = getSettings();
setTheme(settings);
let kiosk = new URLSearchParams(location.search).get('kiosk') === '1';
let run = null, catalog = [], filter = { cat: 'all', text: '' }, token = 0;

// ---------------------------------------------------------------- idle return (for kiosks)
let idleAt = performance.now();
const touched = () => { idleAt = performance.now(); };
for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, touched, { passive: true, capture: true });
setInterval(() => {
  const minutes = kiosk ? settings.idleMinutes || 3 : settings.idleMinutes;
  if (!minutes || performance.now() - idleAt < minutes * 60000) return;
  idleAt = performance.now();
  filter = { cat: 'all', text: '' };
  closeDialogs();
  if (document.fullscreenElement && !kiosk) document.exitFullscreen().catch(() => {});
  if (parseRoute().name !== 'home') location.hash = '#/'; else { showHome(); scrollTo(0, 0); }
}, 5000);

// ---------------------------------------------------------------- routing
function parseRoute() {
  const [name, a, b] = location.hash.replace(/^#\/?/, '').split('/').map((s) => decodeURIComponent(s || ''));
  return { name: name || 'home', a, b: b || null };
}
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
async function route() {
  const r = parseRoute(), my = ++token;
  if (run && !(r.name === 'sim' && r.a === run.entry.key)) { run.destroy(); run = null; }
  closeDialogs();
  document.body.classList.toggle('in-sim', r.name === 'sim');
  try {
    if (r.name === 'sim') await showSim(r.a, r.b, my);
    else if (r.name === 'settings' && !kiosk) showSettings();
    else if (r.name === 'packs' && !kiosk) await showPacks();
    else if (r.name === 'guide' && !kiosk) await showDoc('docs/SIMULATION-PACKS.md', 'Write your own simulation');
    else if (r.name === 'credits') await showDoc('licenses/CREDITS.md', 'Credits and licences');
    else await showHome();
  } catch (e) {
    console.error(e);
    clear(page).append(h('div.page', h('div.notice.bad', h('h3', 'Something went wrong'), h('pre', String(e.message || e)), h('button', { onclick: () => go('#/') }, 'Back to the catalogue'))));
  }
}
function bar(buttons, title, sub) {
  clear(actions);
  for (const b of buttons) if (b) actions.append(h('button', { type: 'button', id: b.id, title: b.title || b.label, hidden: b.hidden, onclick: b.onClick }, b.short ? [h('span.long', b.label), h('span.short', b.short)] : b.label));
  crumb.hidden = !title;
  if (title) { clear(crumb).append(title, sub ? h('small', sub) : ''); }
  document.title = title ? `${title} — Simulatorium` : 'Simulatorium';
}
const fullBtn = () => (kiosk && native.available ? null : { label: 'Full screen', short: 'Full', onClick: toggleFullscreen });

// ---------------------------------------------------------------- catalogue
function tagsOf(e) {
  const m = e.m, out = [];
  if (e.kind === 'pack') out.push(['Your simulation', 'own']);
  for (const t of m.tags || []) out.push([t]);
  if (m.vr && !(m.tags || []).includes('VR')) out.push(['VR']);
  if (m.scenes && m.scenes.length > 1) out.push([`${m.scenes.length} ${m.sceneLabel || 'scenes'}`]);
  return out;
}
const plateOf = (e, cls = '') => (e.plate ? h('img' + cls, { src: e.plate, alt: '', loading: 'lazy' }) : h('div.noplate' + cls, '◈'));
function matches(e) {
  if (filter.cat === 'own' ? e.kind !== 'pack' : filter.cat !== 'all' && e.m.category !== filter.cat) return false;
  const t = filter.text.trim().toLowerCase();
  if (!t) return true;
  const hay = [e.m.name, e.m.blurb, e.m.description, categoryLabel(e.m.category), ...(e.m.tags || []), ...(e.m.scenes || []).map((s) => s.name)].join(' ').toLowerCase();
  return t.split(/\s+/).every((w) => hay.includes(w));
}
async function showHome() {
  bar([kiosk ? null : { label: 'Your simulations', onClick: () => go('#/packs') }, kiosk ? null : { label: 'Settings', onClick: () => go('#/settings') }, fullBtn()]);
  catalog = await loadCatalog();
  const cards = h('div#cards');
  const chips = h('div.chips', { role: 'group', 'aria-label': 'Subjects' });
  const cats = [['all', 'All'], ...CATEGORIES.filter(([id]) => catalog.some((e) => e.m.category === id))];
  if (catalog.some((e) => e.kind === 'pack')) cats.push(['own', 'Your simulations']);
  if (!cats.some((c) => c[0] === filter.cat)) filter.cat = 'all';
  const paint = () => {
    [...chips.children].forEach((b, i) => b.setAttribute('aria-pressed', String(cats[i][0] === filter.cat)));
    clear(cards);
    const list = catalog.filter(matches);
    for (const e of list) {
      cards.append(h('div.card',
        h('button.card-main', { type: 'button', onclick: () => go('#/sim/' + encodeURIComponent(e.key)) }, plateOf(e), h('div.card-text', h('h3', e.m.name), h('small', e.m.blurb), h('div.tags', tagsOf(e).map(([t, c]) => h('span' + (c ? '.' + c : ''), t))))),
        h('button.card-info', { type: 'button', title: `About ${e.m.name}`, 'aria-label': `About ${e.m.name}`, onclick: () => details(e) }, 'i')));
    }
    if (!list.length) cards.append(h('p.empty', 'No simulation matches. Try another word, or choose All.'));
  };
  for (const [id, label] of cats) chips.append(h('button', { type: 'button', onclick: () => { filter.cat = id; paint(); } }, label));
  const search = h('input', { type: 'search', placeholder: 'Search simulations', value: filter.text, 'aria-label': 'Search simulations', oninput: () => { filter.text = search.value; paint(); } });
  clear(page).append(h('div#home', h('h1', 'Explore how things work'), h('p.intro', 'Choose a simulation. Each one runs on this device, without the internet, and is built on a documented scientific model.'), h('div.filters', chips, search), cards));
  paint();
}

function details(e) {
  const m = e.m, body = h('div');
  if (e.plate) body.append(h('img.plate', { src: e.plate, alt: '' }));
  body.append(render(m.description));
  if (m.scenes && m.scenes.length) body.append(h('h3', { style: { fontSize: '20px', marginTop: '14px' } }, (m.sceneLabel || 'scenes').replace(/^./, (c) => c.toUpperCase())), h('div.scenes', m.scenes.map((s) => h('button', { type: 'button', title: s.blurb, onclick: () => go(`#/sim/${encodeURIComponent(e.key)}/${s.id}`) }, s.name))));
  body.append(h('dl.meta',
    h('dt', 'Subject'), h('dd', categoryLabel(m.category)),
    h('dt', 'Version'), h('dd', m.version),
    m.author ? [h('dt', 'Author'), h('dd', m.author)] : null,
    m.license ? [h('dt', 'Licence'), h('dd', m.license)] : null,
    m.minutes ? [h('dt', 'A first visit takes'), h('dd', `about ${m.minutes} minutes`)] : null,
    h('dt', 'Size'), h('dd', sizeText(e.size || 0)),
    h('dt', 'Kind'), h('dd', e.kind === 'pack' ? 'A pack installed on this device (sandboxed)' : 'Built in'),
  ));
  const acts = [{ label: 'Science and sources', onClick: () => { scienceDialog(e, null, { links: !kiosk }); } }];
  if (!kiosk) {
    acts.push({ label: 'Open in the Player', onClick: () => openPlayer(e.key) });
    acts.push({ label: 'Export as a pack', keep: true, onClick: () => exportPack(e) });
  }
  acts.push({ label: 'Open', kind: 'primary', onClick: () => go('#/sim/' + encodeURIComponent(e.key)) });
  openDialog({ title: m.name, body, actions: acts });
}
async function openPlayer(key, scene) {
  const url = `player.html?sim=${encodeURIComponent(key)}${scene ? '&scene=' + encodeURIComponent(scene) : ''}`;
  // the desktop app opens a window; a phone or tablet has one window only, so the Player takes its place
  if (native.available) { try { await native.openPlayer(key, scene); } catch { location.href = url + '&from=portal'; } return; }
  open(url, '_blank', 'noopener');
}
async function exportPack(e) {
  try {
    toast(`Packing ${e.m.name}…`);
    const zip = e.kind === 'pack' ? await packZip(e.id) : await exportBuiltin(e);
    await download(`${e.id}-${e.m.version}.simpack`, zip, 'application/zip');
  } catch (err) { toast('Could not export: ' + (err.message || err), 'bad'); }
}

// ---------------------------------------------------------------- a running simulation
async function showSim(key, scene, my) {
  if (run && run.entry.key === key) { if ((scene || null) !== (run.scene || null)) run.restart(scene || null); return; }
  const entry = await findEntry(key);
  if (my !== token) return;
  if (!entry) { toast('That simulation is not available on this device.', 'bad'); go('#/'); return; }
  const sceneName = () => (run && run.scene && sceneOf(entry, run.scene) ? sceneOf(entry, run.scene).name : '');
  let sub = '';
  const paintBar = () => bar([
    { id: 'btn-guide', label: 'Guide', title: 'Guided experiments', hidden: !run || !run.hasGuide, onClick: () => run.ctl.command('guide') },
    { label: 'Science and sources', short: 'Science', onClick: () => { run.ctl.pause(); scienceDialog(entry, run.files, { links: !kiosk, onClose: () => run && run.ctl && run.ctl.resume() }); } },
    { label: 'Restart', onClick: () => run.restart() },
    fullBtn(),
  ], entry.m.name, sub || sceneName());
  const hostEl = h('div#simview');
  clear(page).append(hostEl);
  run = await runSim(hostEl, entry, {
    scene, settings: () => settings, kiosk,
    on(type, data) {
      if (!run) return;
      if (type === 'scene') { history.replaceState(null, '', `#/sim/${encodeURIComponent(key)}${data ? '/' + data : ''}`); sub = ''; paintBar(); }
      else if (type === 'title') { sub = data; paintBar(); }
      else if (type === 'guide') { run.hasGuide = true; const b = document.getElementById('btn-guide'); if (b) b.hidden = false; }
      else if (type === 'ready') paintBar();
      else if (type === 'exit') go('#/');
      else if (type === 'activity') touched();
      else if (type === 'escape' && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    },
  });
  if (my !== token) { run.destroy(); run = null; return; }
  paintBar();
}

// ---------------------------------------------------------------- settings
function showSettings() {
  bar([{ label: '← Simulations', onClick: () => go('#/') }], 'Settings');
  const change = (patch) => { settings = setSettings(patch); setTheme(settings); };
  const seg = (options, value, onPick) => {
    const box = h('div.seg');
    const paint = (v) => [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === v)));
    for (const [val, label] of options) box.append(h('button', { type: 'button', onclick: () => { paint(val); onPick(val); } }, label));
    paint(value);
    return box;
  };
  const row = (label, note, control) => h('div.row', h('span', label, note ? h('small', note) : null), control);
  const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: settings.volume, 'aria-label': 'Volume', style: { width: '220px' }, oninput: () => change({ volume: +vol.value }) });
  // the desktop app can serve itself to web browsers and to other devices
  const shareBox = h('section', { hidden: !native.available });
  const paintShare = async (message) => {
    const s = await native.shareStatus(), on = !!(s && s.public);
    const list = on ? h('p', s.addresses.length ? ['Open one of these addresses in a web browser on the other device: ', ...s.addresses.flatMap((a, i) => [i ? ', ' : '', h('code', a)]), '.'] : ['This computer has no network address at the moment. On this computer the address is ', h('code', s.local), '.']) : null;
    clear(shareBox).append(...[h('h2', 'Web browsers and other devices'),
      native.mobile ? null : row('Open in a web browser on this computer', 'For virtual reality with a headset connected to this computer, or if 3D runs slowly in this window. The browser keeps its own settings and added simulations.',
        h('button', { onclick: async () => { try { toast(`Opened ${await native.openInBrowser()}`, 'good', 6); } catch (e) { toast(String(e.message || e), 'bad', 9); } paintShare(); } }, 'Open')),
      row('Let other devices on this network open Simulatorium', 'Tablets, phones and headsets then use this computer’s copy in their web browser, for as long as this app stays open. Nothing leaves your network.',
        h('button', { 'aria-pressed': String(on), onclick: async () => { try { if (on) await native.shareStop(); else await native.shareStart(); paintShare(); } catch (e) { paintShare(String(e.message || e)); } } }, on ? 'Stop' : 'Start')),
      list,
      on ? h('p.muted', 'A headset needs a secure address before it offers “Enter VR”: docs/VR.md in the source describes the ways to give it one.') : null,
      message ? h('p.report.bad', message) : null].filter(Boolean));
  };
  if (native.available) paintShare();
  const offlineBox = h('section', { hidden: true });
  const paintOffline = async () => {
    const s = await offlineStatus();
    if (!s) return;
    const mb = (b) => (b / 1e6).toFixed(0) + ' MB', all = s.large.have === s.large.total;
    const keep = h('button', { disabled: all, onclick: async () => {
      keep.disabled = true;
      try { await keepEverything((done, total) => { keep.textContent = `Fetching… ${done} of ${total}`; }); toast('Everything is kept on this device now.', 'good'); } catch (e) { toast(String(e.message || e), 'bad'); }
      paintOffline();
    } }, all ? 'Everything is kept' : `Keep everything (${mb(s.large.bytesTotal - s.large.bytesHave)} more)`);
    clear(offlineBox).append(...[h('h2', 'Use without a network'),
      row('This browser keeps Simulatorium on the device', `The 3D models of the Anatomical Atlas (${mb(s.large.bytesTotal)}) are kept when a collection is first opened, or all at once here. Kept so far: ${mb(s.large.bytesHave)}.`, keep),
      s.standalone ? null : row('Install as an app', s.canInstall ? 'Adds Simulatorium to the home screen or the applications of this device.' : 'Use “Install app” or “Add to Home screen” in the menu of your browser.', h('button', { disabled: !s.canInstall, onclick: async () => { await installApp(); paintOffline(); } }, 'Install'))].filter(Boolean));
    offlineBox.hidden = false;
  };
  paintOffline();
  clear(page).append(h('div.page',
    h('h1', 'Settings'),
    h('section', h('h2', 'Appearance'),
      row('Theme', 'Atlas is the look of the Anatomical Atlas. All simulations follow the theme.', seg(Object.entries(THEMES).map(([k, t]) => [k, t.label]), settings.theme, (v) => change({ theme: v }))),
      row('Text size', null, seg([[1, 'Normal'], [1.15, 'Large'], [1.3, 'Larger']], settings.textScale, (v) => change({ textScale: v })))),
    h('section', h('h2', 'Sound'),
      row('Sound', 'Engines, alarms and small interface sounds.', seg([[true, 'On'], [false, 'Off']], settings.sound, (v) => change({ sound: v }))),
      row('Volume', null, vol)),
    h('section', h('h2', 'Unattended displays'),
      row('Return to the catalogue when nobody has touched the screen for', 'For a display with the whole catalogue. For a station that shows one simulation only, use the Simulatorium Player.', seg([[0, 'Never'], [2, '2 min'], [3, '3 min'], [5, '5 min'], [10, '10 min']], settings.idleMinutes, (v) => change({ idleMinutes: v })))),
    offlineBox,
    shareBox,
    h('section', h('h2', 'Saved progress'),
      row('Forget finished experiments and other values that simulations saved on this device', null, h('button', { onclick: () => { clearSimData(); toast('Saved progress was cleared.', 'good'); } }, 'Clear'))),
    h('section', h('h2', 'About'),
      h('p', `Simulatorium ${VERSION}. Free and open-source software under the MIT licence; the models, data and libraries inside it keep their own licences.`),
      h('p.muted', 'The simulations are teaching models. They follow published physics and engineering data, and each one lists its equations, assumptions and limits under “Science and sources”. They are not tools for design, operation, training for certification or medical decisions.'),
      h('div.btns', h('button', { onclick: () => go('#/credits') }, 'Credits and licences'), h('button', { onclick: () => go('#/guide') }, 'Write your own simulation'), h('a', { href: REPOSITORY, target: '_blank', rel: 'noopener', style: { alignSelf: 'center' } }, 'Source code'))),
  ));
}

async function showDoc(path, title) {
  bar([{ label: '← Simulations', onClick: () => go('#/') }], title);
  const r = await fetch('./' + path);
  clear(page).append(h('div.page', r.ok ? render(await r.text(), { links: !kiosk }) : h('p', 'This document is not part of this build.')));
  scrollTo(0, 0);
}

// ---------------------------------------------------------------- your simulations (packs)
async function showPacks() {
  bar([{ label: '← Simulations', onClick: () => go('#/') }], 'Your simulations');
  const report = h('p.report'), list = h('div.list');
  const say = (text, kind = '') => { report.className = 'report ' + kind; report.textContent = text; };
  const paint = async () => {
    clear(list);
    const packs = (await loadCatalog()).filter((e) => e.kind === 'pack');
    if (!packs.length) list.append(h('p.muted', 'No packs are installed yet.'));
    for (const e of packs) {
      list.append(h('div.item', plateOf(e), h('div', h('b', e.m.name), h('small', { style: { display: 'block' } }, [`version ${e.m.version}`, e.m.author && `by ${e.m.author}`, sizeText(e.size), `${e.fileCount} files`].filter(Boolean).join(' · ')), h('small', e.m.blurb)),
        h('div.btns', h('button.primary', { onclick: () => go('#/sim/' + encodeURIComponent(e.key)) }, 'Open'), h('button', { onclick: () => exportPack(e) }, 'Export'), h('button.danger', { onclick: async () => { await removePack(e.id); say(`${e.m.name} was removed.`); paint(); } }, 'Remove'))));
    }
  };
  const install = async (label, work) => {
    say(`Checking ${label}…`);
    try { const info = await work(); say(`${info.m.name} ${info.m.version} is installed. It is in the catalogue under “Your simulations”.`, 'good'); await paint(); return true; }
    catch (e) { say(`${label} was not installed.\n${e.message || e}`, 'bad'); return false; }
  };
  const fileIn = h('input', { type: 'file', accept: '.simpack,.zip,application/zip', multiple: true, hidden: true, onchange: async () => { for (const f of fileIn.files) await install(f.name, async () => installZip(new Uint8Array(await f.arrayBuffer()))); fileIn.value = ''; } });
  const dirIn = h('input', { type: 'file', webkitdirectory: true, hidden: true, onchange: async () => { if (dirIn.files.length) await install('The folder', () => installFolder([...dirIn.files])); dirIn.value = ''; } });
  const examples = async () => {
    try {
      const idx = await (await fetch('./examples/index.json')).json();
      let n = 0;
      for (const file of idx.packs) if (await install(file, async () => installZip(new Uint8Array(await (await fetch('./examples/' + file)).arrayBuffer())))) n++;
      say(`${n} example simulation${n === 1 ? '' : 's'} installed. Open one, then export it to see how it is written.`, 'good');
    } catch (e) { say('The example packs are not part of this build.', 'bad'); }
  };
  const builtins = await loadBuiltins();
  const pick = h('select', { 'aria-label': 'Built-in simulation' }, builtins.map((e) => h('option', { value: e.key }, `${e.m.name} (${sizeText(e.size)})`)));
  clear(page).append(h('div.page',
    h('h1', 'Your simulations'),
    h('p.intro', 'A simulation pack is a .simpack file (a zip) or a folder with a simulation.json, scripts and any pictures or data. Installed packs appear in the catalogue beside the built-in simulations and work offline. They run in a sandbox with no internet and no access to your files.'),
    (await packDb.persistent()) ? null : h('p.report.bad', 'This browser is not letting the app keep files, so packs stay only until the page is closed.'),
    h('div.btns', h('button.primary', { onclick: () => fileIn.click() }, 'Install a pack (.simpack or .zip)…'), h('button', { onclick: () => dirIn.click() }, 'Install from a folder…'), h('button', { onclick: examples }, 'Add the example simulations'), fileIn, dirIn),
    report,
    h('section', h('h2', 'Installed'), list),
    h('section', h('h2', 'Write your own'),
      h('p', 'A simulation is a few JavaScript files written against a small API: a stage to draw on, sliders and read-outs, plots, guided experiments, three.js and VR. The guide explains it step by step and includes a prompt for writing one with an AI assistant.'),
      h('div.btns', h('button', { onclick: () => go('#/guide') }, 'Read the guide'))),
    h('section', h('h2', 'Study a built-in simulation'),
      h('p', 'Every built-in simulation is a pack too. Export one to read its code, change it and install your version.'),
      h('div.btns', pick, h('button', { onclick: () => exportPack(builtins.find((e) => e.key === pick.value)) }, 'Export as a pack'))),
  ));
  paint();
}

// ---------------------------------------------------------------- start
document.getElementById('brand').addEventListener('click', () => go('#/'));
addEventListener('hashchange', route);
native.options().then((o) => { if (o.kiosk) kiosk = true; document.body.classList.toggle('kiosk', kiosk); route(); });
startOffline();
