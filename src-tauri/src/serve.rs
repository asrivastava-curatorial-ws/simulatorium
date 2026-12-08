//! A very small read-only web server for the files that are built into the app.
//!
//! It lets other devices on the network (tablets, phones, a VR headset) open Simulatorium from this computer,
//! and lets this computer open it in an ordinary web browser. It answers GET and HEAD for the embedded files
//! and nothing else: there is no file-system access here, so there is nothing to traverse or to write.

use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;

/// Finds a built-in file by its path ("/index.html"). `None` if there is no such file.
pub type Lookup = dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync;

/// A service worker that removes itself and anything an earlier one kept (the same as scripts/serve.mjs without --pwa).
const NO_WORKER: &str = "self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', (e) => e.waitUntil((async () => { for (const n of await caches.keys()) if (n.startsWith('simulatorium-')) await caches.delete(n); await self.registration.unregister(); })()));\n";

const MAX_CONNECTIONS: usize = 64;
const MAX_HEAD: usize = 8 * 1024;

pub struct Server {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
    pub port: u16,
    /// true: reachable from the network; false: from this computer only
    pub public: bool,
}

/// One of the MAX_CONNECTIONS places; it is given back when dropped.
struct Busy(Arc<AtomicUsize>);
impl Busy {
    fn take(count: &Arc<AtomicUsize>) -> Busy {
        count.fetch_add(1, Ordering::SeqCst);
        Busy(count.clone())
    }
}
impl Drop for Busy {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

impl Server {
    pub fn start(lookup: Arc<Lookup>, public: bool, port: u16) -> std::io::Result<Server> {
        let ip = if public { Ipv4Addr::UNSPECIFIED } else { Ipv4Addr::LOCALHOST };
        let listener = TcpListener::bind(SocketAddr::from((ip, port)))?;
        let port = listener.local_addr()?.port();
        // A browser on this computer has no use for a stored copy, which would lag one start behind after an update:
        // it gets a worker that removes itself. Other devices get the real one, to keep the app for offline use.
        let lookup: Arc<Lookup> = if public {
            lookup
        } else {
            Arc::new(move |path: &str| if path == "/sw.js" { Some(NO_WORKER.as_bytes().to_vec()) } else { lookup(path) })
        };
        let stop = Arc::new(AtomicBool::new(false));
        let (flag, busy) = (stop.clone(), Arc::new(AtomicUsize::new(0)));
        let thread = std::thread::Builder::new().name("simulatorium-share".into()).spawn(move || {
            for stream in listener.incoming() {
                if flag.load(Ordering::SeqCst) {
                    break;
                }
                let Ok(stream) = stream else { continue };
                if busy.load(Ordering::SeqCst) >= MAX_CONNECTIONS {
                    continue; // dropping the stream closes it; the browser tries again
                }
                let (lookup, slot) = (lookup.clone(), Busy::take(&busy));
                let spawned = std::thread::Builder::new().name("simulatorium-request".into()).spawn(move || {
                    let _slot = slot; // given back when the request is done, however it ends
                    let _ = answer(stream, &*lookup);
                });
                if spawned.is_err() {
                    std::thread::sleep(Duration::from_millis(50)); // out of threads: let some finish
                }
            }
        })?;
        Ok(Server { stop, thread: Some(thread), port, public })
    }

    /// Stop listening and wait until the port is free again.
    pub fn stop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        // wake the listener, which is waiting for a connection
        let _ = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, self.port)), Duration::from_millis(500));
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }

    /// Wait for ever (used when there is no window).
    #[allow(dead_code)] // not on Windows, where a dialog does the waiting
    pub fn wait(&mut self) {
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        if self.thread.is_some() {
            self.stop();
        }
    }
}

/// A lookup over a fixed set of paths: anything else is "not found", whatever `get` would answer.
pub fn lookup_among<F>(known: HashSet<String>, get: F) -> Arc<Lookup>
where
    F: Fn(&str) -> Option<Vec<u8>> + Send + Sync + 'static,
{
    Arc::new(move |path: &str| if known.contains(path) { get(path) } else { None })
}

fn answer(mut stream: TcpStream, lookup: &Lookup) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    stream.set_write_timeout(Some(Duration::from_secs(60)))?;
    let mut buf = vec![0u8; MAX_HEAD];
    let mut n = 0;
    loop {
        if n == buf.len() {
            return plain(&mut stream, "431 Request Header Fields Too Large", "", false);
        }
        let k = stream.read(&mut buf[n..])?;
        if k == 0 {
            return Ok(());
        }
        n += k;
        if buf[..n].windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let head = String::from_utf8_lossy(&buf[..n]);
    let mut first = head.lines().next().unwrap_or("").split(' ');
    let (method, target) = (first.next().unwrap_or(""), first.next().unwrap_or(""));
    let head_only = method == "HEAD";
    if method != "GET" && !head_only {
        return plain(&mut stream, "405 Method Not Allowed", "Allow: GET, HEAD\r\n", false);
    }
    let Some(path) = clean_path(target) else {
        return plain(&mut stream, "400 Bad Request", "", head_only);
    };
    match lookup(&path) {
        Some(body) => {
            let headers = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n",
                mime(&path),
                body.len()
            );
            stream.write_all(headers.as_bytes())?;
            if !head_only {
                stream.write_all(&body)?;
            }
            stream.flush()
        }
        None => plain(&mut stream, "404 Not Found", "", head_only),
    }
}

fn plain(stream: &mut TcpStream, status: &str, extra: &str, head_only: bool) -> std::io::Result<()> {
    let body = if head_only { "" } else { status };
    let text = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\n{extra}X-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n{body}",
        status.len()
    );
    stream.write_all(text.as_bytes())?;
    stream.flush()?;
    // Take what the client is still sending before closing, so that it reads the answer rather than a reset.
    let _ = stream.shutdown(std::net::Shutdown::Write);
    let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
    let mut sink = [0u8; 4096];
    let mut left = 256 * 1024;
    while left > 0 {
        match stream.read(&mut sink) {
            Ok(0) | Err(_) => break,
            Ok(k) => left -= k.min(left),
        }
    }
    Ok(())
}

/// The path of a request target, decoded: "/sims/index.json". `None` if it is not a plain path inside the app.
pub fn clean_path(target: &str) -> Option<String> {
    if !target.starts_with('/') {
        return None;
    }
    let raw = target.split(['?', '#']).next().unwrap_or("");
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    let mut path = String::from_utf8(out).ok()?;
    if path.contains('\0') || path.contains('\\') || path.split('/').any(|seg| seg == "..") {
        return None;
    }
    if path.ends_with('/') {
        path.push_str("index.html");
    }
    Some(path)
}

pub fn mime(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "webmanifest" => "application/manifest+json; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        "txt" | "ts" => "text/plain; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "glb" => "model/gltf-binary",
        "woff2" => "font/woff2",
        "wasm" => "application/wasm",
        "simpack" | "zip" => "application/zip",
        _ => "application/octet-stream",
    }
}

/// The addresses of this computer on its networks, most likely first. Nothing is sent: a UDP socket is only
/// asked which local address it would use towards an address in each private range.
pub fn local_addresses() -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for probe in ["192.0.2.1:9", "192.168.255.254:9", "10.255.255.254:9", "172.31.255.254:9"] {
        let Ok(socket) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)) else { continue };
        if socket.connect(probe).is_err() {
            continue;
        }
        if let Ok(addr) = socket.local_addr() {
            let ip = addr.ip();
            if !ip.is_loopback() && !ip.is_unspecified() && !out.contains(&ip.to_string()) {
                out.push(ip.to_string());
            }
        }
    }
    out
}

/// Open an address in the default web browser of this computer.
pub fn open_browser(url: &str) -> std::io::Result<()> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = url;
        Err(std::io::Error::new(std::io::ErrorKind::Unsupported, "not available on this device"))
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        use std::process::{Command, Stdio};
        #[cfg(target_os = "windows")]
        let mut command = {
            let mut c = Command::new("rundll32");
            c.args(["url.dll,FileProtocolHandler", url]);
            c
        };
        #[cfg(target_os = "macos")]
        let mut command = {
            let mut c = Command::new("open");
            c.arg(url);
            c
        };
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        let mut command = {
            let mut c = Command::new("xdg-open");
            c.arg(url);
            c
        };
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths() {
        assert_eq!(clean_path("/").as_deref(), Some("/index.html"));
        assert_eq!(clean_path("/player.html?sim=git&kiosk=1").as_deref(), Some("/player.html"));
        assert_eq!(clean_path("/sims/hydro-plant/").as_deref(), Some("/sims/hydro-plant/index.html"));
        assert_eq!(clean_path("/a%20b.txt").as_deref(), Some("/a b.txt"));
        assert_eq!(clean_path("/../secret"), None);
        assert_eq!(clean_path("/sims/%2e%2e/%2e%2e/etc/passwd"), None);
        assert_eq!(clean_path("/a\\b"), None);
        assert_eq!(clean_path("/bad%zz"), None);
        assert_eq!(clean_path("/cut%2"), None);
        assert_eq!(clean_path("http://elsewhere/"), None);
        assert_eq!(clean_path(""), None);
    }

    #[test]
    fn types() {
        assert_eq!(mime("/app/main.js"), "text/javascript; charset=utf-8");
        assert_eq!(mime("/sims/anatomical-atlas/models/skin.GLB"), "model/gltf-binary");
        assert_eq!(mime("/manifest.webmanifest"), "application/manifest+json; charset=utf-8");
        assert_eq!(mime("/unknown"), "application/octet-stream");
    }

    fn get(port: u16, request: &str) -> String {
        let mut s = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        s.write_all(request.as_bytes()).unwrap();
        let mut text = String::new();
        s.read_to_string(&mut text).unwrap();
        text
    }

    #[test]
    fn serves_only_what_it_has() {
        let known: HashSet<String> = ["/index.html".to_string(), "/sw.js".to_string()].into();
        let lookup = lookup_among(known, |p| Some(format!("content of {p}").into_bytes()));
        let mut server = Server::start(lookup, false, 0).unwrap();
        let port = server.port;
        let ok = get(port, "GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
        assert!(ok.starts_with("HTTP/1.1 200 OK\r\n") && ok.ends_with("content of /index.html"), "{ok}");
        assert!(ok.contains("Content-Type: text/html; charset=utf-8\r\n") && ok.contains("X-Content-Type-Options: nosniff\r\n"));
        let head = get(port, "HEAD /index.html HTTP/1.1\r\n\r\n");
        assert!(head.starts_with("HTTP/1.1 200 OK\r\n") && head.ends_with("\r\n\r\n"), "{head}");
        // served to this computer only: the worker is the one that removes itself
        assert!(get(port, "GET /sw.js HTTP/1.1\r\n\r\n").contains("registration.unregister()"));
        assert!(get(port, "GET /other.html HTTP/1.1\r\n\r\n").starts_with("HTTP/1.1 404 "));
        assert!(get(port, "GET /../index.html HTTP/1.1\r\n\r\n").starts_with("HTTP/1.1 400 "));
        assert!(get(port, "POST /index.html HTTP/1.1\r\nContent-Length: 0\r\n\r\n").starts_with("HTTP/1.1 405 "));
        assert!(get(port, &format!("GET /{} HTTP/1.1\r\n\r\n", "x".repeat(9000))).starts_with("HTTP/1.1 431 "));
        server.stop();
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err(), "the port is free after stop()");
    }
}
