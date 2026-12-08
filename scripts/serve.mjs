#!/usr/bin/env node
/* A small static web server for development and for running the browser build:
 *   node scripts/serve.mjs [--port 48733] [--root web] [--host 127.0.0.1] [--pack FOLDER]
 * The app is plain static files, so any web server works; this one needs nothing but Node.js.
 * With --pack, a simulation pack you are writing is served live from its folder and shown first in the catalogue. */
import { createServer } from 'node:http';
import { createReadStream, statSync, readdirSync, readFileSync } from 'node:fs';
import { checkManifest } from '../web/app/manifest.js';
import { join, normalize, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback; };
const root = resolve(opt('root', join(fileURLToPath(new URL('..', import.meta.url)), 'web')));
const port = +opt('port', 48733), host = opt('host', '127.0.0.1');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.simpack': 'application/zip', '.zip': 'application/zip', '.bin': 'application/octet-stream', '.ts': 'text/plain; charset=utf-8',
};
const pack = opt('pack', null) ? resolve(opt('pack', null)) : null;
const walk = (dir, base = '') => readdirSync(dir).sort().flatMap((name) => { if (name.startsWith('.')) return []; const full = join(dir, name), rel = base ? base + '/' + name : name; return statSync(full).isDirectory() ? walk(full, rel) : [{ path: rel, size: statSync(full).size }]; });
/** the pack being written: its manifest and files, read afresh at every request */
function devIndex() { try { const files = walk(pack), manifest = checkManifest(JSON.parse(readFileSync(join(pack, 'simulation.json'), 'utf8')), (p) => files.some((f) => f.path === p)); return { manifest, files, size: files.reduce((a, f) => a + f.size, 0) }; } catch (e) { return { error: String(e.message || e) }; } }
createServer((req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (pack && path === '/dev/index.json') { const body = JSON.stringify(devIndex()); res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' }).end(body); return; }
  const base = pack && path.startsWith('/dev/') ? pack : root; if (base === pack) path = path.slice(4);
  let file = normalize(join(base, path));
  if (file !== base && !file.startsWith(base + sep)) { res.writeHead(403).end(); return; }
  let st;
  try { st = statSync(file); if (st.isDirectory()) { file = join(file, 'index.html'); st = statSync(file); } } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
  if (req.method === 'HEAD') res.end(); else createReadStream(file).pipe(res);
}).listen(port, host, () => { const at = `http://${host === '0.0.0.0' ? 'localhost' : host}:${port}/`; if (pack) { const d = devIndex(); console.log(d.error ? `The pack in ${pack} has a problem: ${d.error}\nMend it and reload the page: ${at}?dev=1` : `Your pack "${d.manifest.name}" is at ${at}?dev=1#/sim/dev~${d.manifest.id}\nEdit its files, then press Restart in the app (or reload the page).`); } else console.log(`Simulatorium is at ${at}  (Ctrl+C stops it)`); });
