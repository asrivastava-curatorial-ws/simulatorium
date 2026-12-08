# Changes

## 1.0.0

The first release.

- **Portal**: a catalogue of all simulations with categories and search, Settings (three themes, text size, sound, idle return), *Your simulations* for added packs, and the guide and credits inside the app.
- **Player**: one simulation only, for kiosks and exhibit stations: kiosk mode, idle restart with a title screen, a staff menu behind a long press and an optional PIN, options on the command line or in the address.
- **Thirteen built-in simulations**: Anatomical Atlas, Nuclear Power Plant (PHWR-700, VVER-1000), Heavy Water Plant, Dam and Hydroelectric Plant, Piston Engine, Rocket Engine, Flight Simulator, Planetarium, Data Centre, Git, Docker, Kubernetes, Database.
- **Packs**: a documented format and API for user-written simulations, a sandbox without network access, the pack tool (`new`, `check`, `build`), a live development mode, three example packs, and a guide that includes a prompt for AI assistants.
- **Platforms**: desktop apps for Linux and Windows (Tauri 2), a browser build that installs and works offline, VR through WebXR, an experimental Android build.
- **Sharing**: the desktop app can serve itself to other devices on the network and open itself in a web browser.

### Anatomical Atlas, compared with its stand-alone version 1.1.0

- Runs inside the portal and the Player as a simulation pack (version 2.0.0); the separate launcher programs are gone.
- The first screen, the sixteen collections, the search, Focus and Isolate, and the VR mode are kept, in the same design, which the rest of Simulatorium now follows. The models and their attributions are unchanged.
- New: **Hide** a structure to see what lies beneath it, and **Fade the rest** to see where a selected structure sits in the body.
- Works on phones: the list moves below the model on narrow screens.
- three.js r175 → r187, and the renderer no longer keeps a copy of every frame (`preserveDrawingBuffer`), which was a cost on tablets.
- Says what to do when a model cannot be read, instead of pointing at WebGL.
- The credits file describes how the atlas now runs; the licence texts it referred to but did not ship are no longer cited.
