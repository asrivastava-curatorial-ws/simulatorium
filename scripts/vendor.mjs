#!/usr/bin/env node
/* Copies the pinned third-party libraries from node_modules into web/vendor so that the app is plain
 * static files with no build step. Run `npm install && npm run vendor` after changing a version in
 * package.json; the copied files are committed, so a fresh clone runs offline without npm. */
import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (...p) => join(root, 'node_modules', ...p);
const out = (...p) => join(root, 'web', 'vendor', ...p);
const copy = (from, to) => { mkdirSync(dirname(to), { recursive: true }); cpSync(from, to); };
const version = (pkg) => JSON.parse(readFileSync(nm(pkg, 'package.json'), 'utf8')).version;

for (const dir of ['three', 'astronomy', 'fflate', 'es-module-lexer', 'fonts']) if (existsSync(out(dir))) rmSync(out(dir), { recursive: true });

// three.js and the few add-ons the runtime offers to simulations
copy(nm('three/build/three.module.js'), out('three/three.module.js'));
copy(nm('three/build/three.core.js'), out('three/three.core.js'));
for (const f of ['controls/OrbitControls.js', 'loaders/GLTFLoader.js', 'utils/BufferGeometryUtils.js', 'utils/SkeletonUtils.js', 'libs/meshopt_decoder.module.js'])
  copy(nm('three/examples/jsm', f), out('three/addons', f));
copy(nm('three/LICENSE'), out('three/LICENSE'));

copy(nm('astronomy-engine/esm/astronomy.js'), out('astronomy/astronomy.js'));
// the npm package carries its MIT licence only in the file header: keep a copy of it beside the file
{
  const head = readFileSync(nm('astronomy-engine/esm/astronomy.js'), 'utf8').split('*/')[0];
  const text = head.split('\n').slice(2).map((l) => l.replace(/^ {4}/, '')).join('\n').trim();
  mkdirSync(out('astronomy'), { recursive: true });
  writeFileSync(out('astronomy/LICENSE'), text + '\n');
}

copy(nm('fflate/esm/browser.js'), out('fflate/fflate.js'));
copy(nm('fflate/LICENSE'), out('fflate/LICENSE'));

copy(nm('es-module-lexer/dist/lexer.asm.js'), out('es-module-lexer/lexer.asm.js'));
copy(nm('es-module-lexer/LICENSE'), out('es-module-lexer/LICENSE'));

for (const w of ['400-normal', '400-italic', '600-normal', '700-normal']) copy(nm(`@fontsource/gelasio/files/gelasio-latin-${w}.woff2`), out(`fonts/gelasio-${w}.woff2`));
for (const w of ['400-normal', '700-normal']) copy(nm(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}.woff2`), out(`fonts/jetbrains-mono-${w}.woff2`));
copy(nm('@fontsource/gelasio/LICENSE'), out('fonts/Gelasio-OFL.txt'));
copy(nm('@fontsource/jetbrains-mono/LICENSE'), out('fonts/JetBrainsMono-OFL.txt'));

const versions = {
  three: version('three'), 'astronomy-engine': version('astronomy-engine'), fflate: version('fflate'),
  'es-module-lexer': version('es-module-lexer'), '@fontsource/gelasio': version('@fontsource/gelasio'), '@fontsource/jetbrains-mono': version('@fontsource/jetbrains-mono'),
};
writeFileSync(out('VERSIONS.json'), JSON.stringify(versions, null, 2) + '\n');
console.log('Vendored', Object.entries(versions).map(([k, v]) => `${k}@${v}`).join(', '));
