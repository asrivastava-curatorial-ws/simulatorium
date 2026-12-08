// Lets Node resolve the bare module names that the browser resolves with an import map:
//   simulatorium/…  → web/runtime/…      three → web/vendor/three/…      astronomy-engine → web/vendor/astronomy/…
import { register } from 'node:module';
register('./resolve-hooks.mjs', import.meta.url);
