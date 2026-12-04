//! Dateitransfer vom DWARF über HTTP (Nginx unter /DWARF3/…), nicht FTP.

use serde::Serialize;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Component, Path};
use std::time::Duration;

#[derive(Serialize)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    /// Dateigröße in Bytes; bei Ordnern `None`.
    pub size: Option<u64>,
}

fn http_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("HTTP-Client konnte nicht erstellt werden: {e}"))
}

/// Relative Pfade wie `DWARF3` oder `DWARF3/Astronomy/foo` (dekodiert) prüfen.
fn normalize_parts(path: &str) -> Result<Vec<String>, String> {
    let trimmed = path.trim().trim_matches('/');
    let mut parts = Vec::new();
    if trimmed.is_empty() {
        parts.push("DWARF3".into());
        return Ok(parts);
    }
    for part in trimmed.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err("Ungültiger Pfad.".into());
        }
        let decoded = decode_href(part);
        if decoded == ".." || decoded.contains('/') || decoded.contains('\\') {
            return Err("Ungültiger Pfad.".into());
        }
        if !decoded
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.' | ' ' | '%'))
        {
            return Err(format!("Ungültiger Pfadteil: {decoded}"));
        }
        parts.push(decoded);
    }
    if parts.first().map(String::as_str) != Some("DWARF3") {
        parts.insert(0, "DWARF3".into());
    }
    Ok(parts)
}

fn encode_segment(seg: &str) -> String {
    let mut out = String::with_capacity(seg.len() * 3);
    for b in seg.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn url_for(host: &str, parts: &[String], dir: bool) -> String {
    let joined = parts.iter().map(|p| encode_segment(p)).collect::<Vec<_>>().join("/");
    if dir {
        format!("http://{}/{}/", host.trim(), joined)
    } else {
        format!("http://{}/{}", host.trim(), joined)
    }
}

fn decode_href(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let parsed = (|| -> Option<u8> {
                let a = (bytes[i + 1] as char).to_digit(16)? as u8;
                let b = (bytes[i + 2] as char).to_digit(16)? as u8;
                Some((a << 4) | b)
            })();
            if let Some(v) = parsed {
                out.push(v as char);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { ' ' } else { bytes[i] as char });
        i += 1;
    }
    out
}

fn parse_autoindex(html: &str, parent_parts: &[String]) -> Vec<DirEntry> {
    let parent = parent_parts.join("/");
    let mut entries = Vec::new();
    let mut rest = html;
    while let Some(start) = rest.find("href=\"") {
        rest = &rest[start + 6..];
        let Some(end) = rest.find('"') else { break };
        let href = &rest[..end];
        rest = &rest[end + 1..];
        if href == "../" || href.starts_with('?') || href.starts_with('/') || href.contains("://") {
            continue;
        }
        let is_dir = href.ends_with('/');
        let name_enc = href.trim_end_matches('/');
        if name_enc.is_empty() {
            continue;
        }
        let name = decode_href(name_enc);
        if name == "System Volume Information" {
            continue;
        }
        let path = if parent.is_empty() {
            name.clone()
        } else {
            format!("{parent}/{name}")
        };
        if entries.iter().any(|e: &DirEntry| e.path == path) {
            continue;
        }
        // Nginx-Autoindex: nach dem Link oft Datum + Größe in derselben Zeile.
        let line_end = rest.find('\n').unwrap_or(rest.len().min(200));
        let after = &rest[..line_end];
        let size = if is_dir {
            None
        } else {
            after
                .split_whitespace()
                .rev()
                .find_map(|tok| parse_autoindex_size(tok))
        };
        entries.push(DirEntry {
            name,
            path,
            is_dir,
            size,
        });
    }
    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    entries
}

pub fn list_dir(host: &str, path: &str) -> Result<Vec<DirEntry>, String> {
    let parts = normalize_parts(path)?;
    let client = http_client()?;
    let url = url_for(host, &parts, true);
    let resp = client
        .get(&url)
        .send()
        .map_err(|e| format!("Ordner nicht erreichbar: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Ordnerliste: HTTP {}", resp.status()));
    }
    let html = resp.text().map_err(|e| format!("Ordnerliste nicht lesbar: {e}"))?;
    Ok(parse_autoindex(&html, &parts))
}

fn parse_autoindex_size(tok: &str) -> Option<u64> {
    if tok == "-" {
        return None;
    }
    let t = tok.trim();
    if t.chars().all(|c| c.is_ascii_digit()) {
        return t.parse().ok();
    }
    let (num, mult) = if let Some(n) = t.strip_suffix('K').or_else(|| t.strip_suffix('k')) {
        (n, 1024u64)
    } else if let Some(n) = t.strip_suffix('M').or_else(|| t.strip_suffix('m')) {
        (n, 1024 * 1024)
    } else if let Some(n) = t.strip_suffix('G').or_else(|| t.strip_suffix('g')) {
        (n, 1024 * 1024 * 1024)
    } else {
        return None;
    };
    let v: f64 = num.parse().ok()?;
    Some((v * mult as f64) as u64)
}

fn safe_local_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("download.bin");
    base.chars()
        .map(|c| if r#"<>:"/\|?*"#.contains(c) { '_' } else { c })
        .collect()
}

fn validate_local_dir(dir: &Path) -> Result<(), String> {
    if !dir.is_dir() {
        return Err("Lokaler Ordner existiert nicht.".into());
    }
    for c in dir.components() {
        if matches!(c, Component::ParentDir) {
            return Err("Ungültiger lokaler Pfad.".into());
        }
    }
    Ok(())
}

pub fn local_home() -> Result<String, String> {
    let dir = dirs::download_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "Kein Standardordner gefunden.".to_string())?;
    Ok(dir.display().to_string())
}

pub fn pick_local_dir() -> Result<String, String> {
    let Some(dir) = rfd::FileDialog::new().pick_folder() else {
        return Err("Ordnerwahl abgebrochen.".into());
    };
    validate_local_dir(&dir)?;
    Ok(dir.display().to_string())
}

pub fn list_local(path: &str) -> Result<Vec<DirEntry>, String> {
    let dir = Path::new(path);
    validate_local_dir(dir)?;
    let mut entries = Vec::new();
    let rd = std::fs::read_dir(dir).map_err(|e| format!("Lokaler Ordner nicht lesbar: {e}"))?;
    for item in rd {
        let item = item.map_err(|e| format!("Eintrag nicht lesbar: {e}"))?;
        let meta = item.metadata().map_err(|e| format!("Metadaten fehlen: {e}"))?;
        let name = item.file_name().to_string_lossy().into_owned();
        if name == "." || name == ".." {
            continue;
        }
        let full = item.path();
        entries.push(DirEntry {
            name,
            path: full.display().to_string(),
            is_dir: meta.is_dir(),
            size: if meta.is_dir() { None } else { Some(meta.len()) },
        });
    }
    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    Ok(entries)
}

fn download_into(host: &str, remote_path: &str, local: &Path) -> Result<String, String> {
    let parts = normalize_parts(remote_path)?;
    if parts.len() < 2 {
        return Err("Bitte eine Datei wählen, keinen Wurzelordner.".into());
    }
    let client = http_client()?;
    let url = url_for(host, &parts, false);
    let mut resp = client
        .get(&url)
        .send()
        .map_err(|e| format!("Download fehlgeschlagen: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Download: HTTP {}", resp.status()));
    }

    let mut file = File::create(local).map_err(|e| format!("Datei nicht anlegbar: {e}"))?;
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = resp.read(&mut buf).map_err(|e| format!("Lesefehler: {e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n])
            .map_err(|e| format!("Schreibfehler: {e}"))?;
    }
    file.flush().map_err(|e| format!("Schreibfehler: {e}"))?;
    Ok(local.display().to_string())
}

/// Speichert in den gewählten lokalen Ordner (FileZilla-Stil: rechts → links).
pub fn download_to_dir(host: &str, remote_path: &str, local_dir: &str) -> Result<String, String> {
    let parts = normalize_parts(remote_path)?;
    let file_name = parts
        .last()
        .cloned()
        .unwrap_or_else(|| "download.bin".into());
    let safe_name = safe_local_filename(&file_name);
    let dir = Path::new(local_dir);
    validate_local_dir(dir)?;
    let local = dir.join(&safe_name);
    download_into(host, remote_path, &local)
}

/// Speichern-Dialog als Alternative.
pub fn download_file(host: &str, remote_path: &str) -> Result<String, String> {
    let parts = normalize_parts(remote_path)?;
    if parts.len() < 2 {
        return Err("Bitte eine Datei wählen, keinen Wurzelordner.".into());
    }
    let file_name = parts.last().cloned().unwrap_or_else(|| "download.bin".into());
    let safe_name = safe_local_filename(&file_name);
    let Some(local) = rfd::FileDialog::new().set_file_name(&safe_name).save_file() else {
        return Err("Download abgebrochen.".into());
    };
    for c in local.components() {
        if matches!(c, Component::ParentDir) {
            return Err("Ungültiger Speicherort.".into());
        }
    }
    download_into(host, remote_path, &local)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_root() {
        assert_eq!(normalize_parts("").unwrap(), vec!["DWARF3".to_string()]);
        assert_eq!(normalize_parts("Astronomy").unwrap()[0], "DWARF3");
    }

    #[test]
    fn rejects_traversal() {
        assert!(normalize_parts("DWARF3/../etc").is_err());
    }
}
