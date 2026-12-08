# Simulatorium

**Interactive science and engineering simulations that work without a network.**

One app with a catalogue of simulations to choose from and play; a separate **Player** that shows a single simulation on a kiosk or exhibit station; and a pack format with which anyone can add simulations of their own, written by hand or with an AI assistant. Free and open source (MIT). Linux, Windows, Android, any modern web browser, and VR headsets.

![The catalogue](docs/images/catalogue.webp)

## What is inside

| | Simulation | You can |
| --- | --- | --- |
| Human body | **Anatomical Atlas** | turn, search, isolate and hide more than 2,600 named structures in sixteen collections, in 3D and in VR |
| Energy and industry | **Nuclear Power Plant** | run a PHWR-700 or a VVER-1000 from the control room: rods, boron, pumps, turbine, xenon, decay heat, a station blackout, a pipe break |
| | **Heavy Water Plant** | enrich deuterium by the two processes India's plants use: hydrogen sulphide–water and ammonia–hydrogen exchange |
| | **Dam and Hydroelectric Plant** | meet the demand for power with Francis, Pelton or Kaplan turbines, carry a reservoir through a monsoon year, pass a flood, hold the frequency of an island grid |
| | **Data Centre** | follow every kilowatt from the grid to the servers and out as heat; tune the cooling; survive a power cut |
| Engines and machines | **Piston Engine** | watch a four-stroke cycle in slow motion with real thermodynamics: spark timing, mixture, knock, torque, sound; eight engines, four fuels |
| | **Flight Simulator** | fly a four-seat trainer with a six-degrees-of-freedom flight model: take off, turn, stall, land; keyboard, touch, gamepad or VR |
| Air and space | **Rocket Engine** | design a liquid rocket engine, burn real propellants to chemical equilibrium, fly it from the pad to vacuum; compare with Vikas, CE-20, RS-25, F-1 and RD-180 |
| | **Planetarium** | see the sky from anywhere on Earth at any moment: 5,000 stars, constellations in Latin, English and Hindi, planets, eclipses, a dome view, VR |
| Computing | **Git**, **Docker**, **Kubernetes**, **Database** | type real commands into a practice system that cannot break, and watch what they do: commits and branches, image layers and containers, pods and rolling updates, indexes, locks and the write-ahead log |

Most simulations have **guided experiments**: a question, a few steps that complete as you do them, and a sentence that says what you saw. Every one has a **Science and sources** page with its model, its data and its limits.

| | | |
| --- | --- | --- |
| ![Nuclear power plant](docs/images/nuclear-plant.webp) | ![Anatomical atlas](docs/images/anatomical-atlas.webp) | ![Flight simulator](docs/images/flight.webp) |
| ![Rocket engine](docs/images/rocket-engine.webp) | ![Planetarium](docs/images/planetarium.webp) | ![Kubernetes](docs/images/kubernetes.webp) |

## Get it

**Installers** are on the [Releases page](https://github.com/asrivastava-curatorial-ws/simulatorium/releases): `.deb`, `.rpm` and `.AppImage` for Linux, a setup program for Windows, and a zip of the browser build. Each comes as *Simulatorium* (everything) and *Simulatorium Player* (one simulation).

```sh
# Debian, Ubuntu and relatives
wget https://github.com/asrivastava-curatorial-ws/simulatorium/releases/download/v1.0.0/simulatorium_1.0.0_amd64.deb
sudo apt install ./simulatorium_1.0.0_amd64.deb
simulatorium
```

**From source**, with nothing but [Node.js](https://nodejs.org) 20 or newer:

```sh
git clone https://github.com/asrivastava-curatorial-ws/simulatorium.git
cd simulatorium
node scripts/serve.mjs          # then open http://127.0.0.1:48733/
```

There is no build step: the folder `web/` is the app, libraries included. Any static web server can serve it.

**On a phone, a tablet or a headset**, open the app from an `https://` address in the browser and choose *Install app*; it then runs offline. [docs/VR.md](docs/VR.md) describes this and two ways that need no internet at all.

## The Player

![The Player waiting for a visitor](docs/images/player.webp)

```sh
simulatorium-player --sim hydro-plant --scene pelton --kiosk
```

shows one simulation, full screen, with no way out for visitors. It starts afresh and shows a title screen when nobody has touched it for three minutes. In a browser the same station is `player.html?sim=hydro-plant&scene=pelton&kiosk=1`. Options, the staff menu and recipes for Linux, Windows and tablets are in [docs/PLAYER-AND-KIOSK.md](docs/PLAYER-AND-KIOSK.md).

## Your own simulations

A simulation is a **pack**: a folder with a `simulation.json` and a script that receives one object, `sim`.

```js
export default function main(sim) {
  let speed = 1, angle = 0;
  sim.ui.panel('Controls').slider({ label: 'Speed', min: 0, max: 5, value: 1, unit: 'turns/s', onInput: (v) => { speed = v; } });
  const view = sim.canvas();
  sim.loop((dt) => {
    angle += speed * 2 * Math.PI * dt;
    const { ctx, width, height } = view;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = sim.theme.accent; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(width / 2, height / 2);
    ctx.lineTo(width / 2 + 120 * Math.cos(angle), height / 2 + 120 * Math.sin(angle)); ctx.stroke();
  });
}
```

```sh
node scripts/pack.mjs new my-sim "My Simulation"     # a starting point in packs/my-sim
node scripts/serve.mjs --pack packs/my-sim           # the app, with your pack served live
node scripts/pack.mjs build packs/my-sim             # my-sim-1.0.0.simpack, to add under "Your simulations"
```

Packs get sliders, read-outs, plots, guided experiments, three.js and VR from the runtime, and run in a sandbox with no network and no access to the device. The thirteen built-in simulations are packs too.

**[docs/SIMULATION-PACKS.md](docs/SIMULATION-PACKS.md)** is the full guide. Its last section is a prompt to give to an AI assistant, with the order of work that keeps the science honest: model and sources first, tests second, the picture last.

## How accurate is it?

Each simulation computes its numbers from published physics and engineering data, lists what it leaves out, and is tested against values you can look up: steam tables, flame temperatures, the handbook performance of the aeroplane, the in-hour equation, Kepler's laws, what Git itself prints. `npm test` runs those checks. [docs/SCIENCE.md](docs/SCIENCE.md) says what is checked for each one.

They are teaching models. They are not tools for design, plant operation, flight training or medical decisions.

## What has been tested, and what has not

| | |
| --- | --- |
| The models and the runtime | tested by `npm test` on every change |
| Chromium-based browsers, desktop and phone-sized | every simulation, the Player, added packs and offline use opened and exercised automatically in headless Chrome |
| The Linux desktop apps | built on Ubuntu 24.04, installed from the `.deb` files and run on a virtual screen with software rendering: catalogue, simulations, 3D, Player and kiosk options, packs, export, the built-in web server. Not yet run on a desktop with a graphics card |
| Windows | the installer is built by the release workflow; it has not been run by the author of this version |
| Android | a build workflow exists and is marked experimental; the tested route for phones and tablets is the browser |
| VR headsets | written to the WebXR standard; not yet tried on a headset or with an emulator |
| Firefox and Safari | not yet tried |

Reports from any of the untested rows are welcome.

## Documents

| | |
| --- | --- |
| [docs/SIMULATION-PACKS.md](docs/SIMULATION-PACKS.md) | write a simulation, by hand or with an AI assistant |
| [docs/simulatorium.d.ts](docs/simulatorium.d.ts) | the whole pack API, as types |
| [docs/PLAYER-AND-KIOSK.md](docs/PLAYER-AND-KIOSK.md) | the Player, kiosk mode, exhibit stations |
| [docs/VR.md](docs/VR.md) | headsets, and getting the app onto them |
| [docs/SCIENCE.md](docs/SCIENCE.md) | models, sources, checks and limits |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | how it is put together, and why it is safe to add packs |
| [docs/BUILDING.md](docs/BUILDING.md) | tests, desktop and Android builds, releases |
| [web/licenses/CREDITS.md](web/licenses/CREDITS.md) | software, fonts, models and data, with their licences |

## Licence

The program is under the [MIT licence](LICENSE), © 2026 Abhisht Srivastava. The anatomical models, the star data, the fonts and the libraries keep their own licences (CC BY-SA 4.0, CC BY 4.0, BSD, OFL, MIT); they are listed in [web/licenses/CREDITS.md](web/licenses/CREDITS.md) and inside the app under *Settings → Credits and licences*.

Simulatorium grew out of the [Anatomical Atlas](https://github.com/asrivastava-curatorial-ws/anatomical-atlas), which is now its first simulation and whose design it keeps.
