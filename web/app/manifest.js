/** The simulation pack manifest (simulation.json): its fields, limits and checks.
 *  Pure JavaScript with no DOM, so the app, the command-line tools and the tests share it. */
export const PACK_API = 1;
export const PACK_LIMITS = { bytes: 200 * 1024 * 1024, files: 3000, plate: 600 * 1024, saved: 512 * 1024 };
export const CATEGORIES = [
  ['body', 'Human body'], ['energy', 'Energy and industry'], ['machines', 'Engines and machines'], ['space', 'Air and space'],
  ['computing', 'Computing'], ['physics', 'Physics'], ['chemistry', 'Chemistry'], ['life', 'Life sciences'],
  ['earth', 'Earth and environment'], ['maths', 'Mathematics'], ['other', 'Other'],
];
export const LIBRARIES = ['three', 'astronomy-engine'];
const CAT_IDS = new Set(CATEGORIES.map((c) => c[0]));
const PATH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._ -]+)*$/;
const IMAGE = /\.(svg|png|jpe?g|webp)$/i;

export class PackError extends Error {}
const fail = (m) => { throw new PackError(m); };
const str = (v, name, max, required = false) => {
  if (v == null || v === '') { if (required) fail(`"${name}" is required.`); return undefined; }
  if (typeof v !== 'string') fail(`"${name}" must be text.`);
  const t = v.trim();
  if (!t && required) fail(`"${name}" is required.`);
  if (t.length > max) fail(`"${name}" is longer than ${max} characters.`);
  return t;
};
/** a safe relative path inside a pack, or an error */
export function cleanPath(p, name = 'path') {
  if (typeof p !== 'string') fail(`"${name}" must be a file name.`);
  const t = p.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!PATH.test(t) || t.split('/').some((s) => s === '..' || s === '.')) fail(`"${p}" is not a usable file name: use letters, digits, "-", "_", "." and folders.`);
  return t;
}

/** Check a parsed simulation.json and return a clean copy. `has(path)` says whether a file is in the pack. */
export function checkManifest(raw, has = () => true) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('simulation.json must be an object.');
  if (raw.simulatorium !== PACK_API) fail(`"simulatorium" must be ${PACK_API} (the pack format this app understands).`);
  const m = { simulatorium: PACK_API };
  m.id = str(raw.id, 'id', 40, true);
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(m.id)) fail('"id" must be 2–40 lower-case letters, digits or dashes, e.g. "pendulum-lab".');
  m.name = str(raw.name, 'name', 60, true);
  m.entry = cleanPath(str(raw.entry, 'entry', 120, true), 'entry');
  if (!/\.m?js$/.test(m.entry)) fail('"entry" must be a .js file.');
  if (!has(m.entry)) fail(`The entry script "${m.entry}" is not in the pack.`);
  m.version = str(raw.version, 'version', 24) || '1.0.0';
  m.author = str(raw.author, 'author', 120);
  m.license = str(raw.license, 'license', 120);
  m.homepage = str(raw.homepage, 'homepage', 200);
  if (m.homepage && !/^https?:\/\//i.test(m.homepage)) fail('"homepage" must start with http:// or https://.');
  m.category = str(raw.category, 'category', 20) || 'other';
  if (!CAT_IDS.has(m.category)) fail(`"category" must be one of: ${[...CAT_IDS].join(', ')}.`);
  m.blurb = str(raw.blurb, 'blurb', 160) || '';
  m.description = str(raw.description, 'description', 3000) || m.blurb;
  if (!m.blurb) m.blurb = m.description.slice(0, 157) + (m.description.length > 157 ? '…' : '');
  const file = (key, test, what) => {
    if (raw[key] == null) return;
    const p = cleanPath(str(raw[key], key, 120), key);
    if (test && !test.test(p)) fail(`"${key}" must be ${what}.`);
    if (!has(p)) fail(`"${key}" names "${p}", which is not in the pack.`);
    m[key] = p;
  };
  file('plate', IMAGE, 'an .svg, .png, .jpg or .webp picture');
  file('science', /\.(md|txt)$/i, 'a .md file');
  file('help', /\.(md|txt)$/i, 'a .md file');
  if (raw.uses != null) {
    if (!Array.isArray(raw.uses) || raw.uses.some((u) => !LIBRARIES.includes(u))) fail(`"uses" may list: ${LIBRARIES.join(', ')}.`);
    m.uses = [...new Set(raw.uses)];
  }
  if (raw.vr != null) m.vr = !!raw.vr;
  if (raw.minutes != null) { if (typeof raw.minutes !== 'number' || !(raw.minutes > 0 && raw.minutes < 600)) fail('"minutes" must be a number of minutes.'); m.minutes = raw.minutes; }
  if (raw.tags != null) {
    if (!Array.isArray(raw.tags) || raw.tags.length > 6 || raw.tags.some((t) => typeof t !== 'string' || !t.trim() || t.length > 18)) fail('"tags" must be up to 6 short words.');
    m.tags = raw.tags.map((t) => t.trim());
  }
  const sceneLabel = str(raw.sceneLabel, 'sceneLabel', 24); if (sceneLabel) m.sceneLabel = sceneLabel;
  if (raw.scenes != null) {
    if (!Array.isArray(raw.scenes) || raw.scenes.length > 60) fail('"scenes" must be a list of at most 60 scenes.');
    const seen = new Set();
    m.scenes = raw.scenes.map((s, i) => {
      if (!s || typeof s !== 'object') fail(`Scene ${i + 1} must be an object.`);
      const sc = { id: str(s.id, `scenes[${i}].id`, 40, true), name: str(s.name, `scenes[${i}].name`, 60, true) };
      if (!/^[a-z0-9][a-z0-9-]*$/.test(sc.id)) fail(`Scene id "${sc.id}" must be lower-case letters, digits or dashes.`);
      if (seen.has(sc.id)) fail(`Scene id "${sc.id}" is used twice.`);
      seen.add(sc.id);
      const blurb = str(s.blurb, `scenes[${i}].blurb`, 160); if (blurb) sc.blurb = blurb;
      if (s.plate != null) { const p = cleanPath(s.plate, 'scene plate'); if (!IMAGE.test(p)) fail(`Scene "${sc.id}": the plate must be a picture.`); if (!has(p)) fail(`Scene "${sc.id}": "${p}" is not in the pack.`); sc.plate = p; }
      return sc;
    });
  }
  return m;
}

/** Check the file list of a pack (paths and sizes). Returns the total size. */
export function checkFiles(entries) {
  if (entries.length > PACK_LIMITS.files) fail(`A pack may hold at most ${PACK_LIMITS.files} files (this one has ${entries.length}).`);
  let total = 0;
  for (const [path, size] of entries) { cleanPath(path); total += size; }
  if (total > PACK_LIMITS.bytes) fail(`A pack may be at most ${Math.round(PACK_LIMITS.bytes / 1048576)} MB (this one is ${Math.round(total / 1048576)} MB).`);
  return total;
}
