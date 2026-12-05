//! Lokaler HTTP-Port für AI/Tools + OBS (nur localhost).
//! GET /status · GET /log · GET /obs/* · GET /health

use crate::obs_bridge::{self, ObsShared};
use serde::Serialize;
use std::collections::VecDeque;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

pub const AI_PORT: u16 = 47830;
const LOG_CAP: usize = 300;

#[derive(Clone, Serialize)]
pub struct AiStatus {
    pub connected: bool,
    pub host: String,
    pub battery: Option<f64>,
    pub temperature: Option<f64>,
    pub live: bool,
    pub status_text: String,
    pub updated_at_ms: u64,
}

#[derive(Clone, Serialize)]
pub struct AiLogLine {
    pub t: String,
    pub level: String,
    pub text: String,
}

struct Inner {
    status: AiStatus,
    log: VecDeque<AiLogLine>,
}

pub struct AiBridgeState {
    inner: Arc<Mutex<Inner>>,
    pub obs: ObsShared,
}

impl Default for AiBridgeState {
    fn default() -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner {
                status: AiStatus {
                    connected: false,
                    host: String::new(),
                    battery: None,
                    temperature: None,
                    live: false,
                    status_text: String::from("Nicht verbunden"),
                    updated_at_ms: now_ms(),
                },
                log: VecDeque::new(),
            })),
            obs: obs_bridge::new_shared(),
        }
    }
}

impl AiBridgeState {
    pub fn start_server(&self) -> Result<u16, String> {
        let listener = TcpListener::bind(("127.0.0.1", AI_PORT))
            .map_err(|e| format!("AI-Port {AI_PORT} belegt/fehlerhaft: {e}"))?;
        listener
            .set_nonblocking(false)
            .map_err(|e| format!("AI-Port: {e}"))?;
        let shared = Arc::clone(&self.inner);
        let obs = Arc::clone(&self.obs);
        thread::spawn(move || serve(listener, shared, obs));
        Ok(AI_PORT)
    }
}

pub fn update_status(
    state: &AiBridgeState,
    connected: bool,
    host: String,
    battery: Option<f64>,
    temperature: Option<f64>,
    live: bool,
    status_text: String,
) {
    if let Ok(mut g) = state.inner.lock() {
        g.status = AiStatus {
            connected,
            host,
            battery,
            temperature,
            live,
            status_text,
            updated_at_ms: now_ms(),
        };
    }
}

pub fn append_log(state: &AiBridgeState, level: String, text: String, t: String) {
    if let Ok(mut g) = state.inner.lock() {
        g.log.push_back(AiLogLine { t, level, text });
        while g.log.len() > LOG_CAP {
            g.log.pop_front();
        }
    }
}

pub fn clear_log(state: &AiBridgeState) {
    if let Ok(mut g) = state.inner.lock() {
        g.log.clear();
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn write_response(stream: &mut impl Write, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
}

fn black_jpeg() -> Vec<u8> {
    // Minimal 1×1 black JPEG
    vec![
        0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00,
        0x01, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xDB, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06,
        0x05, 0x08, 0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0A, 0x0C, 0x14, 0x0D, 0x0C, 0x0B, 0x0B,
        0x0C, 0x19, 0x12, 0x13, 0x0F, 0x14, 0x1D, 0x1A, 0x1F, 0x1E, 0x1D, 0x1A, 0x1C, 0x1C, 0x20,
        0x24, 0x2E, 0x27, 0x20, 0x22, 0x2C, 0x23, 0x1C, 0x1C, 0x28, 0x37, 0x29, 0x2C, 0x30, 0x31,
        0x34, 0x34, 0x34, 0x1F, 0x27, 0x39, 0x3D, 0x38, 0x32, 0x3C, 0x2E, 0x33, 0x34, 0x32, 0xFF,
        0xC0, 0x00, 0x0B, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xFF, 0xC4, 0x00,
        0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x03, 0xFF, 0xC4, 0x00, 0x14, 0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFF, 0xDA, 0x00, 0x08,
        0x01, 0x01, 0x00, 0x00, 0x3F, 0x00, 0x37, 0xFF, 0xD9,
    ]
}

fn serve(
    listener: TcpListener,
    shared: Arc<Mutex<Inner>>,
    obs: ObsShared,
) {
    for stream in listener.incoming() {
        let Ok(mut stream) = stream else { continue };
        let mut buf = [0u8; 2048];
        let n = stream.read(&mut buf).unwrap_or(0);
        let req = String::from_utf8_lossy(&buf[..n]);
        let path = req
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .unwrap_or("/")
            .split('?')
            .next()
            .unwrap_or("/");

        match path {
            "/" | "/help" => {
                let body = "Dwarf Desktop AI / OBS bridge\n\
GET /health\n\
GET /status\n\
GET /log · /log.txt\n\
GET /obs          OBS-Hilfe\n\
GET /obs/live     Live Tele+Weit (Browserquelle)\n\
GET /obs/atlas    nur Himmelskarte (Standort/Koordinaten schwarz)\n";
                write_response(
                    &mut stream,
                    "200 OK",
                    "text/plain; charset=utf-8",
                    body.as_bytes(),
                );
            }
            "/health" => write_response(
                &mut stream,
                "200 OK",
                "application/json",
                b"{\"ok\":true}",
            ),
            "/status" => {
                let json = shared
                    .lock()
                    .ok()
                    .and_then(|g| serde_json::to_string(&g.status).ok())
                    .unwrap_or_else(|| "{\"error\":\"lock\"}".to_string());
                write_response(&mut stream, "200 OK", "application/json", json.as_bytes());
            }
            "/log" => {
                let json = shared
                    .lock()
                    .ok()
                    .and_then(|g| serde_json::to_string(&g.log.iter().collect::<Vec<_>>()).ok())
                    .unwrap_or_else(|| "[]".to_string());
                write_response(&mut stream, "200 OK", "application/json", json.as_bytes());
            }
            "/log.txt" => {
                let text = shared
                    .lock()
                    .map(|g| {
                        g.log
                            .iter()
                            .map(|l| format!("{} [{}] {}", l.t, l.level, l.text))
                            .collect::<Vec<_>>()
                            .join("\n")
                    })
                    .unwrap_or_default();
                write_response(
                    &mut stream,
                    "200 OK",
                    "text/plain; charset=utf-8",
                    text.as_bytes(),
                );
            }
            "/obs" | "/obs/" => write_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                obs_bridge::html_index().as_bytes(),
            ),
            "/obs/live" => write_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                obs_bridge::html_live().as_bytes(),
            ),
            "/obs/atlas" => write_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                obs_bridge::html_atlas().as_bytes(),
            ),
            "/obs/live-tele.jpg" => {
                let bytes = obs
                    .lock()
                    .ok()
                    .map(|g| {
                        if g.live_tele_jpeg.is_empty() {
                            black_jpeg()
                        } else {
                            g.live_tele_jpeg.clone()
                        }
                    })
                    .unwrap_or_else(black_jpeg);
                write_response(&mut stream, "200 OK", "image/jpeg", &bytes);
            }
            "/obs/live-wide.jpg" => {
                let bytes = obs
                    .lock()
                    .ok()
                    .map(|g| {
                        if g.live_wide_jpeg.is_empty() {
                            black_jpeg()
                        } else {
                            g.live_wide_jpeg.clone()
                        }
                    })
                    .unwrap_or_else(black_jpeg);
                write_response(&mut stream, "200 OK", "image/jpeg", &bytes);
            }
            "/obs/atlas.jpg" => {
                let bytes = obs
                    .lock()
                    .ok()
                    .map(|g| {
                        if g.atlas_jpeg.is_empty() {
                            black_jpeg()
                        } else {
                            g.atlas_jpeg.clone()
                        }
                    })
                    .unwrap_or_else(black_jpeg);
                write_response(&mut stream, "200 OK", "image/jpeg", &bytes);
            }
            _ => write_response(
                &mut stream,
                "404 Not Found",
                "text/plain; charset=utf-8",
                b"not found",
            ),
        }
    }
}
