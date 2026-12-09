# Building Simulatorium

The app is the folder `web/`: plain HTML, CSS and JavaScript modules, with its libraries and fonts already inside. There is no build step for it. Everything below is for testing, for the desktop and Android apps, and for making a release.

## Run from source

```sh
git clone https://github.com/asrivastava-curatorial-ws/simulatorium.git
cd simulatorium
node scripts/serve.mjs                 # then open http://127.0.0.1:48733/
```

Node.js 20 or newer is all this needs. Any other static web server works as well: `python3 -m http.server -d web 48733`.

## Test

```sh
npm test                               # the models, the runtime and the tools: about half a minute, nothing to install
cd src-tauri && cargo test             # the desktop shell: command line, file names, the built-in web server
```

Run the shell's tests on Linux or macOS (or in WSL). On Windows the test program lacks the Common Controls manifest that Tauri needs and stops with `STATUS_ENTRYPOINT_NOT_FOUND`; the app itself is not affected.

The models are tested against published values: steam tables, flame temperatures, the handbook performance of the aeroplane, Kepler's laws, and so on. `docs/SCIENCE.md` lists what is checked for each simulation.

### Generated files

Five things in `web/` are generated, and are committed so that the folder works as it is:

| File | From | Made by |
| --- | --- | --- |
| `web/sims/index.json` | the `simulation.json` of every folder in `web/sims/`, in the order of `web/sims/order.json` | `npm run index` |
| `web/runtime/modules.json` | the runtime's modules | `npm run index` |
| `web/docs/`, `web/licenses/Simulatorium-MIT.txt` | `docs/SIMULATION-PACKS.md`, `docs/simulatorium.d.ts`, `LICENSE` | `npm run index` |
| `web/examples/*.simpack` | `packs/examples/` | `npm run index` |
| `web/offline.json`, `web/sw.js` | every file in `web/`, and `scripts/sw.template.js` | `npm run index` |

**Run `npm run index` after changing anything in `web/`, `docs/` or `packs/examples/`.** A test fails if the lists are out of date, because a stale `offline.json` would leave installed browser copies on the old version.

The libraries in `web/vendor/` are copies, made from `node_modules` by `npm run vendor`. The scripts and tests use those copies, so a fresh clone needs no `npm install`. To update one: change its version in `package.json`, run `npm install`, then `npm run vendor` and `npm run index`.

## The desktop apps (Linux, Windows)

They are [Tauri 2](https://tauri.app) apps: a small Rust program (`src-tauri/`) that shows `web/` in the system's web view and embeds its files. You need [Rust](https://rustup.rs) and, on Linux, the WebKitGTK development packages:

```sh
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

On Windows: the *Desktop development with C++* tools of Visual Studio Build Tools, and Rust. WebView2 is part of Windows 10 and 11.

```sh
npm ci                                 # the Tauri command-line tool
npm run desktop:build                  # Simulatorium:         src-tauri/target/release/bundle/
npm run player:build                   # Simulatorium Player:  the same folder
```

On Linux this makes `.deb`, `.rpm` and `.AppImage` files; on Windows an installer (`-setup.exe`). The two apps differ only in `src-tauri/tauri.player.conf.json`: name, identifier, and the page they open. Copy the first app's packages elsewhere before building the second: the second build clears the AppImage folder.

To work on the shell with the pages reloading from `web/`:

```sh
npm run desktop:dev
```

### Icons

```sh
npx tauri icon web/app/icon.svg        # writes src-tauri/icons/ (the Windows Store and iOS sizes it also makes are not kept)
rsvg-convert -w 192 -h 192 web/app/icon.svg -o web/app/icon-192.png
rsvg-convert -w 512 -h 512 web/app/icon.svg -o web/app/icon-512.png
rsvg-convert -w 512 -h 512 web/app/icon-maskable.svg -o web/app/icon-maskable-512.png
```

## Android

The same Tauri project builds an APK. You need Android Studio's SDK and NDK, `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME` set, and the Rust targets:

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
npx tauri android init                 # writes src-tauri/gen/android (not kept in the repository)
npx tauri icon web/app/icon.svg        # now also writes the Android launcher icons
npx tauri android build --apk --target aarch64 armv7
```

The APK is in `src-tauri/gen/android/app/build/outputs/apk/`. A release APK must be signed before it installs; `.github/workflows/android.yml` does it with `zipalign` and `apksigner`, taking the keystore from repository secrets.

> The Android build is set up but has not been run by the author of this document. The route that has been tested for phones and tablets is the browser: open the app from an `https://` address and install it (see `docs/VR.md`, way A, which is the same for a phone).

## The browser build

It is `web/` as it is. To hand it over as one file:

```sh
(cd web && zip -qr ../simulatorium-web-1.0.0.zip .)
```

Unpacked on any web server, it runs. Served from an `https://` address it can be installed and used offline.

## Making a release

1. Set the version in `package.json`, `web/app/version.js`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`; add a section to `CHANGELOG.md`.
2. `npm run index && npm test && (cd src-tauri && cargo test)`
3. Commit, then tag and push:

```sh
git tag v1.0.1 && git push origin main v1.0.1
```

The tag starts `.github/workflows/release.yml`, which builds both apps for Linux and Windows, the browser zip and the example packs, and attaches them, with checksums, to a draft release on GitHub. Read the draft, then publish it.

Two more workflows are started by hand (Actions → the workflow → Run workflow): `pages.yml` publishes `web/` on GitHub Pages, and `android.yml` builds the APK.

The Linux packages are built on Ubuntu 24.04 and need its C library (glibc 2.39) or a newer one. For an older distribution, build there from source.

## Other tools

| | |
| --- | --- |
| `node scripts/pack.mjs new\|check\|build` | start, check and zip a simulation pack (`docs/SIMULATION-PACKS.md`) |
| `node scripts/serve.mjs --pack FOLDER` | the app with a pack you are writing, served live |
| `node scripts/serve.mjs --pwa` | serve the real service worker, to try offline use |
| `python3 -I scripts/data/thermo-data.py nasa_gas.yaml web/runtime/thermo-data.js` | rebuild the gas property table from Cantera's `nasa_gas.yaml` |
