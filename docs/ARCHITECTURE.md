# How Simulatorium is put together

```
┌────────────────────────────── the app: web/ ───────────────────────────────┐
│  index.html  the portal: catalogue, Settings, Your simulations, guide      │
│  player.html the Player: one simulation, kiosk behaviour                   │
│      │                                                                     │
│      │  app/host.js starts a simulation in a frame and talks to it         │
│      ▼                                                                     │
│  ┌── a frame per simulation ──────────────────────────────────────────┐    │
│  │  runtime/   the `sim` object: stage, controls, plots, guide, 3D    │    │
│  │  the pack   simulation.json + its scripts and assets               │    │
│  └────────────────────────────────────────────────────────────────────┘    │
└────────────────────────────────────────────────────────────────────────────┘
   opened by:  a web browser (any static web server, or installed for offline use)
               the desktop and Android apps (src-tauri/: a window, kiosk mode, a few file commands)
```

There is no build step and no framework. `web/` is plain ES modules; the libraries it uses (three.js, Astronomy Engine, fflate, es-module-lexer) and its fonts are copied into `web/vendor/`. What you clone is what runs.

## The folders

| | |
| --- | --- |
| `web/app/` | the portal and the Player: catalogue (`catalog.js`), running a simulation (`host.js`), packs (`packs.js`, `manifest.js`, `rewrite.js`), settings and storage (`store.js`), dialogs and shared pieces (`shell.js`), offline use (`offline.js`), the bridge to the desktop app (`native.js`) |
| `web/runtime/` | what a simulation sees: `api.js` (the `sim` object), `ui.js`, `plot.js`, `terminal.js`, `guide.js`, `three-kit.js`, and the helper modules (`math.js`, `schematic.js`, `steam.js`, `thermo.js`, `atmosphere.js`, `shell.js`, `yaml.js`); `runtime.css` and `themes.js` are the design system |
| `web/sims/<id>/` | the built-in simulations. Each is a pack: `simulation.json`, an entry script, a model in its own file(s), `science.md`, a plate |
| `web/vendor/` | third-party libraries and fonts, with their licences |
| `packs/examples/` | example packs for authors; zipped into `web/examples/` |
| `scripts/` | `serve.mjs` (web server), `pack.mjs` (pack tool), `build-index.mjs` (generated lists), `vendor.mjs` |
| `src-tauri/` | the desktop and Android shell, in Rust |
| `tests/` | tests of the models, the runtime, the tools and the documents |
| `docs/` | these documents |

## Everything is a pack

A built-in simulation and one that a user adds have the same form and use the same API. They differ only in how they are loaded:

| | Built-in | Added by the user |
| --- | --- | --- |
| Lives in | `web/sims/<id>/` | the browser's IndexedDB, as the unzipped files of the `.simpack` |
| Frame | `sim.html`, same origin | a `srcdoc` frame with `sandbox="allow-scripts allow-pointer-lock"`: its own opaque origin |
| Files reach it | by URL | in one message; scripts become `blob:` modules with their imports rewritten (`app/rewrite.js`) |
| May import | its files, `simulatorium/…`, `three`, `astronomy-engine` | the same; nothing else resolves inside the frame |
| Policy | `default-src 'self'` | `default-src 'none'`, with `blob:` and `data:` only |

The portal lists built-ins from `web/sims/index.json` and added packs from IndexedDB; a pack keeps its id and is addressed as `pack~<id>`, so it can never shadow a built-in.

### Host and frame

`app/host.js` and the frame talk in small messages (`postMessage`), all validated on receipt:

| From the frame | |
| --- | --- |
| `hello` | the frame's start-up script is running; the host answers with the boot data: manifest, scene, theme, settings, saved values, and for a sandboxed pack every file |
| `ready`, `error` | the simulation's entry function has returned, or thrown |
| `title`, `scene`, `guide`, `xr` | text for the title bar; the scene now showing; "this simulation has guided experiments"; "VR is available" |
| `store` | save or remove one small value (the host enforces the 512 kB limit) |
| `activity` | somebody touched the simulation (resets the idle timer of a kiosk) |
| `exit`, `restart`, `escape` | requests to the app |

| To the frame | |
| --- | --- |
| `event` `pause` / `resume` / `settings` | a dialog is open, the page is hidden, the theme or volume changed |
| `command` `guide` | the Guide button was pressed |

A simulation never touches the portal's page, storage or other simulations. Saved values live with the portal, keyed by the simulation's id.

## Safety

- **No network.** Every page carries a Content-Security-Policy without any remote source: `index.html`, `player.html` and `sim.html` allow only their own files, `blob:` and `data:`; the sandbox frame allows only `blob:` and `data:`. A script that tries to fetch from the internet is refused by the browser.
- **Added packs are untrusted.** They run in the sandbox frame: a separate origin with no cookies, no storage, no access to the parent page, no pop-ups, no downloads, no forms. When a pack is added, its `simulation.json`, file names and sizes are checked. When it starts, its relative imports are rewritten to the pack's own files, and `simulatorium/…` and the libraries it names resolve through an import map; any other import does not resolve, and a remote address is refused by the policy. (`node scripts/pack.mjs check` reports such imports to authors beforehand.)
- **Text is never markup.** The Markdown renderer (`runtime/md.js`) builds DOM nodes and never sets `innerHTML`; links are shown only for `http(s)` addresses, and not at all on a kiosk.
- **The shell does little.** The Rust side offers ten commands (`src-tauri/src/lib.rs`): read the options of the command line, read the one pack file named there, save an exported file to Downloads without overwriting, full screen, open a Player window, quit, and start or stop the built-in web server. That server answers GET for the embedded files only.

## Storage on a device

| What | Where |
| --- | --- |
| settings, finished experiments, values saved by simulations, the Player's chosen simulation | `localStorage`, keys beginning `simulatorium:` |
| added packs | IndexedDB database `simulatorium` |
| the app itself, in a browser | Cache Storage, managed by `sw.js` |

The desktop app and each browser keep their own copies of these.

## Offline use in a browser

`web/sw.js` is a service worker generated by `scripts/build-index.mjs`. `web/offline.json` lists every file with a version derived from their contents. At installation the worker stores everything except large media (the 3D models of the atlas, 65 MB); those are stored when first used, or all at once from Settings. A new version is taken up at the next start of the app, never during a visit. `scripts/serve.mjs` serves a self-removing worker unless started with `--pwa`, so nothing is cached while developing.

## The shell (`src-tauri/`)

A Tauri 2 program. `cli.rs` reads the command line; `lib.rs` opens the window (`index.html`, or `player.html` for the Player build and for `--play`), applies kiosk mode, and holds the commands; `serve.rs` is the web server for `--share`, `--browser` and the two buttons in Settings. The files of `web/` are embedded in the program. The Player is the same program built with `tauri.player.conf.json`, which changes its name and identifier.

`web/app/native.js` is the only place the pages call the shell, and every call has a fallback, which is why the same pages run in a plain browser.

## The design

The look comes from the Anatomical Atlas: a dark ground (`#101515`), warm gold accents (`#e8cfa3`), Gelasio for headings, and plates on the cards. It is defined once, as CSS variables, in `runtime/themes.js`; the themes *Atlas* (default), *GitHub dark* (with JetBrains Mono) and *Paper* (light) only change those variables. Simulations read the same values from `sim.theme`, so a new theme reaches every simulation.

## Adding a built-in simulation

1. Make `web/sims/<id>/` as a pack (`docs/SIMULATION-PACKS.md`), with the model in its own module.
2. Add the id to `web/sims/order.json`.
3. Add `tests/<id>.test.mjs` that checks the model against published values.
4. `npm run index && npm test`.
