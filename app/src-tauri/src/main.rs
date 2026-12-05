// Kein Konsolenfenster in der Release-Version unter Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai_bridge;
mod liveview;
mod obs_bridge;
mod thumbnail;
mod transfer;
mod updater;

use ai_bridge::AiBridgeState;
use liveview::LiveviewState;
use tauri::State;
use thumbnail::StackThumb;
use transfer::DirEntry;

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
async fn liveview_status(
    state: State<'_, LiveviewState>,
    camera: String,
) -> Result<liveview::StreamStatus, String> {
    liveview::status(&state, &camera)
}

#[tauri::command]
async fn liveview_restart(state: State<'_, LiveviewState>, camera: String) -> Result<(), String> {
    liveview::restart(&state, &camera)
}

#[tauri::command]
async fn stack_latest_thumbnail(host: String) -> Result<Option<StackThumb>, String> {
    tauri::async_runtime::spawn_blocking(move || thumbnail::latest_thumbnail(&host))
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn transfer_list(host: String, path: String) -> Result<Vec<DirEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || transfer::list_dir(&host, &path))
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn transfer_download(host: String, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || transfer::download_file(&host, &path))
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn transfer_download_to(host: String, path: String, local_dir: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || transfer::download_to_dir(&host, &path, &local_dir))
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn local_list(path: String) -> Result<Vec<DirEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || transfer::list_local(&path))
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn local_home() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(transfer::local_home)
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn local_pick_dir() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(transfer::pick_local_dir)
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
fn ai_bridge_port() -> u16 {
    ai_bridge::AI_PORT
}

#[tauri::command]
fn ai_bridge_update(
    state: State<'_, AiBridgeState>,
    connected: bool,
    host: String,
    battery: Option<f64>,
    temperature: Option<f64>,
    live: bool,
    status_text: String,
) {
    ai_bridge::update_status(
        &state,
        connected,
        host,
        battery,
        temperature,
        live,
        status_text,
    );
}

#[tauri::command]
fn ai_bridge_log(state: State<'_, AiBridgeState>, level: String, text: String, t: String) {
    ai_bridge::append_log(&state, level, text, t);
}

#[tauri::command]
fn ai_bridge_clear_log(state: State<'_, AiBridgeState>) {
    ai_bridge::clear_log(&state);
}

#[tauri::command]
fn obs_set_enabled(state: State<'_, AiBridgeState>, enabled: bool) {
    obs_bridge::set_enabled(&state.obs, enabled);
}

#[tauri::command]
fn obs_push_frame(state: State<'_, AiBridgeState>, kind: String, jpeg_base64: String) {
    use base64::Engine;
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(jpeg_base64) else {
        return;
    };
    obs_bridge::push_jpeg(&state.obs, &kind, bytes);
}

#[tauri::command]
async fn update_status() -> Result<updater::UpdateStatus, String> {
    tauri::async_runtime::spawn_blocking(updater::status)
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn update_check() -> Result<updater::UpdateCheckResult, String> {
    tauri::async_runtime::spawn_blocking(updater::check)
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn update_apply(app: tauri::AppHandle) -> Result<updater::UpdateApplyResult, String> {
    use tauri::Emitter;
    tauri::async_runtime::spawn_blocking(move || {
        updater::apply(|line| {
            let _ = app.emit("update-progress", line.to_string());
        })
    })
    .await
    .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
async fn update_rollback() -> Result<updater::UpdateApplyResult, String> {
    tauri::async_runtime::spawn_blocking(updater::rollback)
        .await
        .map_err(|e| format!("Interner Fehler: {e}"))?
}

#[tauri::command]
fn update_relaunch_current() -> Result<(), String> {
    updater::launch_current_and_exit()
}

fn main() {
    updater::prefer_current_over_msi_install();
    updater::cleanup_stale_binaries();
    updater::sync_install_meta_if_current();

    let ai = AiBridgeState::default();
    if let Err(e) = ai.start_server() {
        eprintln!("AI-Bridge: {e}");
    } else {
        eprintln!(
            "AI/OBS-Bridge: http://127.0.0.1:{}/status · /obs",
            ai_bridge::AI_PORT
        );
    }

    tauri::Builder::default()
        .manage(LiveviewState::default())
        .manage(ai)
        .invoke_handler(tauri::generate_handler![
            liveview_start,
            liveview_stop,
            liveview_port,
            liveview_status,
            liveview_restart,
            stack_latest_thumbnail,
            transfer_list,
            transfer_download,
            transfer_download_to,
            local_list,
            local_home,
            local_pick_dir,
            ai_bridge_port,
            ai_bridge_update,
            ai_bridge_log,
            ai_bridge_clear_log,
            obs_set_enabled,
            obs_push_frame,
            update_status,
            update_check,
            update_apply,
            update_rollback,
            update_relaunch_current
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Start der App");
}
