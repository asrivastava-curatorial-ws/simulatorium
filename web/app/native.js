/** The few things only the desktop/mobile app (Tauri) can do. In a browser every call falls back gracefully. */
const T = globalThis.__TAURI__ || null;
const invoke = (cmd, args, opts) => T.core.invoke(cmd, args, opts);

export const native = {
  available: !!T,
  /** options from the command line: { player, sim, scene, kiosk, idle, pack, chrome } */
  async options() { if (!T) return {}; try { return (await invoke('launch_options')) || {}; } catch { return {}; } },
  /** read a pack file named on the command line */
  async readFile(path) { return new Uint8Array(await invoke('read_pack', { path })); },
  /** save bytes into the user's Downloads folder; returns the path */
  async saveDownload(name, bytes) { return invoke('save_download', bytes, { headers: { 'x-file-name': encodeURIComponent(name) } }); },
  async toggleFullscreen() { return invoke('toggle_fullscreen'); },
  async openPlayer(sim, scene) { return invoke('open_player', { sim, scene: scene || null }); },
  async quit() { return invoke('quit'); },
  /** the app's own web server, for other devices and for web browsers: { port, public, local, addresses } or null */
  async shareStatus() { if (!T) return null; try { return await invoke('share_status'); } catch { return null; } },
  async shareStart(port) { return invoke('share_start', { port: port || null }); },
  async shareStop() { return invoke('share_stop'); },
  /** open this app in the default web browser of this computer; returns the address */
  async openInBrowser() { return invoke('open_in_browser'); },
  /** a phone or tablet: one window, no other browser to hand over to */
  mobile: !!T && /Android|iPhone|iPad/i.test(navigator.userAgent),
};
