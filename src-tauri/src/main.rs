// Simulatorium: the desktop and Android shell around the web app in ../web.
// In release builds on Windows there is no console window.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    simulatorium_lib::run()
}
