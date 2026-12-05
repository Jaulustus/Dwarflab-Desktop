//! OBS-Browserquellen auf dem AI-Bridge-Port (localhost).
//! /obs/live · /obs/atlas — Standort & Koordinaten bewusst nicht enthalten (schwarz).

use std::sync::{Arc, Mutex};

#[derive(Default, Clone)]
pub struct ObsFrames {
    pub enabled: bool,
    pub live_tele_jpeg: Vec<u8>,
    pub live_wide_jpeg: Vec<u8>,
    pub atlas_jpeg: Vec<u8>,
}

pub type ObsShared = Arc<Mutex<ObsFrames>>;

pub fn new_shared() -> ObsShared {
    Arc::new(Mutex::new(ObsFrames::default()))
}

pub fn set_enabled(shared: &ObsShared, on: bool) {
    if let Ok(mut g) = shared.lock() {
        g.enabled = on;
        if !on {
            g.live_tele_jpeg.clear();
            g.live_wide_jpeg.clear();
            g.atlas_jpeg.clear();
        }
    }
}

pub fn push_jpeg(shared: &ObsShared, kind: &str, bytes: Vec<u8>) {
    if let Ok(mut g) = shared.lock() {
        if !g.enabled {
            return;
        }
        match kind {
            "tele" => g.live_tele_jpeg = bytes,
            "wide" => g.live_wide_jpeg = bytes,
            "atlas" => g.atlas_jpeg = bytes,
            _ => {}
        }
    }
}

pub fn html_index() -> &'static str {
    r#"<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><title>Dwarf OBS</title>
<style>body{font:14px system-ui;background:#000;color:#ccc;margin:24px;line-height:1.5}
a{color:#e24b3d}code{background:#222;padding:2px 6px;border-radius:3px}</style></head>
<body>
<h1>Dwarf Desktop → OBS</h1>
<p>Browserquelle in OBS (Breite/Höhe z. B. 1280×720). Nur localhost.</p>
<ul>
<li><a href="/obs/live"><code>/obs/live</code></a> — Live Tele + Weit (kein Standort)</li>
<li><a href="/obs/atlas"><code>/obs/atlas</code></a> — nur Himmelskarte / Viewfinder (Standort &amp; Koordinaten schwarz)</li>
</ul>
<p>In der App unter Einstellungen → OBS die Ausgabe aktivieren.</p>
</body></html>"#
}

pub fn html_live() -> &'static str {
    r#"<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><title>OBS Live</title>
<style>
html,body{margin:0;height:100%;background:#000;overflow:hidden}
.wrap{display:grid;grid-template-columns:1fr 1fr;height:100%;gap:0}
.pane{position:relative;background:#000;min-height:0}
.pane img{width:100%;height:100%;object-fit:contain;background:#000;display:block}
.label{position:absolute;left:8px;top:8px;color:#3dcf9a;font:600 12px system-ui;opacity:.85;
text-shadow:0 0 4px #000}
</style></head>
<body>
<div class="wrap">
  <div class="pane"><span class="label">Tele</span><img id="tele" alt="tele"></div>
  <div class="pane"><span class="label">Weit</span><img id="wide" alt="wide"></div>
</div>
<script>
function tick(){
  const t=Date.now();
  document.getElementById('tele').src='/obs/live-tele.jpg?t='+t;
  document.getElementById('wide').src='/obs/live-wide.jpg?t='+t;
}
tick();
setInterval(tick,400);
</script>
</body></html>"#
}

pub fn html_atlas() -> &'static str {
    r#"<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><title>OBS Atlas</title>
<style>
html,body{margin:0;height:100%;background:#000;overflow:hidden}
/* Standort + Koordinaten bewusst schwarz — nur Himmelskarte */
#sky{width:100%;height:100%;object-fit:contain;background:#000;display:block}
</style></head>
<body>
<img id="sky" alt="sky">
<script>
function tick(){
  document.getElementById('sky').src='/obs/atlas.jpg?t='+Date.now();
}
tick();
setInterval(tick,500);
</script>
</body></html>"#
}
