/* Simulatorium — start-up script of the sandboxed frame used for installed simulation packs.
 * This classic script is placed inline in the frame's document (see app/host.js). The frame has an opaque
 * origin and a Content-Security-Policy without any network access, so everything arrives in one "boot"
 * message from the app: the runtime's modules, the libraries the pack asked for and the pack's own files.
 * They become blob: URLs, an import map ties the module names to them, and then the runtime starts. */
(function () {
  'use strict';
  var host = window.parent;
  var MIME = {
    js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', css: 'text/css', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', html: 'text/plain', svg: 'image/svg+xml',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon',
    mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', webm: 'video/webm', mp4: 'video/mp4',
    woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream',
  };
  var mime = function (p) { return MIME[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream'; };
  var url = function (data, type) { return URL.createObjectURL(new Blob([data], { type: type })); };
  var report = function (e) { host.postMessage({ sim: 1, t: 'error', message: String((e && (e.stack || e.message)) || e).slice(0, 4000) }, '*'); };
  var started = false;
  window.addEventListener('message', function (e) {
    if (e.source !== host || !e.data || e.data.sim !== 1 || e.data.t !== 'boot' || started) return;
    started = true;
    var d = e.data, imports = {}, urls = {}, path;
    try {
      // modules: [{ specs, code, type }] — already rewritten by the app so that they import each other by name
      d.modules.forEach(function (m) { var u = url(m.code, m.type || 'text/javascript'); m.specs.forEach(function (s) { imports[s] = u; }); });
      for (path in d.files) urls[path] = url(d.files[path], mime(path));
      var map = document.createElement('script');
      map.type = 'importmap'; map.textContent = JSON.stringify({ imports: imports });
      document.head.appendChild(map);
      (d.fonts || []).forEach(function (f) {
        try { var face = new FontFace(f.family, f.data, { weight: String(f.weight), style: f.style }); document.fonts.add(face); face.load().catch(function () {}); } catch (err) { /* fonts are optional */ }
      });
      window.__SIM_BOOT__ = { mode: 'blob', urls: urls, manifest: d.manifest, settings: d.settings, theme: d.theme, scene: d.scene, saved: d.saved, player: d.player, kiosk: d.kiosk };
      import('simulatorium/frame.js').catch(report);
    } catch (err) { report(err); }
  });
  host.postMessage({ sim: 1, t: 'hello' }, '*');
})();
