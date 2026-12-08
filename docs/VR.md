# Virtual reality

Three built-in simulations have a VR mode, and packs can have one too (`"vr": true`):

| Simulation | In the headset |
| --- | --- |
| **Anatomical Atlas** | The body stands in front of you at life size. Point a controller at a structure and press the trigger to select it; a panel in front of you changes the collection, turns the model and isolates the selection. |
| **Flight Simulator** | You sit in the cockpit. Right stick: control column. Left stick: rudder (sideways) and throttle (forward and back). |
| **Planetarium** | You stand under the whole sky. Point and press the trigger to name a star or planet; push a stick sideways to run time. |
| *Orbit Lab* (example pack) | The Earth and the satellite's orbit as a table-top model a metre in front of you. |

VR uses **WebXR**, the web standard for headsets. An **Enter VR** button appears at the top right of a simulation when the browser offers WebXR and a headset is present. Nothing has to be installed on the headset beyond its own browser.

> The VR mode is written to the WebXR standard, on three.js's WebXR support. It has **not yet been tried on a headset**, and not with a headset emulator either: only the ordinary view of these simulations has been tested. Treat it as a first version and please report what you find.

## What is needed

1. **A browser with WebXR.** Meta Quest Browser, Pico Browser and Wolvic on stand-alone headsets; Chrome or Edge on a Windows PC with a headset connected through SteamVR, Oculus Link or another OpenXR runtime. The app's own window on the desktop does not offer WebXR (the system web views lack it): use **Settings → Open in a web browser on this computer**.
2. **A secure address.** Browsers offer WebXR only on `https://` addresses and on `http://localhost`. A plain `http://192.168…` address on your network shows the simulations but no Enter VR button.

The second point decides how you get Simulatorium onto a stand-alone headset. There are three ways.

## A. From an `https://` web site (simplest; the headset needs the internet once)

Host the `web/` folder on any HTTPS site. The repository does this by itself with GitHub Pages (`.github/workflows/pages.yml`): after enabling Pages for the repository, the app is at

```
https://asrivastava-curatorial-ws.github.io/simulatorium/
```

In the headset's browser, open that address. Then, to use it without a network afterwards:

1. open **Settings → Use without a network → Keep everything** (about 65 MB for the anatomy models);
2. install it with the browser's **Install app** (or bookmark it).

From then on it starts and runs offline.

## B. Over the USB cable (no internet, no certificate)

With the headset in developer mode and connected to the computer, `adb` can make the headset's `localhost` reach the computer's:

```sh
simulatorium --share                         # or: node scripts/serve.mjs --pwa
adb reverse tcp:48733 tcp:48733
```

In the headset's browser open `http://localhost:48733/`. `localhost` counts as secure, so Enter VR appears, and **Keep everything** works: after that the headset opens `http://localhost:48733/` from its own storage, with the cable unplugged and the computer off. (SideQuest can run the `adb reverse` command for you under *Run ADB commands*.)

## C. Over the network with your own certificate (no internet, no cable)

Make a certificate for the computer's address and serve with it:

```sh
IP=192.168.1.20        # this computer's address on the network
openssl req -x509 -newkey rsa:2048 -nodes -days 825 -keyout sim-key.pem -out sim-cert.pem \
  -subj "/CN=$IP" -addext "subjectAltName=IP:$IP"
node scripts/serve.mjs --host 0.0.0.0 --pwa --cert sim-cert.pem --key sim-key.pem
```

In the headset open `https://192.168.1.20:48733/`. The browser warns that it does not know the certificate; choose *Advanced → Proceed*. Enter VR then works while the computer is serving. Browsers do not keep an app for offline use from an address whose certificate they do not trust, so this way needs the computer every time; installing the certificate on the headset as a trusted one removes that limit.

## A headset connected to a PC

In the desktop app: **Settings → Web browsers and other devices → Open in a web browser on this computer**. With Chrome or Edge as the default browser and the headset's runtime running, Enter VR appears.

## Writing VR into your own simulation

`docs/SIMULATION-PACKS.md`, section 6. In short: `sim.three({ xr: true })`, keep the scene in metres, move `kit.rig` rather than the camera, and give every essential action to the controllers, because the side panel is not visible in a headset.

To try VR code without a headset, the *Immersive Web Emulator* extension for Chrome and Edge provides a virtual one.
