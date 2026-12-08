//! Simulatorium's shell: a window around the web app in `../web`, the few things a web page cannot do
//! (save a file, read a pack named on the command line, open a second window, quit), kiosk behaviour,
//! and a small web server that lets browsers and other devices open the same app.
//!
//! The web app works without any of this (see `web/app/native.js`): every command here has a fallback there.

mod cli;
mod serve;

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const PACK_LIMIT: u64 = 200 * 1024 * 1024;
const SAVE_LIMIT: usize = 256 * 1024 * 1024;

struct Shell {
    launch: cli::Launch,
    quitting: AtomicBool,
    share: Mutex<Option<serve::Server>>,
}

#[derive(Serialize)]
struct ShareInfo {
    port: u16,
    /// reachable from other devices
    public: bool,
    /// the address on this computer
    local: String,
    /// the addresses for other devices on the network
    addresses: Vec<String>,
}

fn share_info(server: &serve::Server) -> ShareInfo {
    ShareInfo {
        port: server.port,
        public: server.public,
        local: format!("http://localhost:{}/", server.port),
        addresses: if server.public { serve::local_addresses().into_iter().map(|ip| format!("http://{ip}:{}/", server.port)).collect() } else { Vec::new() },
    }
}

/// The options of the command line, for the first window only: windows opened later carry theirs in the address.
#[tauri::command]
fn launch_options(window: WebviewWindow, shell: State<'_, Shell>) -> serde_json::Value {
    if window.label() == "main" {
        serde_json::to_value(&shell.launch).unwrap_or_default()
    } else {
        serde_json::json!({})
    }
}

/// The bytes of the pack file that was named on the command line. No other file can be read.
#[tauri::command]
fn read_pack(path: String, shell: State<'_, Shell>) -> Result<Response, String> {
    let allowed = shell.launch.pack.as_deref().ok_or("No pack file was given on the command line.")?;
    if path != allowed {
        return Err("Only the pack file named on the command line can be read.".into());
    }
    let meta = std::fs::metadata(allowed).map_err(|e| format!("Could not read {allowed}: {e}"))?;
    if !meta.is_file() || meta.len() > PACK_LIMIT {
        return Err(format!("{allowed} is not a pack file of at most 200 MB."));
    }
    std::fs::read(allowed).map(Response::new).map_err(|e| format!("Could not read {allowed}: {e}"))
}

/// A file name that is safe in any folder: no path, no control characters, not too long.
fn safe_name(raw: &str) -> String {
    let mut name: String = raw
        .chars()
        .map(|c| if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '-' } else { c })
        .collect();
    name = name.trim().trim_matches('.').trim().chars().take(120).collect();
    if name.is_empty() { "simulatorium-download".into() } else { name }
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = if bytes[i] == b'%' { bytes.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok()) } else { None };
        match hex {
            Some(b) => {
                out.push(b);
                i += 3;
            }
            None => {
                out.push(bytes[i]);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Write `bytes` as a new file in `dir`, never over an existing one: "name.ext", "name (1).ext", …
fn write_new(dir: &std::path::Path, name: &str, bytes: &[u8]) -> std::io::Result<std::path::PathBuf> {
    use std::io::Write;
    std::fs::create_dir_all(dir)?;
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    for n in 0..1000 {
        let candidate = dir.join(if n == 0 { name.to_string() } else { format!("{stem} ({n}){ext}") });
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(mut file) => {
                file.write_all(bytes)?;
                return Ok(candidate);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(std::io::Error::new(std::io::ErrorKind::AlreadyExists, "too many files of this name"))
}

/// Save a file that the app made (an exported pack) in the Downloads folder. The body of the request is the file;
/// the header x-file-name is its name. Returns where it was saved.
#[tauri::command]
fn save_download(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The file must be sent as bytes.".into());
    };
    if bytes.len() > SAVE_LIMIT {
        return Err("The file is too large to save.".into());
    }
    let name = safe_name(&percent_decode(request.headers().get("x-file-name").and_then(|v| v.to_str().ok()).unwrap_or("")));
    let mut last = String::from("no folder to save in");
    for dir in [app.path().download_dir(), app.path().document_dir(), app.path().app_data_dir().map(|d| d.join("exports"))].into_iter().flatten() {
        match write_new(&dir, &name, bytes) {
            Ok(path) => return Ok(path.display().to_string()),
            Err(e) => last = format!("{}: {e}", dir.display()),
        }
    }
    Err(last)
}

#[tauri::command]
fn toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let on = window.is_fullscreen().map_err(|e| e.to_string())?;
        window.set_fullscreen(!on).map_err(|e| e.to_string())?;
        Ok(!on)
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
        Err("not available on this device".into()) // the page then uses the web's own full-screen request
    }
}

fn valid_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 80 && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '~'))
}

/// Open a simulation in a Player window of its own.
#[tauri::command]
async fn open_player(app: AppHandle, sim: String, scene: Option<String>) -> Result<(), String> {
    if !valid_id(&sim) || scene.as_deref().is_some_and(|s| !valid_id(s)) {
        return Err("That is not the name of a simulation.".into());
    }
    #[cfg(desktop)]
    {
        static NEXT: AtomicU32 = AtomicU32::new(1);
        let label = format!("player-{}", NEXT.fetch_add(1, Ordering::SeqCst));
        let url = format!("player.html?sim={sim}{}", scene.map(|s| format!("&scene={s}")).unwrap_or_default());
        WebviewWindowBuilder::new(&app, label, WebviewUrl::App(url.into()))
            .title("Simulatorium Player")
            .inner_size(1280.0, 800.0)
            .min_inner_size(360.0, 480.0)
            .build()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, AtomicU32::new(0));
        Err("one window only on this device".into()) // the page then opens the Player in place
    }
}

#[tauri::command]
fn quit(app: AppHandle, shell: State<'_, Shell>) {
    shell.quitting.store(true, Ordering::SeqCst);
    app.exit(0);
}

/// The built-in files, for the web server.
fn app_lookup(app: &AppHandle) -> Arc<serve::Lookup> {
    let resolver = app.asset_resolver();
    let known: HashSet<String> = resolver.iter().map(|(path, _)| path.to_string()).collect();
    let app = app.clone();
    serve::lookup_among(known, move |path| app.asset_resolver().get(path.to_string()).map(|asset| asset.bytes))
}

fn start_share(app: &AppHandle, shell: &Shell, public: bool, port: Option<u16>) -> Result<ShareInfo, String> {
    let mut slot = shell.share.lock().map_err(|_| "the server is not available")?;
    if let Some(server) = slot.as_mut() {
        // already running, and open enough
        if (server.public || !public) && port.is_none_or(|p| p == server.port) {
            return Ok(share_info(server));
        }
        server.stop();
        *slot = None;
    }
    let port = port.unwrap_or(cli::DEFAULT_PORT);
    let server = serve::Server::start(app_lookup(app), public, port).map_err(|e| {
        if e.kind() == std::io::ErrorKind::AddrInUse {
            format!("Port {port} is in use by another program (perhaps another copy of Simulatorium).")
        } else {
            format!("Could not start: {e}")
        }
    })?;
    let info = share_info(&server);
    *slot = Some(server);
    Ok(info)
}

/// Is the app being served, and where?
#[tauri::command]
fn share_status(shell: State<'_, Shell>) -> Option<ShareInfo> {
    shell.share.lock().ok().and_then(|slot| slot.as_ref().map(share_info))
}

/// Let other devices on the network open the app from this computer.
#[tauri::command]
fn share_start(app: AppHandle, shell: State<'_, Shell>, port: Option<u16>) -> Result<ShareInfo, String> {
    if port.is_some_and(|p| p < 1024) {
        return Err("Choose a port from 1024 to 65535.".into());
    }
    start_share(&app, &shell, true, port)
}

#[tauri::command]
fn share_stop(shell: State<'_, Shell>) {
    if let Ok(mut slot) = shell.share.lock() {
        if let Some(mut server) = slot.take() {
            server.stop();
        }
    }
}

/// Open the app in the default web browser of this computer (for VR, or when 3D is slow in the app's own window).
#[tauri::command]
fn open_in_browser(app: AppHandle, shell: State<'_, Shell>) -> Result<String, String> {
    let info = start_share(&app, &shell, false, None)?;
    serve::open_browser(&info.local).map_err(|e| format!("Could not open the web browser: {e}. The address is {}", info.local))?;
    Ok(info.local)
}

/// No window: serve on this computer only, open the default browser, and stay until stopped.
fn browser_mode(context: tauri::Context, port: u16, launch: &cli::Launch) -> ! {
    use tauri::utils::assets::AssetKey;
    // The context lives as long as the process; only its files are used.
    let context: &'static tauri::Context = Box::leak(Box::new(context));
    let assets = context.assets();
    let known: HashSet<String> = assets.iter().map(|(path, _)| path.to_string()).collect();
    let lookup = serve::lookup_among(known, move |path| assets.get(&AssetKey::from(path)).map(|bytes| bytes.into_owned()));
    let address = format!("http://localhost:{port}/{}", launch.page().trim_start_matches("index.html"));
    match serve::Server::start(lookup, false, port) {
        Ok(mut server) => {
            println!("Simulatorium is at {address}\nIt is being opened in your web browser. Stop it with Ctrl+C.");
            if let Err(e) = serve::open_browser(&address) {
                eprintln!("Could not open the web browser ({e}). Open the address yourself.");
            }
            wait_until_stopped(&mut server, &address);
            std::process::exit(0)
        }
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
            // Most likely another copy is already serving: show that one.
            println!("Port {port} is in use; opening {address} in case Simulatorium is already running there.");
            let _ = serve::open_browser(&address);
            std::process::exit(0)
        }
        Err(e) => {
            eprintln!("Could not serve on port {port}: {e}");
            std::process::exit(1)
        }
    }
}

#[cfg(not(windows))]
fn wait_until_stopped(server: &mut serve::Server, _address: &str) {
    server.wait();
}

/// On Windows the app has no console of its own: a small dialog says what is happening and stops it.
#[cfg(windows)]
fn wait_until_stopped(server: &mut serve::Server, address: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: *mut core::ffi::c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let text = wide(&format!("Simulatorium is open in your web browser at\n{address}\n\nChoose OK to stop it."));
    let caption = wide("Simulatorium");
    // SAFETY: both pointers are to NUL-terminated UTF-16 strings that live until the call returns.
    unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), 0x40) };
    server.stop();
}

/// On Windows a release build has no console; when started from one, write to it.
#[cfg(windows)]
fn attach_console() {
    #[link(name = "kernel32")]
    extern "system" {
        fn AttachConsole(process: u32) -> i32;
    }
    // SAFETY: a plain system call; ATTACH_PARENT_PROCESS. Failure (no parent console) is fine.
    unsafe { AttachConsole(0xFFFF_FFFF) };
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    attach_console();

    let context = tauri::generate_context!();
    let player_build = context.config().product_name.as_deref().is_some_and(|n| n.contains("Player"));
    let cli = match cli::parse(std::env::args().skip(1), player_build) {
        Ok(cli) => cli,
        Err(message) => {
            eprintln!("{message}\n\n{}", cli::usage(player_build));
            std::process::exit(2);
        }
    };
    match cli.mode {
        cli::Mode::Help => {
            println!("{}", cli::usage(player_build));
            return;
        }
        cli::Mode::Version => {
            println!("{} {}", context.config().product_name.as_deref().unwrap_or("Simulatorium"), context.package_info().version);
            return;
        }
        cli::Mode::Browser { port } => browser_mode(context, port, &cli.launch),
        cli::Mode::Window => {}
    }

    let launch = cli.launch.clone();
    let (share, windowed) = (cli.share, cli.windowed);
    tauri::Builder::default()
        .manage(Shell { launch: cli.launch, quitting: AtomicBool::new(false), share: Mutex::new(None) })
        .invoke_handler(tauri::generate_handler![
            launch_options,
            read_pack,
            save_download,
            toggle_fullscreen,
            open_player,
            quit,
            share_status,
            share_start,
            share_stop,
            open_in_browser
        ])
        .setup(move |app| {
            let player = launch.is_player();
            let page = if player { "player.html" } else { "index.html" };
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(page.into()));
            #[cfg(desktop)]
            let builder = {
                let kiosk = launch.is_kiosk() && !windowed;
                builder
                    .title(if player { "Simulatorium Player" } else { "Simulatorium" })
                    .inner_size(1366.0, 820.0)
                    .min_inner_size(360.0, 480.0)
                    .fullscreen(kiosk)
                    .decorations(!kiosk)
            };
            #[cfg(not(desktop))]
            let _ = windowed;
            builder.build()?;
            if let Some(port) = share {
                let handle = app.handle().clone();
                match start_share(&handle, &handle.state::<Shell>(), true, Some(port)) {
                    Ok(info) => println!("Other devices can open Simulatorium at: {}", if info.addresses.is_empty() { info.local } else { info.addresses.join("  ") }),
                    Err(e) => eprintln!("{e}"),
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // A kiosk's first window does not close for visitors (Alt+F4); staff quit from the station menu.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let shell = window.state::<Shell>();
                if window.label() == "main" && shell.launch.is_kiosk() && !shell.quitting.load(Ordering::SeqCst) {
                    api.prevent_close();
                }
            }
        })
        .run(context)
        .expect("Simulatorium could not start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_made_safe() {
        assert_eq!(safe_name("orbit-lab-1.0.0.simpack"), "orbit-lab-1.0.0.simpack");
        assert_eq!(safe_name("../../etc/passwd"), "-..-etc-passwd");
        assert_eq!(safe_name("C:\\Windows\\x.exe"), "C--Windows-x.exe");
        assert_eq!(safe_name("  ..  "), "simulatorium-download");
        assert_eq!(safe_name("पैक.simpack"), "पैक.simpack");
        assert_eq!(percent_decode("tide%20pool%E2%80%93lab.simpack"), "tide pool–lab.simpack");
        assert_eq!(percent_decode("100%"), "100%");
    }

    #[test]
    fn saving_never_overwrites() {
        let dir = std::env::temp_dir().join(format!("simulatorium-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let a = write_new(&dir, "a.simpack", b"one").unwrap();
        let b = write_new(&dir, "a.simpack", b"two").unwrap();
        assert_eq!(a.file_name().unwrap(), "a.simpack");
        assert_eq!(b.file_name().unwrap(), "a (1).simpack");
        assert_eq!(std::fs::read(&a).unwrap(), b"one");
        assert_eq!(std::fs::read(&b).unwrap(), b"two");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn simulation_names() {
        assert!(valid_id("nuclear-plant") && valid_id("pack~orbit-lab") && valid_id("vver-1000"));
        assert!(!valid_id("") && !valid_id("a b") && !valid_id("a&kiosk=1") && !valid_id("../x") && !valid_id("a/b"));
    }
}
