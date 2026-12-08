// The documentation must not promise what the runtime does not have.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkPack } from '../scripts/pack.mjs';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');

test('every helper declared in simulatorium.d.ts is exported by the runtime', async () => {
  const dts = read('docs/simulatorium.d.ts');
  const blocks = [...dts.matchAll(/declare module 'simulatorium\/([\w-]+\.js)' \{([\s\S]*?)\n\}|declare module 'simulatorium\/([\w-]+\.js)' \{(.*)\}/g)];
  assert.ok(blocks.length >= 7, 'the helper modules are declared');
  for (const b of blocks) {
    const file = b[1] || b[3], body = (b[2] || b[4]).replace(/\/\*[\s\S]*?\*\//g, '');
    const real = await import('simulatorium/' + file);
    const names = new Set();
    for (const m of body.matchAll(/export (?:function|class) (\w+)/g)) names.add(m[1]);
    for (const m of body.matchAll(/export const ([^;]+);/g)) for (const part of m[1].split(/,\s*(?=\w+\s*:)/)) names.add(part.trim().split(':')[0].trim());
    assert.ok(names.size > 0, `${file}: something is declared`);
    for (const n of names) assert.ok(n in real, `${file} does not export "${n}"`);
  }
});

test('imports shown in the guides exist', async () => {
  for (const f of readdirSync(join(root, 'docs')).filter((x) => x.endsWith('.md'))) {
    const text = read('docs/' + f);
    for (const m of text.matchAll(/import \{([^}]+)\} from 'simulatorium\/([\w-]+\.js)'/g)) {
      const real = await import('simulatorium/' + m[2]);
      for (const n of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) assert.ok(n in real, `${f}: simulatorium/${m[2]} does not export "${n}"`);
    }
  }
});

test('the smallest pack in the guide is a valid pack', async () => {
  const guide = read('docs/SIMULATION-PACKS.md');
  const json = guide.match(/`simulation\.json`:\n\n```json\n([\s\S]*?)```/)[1];
  const js = guide.match(/`main\.js` exports one function[^\n]*\n\n```js\n([\s\S]*?)```/)[1];
  const dir = mkdtempSync(join(tmpdir(), 'simpack-'));
  try {
    writeFileSync(join(dir, 'simulation.json'), json);
    writeFileSync(join(dir, 'main.js'), js);
    writeFileSync(join(dir, 'science.md'), '# Science\n');
    writeFileSync(join(dir, 'plate.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"/>');
    const r = await checkPack(dir);
    assert.equal(r.manifest.id, 'my-sim');
    assert.equal(r.files.length, 4);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the manifest fields in the guide are the ones the app accepts', async () => {
  const { checkManifest } = await import('../web/app/manifest.js');
  const guide = read('docs/SIMULATION-PACKS.md');
  const table = guide.slice(guide.indexOf('## 8. `simulation.json` in full'), guide.indexOf('## Write a pack with an AI assistant'));
  const fields = [...table.matchAll(/^\| (`[^|]+) \|/gm)].flatMap((m) => [...m[1].matchAll(/`(\w+)`/g)].map((x) => x[1]));
  assert.ok(fields.length >= 20);
  const full = { simulatorium: 1, id: 'x-ray', name: 'X', version: '1.0.0', author: 'A', license: 'MIT', homepage: 'https://example.org', category: 'physics', blurb: 'b', description: 'd', entry: 'main.js',
    plate: 'p.svg', science: 's.md', help: 'h.md', uses: ['three'], vr: true, minutes: 5, tags: ['Guided'], sceneLabel: 'Type', scenes: [{ id: 'a', name: 'A' }] };
  const m = checkManifest(full);
  for (const f of fields) assert.ok(f in m, `the guide documents "${f}", which the app does not keep`);
  for (const k of Object.keys(m)) assert.ok(fields.includes(k), `the app keeps "${k}", which the guide does not document`);
});
