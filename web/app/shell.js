/** Pieces shared by the portal (main.js) and the Player (player.js): theme, toasts, dialogs, downloads,
 *  the "about this simulation" dialog, and running a simulation with its loading and error states. */
import { h, clear } from '../runtime/dom.js';
import { render } from '../runtime/md.js';
import { applyTheme, themeOf } from '../runtime/themes.js';
import { mountSim } from './host.js';
import { loadPack } from './packs.js';
import { categoryLabel } from './catalog.js';
import { native } from './native.js';

export { h, clear };
export function setTheme(settings) { applyTheme(document.documentElement, themeOf(settings.theme), settings.textScale || 1); }

export function toast(text, kind = '', seconds = 4.5) {
  const box = document.getElementById('toasts');
  // an open dialog is drawn above everything else on the page: put the messages inside it, so that they are seen
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (box.parentNode !== host) host.append(box);
  const el = h('div.toast' + (kind ? '.' + kind : ''), text);
  box.append(el);
  setTimeout(() => el.remove(), seconds * 1000);
}

/** a modal dialog: openDialog({ title, body, actions: [{ label, kind, onClick, keep }] }) */
export function openDialog({ title, body, actions = [], onClose, wide }) {
  const dlg = h('dialog', { style: wide ? { width: 'min(900px,95vw)', maxWidth: '95vw' } : null });
  const close = () => dlg.close();
  dlg.append(
    h('div.dlg-head', h('h2', title), h('button.quiet', { type: 'button', 'aria-label': 'Close', onclick: close }, '✕')),
    h('div.dlg-body', body),
    actions.length ? h('div.dlg-foot', actions.map((a) => h('button' + (a.kind ? '.' + a.kind : ''), { type: 'button', onclick: async () => { const r = a.onClick && (await a.onClick()); if (!a.keep && r !== false) close(); } }, a.label))) : null,
  );
  dlg.addEventListener('close', () => { const box = document.getElementById('toasts'); if (box && dlg.contains(box)) document.body.append(box); dlg.remove(); onClose && onClose(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
export function closeDialogs() { for (const d of document.querySelectorAll('dialog[open]')) d.close(); }

export async function download(name, bytes, type = 'application/octet-stream') {
  if (native.available) {
    try { const path = await native.saveDownload(name, bytes); toast(`Saved to ${path}`, 'good', 7); return; } catch (e) { toast('Could not save the file: ' + (e.message || e), 'bad'); return; }
  }
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// In the app's own window, and on any kiosk, the browser's context menu (Reload, Back, Inspect) has no place.
addEventListener('contextmenu', (e) => {
  if ((native.available || document.body.classList.contains('kiosk')) && !(e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]'))) e.preventDefault();
});
export async function toggleFullscreen() {
  if (native.available) { try { await native.toggleFullscreen(); return; } catch { /* fall through to the web API */ } }
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { /* not allowed here */ }
}

/** text of a file of a simulation (built-in: by URL; pack: from its files) */
async function fileText(entry, files, path) {
  if (!path) return '';
  if (entry.kind === 'builtin') { const r = await fetch(entry.base + path); return r.ok ? r.text() : ''; }
  const f = files || (await loadPack(entry.id))?.files;
  return f && f[path] ? new TextDecoder().decode(f[path]) : '';
}
/** the "Science and sources" dialog: how to use it, the model and its limits, sources and credits */
export async function scienceDialog(entry, files, { links = true, onClose } = {}) {
  const m = entry.m, body = h('div');
  const [help, science] = await Promise.all([fileText(entry, files, m.help), fileText(entry, files, m.science)]);
  if (help) body.append(render(help, { links }));
  if (science) body.append(render(science, { links }));
  if (!help && !science) body.append(h('p', m.description));
  body.append(h('dl.meta',
    h('dt', 'Simulation'), h('dd', `${m.name} ${m.version}`),
    m.author ? [h('dt', 'Author'), h('dd', m.author)] : null,
    m.license ? [h('dt', 'Licence'), h('dd', m.license)] : null,
    h('dt', 'Category'), h('dd', categoryLabel(m.category)),
    entry.kind === 'pack' ? [h('dt', 'Source'), h('dd', 'A pack installed on this device. It runs in a sandbox: it cannot reach the internet, your files or the rest of the app.')] : null,
  ));
  return openDialog({ title: 'Science and sources', body, onClose, wide: true });
}

/** Run a simulation inside `hostEl`, with a loading veil and an error notice.
 *  opts: { scene, settings, player, kiosk, on(type, data) } → { ctl, entry, restart(scene?), destroy(), files } */
export async function runSim(hostEl, entry, opts) {
  let files;
  if (entry.kind === 'pack') {
    const rec = await loadPack(entry.id);
    if (!rec) throw new Error('This pack is no longer installed.');
    files = rec.files;
  } else if (entry.kind === 'file') files = entry.packFiles;
  const run = { ctl: null, entry, files, scene: opts.scene || null, ready: false };
  let veil = null, notice = null;
  const start = () => {
    clear(hostEl); run.ready = false; notice = null;
    veil = h('div.veil', h('div', `Starting ${entry.m.name}…`));
    hostEl.append(veil);
    run.ctl = mountSim(hostEl, entry, {
      files, scene: run.scene, settings: opts.settings(), player: opts.player, kiosk: opts.kiosk,
      on(type, data) {
        if (type === 'ready') { run.ready = true; veil.classList.add('gone'); setTimeout(() => veil && veil.remove(), 300); run.ctl.focus(); }
        else if (type === 'scene') run.scene = data;
        else if (type === 'restart') { run.restart(); return; }
        else if (type === 'error' && !run.ready && !notice) {
          // the simulation failed before it could show anything itself
          veil.remove();
          notice = h('div.veil', { style: { pointerEvents: 'auto' } }, h('div.notice.bad', h('h3', 'This simulation could not start'), h('pre', data), h('div.btns', h('button', { onclick: () => run.restart() }, 'Try again'), opts.player ? null : h('button', { onclick: () => opts.on('exit') }, 'Back to the catalogue'))));
          hostEl.append(notice);
        }
        opts.on && opts.on(type, data);
      },
    });
  };
  run.restart = (scene) => { if (scene !== undefined) run.scene = scene; if (run.ctl) run.ctl.destroy(); start(); };
  run.destroy = () => { if (run.ctl) run.ctl.destroy(); run.ctl = null; clear(hostEl); };
  start();
  return run;
}
