//! The command line of `simulatorium` and `simulatorium-player`.

use serde::Serialize;

/// The port used when none is given. The same as `scripts/serve.mjs`, so that a browser keeps one set of
/// settings and added simulations for this computer.
pub const DEFAULT_PORT: u16 = 48733;

/// What the page asks for with the `launch_options` command. `None` means "not given": the page keeps its own default.
#[derive(Debug, Default, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Launch {
    pub player: Option<bool>,
    pub sim: Option<String>,
    pub scene: Option<String>,
    pub pack: Option<String>,
    pub pack_is_path: Option<bool>,
    pub kiosk: Option<bool>,
    pub idle: Option<u32>,
    pub attract: Option<bool>,
    pub chrome: Option<bool>,
    pub pin: Option<String>,
}

impl Launch {
    pub fn is_player(&self) -> bool {
        self.player == Some(true)
    }
    pub fn is_kiosk(&self) -> bool {
        self.kiosk == Some(true)
    }
    /// The page to open, with the options as a query string (used when the app is opened in a web browser).
    pub fn page(&self) -> String {
        if !self.is_player() {
            return if self.is_kiosk() { "index.html?kiosk=1".into() } else { "index.html".into() };
        }
        let mut q: Vec<String> = Vec::new();
        if let Some(s) = &self.sim {
            q.push(format!("sim={s}"));
        }
        if let Some(s) = &self.scene {
            q.push(format!("scene={s}"));
        }
        if self.is_kiosk() {
            q.push("kiosk=1".into());
        }
        if let Some(n) = self.idle {
            q.push(format!("idle={n}"));
        }
        if self.attract == Some(false) {
            q.push("attract=0".into());
        }
        if self.chrome == Some(false) {
            q.push("chrome=0".into());
        }
        if let Some(p) = &self.pin {
            q.push(format!("pin={p}"));
        }
        if q.is_empty() { "player.html".into() } else { format!("player.html?{}", q.join("&")) }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Mode {
    /// Open the app in its own window.
    Window,
    /// No window: serve on this computer only and open the default web browser.
    Browser { port: u16 },
    Help,
    Version,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Cli {
    pub launch: Launch,
    pub mode: Mode,
    /// Also serve the app to other devices on the network, on this port.
    pub share: Option<u16>,
    /// With --kiosk: stay in a window.
    pub windowed: bool,
}

pub fn usage(player_build: bool) -> String {
    let name = if player_build { "simulatorium-player" } else { "simulatorium" };
    let first = if player_build {
        "  --sim <ID>         the simulation this station plays, e.g. nuclear-plant"
    } else {
        "  --play <ID>        play one simulation only (the Player), e.g. --play nuclear-plant"
    };
    let share = format!("  --share [PORT]     also let other devices on the network open the app (port {DEFAULT_PORT} if not given)");
    let lines = [
        first,
        "  --scene <ID>       the scene (variant) of that simulation, e.g. vver-1000",
        "  --pack <FILE>      play a pack file (.simpack) in the Player",
        "  --kiosk            for an unattended display: full screen, no way out for visitors, a fresh start when idle",
        "  --idle <SECONDS>   start afresh after so long without a touch (180 in kiosk mode; 0 = never)",
        "  --no-attract       do not show the title screen between visitors",
        "  --no-chrome        hide the title bar of the Player",
        "  --pin <DIGITS>     ask for this PIN before the station menu opens",
        "  --windowed         with --kiosk: stay in a window (for trying it out)",
        share.as_str(),
        "  --browser [PORT]   no window: open the app in the default web browser of this computer",
        "  -h, --help         show this text",
        "  -V, --version      show the version",
    ];
    let what = if player_build { "Player asks which simulation to play" } else { "catalogue of all simulations" };
    format!(
        "Usage: {name} [OPTIONS] [FILE.simpack]\n\n{}\n\nWithout options the {what} opens. The station menu of the Player is behind a three-second press\non its title (or Ctrl+Shift+M). Documentation: docs/PLAYER-AND-KIOSK.md in the source.",
        lines.join("\n")
    )
}

fn id(value: &str, what: &str) -> Result<String, String> {
    let ok = !value.is_empty() && value.len() <= 80 && value.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~'));
    if ok { Ok(value.to_string()) } else { Err(format!("{what} must be a name such as nuclear-plant, not \"{value}\".")) }
}

/// Read the arguments (without the program name). `player_build` is true for the Simulatorium Player.
pub fn parse<I: IntoIterator<Item = String>>(args: I, player_build: bool) -> Result<Cli, String> {
    let mut launch = Launch::default();
    let (mut mode, mut share, mut windowed) = (Mode::Window, None, false);
    let mut player = player_build;
    let mut it = args.into_iter().peekable();
    while let Some(arg) = it.next() {
        let (name, inline) = match arg.split_once('=') {
            Some((n, v)) if n.starts_with("--") => (n.to_string(), Some(v.to_string())),
            _ => (arg.clone(), None),
        };
        // the value of an option: after "=" or the next argument
        let mut value = |what: &str| -> Result<String, String> {
            match inline.clone().or_else(|| it.next()) {
                Some(v) if !v.starts_with("--") => Ok(v),
                _ => Err(format!("{name} needs {what}.")),
            }
        };
        match name.as_str() {
            "-h" | "--help" => mode = Mode::Help,
            "-V" | "--version" => mode = Mode::Version,
            "--play" | "--sim" => {
                launch.sim = Some(id(&value("the name of a simulation")?, "The simulation")?);
                player = true;
            }
            "--scene" => launch.scene = Some(id(&value("the name of a scene")?, "The scene")?),
            "--pack" => {
                launch.pack = Some(value("a .simpack file")?);
                player = true;
            }
            "--kiosk" => launch.kiosk = Some(true),
            "--idle" => {
                let v = value("a number of seconds")?;
                launch.idle = Some(v.parse::<u32>().ok().filter(|n| *n <= 86_400).ok_or(format!("--idle needs a number of seconds, not \"{v}\"."))?);
            }
            "--no-attract" => launch.attract = Some(false),
            "--no-chrome" => launch.chrome = Some(false),
            "--pin" => {
                let v = value("some digits")?;
                if v.is_empty() || v.len() > 12 || !v.chars().all(|c| c.is_ascii_digit()) {
                    return Err("--pin needs up to 12 digits.".into());
                }
                launch.pin = Some(v);
            }
            "--windowed" => windowed = true,
            "--share" | "--serve" | "--browser" => {
                // the port is optional
                let port = match inline.clone() {
                    Some(v) => Some(v),
                    None => match it.peek() {
                        Some(next) if next.parse::<u16>().is_ok() => it.next(),
                        _ => None,
                    },
                };
                let port = match port {
                    Some(v) => v.parse::<u16>().ok().filter(|p| *p >= 1024).ok_or(format!("{name} needs a port from 1024 to 65535, not \"{v}\"."))?,
                    None => DEFAULT_PORT,
                };
                if name == "--browser" { mode = Mode::Browser { port } } else { share = Some(port) }
            }
            other if !other.starts_with('-') && other.to_ascii_lowercase().ends_with(".simpack") => {
                launch.pack = Some(other.to_string());
                player = true;
            }
            other => return Err(format!("Unknown option: {other}")),
        }
    }
    if launch.pack.is_some() {
        launch.pack_is_path = Some(true);
        if launch.sim.is_some() {
            return Err("Give either a simulation (--sim) or a pack file (--pack), not both.".into());
        }
    }
    if player {
        launch.player = Some(true);
    }
    Ok(Cli { launch, mode, share, windowed })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn p(line: &str, player: bool) -> Result<Cli, String> {
        parse(line.split_whitespace().map(String::from), player)
    }

    #[test]
    fn nothing_given() {
        let c = p("", false).unwrap();
        assert_eq!(c.launch, Launch::default());
        assert_eq!(c.mode, Mode::Window);
        assert_eq!(c.launch.page(), "index.html");
        // the Player build is a player even without options
        let c = p("", true).unwrap();
        assert!(c.launch.is_player() && c.launch.sim.is_none());
        assert_eq!(c.launch.page(), "player.html");
    }

    #[test]
    fn a_kiosk_station() {
        let c = p("--sim nuclear-plant --scene=vver-1000 --kiosk --idle 240 --no-attract --pin 2580", true).unwrap();
        assert_eq!(c.launch.sim.as_deref(), Some("nuclear-plant"));
        assert_eq!(c.launch.scene.as_deref(), Some("vver-1000"));
        assert!(c.launch.is_kiosk());
        assert_eq!(c.launch.idle, Some(240));
        assert_eq!(c.launch.attract, Some(false));
        assert_eq!(c.launch.chrome, None);
        assert_eq!(c.launch.page(), "player.html?sim=nuclear-plant&scene=vver-1000&kiosk=1&idle=240&attract=0&pin=2580");
        // unset options are null for the page, which then keeps its own defaults
        let json = serde_json::to_value(&c.launch).unwrap();
        assert!(json["chrome"].is_null() && json["pack"].is_null());
        assert_eq!(json["kiosk"], true);
    }

    #[test]
    fn play_turns_the_main_app_into_a_player() {
        let c = p("--play pack~orbit-lab", false).unwrap();
        assert!(c.launch.is_player());
        assert_eq!(c.launch.sim.as_deref(), Some("pack~orbit-lab"));
        let c = p("--kiosk", false).unwrap();
        assert!(!c.launch.is_player() && c.launch.is_kiosk());
        assert_eq!(c.launch.page(), "index.html?kiosk=1");
    }

    #[test]
    fn a_pack_file() {
        let c = p("/home/me/tides-1.0.0.simpack --kiosk", false).unwrap();
        assert!(c.launch.is_player());
        assert_eq!(c.launch.pack.as_deref(), Some("/home/me/tides-1.0.0.simpack"));
        assert_eq!(c.launch.pack_is_path, Some(true));
        assert!(p("--pack a.simpack --sim git", true).is_err());
    }

    #[test]
    fn sharing_and_the_browser() {
        assert_eq!(p("--share", false).unwrap().share, Some(DEFAULT_PORT));
        assert_eq!(p("--share 8080 --kiosk", false).unwrap().share, Some(8080));
        assert_eq!(p("--share --kiosk", false).unwrap().share, Some(DEFAULT_PORT));
        assert_eq!(p("--browser=9000", false).unwrap().mode, Mode::Browser { port: 9000 });
        assert_eq!(p("--browser", true).unwrap().mode, Mode::Browser { port: DEFAULT_PORT });
        assert!(p("--share=80", false).is_err());
    }

    #[test]
    fn mistakes_are_refused() {
        assert!(p("--sim", true).is_err());
        assert!(p("--sim ../../etc/passwd", true).is_err());
        assert!(p("--sim a&b", true).is_err());
        assert!(p("--idle soon", true).is_err());
        assert!(p("--pin 12ab", true).is_err());
        assert!(p("--frobnicate", false).is_err());
        assert_eq!(p("--help", false).unwrap().mode, Mode::Help);
        assert!(usage(true).contains("simulatorium-player") && usage(false).contains("--play"));
    }
}
