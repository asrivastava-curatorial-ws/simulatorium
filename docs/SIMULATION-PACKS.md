# Write your own simulation

A simulation for Simulatorium is a **pack**: a folder with a `simulation.json`, one or more JavaScript files, and whatever pictures or data it needs. Zipped, it becomes a single `.simpack` file that anyone can add under **Your simulations**. Packs work offline, on every platform the app runs on, and in the single-simulation Player.

You can write a pack by hand, or have an AI assistant write it for you: the [last section](#write-a-pack-with-an-ai-assistant) is a prompt to paste. Either way, read the first three sections; they take ten minutes.

## 1. The smallest pack

```
my-sim/
  simulation.json     what the pack is
  main.js             the simulation
  science.md          the model, its limits, its sources (shown under "Science and sources")
  plate.svg           the picture on the card (16:9)
```

`simulation.json`:

```json
{
  "simulatorium": 1,
  "id": "my-sim",
  "name": "My Simulation",
  "version": "1.0.0",
  "author": "Your name",
  "license": "MIT",
  "category": "physics",
  "blurb": "One sentence that says what the visitor can do.",
  "entry": "main.js",
  "plate": "plate.svg",
  "science": "science.md",
  "minutes": 5,
  "tags": ["Guided"]
}
```

`main.js` exports one function. It receives `sim`, the whole interface to the app:

```js
export default function main(sim) {
  const c = sim.ui.panel('Controls');
  let speed = 1;
  c.slider({
    label: 'Speed', min: 0, max: 5, step: 0.1, value: speed, unit: 'turns/s',
    onInput: (v) => { speed = v; },
  });

  const view = sim.canvas();          // a canvas that fills the stage
  let angle = 0;
  sim.loop((dt) => {                  // called for every frame; dt = seconds since the last one
    angle += speed * 2 * Math.PI * dt;
    const { ctx, width, height } = view, th = sim.theme;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = th.accent; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(width / 2, height / 2);
    ctx.lineTo(width / 2 + 120 * Math.cos(angle), height / 2 + 120 * Math.sin(angle)); ctx.stroke();
  });
}
```

That is a complete simulation. The function may be `async`.

## 2. Try it, then pack it

You need [Node.js](https://nodejs.org) 20 or newer and the source of Simulatorium.

```sh
git clone https://github.com/asrivastava-curatorial-ws/simulatorium.git
cd simulatorium
npm install && npm run vendor

node scripts/pack.mjs new my-sim "My Simulation"     # copies the starter pack to packs/my-sim
node scripts/serve.mjs --pack packs/my-sim           # prints an address: open it in a browser
```

The app opens with your pack first in the catalogue, read live from the folder. Edit a file, then press **Restart** in the app. Errors appear on the stage and in the browser's console (F12).

When it works:

```sh
node scripts/pack.mjs check packs/my-sim             # checks simulation.json, the files and every import
node scripts/pack.mjs build packs/my-sim             # writes my-sim-1.0.0.simpack
```

Add the `.simpack` in the app under **Your simulations**, and test it once more there: an installed pack runs in a **sandbox** (section 7), which is stricter than the live view.

Three example packs come with the app (**Your simulations → Add the example simulations**) and their sources are in `packs/examples/`:

| Pack | Shows |
| --- | --- |
| `starter` | the minimum: canvas, slider, read-outs, plot, one guided experiment |
| `pendulum-lab` | a model kept in its own file, two plots, three experiments |
| `orbit-lab` | three.js, a time step that also runs in a headset, VR |

The thirteen built-in simulations in `web/sims/` are packs too, and are the best examples of larger work.

## 3. Rules that make a simulation good

1. **Keep the model apart from the picture.** Put the physics in its own file (`model.js`) with no drawing in it, in SI units, with every constant named and sourced. Then it can be read, tested with `node --test`, and trusted.
2. **Say what is true and what is simplified.** `science.md` should give the equations or method, the numbers and where they come from, what is left out, and how you checked the result (a known case, a textbook value, a conservation law).
3. **Use real time.** `sim.loop` gives you `dt`; never count frames. Take several small steps per frame if the model needs it. `dt` is never more than 0.1 s, and the loop stops while the app is paused.
4. **Draw from the theme.** Take colours and fonts from `sim.theme` so the pack looks right in every theme. Never rely on colour alone: add a word or a shape.
5. **Fit every screen.** The stage may be 1900 pixels wide or 360. Draw in a fixed design size and scale it (`use()` from `simulatorium/schematic.js`), or lay out from `view.width` and `view.height`.
6. **Touch first.** Targets of at least 40 pixels, no hover-only actions, no keyboard-only actions. A kiosk has no keyboard.
7. **Guide the visitor.** Two to five guided experiments turn a toy into a lesson: a question, a few steps that complete by themselves, and one sentence that says what was seen.
8. **Bring everything.** No network, no CDN links, no web fonts: an installed pack cannot reach the internet. Data goes in the pack and is read with `sim.json()`.

## 4. The `sim` object

| | |
| --- | --- |
| `sim.ui` | the control kit (section 5) |
| `sim.canvas(opts?)` | a canvas filling the stage → `{ canvas, ctx, width, height, dpr, onResize(fn) }`. Draw in CSS pixels; it is sharp on dense screens. `opts.context: 'webgl2'` for your own WebGL. |
| `sim.loop(fn)` | `fn(dt, t)` every frame. Returns a function that stops it. |
| `sim.three(opts?)` | three.js set up for you (section 6). Needs `"uses": ["three"]`. |
| `sim.guide(def)` | guided experiments (below) |
| `sim.theme` | colours `bg, stage, panel, card, line, ink, muted, accent, good, warn, bad, info, series[]`, the flag `dark`, and fonts `fontBody, fontHead, fontMono` |
| `sim.scene`, `sim.setScene(id)` | which variant is showing, when `simulation.json` lists `scenes` |
| `sim.json(path)`, `sim.text(path)`, `sim.bytes(path)`, `sim.asset(path)` | read a file of the pack; `asset` gives a URL for `<img>`, `Audio`, loaders |
| `sim.store.get(key, fallback)`, `.set(key, value)`, `.remove(key)` | small values kept on this device for this pack (JSON, 512 kB in all) |
| `sim.toast(text, kind?, seconds?)` | a short message; kind `'good'`, `'warn'` or `'bad'` |
| `sim.status(text)` | a line at the top of the stage, such as "Loading…" |
| `sim.title(text)` | text beside the name in the title bar |
| `sim.beep(kind)` | `'click'`, `'ok'`, `'error'`, `'alarm'`, `'tick'` (respects the app's sound setting) |
| `sim.audio()` | `{ ctx, out }`: the shared AudioContext and an output node that follows the volume setting, or `null` |
| `sim.keys` | the set of keys held down now (`'ArrowLeft'`, `'KeyA'` …) |
| `sim.on(name, fn)` | `'pause'`, `'resume'`, `'theme'`, `'settings'` |
| `sim.paused`, `sim.player`, `sim.kiosk`, `sim.manifest`, `sim.settings` | state of the app |
| `sim.restart()`, `sim.exit()`, `sim.fail(error)` | |

### Guided experiments

```js
sim.guide({
  intro: 'What this simulation is about, in one or two sentences.',
  experiments: [{
    id: 'period', title: 'Does a wider swing take longer?', minutes: 3, level: 'starter',
    setup: () => { /* put the model in a known state */ },
    steps: [
      { text: 'Set the angle to **10°** and watch three swings.', hint: 'Use the Release angle slider.', done: () => angle === 10 && swings >= 3 },
      { text: 'Now **90°**. Compare the periods.', done: () => angle >= 89 && swings >= 3, hold: 1 },
      { text: 'A step without `done` shows a Next button.' },
    ],
    outro: 'One or two sentences: what was seen, and why.',
  }],
});
```

A step with `done` completes by itself once `done()` has stayed true for `hold` seconds (0.6 by default). `text` may be a function that returns the text; `enter()` runs when the step begins. Text is inline Markdown: bold between double asterisks, italic between single ones, code between backquotes. Write steps as actions on controls that exist, and test every `done()` by doing the step.

## 5. Controls: `sim.ui`

```js
const ui = sim.ui;
ui.configure({ panelWidth: 360, panelSide: 'right' });

const p = ui.panel('Reactor');                    // a titled, collapsible section of the side panel
p.note('A line of *inline Markdown*.');
const s = p.slider({ label: 'Power', min: 0, max: 100, step: 1, value: 50, unit: '%', onInput: (v) => {}, onChange: (v) => {} });
s.value = 60;                                     // also: log: true, digits, format: (v) => text, nudge: true
const sw = p.toggle({ label: 'Pump', value: true, onChange: (on) => {} });
const sel = p.select({ label: 'Fuel', value: 'h2', options: [{ value: 'h2', label: 'Hydrogen' }, { value: 'ch4', label: 'Methane' }], onChange: (v) => {} });
const seg = p.segmented({ label: 'View', value: 'a', options: [{ value: 'a', label: 'Side' }, { value: 'b', label: 'Top' }], onChange: (v) => {} });
const b = p.button({ label: 'Start', kind: 'primary', title: 'Start the pump', onClick: () => {} });   // b.label('Stop'), b.disable(), b.pressed(true)
p.buttons([{ label: 'One', onClick() {} }, { label: 'Two', onClick() {} }]);

const r = p.readouts({ power: { label: 'Power', unit: 'MW', digits: 0 }, temp: { label: 'Outlet', unit: '°C', digits: 1 } }, { cols: 2 });
r.set({ power: 512, temp: 293.4 });               // every frame is fine
r.temp.set(310.2, 'warn');                        // '', 'ok', 'warn' or 'bad'
const bar = p.bar({ label: 'Level', min: 0, max: 10, unit: 'm', zones: [{ from: 0, to: 2, state: 'bad' }] });   // bar.set(6.2)
const ann = p.annunciator([{ id: 'lowFlow', label: 'LOW FLOW' }]);      // ann.set('lowFlow', 'alarm')  ('off' | 'ok' | 'warn' | 'alarm')
const tab = p.table({ columns: [{ label: 'Stage', key: 'n' }, { label: 'ppm', key: 'x', num: true }] });   // tab.set([{ n: 1, x: 150 }])
const two = p.columns(2);                         // a row of two columns; two.slider(...), …
p.add(myElement);                                 // any DOM element of your own

const [a, c] = ui.tabs(['Controls', 'Systems']);  // tabs across the side panel: a.panel('Pumps'), c.panel('Valves'), a.select()
const card = ui.card('tl', 'Now');                // a card over a corner of the stage: 'tl' 'tr' 'bl' 'br' 'tc' 'bc'; card.show(false)

const plot = ui.plot({ title: 'Power', height: 150, x: { window: 60, label: 's' }, y: { label: 'MW', min: 0 }, series: [{ id: 'p', label: 'thermal' }, { id: 'e', label: 'electric' }] });
plot.push(t, { p: 2100, e: 700 });                // a strip chart that scrolls
const xy = ui.plot({ mode: 'xy', x: { label: 'V', log: true }, y: { label: 'p' }, series: [{ id: 'cycle' }] });
xy.set('cycle', xs, ys); xy.point('cycle', x, y); xy.refs([{ y: 100, label: 'limit' }]); xy.clear();

const term = ui.dock().terminal({ height: 240, prompt: '$ ', onCommand(line, term) { term.print('you typed ' + line); } });
term.chips([{ label: 'help' }, { label: 'commit…', insert: 'git commit -m ""' }]);   // tappable commands, for touch screens
```

Plots go into the **dock**, the strip under the stage, unless you give `parent`. `ui.showPanel(false)` and `ui.showDock(false)` give the room to the stage; `ui.style(css)` adds CSS of your own.

### Helpers you can import

```js
import { clamp, lerp, lag, rk4, bisect, interp1, solveLinear, PID, rng, fmt, fmtGroup, fmtTime, h, markdown } from 'simulatorium/index.js';
import { use, text, tag, pipe, arrow, vessel, pump, valve, turbine, coil, roundRect, tempColor } from 'simulatorium/schematic.js';   // for flow diagrams
import { pSat, tSat, satProps } from 'simulatorium/steam.js';                        // water and steam at saturation
import { equilibrium, reactants, blend } from 'simulatorium/thermo.js';              // gases and chemical equilibrium (NASA polynomials)
import { atmosphere } from 'simulatorium/atmosphere.js';                             // the 1976 standard atmosphere
import { words, options, table, sed } from 'simulatorium/shell.js';                  // for simulations driven by typed commands
import { parseYaml } from 'simulatorium/yaml.js';
```

`use(view, 1000, 600, () => { … })` lets you draw in a fixed 1000 × 600 design and scales it to the stage. `rk4(f, t, y, h)` advances a system of differential equations by one step. Every helper has a comment in `web/runtime/`.

## 6. three.js and VR

```json
{ "uses": ["three"], "vr": true }
```

```js
export default async function main(sim) {
  const kit = await sim.three({ controls: 'orbit', xr: true });     // also: background, fov, near, far, continuous: false, logDepth
  const { THREE, scene, camera } = kit;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 2));
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: sim.theme.accent }));
  scene.add(box); camera.position.set(2, 2, 4); camera.lookAt(0, 0, 0);
  sim.loop((dt) => { box.rotation.y += dt; kit.invalidate(); });
}
```

The kit gives `{ THREE, renderer, scene, camera, rig, controls, canvas, xr, invalidate(), fit(box), onTap(fn), rayFrom(event), label(text, opts) }`. Import add-ons as `three/addons/…` (the shipped ones are in `web/vendor/three/addons`).

With `xr: true` an **Enter VR** button appears on headsets. In VR, `kit.xr.presenting` is true, the same `sim.loop` keeps running, `kit.xr.onSelect((raycaster) => …)` reports the trigger, `kit.xr.gamepads()` gives sticks and buttons, and `kit.xr.onStart` / `onEnd` let you resize the scene: one unit is one metre for the viewer, so a model the size of a planet should be shrunk to table size and placed about a metre in front (see `orbit-lab`). Move `kit.rig`, not the camera, to move the viewer. The side panel is not visible in a headset: give the scene a sensible default and keep the essential actions on the controllers.

Other libraries: `"uses": ["astronomy-engine"]` gives accurate positions of the Sun, Moon and planets (`import * as Astronomy from 'astronomy-engine'`).

## 7. What an installed pack may and may not do

An installed pack runs in a sandboxed frame. It **can** draw, compute, play sounds, use WebGL, WebXR and Web Workers (made from `sim.asset(path)`), and read its own files. It **cannot** reach the network, read other packs or the app's data, use `localStorage`, `indexedDB` or cookies (use `sim.store`), open windows, or import anything except its own files, the runtime (`simulatorium/…`) and the libraries it names under `uses`.

Limits: 200 MB and 3000 files per pack; 512 kB in `sim.store`; the plate at most 600 kB.

## 8. `simulation.json` in full

| Field | |
| --- | --- |
| `simulatorium` | `1`, the pack format |
| `id` | 2 to 40 lower-case letters, digits or dashes; unique |
| `name`, `version`, `author`, `license`, `homepage` | shown on the pack's page |
| `category` | `body`, `energy`, `machines`, `space`, `computing`, `physics`, `chemistry`, `life`, `earth`, `maths` or `other` |
| `blurb` | one sentence for the card (160 characters) |
| `description` | paragraphs for the page behind the card (Markdown) |
| `entry` | the script with the default export |
| `plate` | the card picture: `.svg`, `.webp`, `.png` or `.jpg`, 16:9 |
| `science`, `help` | Markdown pages |
| `uses` | `["three"]`, `["astronomy-engine"]` |
| `vr` | `true` if it has a VR mode |
| `minutes` | a typical visit |
| `tags` | up to 6 short words, such as `Guided`, `3D`, `VR`, `Sound` |
| `scenes`, `sceneLabel` | variants to choose from: `[{ "id": "francis", "name": "Francis turbine", "blurb": "…", "plate": "…" }]`. The chosen one is in `sim.scene`; call `sim.setScene(id)` when it changes. |

## Write a pack with an AI assistant

An assistant that can write JavaScript can write a pack. Give it the facts it cannot know, ask for the model first, and check the science yourself.

1. Start a conversation and paste the prompt below. Replace the three lines in capitals.
2. Attach or paste `docs/simulatorium.d.ts` (the whole API, about 300 lines) and, if you can, `packs/examples/starter/main.js`.
3. Read the assistant's `model.js` and `science.md` before anything else. Ask it for the source of every number. Run the checks it wrote.
4. Save the files into `packs/<id>/`, run `node scripts/pack.mjs check packs/<id>` and paste any message back to the assistant.
5. Try it with `node scripts/serve.mjs --pack packs/<id>`. Describe what is wrong in plain words; attach a screenshot if the assistant can read one.

```text
You are writing a simulation pack for Simulatorium, a free offline app of interactive science and
engineering simulations used in science museums and classrooms. I attach simulatorium.d.ts, the
complete API; use nothing outside it.

THE SUBJECT: <for example: a tidal power station on an estuary>
THE VISITOR: <for example: museum visitors aged 12 and over; 5 minutes; a touch screen, no keyboard>
WHAT THEY SHOULD UNDERSTAND AFTERWARDS: <one or two sentences>

Work in this order and stop after each step for my reply.

Step 1, the model. Propose the physical model: its state variables, equations, constants with SI
units and a published source for each (textbook, standard or paper: author, title, year), the range
in which it is valid, what it leaves out, and three numerical checks against known values. Do not
write code yet. If you are unsure of a number, say so; never invent a source.

Step 2, model.js. Write the model as an ES module with no drawing and no access to the page: pure
functions or a small class, SI units, real time steps (dt in seconds), named constants. Write
model.test.mjs for `node --test` with the three checks from step 1.

Step 3, the pack. Write simulation.json, main.js, science.md and plate.svg.
- main.js: `export default function main(sim) { … }`. Import the model with a relative path.
  Controls from sim.ui in the side panel, read-outs with units, at least one plot, and the picture
  on sim.canvas() drawn from sim.theme colours and scaled to any size of stage (360 to 1900 pixels
  wide) with use() from 'simulatorium/schematic.js'. Advance the model in sim.loop((dt) => …) with
  dt, never by counting frames.
- Two to four guided experiments with sim.guide(): each a question, 2 to 5 steps whose done()
  functions read the model's state, and an outro that states what was seen.
- Everything must work by touch alone. No network requests, no CDN links, no external fonts or
  images, no localStorage (use sim.store). Only these imports are allowed: relative files of the
  pack, 'simulatorium/…' modules, and 'three' or 'astronomy-engine' if listed under "uses".
- science.md: the model in words and equations, the constants and their sources, what is
  simplified, and how it was checked.
- Plain, exact language. Quantities with units. No brand names or copyrighted characters.

Give every file in full, each in its own code block headed by its path. After my feedback, send
only the files that changed, again in full.
```

Useful follow-ups: "The picture overflows on a narrow screen: lay it out from the design size and `use()`." · "Step 2 of the second experiment never completes: its `done()` tests a value the slider cannot reach." · "`node scripts/pack.mjs check` says: …" · "Give the source and page for the value of …; if you cannot, mark it as an assumption in science.md."

An assistant writes plausible physics as easily as correct physics. The checks in step 2 and your own reading of `science.md` are what make the result fit for a museum.

## Share it

A `.simpack` is one file: send it, put it on a web page, or attach it to a release. To offer a pack for inclusion in Simulatorium itself, open a pull request that adds the folder under `web/sims/`, its id to `web/sims/order.json`, and a test of the model under `tests/`. Built-in simulations are MIT-licensed; assets under other free licences are welcome with their notices.
