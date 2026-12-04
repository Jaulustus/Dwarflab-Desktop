//! RTSP → HTTP Liveview-Proxy (H.265 Annex-B).
//!
//! LICENSE-Hinweis: Die RTSP-/RTP-Logik (TCP-interleaved, H.265-NAL-Reassembly,
//! Frame-Batching, IRAP-Gate, Stall-Reconnect) ist angepasst aus
//! `dwarflab-viewer` (rtsp-client.ts / stream-proxy-service.ts), MIT-Lizenz.
//!
//! Reine std-Implementierung (Threads + blocking Sockets), keine zusätzlichen
//! Abhängigkeiten nötig.

use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

const FIXED_PORT: u16 = 47829;
const STALL: Duration = Duration::from_secs(8);
const KEEPALIVE: Duration = Duration::from_secs(30);
const START_CODE: [u8; 4] = [0, 0, 0, 1];

/// Ein Videostream (tele/wide) mit seinen angeschlossenen HTTP-Clients.
struct Stream {
    clients: Mutex<Vec<TcpStream>>,
    status: Mutex<StreamStatus>,
    /// Von JS angefordert: RTSP-Session verwerfen und neu aufbauen.
    restart: AtomicBool,
}

impl Stream {
    fn new() -> Self {
        Stream {
            clients: Mutex::new(Vec::new()),
            status: Mutex::new(StreamStatus::default()),
            restart: AtomicBool::new(false),
        }
    }

    fn update(&self, f: impl FnOnce(&mut StreamStatus)) {
        if let Ok(mut s) = self.status.lock() {
            f(&mut s);
        }
    }
}

/// Diagnose je Stream. Zähler gelten für die aktuelle RTSP-Session.
#[derive(Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamStatus {
    phase: &'static str,
    last_error: String,
    sessions: u32,
    rtp_packets: u64,
    nals: u64,
    ms_since_nal: Option<u64>,
    clients: usize,
    #[serde(skip)]
    last_nal: Option<Instant>,
}

struct Shared {
    stop: AtomicBool,
    tele: Stream,
    wide: Stream,
}

pub struct Running {
    pub port: u16,
    host: String,
    shared: Arc<Shared>,
    server: Option<JoinHandle<()>>,
}

/// Tauri-State.
#[derive(Default)]
pub struct LiveviewState(pub Mutex<Option<Running>>);

pub fn start(state: &LiveviewState, host: &str) -> Result<u16, String> {
    let host = host.trim().to_string();
    if host.is_empty() {
        return Err("Kein Host angegeben.".into());
    }
    let mut guard = state.0.lock().map_err(|_| "Interner Fehler (Mutex vergiftet).".to_string())?;
    if let Some(r) = guard.as_ref() {
        if r.host == host {
            return Ok(r.port);
        }
    }
    if let Some(old) = guard.take() {
        shutdown(old);
    }

    let listener = TcpListener::bind(("127.0.0.1", FIXED_PORT))
        .or_else(|_| TcpListener::bind(("127.0.0.1", 0)))
        .map_err(|e| format!("Liveview-Server konnte nicht gestartet werden: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Port nicht ermittelbar: {e}"))?
        .port();
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Socket-Fehler: {e}"))?;

    let shared = Arc::new(Shared {
        stop: AtomicBool::new(false),
        tele: Stream::new(),
        wide: Stream::new(),
    });

    // HTTP-Server
    let sh = shared.clone();
    let server = thread::spawn(move || serve(listener, sh));

    // RTSP-Worker (detached; beenden sich selbst nach stop-Flag)
    for (is_tele, path) in [(true, "ch0"), (false, "ch1")] {
        let sh = shared.clone();
        let url = format!("rtsp://{host}:554/{path}/stream0");
        let name = if is_tele { "tele" } else { "wide" };
        thread::spawn(move || stream_worker(sh, is_tele, name, url));
    }

    *guard = Some(Running { port, host, shared, server: Some(server) });
    Ok(port)
}

pub fn stop(state: &LiveviewState) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|_| "Interner Fehler (Mutex vergiftet).".to_string())?;
    if let Some(r) = guard.take() {
        shutdown(r);
    }
    Ok(())
}

pub fn port(state: &LiveviewState) -> Result<Option<u16>, String> {
    let guard = state.0.lock().map_err(|_| "Interner Fehler (Mutex vergiftet).".to_string())?;
    Ok(guard.as_ref().map(|r| r.port))
}

fn pick<'a>(shared: &'a Shared, camera: &str) -> Result<&'a Stream, String> {
    match camera {
        "tele" => Ok(&shared.tele),
        "wide" => Ok(&shared.wide),
        _ => Err(format!("Unbekannte Kamera: {camera}")),
    }
}

/// Aktueller RTSP-Zustand eines Streams.
pub fn status(state: &LiveviewState, camera: &str) -> Result<StreamStatus, String> {
    let guard = state.0.lock().map_err(|_| "Interner Fehler (Mutex vergiftet).".to_string())?;
    let running = guard.as_ref().ok_or("Liveview läuft nicht")?;
    let stream = pick(&running.shared, camera)?;
    let clients = stream.clients.lock().map(|c| c.len()).unwrap_or(0);
    let mut s = stream.status.lock().map_err(|_| "Interner Fehler (Mutex vergiftet).".to_string())?.clone();
    s.clients = clients;
    s.ms_since_nal = s.last_nal.map(|t| t.elapsed().as_millis() as u64);
    Ok(s)
}

/// Fordert eine neue RTSP-Session an; die HTTP-Clients bleiben verbunden.
pub fn restart(state: &LiveviewState, camera: &str) -> Result<(), String> {
    let guard = state.0.lock().map_err(|_| "Interner Fehler (Mutex vergiftet).".to_string())?;
    let running = guard.as_ref().ok_or("Liveview läuft nicht")?;
    pick(&running.shared, camera)?.restart.store(true, Ordering::SeqCst);
    Ok(())
}

fn shutdown(mut r: Running) {
    r.shared.stop.store(true, Ordering::SeqCst);
    for s in [&r.shared.tele, &r.shared.wide] {
        for c in s.clients.lock().unwrap().drain(..) {
            let _ = c.shutdown(Shutdown::Both);
        }
    }
    if let Some(h) = r.server.take() {
        let _ = h.join(); // Listener wird freigegeben (max. ~50 ms)
    }
}

// ---------------------------------------------------------------- HTTP

fn serve(listener: TcpListener, shared: Arc<Shared>) {
    while !shared.stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((conn, _)) => {
                let sh = shared.clone();
                thread::spawn(move || handle_conn(conn, sh));
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(50));
            }
            Err(_) => thread::sleep(Duration::from_millis(200)),
        }
    }
}

fn handle_conn(mut conn: TcpStream, shared: Arc<Shared>) {
    let _ = conn.set_nonblocking(false);
    let _ = conn.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = conn.set_write_timeout(Some(Duration::from_secs(2)));
    let _ = conn.set_nodelay(true);

    // Request-Header lesen (nur Request-Zeile interessiert).
    let mut buf = Vec::with_capacity(1024);
    let mut tmp = [0u8; 1024];
    while !buf.windows(4).any(|w| w == b"\r\n\r\n") && buf.len() < 8192 {
        match conn.read(&mut tmp) {
            Ok(0) | Err(_) => return,
            Ok(n) => buf.extend_from_slice(&tmp[..n]),
        }
    }
    let req = String::from_utf8_lossy(&buf);
    let target = req.lines().next().and_then(|l| l.split_whitespace().nth(1)).unwrap_or("/");

    let stream = if target.starts_with("/tele") {
        &shared.tele
    } else if target.starts_with("/wide") {
        &shared.wide
    } else {
        let body = "Nicht gefunden. Verwende /tele oder /wide";
        let _ = write!(
            conn,
            "HTTP/1.1 404 Not Found\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        return;
    };

    let head = "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\n\
                Cache-Control: no-cache, no-store, must-revalidate\r\n\
                Access-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
    if conn.write_all(head.as_bytes()).is_err() {
        return;
    }
    stream.clients.lock().unwrap().push(conn);
}

// ---------------------------------------------------------------- RTSP

fn stream_worker(shared: Arc<Shared>, is_tele: bool, name: &'static str, url: String) {
    let stream = if is_tele { &shared.tele } else { &shared.wide };
    while !shared.stop.load(Ordering::SeqCst) {
        stream.restart.store(false, Ordering::SeqCst);
        stream.update(|s| {
            s.sessions += 1;
            s.rtp_packets = 0;
            s.nals = 0;
            s.last_nal = None;
        });
        match run_session(&shared, stream, &url) {
            Ok(()) => {}
            Err(e) => {
                eprintln!("[Liveview] {name}: {e}");
                stream.update(|s| {
                    s.last_error = format!("{e} (bei {})", s.phase);
                    s.phase = "wartet";
                });
            }
        }
        // Retry nach kurzer Pause (stop-Flag in kleinen Schritten prüfen)
        for _ in 0..20 {
            if shared.stop.load(Ordering::SeqCst) {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
    }
}

struct Rtsp {
    sock: TcpStream,
    url: String,
    cseq: u32,
    session: String,
    buf: Vec<u8>,
}

impl Rtsp {
    fn send(&mut self, req: &str) -> Result<(), String> {
        self.sock.write_all(req.as_bytes()).map_err(|e| format!("Senden fehlgeschlagen: {e}"))
    }

    /// Sendet Request und wartet auf vollständige Textantwort (5 s Timeout).
    fn request(&mut self, method: &str, headers: &[(&str, &str)], url: Option<&str>) -> Result<String, String> {
        self.cseq += 1;
        let mut req = format!("{method} {} RTSP/1.0\r\nCSeq: {}\r\n", url.unwrap_or(&self.url), self.cseq);
        for (k, v) in headers {
            req.push_str(&format!("{k}: {v}\r\n"));
        }
        req.push_str("\r\n");
        self.send(&req)?;

        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            if let Some(he) = find(&self.buf, b"\r\n\r\n") {
                let head = String::from_utf8_lossy(&self.buf[..he]).to_string();
                let cl = header_value(&head, "content-length").and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
                let total = he + 4 + cl;
                if self.buf.len() >= total {
                    let resp = String::from_utf8_lossy(&self.buf[..total]).to_string();
                    self.buf.drain(..total);
                    if !resp.starts_with("RTSP/1.0 200") {
                        let line = resp.lines().next().unwrap_or("");
                        return Err(format!("RTSP {method} fehlgeschlagen: {line}"));
                    }
                    return Ok(resp);
                }
            }
            if Instant::now() > deadline {
                return Err(format!("RTSP {method} Zeitüberschreitung"));
            }
            self.fill()?;
        }
    }

    /// Liest Daten in den Puffer (Timeouts sind kein Fehler).
    fn fill(&mut self) -> Result<(), String> {
        let mut tmp = [0u8; 16384];
        match self.sock.read(&mut tmp) {
            Ok(0) => Err("Verbindung vom Gerät geschlossen".into()),
            Ok(n) => {
                self.buf.extend_from_slice(&tmp[..n]);
                Ok(())
            }
            Err(e) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => Ok(()),
            Err(e) => Err(format!("Lesefehler: {e}")),
        }
    }
}

fn find(h: &[u8], n: &[u8]) -> Option<usize> {
    h.windows(n.len()).position(|w| w == n)
}

fn header_value(head: &str, name: &str) -> Option<String> {
    head.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.trim().eq_ignore_ascii_case(name).then(|| v.trim().to_string())
    })
}

/// Video-Track-Control-URL aus dem SDP; relativ → an Basis-URL anhängen.
fn parse_track_url(sdp: &str, base: &str) -> String {
    let mut in_video = false;
    for line in sdp.lines() {
        let l = line.trim();
        if l.starts_with("m=") {
            in_video = l.starts_with("m=video");
        } else if in_video && l.starts_with("a=control:") {
            let c = l["a=control:".len()..].trim();
            return if c.starts_with("rtsp://") {
                c.to_string()
            } else if c == "*" || c.is_empty() {
                base.to_string()
            } else {
                format!("{}/{}", base.trim_end_matches('/'), c)
            };
        }
    }
    base.to_string()
}

fn run_session(shared: &Shared, stream: &Stream, url: &str) -> Result<(), String> {
    let hostport = url.trim_start_matches("rtsp://").split('/').next().unwrap_or("");
    let addr = hostport
        .to_socket_addrs()
        .map_err(|e| format!("Adresse ungültig: {e}"))?
        .next()
        .ok_or("Adresse nicht auflösbar")?;
    stream.update(|s| s.phase = "TCP");
    let sock = TcpStream::connect_timeout(&addr, Duration::from_secs(5))
        .map_err(|e| format!("Verbindung zu {hostport} fehlgeschlagen: {e}"))?;
    let _ = sock.set_nodelay(true);
    sock.set_read_timeout(Some(Duration::from_millis(500))).ok();
    sock.set_write_timeout(Some(Duration::from_secs(5))).ok();

    let mut c = Rtsp { sock, url: url.to_string(), cseq: 0, session: String::new(), buf: Vec::new() };
    let result = (|| -> Result<(), String> {
        stream.update(|s| s.phase = "OPTIONS");
        c.request("OPTIONS", &[], None)?;
        stream.update(|s| s.phase = "DESCRIBE");
        let resp = c.request("DESCRIBE", &[("Accept", "application/sdp")], None)?;
        let sdp = resp.split_once("\r\n\r\n").map(|x| x.1).ok_or("Kein SDP in DESCRIBE-Antwort")?;
        let track = parse_track_url(sdp, url);
        stream.update(|s| s.phase = "SETUP");
        let resp = c.request("SETUP", &[("Transport", "RTP/AVP/TCP;unicast;interleaved=0-1")], Some(&track))?;
        if let Some(s) = header_value(&resp, "session") {
            c.session = s.split(';').next().unwrap_or("").trim().to_string();
        }
        let session = c.session.clone();
        stream.update(|s| s.phase = "PLAY");
        c.request("PLAY", &[("Session", &session), ("Range", "npt=0.000-")], None)?;
        stream.update(|s| s.phase = "spielt");
        stream_loop(shared, stream, &mut c)
    })();

    // TEARDOWN (best effort)
    c.cseq += 1;
    let td = format!("TEARDOWN {} RTSP/1.0\r\nCSeq: {}\r\nSession: {}\r\n\r\n", c.url, c.cseq, c.session);
    let _ = c.sock.write_all(td.as_bytes());
    let _ = c.sock.shutdown(Shutdown::Both);
    result
}

struct Assembler {
    fu: Vec<u8>,
    got_key: bool,
    pending: Vec<u8>,
    /// VPS/SPS/PPS (NAL 32–34) — Decoder braucht sie vor dem ersten IRAP.
    param_sets: Vec<u8>,
    /// War zuvor mindestens ein HTTP-Client verbunden?
    had_clients: bool,
}

fn stream_loop(shared: &Shared, stream: &Stream, c: &mut Rtsp) -> Result<(), String> {
    let mut asm = Assembler {
        fu: Vec::new(),
        got_key: false,
        pending: Vec::new(),
        param_sets: Vec::new(),
        had_clients: false,
    };
    let mut last_nal = Instant::now();
    let mut last_ka = Instant::now();

    while !shared.stop.load(Ordering::SeqCst) {
        if stream.restart.swap(false, Ordering::SeqCst) {
            return Err("Neustart angefordert".into());
        }
        c.fill()?;

        // Interleaved-Frames parsen
        loop {
            if c.buf.len() < 4 {
                break;
            }
            if c.buf[0] != 0x24 {
                // Textantwort (z. B. Keep-Alive-Reply) überspringen
                match find(&c.buf, b"\r\n\r\n") {
                    Some(p) => {
                        c.buf.drain(..p + 4);
                        continue;
                    }
                    None => break,
                }
            }
            let ch = c.buf[1];
            let len = u16::from_be_bytes([c.buf[2], c.buf[3]]) as usize;
            if c.buf.len() < 4 + len {
                break;
            }
            if ch == 0 && len >= 12 {
                let got = parse_rtp(&c.buf[4..4 + len], &mut asm, stream);
                if got {
                    last_nal = Instant::now();
                }
                stream.update(|s| {
                    s.rtp_packets += 1;
                    if got {
                        s.nals += 1; // RTP-Pakete, die mindestens eine NAL abgeschlossen haben
                        s.last_nal = Some(last_nal);
                    }
                });
            }
            c.buf.drain(..4 + len);
        }
        if c.buf.len() > 4 * 1024 * 1024 {
            let cut = c.buf.len() - 64 * 1024;
            c.buf.drain(..cut);
        }

        // Ohne Client nicht wegen Stall neu verbinden — RTSP warm halten.
        let has_clients = stream
            .clients
            .lock()
            .map(|c| !c.is_empty())
            .unwrap_or(false);
        if has_clients && last_nal.elapsed() > STALL {
            return Err(format!("Stream hängt (keine NALs seit {} s), Neuverbindung", STALL.as_secs()));
        }
        if last_ka.elapsed() > KEEPALIVE {
            c.cseq += 1;
            let ka = format!("OPTIONS {} RTSP/1.0\r\nCSeq: {}\r\nSession: {}\r\n\r\n", c.url, c.cseq, c.session);
            c.send(&ka)?;
            last_ka = Instant::now();
        }
    }
    Ok(())
}

/// Parst ein RTP-Paket; gibt true zurück, wenn mindestens eine NAL erzeugt wurde.
fn parse_rtp(rtp: &[u8], asm: &mut Assembler, stream: &Stream) -> bool {
    let marker = rtp[1] & 0x80 != 0;
    let cc = (rtp[0] & 0x0f) as usize;
    let mut off = 12 + cc * 4;
    if rtp[0] & 0x10 != 0 && rtp.len() > off + 4 {
        let ext = u16::from_be_bytes([rtp[off + 2], rtp[off + 3]]) as usize;
        off += 4 + ext * 4;
    }
    if off >= rtp.len() {
        return false;
    }
    let p = &rtp[off..];
    if p.len() < 2 {
        return false;
    }
    let nt = (p[0] >> 1) & 0x3f;
    let mut any = false;
    if nt < 48 {
        // Single NAL
        on_nal(asm, stream, p, marker);
        any = true;
    } else if nt == 48 {
        // AP: Aggregation Packet
        let mut pos = 2;
        while pos + 2 <= p.len() {
            let sz = u16::from_be_bytes([p[pos], p[pos + 1]]) as usize;
            pos += 2;
            if pos + sz > p.len() {
                break;
            }
            if sz >= 2 {
                on_nal(asm, stream, &p[pos..pos + sz], marker);
                any = true;
            }
            pos += sz;
        }
    } else if nt == 49 && p.len() >= 3 {
        // FU: Fragmentation Unit
        let fh = p[2];
        let (start, end, ft) = (fh & 0x80 != 0, fh & 0x40 != 0, fh & 0x3f);
        if start {
            asm.fu.clear();
            asm.fu.push((p[0] & 0x81) | (ft << 1));
            asm.fu.push(p[1]);
        }
        if !asm.fu.is_empty() {
            asm.fu.extend_from_slice(&p[3..]);
            if end {
                let nal = std::mem::take(&mut asm.fu);
                on_nal(asm, stream, &nal, marker);
                any = true;
            }
        }
    }
    any
}

/// Gate (erst ab IRAP/Param-Set), Batching je Frame, Flush bei Marker-Bit.
fn on_nal(asm: &mut Assembler, stream: &Stream, nal: &[u8], marker: bool) {
    if nal.is_empty() {
        return;
    }
    let t = (nal[0] >> 1) & 0x3f;

    // Parameter-Sets immer cachen (auch ohne Client), sonst startet MSE ohne VPS/SPS/PPS schwarz.
    if (32..=34).contains(&t) {
        asm.param_sets.extend_from_slice(&START_CODE);
        asm.param_sets.extend_from_slice(nal);
        // Param-Sets klein halten (nur letzte Runde behalten, wenn zu groß).
        if asm.param_sets.len() > 64 * 1024 {
            asm.param_sets.clear();
            asm.param_sets.extend_from_slice(&START_CODE);
            asm.param_sets.extend_from_slice(nal);
        }
    }

    let mut clients = stream.clients.lock().unwrap();
    if clients.is_empty() {
        asm.got_key = false;
        asm.pending.clear();
        asm.had_clients = false;
        return;
    }

    // Neuer Client: Param-Sets vor dem nächsten Keyframe mitschicken.
    if !asm.had_clients {
        asm.had_clients = true;
        asm.got_key = false;
        asm.pending.clear();
        if !asm.param_sets.is_empty() {
            asm.pending.extend_from_slice(&asm.param_sets);
        }
    }

    if !asm.got_key {
        if !((16..=23).contains(&t) || (32..=34).contains(&t)) {
            return;
        }
        asm.got_key = true;
    }
    asm.pending.extend_from_slice(&START_CODE);
    asm.pending.extend_from_slice(nal);
    if marker {
        let frame = std::mem::take(&mut asm.pending);
        clients.retain_mut(|c| c.write_all(&frame).is_ok());
    }
}
