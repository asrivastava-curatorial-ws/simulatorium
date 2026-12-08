const web = new URL('../web/', import.meta.url);
const MAP = [
  ['simulatorium/', new URL('runtime/', web).href],
  ['three/addons/', new URL('vendor/three/addons/', web).href],
];
const EXACT = {
  simulatorium: new URL('runtime/index.js', web).href,
  three: new URL('vendor/three/three.module.js', web).href,
  'astronomy-engine': new URL('vendor/astronomy/astronomy.js', web).href,
};
export async function resolve(specifier, context, next) {
  if (EXACT[specifier]) return { url: EXACT[specifier], shortCircuit: true };
  for (const [prefix, base] of MAP) if (specifier.startsWith(prefix)) return { url: base + specifier.slice(prefix.length), shortCircuit: true };
  return next(specifier, context);
}
