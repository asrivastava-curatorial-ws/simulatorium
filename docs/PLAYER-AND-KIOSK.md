# The Player, and unattended displays

Simulatorium comes as two programs that share the same simulations:

| | Shows | For |
| --- | --- | --- |
| **Simulatorium** | the catalogue of all simulations, Settings, Your simulations | a desk, a classroom, a discovery station with everything |
| **Simulatorium Player** | one simulation and nothing else | an exhibit station, a kiosk, a projector |

The main app can do everything the Player does: **Open in the Player** on any card opens a Player window, and `simulatorium --play <id>` starts as a Player. The Player is separate so that a station can be installed with nothing on it that a visitor could wander into.

## Choosing what a station plays

**On the first screen.** Started without options, the Player asks *Which simulation should this station play?* and, if you leave *Remember the choice on this device* ticked, starts with it from then on.

**On the command line** (desktop):

```sh
simulatorium-player --sim nuclear-plant --scene vver-1000 --kiosk
simulatorium-player --pack /home/station/tides-1.0.0.simpack --kiosk
simulatorium --play flight --kiosk          # the main app as a Player; it also sees the packs added to it
```

**In the address** (any web browser):

```
player.html?sim=nuclear-plant&scene=vver-1000&kiosk=1
player.html?sim=pack~tides                  (a pack added on this device under Your simulations)
player.html?pack=packs/tides.simpack        (a pack file on the same web server)
```

The names of the built-in simulations are the folder names in `web/sims/`: `anatomical-atlas`, `nuclear-plant`, `heavy-water-plant`, `hydro-plant`, `car-engine`, `rocket-engine`, `flight`, `planetarium`, `data-centre`, `git`, `docker`, `kubernetes`, `database`. Scenes are listed on each simulation's card.

## Options

| Command line | In the address | |
| --- | --- | --- |
| `--sim <id>` (Player), `--play <id>` (main app) | `sim=<id>` | the simulation |
| `--scene <id>` | `scene=<id>` | its scene (variant) |
| `--pack <file>`, or just the file name | `pack=<address>` | play a `.simpack` file |
| `--kiosk` | `kiosk=1` | kiosk mode, below |
| `--idle <seconds>` | `idle=<seconds>` | start afresh after so long without a touch. 180 in kiosk mode; 0 = never |
| `--no-attract` | `attract=0` | no title screen between visitors |
| `--no-chrome` | `chrome=0` | hide the Player's title bar |
| `--pin <digits>` | `pin=<digits>` | ask for a PIN before the station menu opens |
| `--windowed` | | with `--kiosk`: stay in a window, to try it out |
| `--share [port]` | | also serve the app to other devices (below) |
| `--browser [port]` | | no window: open the app in the default web browser |

`simulatorium --help` prints the list.

## What kiosk mode does

- The window fills the screen and has no frame. Closing it (Alt+F4, the window menu) does nothing.
- There is no way from the simulation to the catalogue, the settings, files, or the internet. Links in *Science and sources* are shown as text.
- The browser's own menu (right-click, long press) is switched off.
- When nobody has touched the screen for the idle time, the simulation starts afresh and shows its **title screen**: the picture, the name, one sentence, and *Touch the screen to begin*.
- Sound, theme and text size are the ones set on that device beforehand.

The main app has a kiosk mode too (`simulatorium --kiosk`, or `index.html?kiosk=1`): the whole catalogue stays available, Settings and Your simulations are hidden, and the app returns to the catalogue when idle (3 minutes, or the time chosen in Settings).

### The station menu

Staff reach it with a **three-second press on the title** at the top left, or **Ctrl+Shift+M**. It offers: choose another simulation, full screen, and (desktop) quit the Player. With `--pin`, it asks for the PIN first. With `--no-chrome` there is no title to press: use the keyboard.

A PIN in a command line or an address can be read by anyone who can see that line. It keeps visitors out; it is not a lock.

## Recipes

### Linux: a station that starts with the computer

```sh
sudo apt install ./simulatorium-player_1.0.0_amd64.deb

mkdir -p ~/.config/autostart
cat > ~/.config/autostart/simulatorium-station.desktop <<'EOT'
[Desktop Entry]
Type=Application
Name=Simulatorium station
Exec=simulatorium-player --sim hydro-plant --scene pelton --kiosk
X-GNOME-Autostart-enabled=true
EOT
```

Give the station a user account that logs in automatically and has no password prompt on wake, and switch off screen blanking:

```sh
xset s off -dpms                      # X11, for this session
gsettings set org.gnome.desktop.session idle-delay 0     # GNOME
```

### Windows

Install *Simulatorium Player*. Press Win+R, type `shell:startup`, and put a shortcut there whose target ends with the options:

```
"C:\Users\Station\AppData\Local\Simulatorium Player\simulatorium-player.exe" --sim flight --kiosk
```

For a locked-down public PC, use Windows' own *assigned access* (kiosk) feature with a dedicated account as well.

### Any computer with a Chromium browser

```sh
chromium --kiosk --app="http://localhost:48733/player.html?sim=planetarium&kiosk=1"
```

with the files served by any web server (`node scripts/serve.mjs`, or the app's own, below).

### A tablet

Open `player.html` from an `https://` address (see below), choose the simulation, then use the browser's **Install app** or **Add to Home screen**. The installed Player opens full screen, starts with the chosen simulation, and works without a network after its first run. Android's *screen pinning* (Settings → Security) keeps visitors inside it.

### Many stations from one computer

One computer can hold the app and serve it to the others on the same network:

```sh
simulatorium --share                  # or: Settings → Web browsers and other devices → Start
```

It prints the addresses, such as `http://192.168.1.20:48733/`. Each station opens `…/player.html?sim=<id>&kiosk=1` in its browser. Stations read the files from that computer, so it has to stay on. Added packs, settings and progress are kept by each station's browser, not by the server.

Without the desktop app, any static web server does the same with the browser build:

```sh
node scripts/serve.mjs --host 0.0.0.0
```

Over plain `http://` on a network, browsers do not offer installation, offline use or VR; they need a secure address. `docs/VR.md` explains the ways to give them one.

## Your own simulation on a station

- **Desktop Player:** `simulatorium-player --pack my-sim-1.0.0.simpack --kiosk`. The Player reads that one file and nothing else from the disk.
- **Main app as a Player:** add the pack under *Your simulations*, then `simulatorium --play pack~my-sim --kiosk`.
- **Browser:** add the pack under *Your simulations* on that device and open `player.html?sim=pack~my-sim&kiosk=1`, or put the file beside the app on the web server and open `player.html?pack=my-sim-1.0.0.simpack&kiosk=1`.

A pack in the Player runs in the same sandbox as in the main app: no network, no access to the device.
