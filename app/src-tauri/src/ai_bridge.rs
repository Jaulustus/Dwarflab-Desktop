//! Lokaler HTTP-Port für AI/Tools (nur localhost).
//! GET /status · GET /log · GET /log.txt · GET /health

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
        thread::spawn(move || serve(listener, shared));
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

fn serve(listener: TcpListener, shared: Arc<Mutex<Inner>>) {
    for stream in listener.incoming() {
        let Ok(mut stream) = stream else { continue };
        let mut buf = [0u8; 2048];
        let n = stream.read(&mut buf).unwrap_or(0);
        let req = String::from_utf8_lossy(&buf[..n]);
        let path = req
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .unwrap_or("/");

        let (status, content_type, body) = match path {
            "/" | "/help" => (
                "200 OK",
                "text/plain; charset=utf-8",
                "Dwarf Desktop AI bridge\n\
GET /health\n\
GET /status   JSON Geräte-/App-Status\n\
GET /log      JSON Log-Zeilen\n\
GET /log.txt  Klartext-Protokoll\n"
                    .to_string(),
            ),
            "/health" => ("200 OK", "application/json", "{\"ok\":true}".to_string()),
            "/status" => {
                let json = shared
                    .lock()
                    .ok()
                    .and_then(|g| serde_json::to_string(&g.status).ok())
                    .unwrap_or_else(|| "{\"error\":\"lock\"}".to_string());
                ("200 OK", "application/json", json)
            }
            "/log" => {
                let json = shared
                    .lock()
                    .ok()
                    .and_then(|g| serde_json::to_string(&g.log.iter().collect::<Vec<_>>()).ok())
                    .unwrap_or_else(|| "[]".to_string());
                ("200 OK", "application/json", json)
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
                ("200 OK", "text/plain; charset=utf-8", text)
            }
            _ => (
                "404 Not Found",
                "text/plain; charset=utf-8",
                "not found".to_string(),
            ),
        };

        let resp = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = stream.write_all(resp.as_bytes());
    }
}
