// Kein Konsolenfenster in der Release-Version unter Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod liveview;
mod thumbnail;

use liveview::LiveviewState;
use tauri::State;
use thumbnail::StackThumb;

/// Startet HTTP-Proxy + beide RTSP-Streams; gibt den lokalen Port zurück.
#[tauri::command]
async fn liveview_start(state: State<'_, LiveviewState>, host: String) -> Result<u16, String> {
    liveview::start(&state, &host)
}

#[tauri::command]
async fn liveview_stop(state: State<'_, LiveviewState>) -> Result<(), String> {
    liveview::stop(&state)
}

#[tauri::command]
async fn liveview_port(state: State<'_, LiveviewState>) -> Result<Option<u16>, String> {
    liveview::port(&state)
}

#[tauri::command]
async fn stack_latest_thumbnail(host: String) -> Result<Option<StackThumb>, String> {
    // reqwest::blocking darf nicht im async-Kontext laufen → eigener Thread.
    tauri::async_runtime::spawn_blocking(move || thumbnail::latest_thumbnail(&host))
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

fn main() {
    tauri::Builder::default()
        .manage(LiveviewState::default())
        .invoke_handler(tauri::generate_handler![
            liveview_start,
            liveview_stop,
            liveview_port,
            stack_latest_thumbnail
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Start der App");
}
