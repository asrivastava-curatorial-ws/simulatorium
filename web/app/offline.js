/** Offline use in a web browser: a service worker keeps the app's files, so that an installed copy opens without a network.
 *  Nothing here applies to the desktop and Android apps, whose files are already on the device. */
import { native } from './native.js';

const usable = () => 'serviceWorker' in navigator && globalThis.isSecureContext && !native.available && /^https?:$/.test(location.protocol) && !new URLSearchParams(location.search).has('dev');
let installEvent = null;
if (typeof addEventListener === 'function') {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; dispatchEvent(new Event('simulatorium:installable')); });
  addEventListener('appinstalled', () => { installEvent = null; });
}

/** start keeping the app for offline use; resolves to true when a service worker is in charge of this page */
export async function startOffline() {
  if (!usable()) return false;
  try { await navigator.serviceWorker.register('./sw.js', { scope: './' }); return true; } catch { return false; }
}
function ask(message) {
  return new Promise((resolve, reject) => {
    const sw = navigator.serviceWorker.controller;
    if (!sw) { reject(new Error('not ready')); return; }
    const ch = new MessageChannel(), timer = setTimeout(() => reject(new Error('no answer')), 4000);
    ch.port1.onmessage = (e) => { clearTimeout(timer); if (e.data && e.data.error) reject(new Error(e.data.error)); else resolve(e.data); };
    sw.postMessage(message, [ch.port2]);
  });
}
/** null when this copy does not keep itself (desktop app, plain http on a network, development);
 *  otherwise { version, large: { have, total, bytesHave, bytesTotal }, missing: [paths], canInstall, standalone } */
export async function offlineStatus() {
  if (!usable() || !navigator.serviceWorker.controller) return null;
  try {
    const s = await ask({ t: 'status' });
    return { ...s, canInstall: !!installEvent, standalone: matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches };
  } catch { return null; }
}
/** fetch every large file that is not kept yet; the service worker stores each as it passes. onProgress(done, total) */
export async function keepEverything(onProgress = () => {}) {
  const s = await offlineStatus();
  if (!s) throw new Error('This copy does not keep files for offline use.');
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* the browser decides */ }
  let done = 0;
  for (const path of s.missing) {
    const r = await fetch('./' + path);
    if (!r.ok) throw new Error(`Could not fetch ${path} (${r.status})`);
    await r.arrayBuffer();
    onProgress(++done, s.missing.length);
  }
  return offlineStatus();
}
/** show the browser's "install this app" prompt, where there is one */
export async function installApp() {
  if (!installEvent) return false;
  const e = installEvent; installEvent = null;
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}
