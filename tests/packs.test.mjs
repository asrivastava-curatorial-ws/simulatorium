import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, cpSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from '../web/vendor/fflate/fflate.js';
import { checkPack, zipPack } from '../scripts/pack.mjs';
import { MU, RE, DAY, circularSpeed, escapeSpeed, elements, step, path, period } from '../packs/examples/orbit-lab/orbit.js';
import { step as bounce, heightAfter, restTime } from '../packs/examples/starter/model.js';

const root = new URL('..', import.meta.url).pathname;
test('the example packs are in order, and the pack tool finds what is wrong with a broken one', () => {
  for (const id of ['starter', 'pendulum-lab', 'orbit-lab']) { const r = checkPack(join(root, 'packs/examples', id)); assert.equal(r.manifest.id, id); assert.deepEqual(r.warnings, [], id); const z = unzipSync(zipPack(join(root, 'packs/examples', id), r.files)); assert.deepEqual(Object.keys(z).sort(), [...r.files].sort()); assert.equal(new TextDecoder().decode(z['simulation.json']), readFileSync(join(root, 'packs/examples', id, 'simulation.json'), 'utf8')); }
  const dir = mkdtempSync(join(tmpdir(), 'pack-')), make = (change) => { const d = mkdtempSync(join(dir, 'p-')); cpSync(join(root, 'packs/examples/starter'), d, { recursive: true }); change(d); return d; }, edit = (d, f, fn) => writeFileSync(join(d, f), fn(readFileSync(join(d, f), 'utf8')));
  assert.throws(() => checkPack(make((d) => edit(d, 'main.js', (s) => s.replace("'./model.js'", "'./missing.js'")))), /imports "\.\/missing\.js", but missing\.js is not in the pack/);
  assert.throws(() => checkPack(make((d) => edit(d, 'main.js', (s) => "import * as THREE from 'three';\n" + s))), /Add "uses": \["three"\]/); assert.throws(() => checkPack(make((d) => edit(d, 'main.js', (s) => "import x from 'lodash';\n" + s))), /which the app does not provide/);
  assert.throws(() => checkPack(make((d) => edit(d, 'main.js', (s) => "import x from 'https://example.org/x.js';\n" + s))), /without network access/); assert.throws(() => checkPack(make((d) => edit(d, 'main.js', (s) => "import { nope } from 'simulatorium/nope.js';\n" + s))), /is not a module of the runtime/);
  assert.throws(() => checkPack(make((d) => edit(d, 'main.js', (s) => s.replace('export default function main', 'function main')))), /must have a default export/); assert.throws(() => checkPack(make((d) => edit(d, 'main.js', (s) => s + '\n}}}'))), /not valid JavaScript/);
  assert.throws(() => checkPack(make((d) => edit(d, 'simulation.json', (s) => s.replace('"starter"', '"Bad Id"')))), /"id" must be/); assert.throws(() => checkPack(make((d) => edit(d, 'simulation.json', (s) => s.replace('"plate.svg"', '"nothing.svg"')))), /not in the pack/);
  const warned = checkPack(make((d) => { edit(d, 'main.js', (s) => s + "\n// fetch('https://example.org/data.json')\nlocalStorage;\n"); mkdirSync(join(d, 'data')); writeFileSync(join(d, 'data/x.json'), '{}'); })); assert.equal(warned.warnings.length, 2); assert.ok(warned.files.includes('data/x.json'));
});
test('Orbit Lab agrees with Kepler and Newton', () => {
  const r = RE + 400, vc = circularSpeed(r); assert.ok(Math.abs(vc - 7.669) < 0.003, `circular speed at 400 km: ${vc}`); assert.ok(Math.abs(escapeSpeed(RE) - 11.18) < 0.01); assert.ok(Math.abs(escapeSpeed(r) / vc - Math.SQRT2) < 1e-12);
  assert.ok(Math.abs(period(r) / 60 - 92.4) < 0.2, 'the space station takes about 92 minutes'); assert.ok(Math.abs(Math.cbrt(MU * (DAY / (2 * Math.PI)) ** 2) - RE - 35786) < 2, 'the geostationary height');
  let el = elements(r, vc); assert.ok(el.e < 1e-9 && Math.abs(el.a - r) < 1e-6); el = elements(r, vc * 1.2); assert.ok(el.bound && Math.abs(el.perigee - r) < 1e-6 && el.apogee > r && el.startsAtPerigee); assert.ok(Math.abs(el.apogee - r * 1.44 / (2 - 1.44)) < 1e-6, 'from the vis-viva equation');
  el = elements(r, vc * 0.9); assert.ok(Math.abs(el.apogee - r) < 1e-6 && el.perigee < RE && !el.startsAtPerigee); assert.equal(elements(r, vc * 1.5).bound, false); assert.ok(Math.abs(elements(r, vc * Math.SQRT2).e - 1) < 1e-7);
  let s = { x: r, y: 0, vx: 0, vy: vc * 1.2 }, t = 0, max = 0, min = Infinity; const e0 = (1.2 * vc) ** 2 / 2 - MU / r, T = elements(r, vc * 1.2).period, h = 2; while (t < T) { s = step(s, h); t += h; const d = Math.hypot(s.x, s.y); max = Math.max(max, d); min = Math.min(min, d); }
  const E = (s.vx ** 2 + s.vy ** 2) / 2 - MU / Math.hypot(s.x, s.y); assert.ok(Math.abs(E / e0 - 1) < 1e-6, 'energy is kept'); assert.ok(Math.abs(max - el2().apogee) < 1 && Math.abs(min - r) < 1, 'the stepped orbit reaches the conic\'s far and near points'); assert.ok(Math.hypot(s.x - r, s.y) < 25, `after one period it is back at the start (off by ${Math.hypot(s.x - r, s.y).toFixed(1)} km)`);
  function el2() { return elements(r, vc * 1.2); } const pts = path(r, vc * 1.2); assert.ok(Math.abs(pts[0][0] - r) < 1e-6 && Math.abs(pts[0][1]) < 1e-6); assert.ok(pts.every(([x, y]) => { const d = Math.hypot(x, y); return d >= r - 1e-6 && d <= el2().apogee + 1e-6; })); assert.ok(Math.abs(path(r, vc * 0.9)[0][0] - r) < 1e-6, 'a slow launch starts at the far point');
});
test('the starter pack\'s ball follows the geometric series', () => {
  let s = { y: 2, v: 0 }, t = 0, n = 0; const tops = []; let peak = 0; while (t < 30 && (s.v !== 0 || s.y > 0)) { const nx = bounce(s, 1 / 240, 9.81, 0.8); if (nx.bounced) { if (n > 0) tops.push(peak); n++; peak = 0; } peak = Math.max(peak, nx.y); s = nx; t += 1 / 240; }
  for (let k = 0; k < 5; k++) assert.ok(Math.abs(tops[k] - heightAfter(2, 0.8, k + 1)) < 2e-3, `top ${k + 1}: ${tops[k]}`); assert.ok(Math.abs(t - restTime(2, 9.81, 0.8)) < 0.15, `rest after ${t}s, the series gives ${restTime(2, 9.81, 0.8)}`);
  assert.deepEqual(bounce({ y: 0, v: 0 }, 0.1, 9.81, 0.8).y, 0);
});
