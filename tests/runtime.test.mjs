import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pSat, tSat, satProps, satPropsP, voidFraction } from 'simulatorium/steam.js';
import { rk4, interp1, bisect, solveLinear, PID, ticks, fmt, rng } from 'simulatorium/math.js';
import { rewriteImports, resolvePath } from '../web/app/rewrite.js';
import { checkManifest, cleanPath, PackError } from '../web/app/manifest.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `expected ${b} ± ${tol}, got ${a}`);

test('saturation line reproduces IAPWS-IF97 check values', () => {
  near(pSat(100), 0.101418, 2e-6); near(pSat(300), 8.58771, 2e-4); near(pSat(26.85), 0.00353659, 1e-7);
  near(tSat(0.1), 99.606, 0.002); near(tSat(1), 179.886, 0.002); near(tSat(10), 311.000, 0.002);
  for (const T of [40, 150, 280, 350]) near(tSat(pSat(T)), T, 1e-6);
});
test('saturation enthalpies and densities match the steam tables', () => {
  const a = satPropsP(1); near(a.hf, 762.8, 0.5); near(a.hg, 2778.1, 0.5); near(a.rhog, 5.143, 0.02);
  const b = satPropsP(7); near(b.hfg, 1505.1, 1); near(b.rhof, 740.2, 1);
  near(satProps(100).hfg, 2257, 2);
  assert.equal(voidFraction(0, 300), 0); assert.equal(voidFraction(1, 300), 1);
  assert.ok(voidFraction(0.05, 300, 1) > voidFraction(0.05, 300), 'slip lowers the void fraction');
});
test('numerical helpers', () => {
  let y = [1, 0]; for (let i = 0; i < 1000; i++) y = rk4((t, [a, b]) => [b, -a], 0, y, 2 * Math.PI / 1000);
  near(y[0], 1, 1e-9); near(y[1], 0, 1e-9); // one full turn of a harmonic oscillator
  near(interp1([0, 1, 2], [0, 10, 40], 1.5), 25, 1e-12); near(interp1([0, 1], [0, 10], 5), 10, 0); near(interp1([0, 1], [0, 10], 2, true), 20, 1e-12);
  near(bisect((x) => x * x - 2, 0, 2), Math.SQRT2, 1e-9);
  const x = solveLinear([[2, 1, -1], [-3, -1, 2], [-2, 1, 2]], [8, -11, -3]); near(x[0], 2, 1e-9); near(x[1], 3, 1e-9); near(x[2], -1, 1e-9);
  const pid = new PID({ kp: 2, ki: 1, min: 0, max: 1 }); let level = 0; for (let i = 0; i < 4000; i++) level += (pid.step(0.5 - level, 0.01) - level * 0.5) * 0.01; near(level, 0.5, 0.01);
  assert.deepEqual(ticks(0, 100, 5), [0, 20, 40, 60, 80, 100]);
  assert.equal(fmt(-0.0001, 2), '0.00'); assert.equal(fmt(1234.5, 0), '1235'); assert.equal(fmt(NaN), '–');
  const a = rng(7), b = rng(7); assert.equal(a(), b());
});
test('relative imports are rewritten for the sandbox, other text is left alone', () => {
  const src = "import a from './a.js';\nexport * from \"../b/c.js\";\n// import './no.js'\nconst s = \"from './str.js'\";\nconst d = await import('./d.js');\nimport * as T from 'three';\n";
  const { code, deps } = rewriteImports(src, 'x/main.js', '@pack/');
  assert.deepEqual(deps, ['x/a.js', 'b/c.js', 'x/d.js']);
  assert.ok(code.includes("from '@pack/x/a.js'") && code.includes('from "@pack/b/c.js"') && code.includes('import("@pack/x/d.js")'));
  assert.ok(code.includes("// import './no.js'") && code.includes("\"from './str.js'\"") && code.includes("from 'three'"));
  assert.throws(() => rewriteImports("import '../../out.js';", 'a.js', '@pack/'), /outside the pack/);
  assert.equal(resolvePath('a/b/c.js', '../x.js'), 'a/x.js');
});
test('every runtime module can be rewritten, and modules.json lists them all', () => {
  const dir = new URL('../web/runtime/', import.meta.url);
  const listed = JSON.parse(readFileSync(new URL('modules.json', dir), 'utf8'));
  const actual = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'boot.js').sort();
  assert.deepEqual(listed, actual);
  for (const f of actual) rewriteImports(readFileSync(new URL(f, dir), 'utf8'), f, 'simulatorium/');
});
test('manifest checks', () => {
  const ok = { simulatorium: 1, id: 'my-sim', name: 'My simulation', entry: 'main.js' };
  const m = checkManifest(ok); assert.equal(m.category, 'other'); assert.equal(m.version, '1.0.0');
  assert.throws(() => checkManifest({ ...ok, id: 'My Sim' }), PackError);
  assert.throws(() => checkManifest({ ...ok, entry: '../x.js' }), PackError);
  assert.throws(() => checkManifest({ ...ok, uses: ['jquery'] }), PackError);
  assert.throws(() => checkManifest({ ...ok, homepage: 'javascript:alert(1)' }), PackError);
  assert.throws(() => checkManifest(ok, () => false), /not in the pack/);
  assert.throws(() => checkManifest({ ...ok, scenes: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] }), /twice/);
  assert.equal(cleanPath('./img/a b.png'), 'img/a b.png');
  assert.throws(() => cleanPath('a/../b'), PackError);
});
test('the generated lists are up to date', async () => {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, [new URL('../scripts/build-index.mjs', import.meta.url).pathname, '--check'], { stdio: 'pipe' });
});
