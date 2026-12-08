/** Rewrites the relative imports of ES modules so that a set of files can run from blob: URLs.
 *  A blob: URL has no folder, so `import './engine.js'` cannot be resolved from it; the import is changed to a
 *  name such as "@pack/engine.js", and an import map in the sandboxed frame points that name at the file's blob.
 *  The module syntax is read with es-module-lexer, so strings and comments that merely look like imports are left alone. */
import { parse } from '../vendor/es-module-lexer/lexer.asm.js';

/** "a/b/c.js" + "../x.js" → "a/x.js"; null when the result would leave the root */
export function resolvePath(from, spec) {
  const out = from.split('/').slice(0, -1);
  for (const part of spec.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') { if (!out.length) return null; out.pop(); } else out.push(part);
  }
  return out.join('/');
}

/** Returns { code, deps }: the source with each relative import replaced by prefix + path, and the paths it imports. */
export function rewriteImports(source, filePath, prefix) {
  let imports;
  try { [imports] = parse(source, filePath); } catch (e) { throw new Error(`${filePath}: ${e.message || e}`); }
  let code = '', last = 0;
  const deps = [];
  for (const im of imports) {
    const spec = im.specifier;
    if (typeof spec !== 'string' || im.type === 'import-meta') continue; // not a plain string, or import.meta
    if (!spec.startsWith('./') && !spec.startsWith('../')) continue;
    const target = resolvePath(filePath, spec);
    if (target == null) throw new Error(`${filePath} imports "${spec}", which is outside the pack.`);
    deps.push(target);
    // a static import's range is the text between the quotes; a dynamic import's range includes them
    const quoted = /["'`]/.test(source[im.start]);
    code += source.slice(last, im.start) + (quoted ? JSON.stringify(prefix + target) : prefix + target);
    last = im.end;
  }
  return { code: code + source.slice(last), deps };
}
