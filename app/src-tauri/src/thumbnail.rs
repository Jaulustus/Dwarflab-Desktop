//! Stack-Thumbnail vom Gerät (nginx-Autoindex unter /DWARF3/Astronomy/).

use base64::Engine;
use serde::Serialize;
use std::time::Duration;

#[derive(Serialize)]
pub struct StackThumb {
    pub folder: String,
    pub jpeg_base64: String,
}

/// Timestamp `YYYY-MM-DD-HH-MM-SS-mmm` am Ende des Ordnernamens (23 Zeichen).
fn trailing_timestamp(name: &str) -> Option<&str> {
    let n = name.trim_end_matches('/');
    if n.len() < 23 || !n.is_char_boundary(n.len() - 23) {
        return None;
    }
    let ts = &n[n.len() - 23..];
    let ok = ts.bytes().enumerate().all(|(i, b)| match i {
        4 | 7 | 10 | 13 | 16 | 19 => b == b'-',
        _ => b.is_ascii_digit(),
    });
    ok.then_some(ts)
}

pub fn latest_thumbnail(host: &str) -> Result<Option<StackThumb>, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP-Client konnte nicht erstellt werden: {e}"))?;

    let base = format!("http://{}/DWARF3/Astronomy/", host.trim());
    let resp = client
        .get(&base)
        .send()
        .map_err(|e| format!("Ordnerliste nicht erreichbar: {e}"))?;
    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("Ordnerliste: HTTP-Status {}", resp.status()));
    }
    let html = resp.text().map_err(|e| format!("Ordnerliste nicht lesbar: {e}"))?;

    // Alle "DWARF_RAW_..."-Namen aus dem Autoindex sammeln, neuesten wählen.
    let mut best: Option<(&str, &str)> = None; // (timestamp, name)
    let mut rest = html.as_str();
    while let Some(i) = rest.find("DWARF_RAW_") {
        let tail = &rest[i..];
        let end = tail
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.'))
            .unwrap_or(tail.len());
        let name = &tail[..end];
        if let Some(ts) = trailing_timestamp(name) {
            if best.map_or(true, |(b, _)| ts > b) {
                best = Some((ts, name));
            }
        }
        rest = &tail[end.max(1)..];
    }
    let Some((_, folder)) = best else { return Ok(None) };

    let url = format!("{base}{folder}/stacked_thumbnail.jpg");
    let resp = client
        .get(&url)
        .send()
        .map_err(|e| format!("Thumbnail nicht erreichbar: {e}"))?;
    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("Thumbnail: HTTP-Status {}", resp.status()));
    }
    let bytes = resp.bytes().map_err(|e| format!("Thumbnail nicht lesbar: {e}"))?;
    Ok(Some(StackThumb {
        folder: folder.to_string(),
        jpeg_base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
    }))
}
