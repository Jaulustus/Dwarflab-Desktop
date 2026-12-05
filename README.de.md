# Dwarf Desktop

**Sprachen:** [English](README.md) · [Deutsch](README.de.md)

<p align="center">
  <img src="app/src-tauri/icons/128x128.png" alt="Dwarf Desktop" width="96" />
</p>

<p align="center">
  <strong>Inoffizielle Desktop-App für Windows, macOS &amp; Linux</strong><br />
  Steuere dein <a href="https://dwarflab.com/">DWARFLAB DWARF&nbsp;3</a> Smart-Teleskop direkt vom Rechner —
  Livebild, Kamera, Atlas/Astro, Transfer.
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#technik">Technik</a> ·
  <a href="#schnellstart">Schnellstart</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#lizenz">Lizenz</a>
</p>

<p align="center">
  <img alt="Lizenz" src="https://img.shields.io/badge/license-MIT-0B6E4F?style=flat-square" />
  <img alt="Plattform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-1B1F24?style=flat-square" />
  <img alt="Stack" src="https://img.shields.io/badge/Tauri%202-Rust%20%2B%20TypeScript-5B9FD4?style=flat-square" />
  <img alt="Gerät" src="https://img.shields.io/badge/DWARF%203-inoffiziell-C45C26?style=flat-square" />
</p>

---

> **Kein offizielles DWARFLAB-Produkt.**  
> Community-Desktop-Steuerung auf Basis der offenen SDK  
> [`@alikh/dwarflab-sdk`](https://github.com/alikh31/dwarflab-sdk) (MIT).  
> Firmware-Updates, Werkseinstellungen und destruktive Geräteaktionen bleiben gesperrt bzw. brauchen klare Bestätigung.

---

## Warum Desktop?

- **großes Livebild** (Tele, Weitwinkel, Stack-Vorschau)
- **Tastatur & Maus** für Feinjustierung
- **nebenbei** Stellarium, Logs, Downloads
- **eine App** für Windows, macOS und Linux

**Tauri 2** — schlanke native Hülle, Rust wo die Webview nicht reicht (RTSP, Transfer, später Bluetooth), TypeScript für die UI.

---

## Features

### Bereits eingebaut
| Bereich | Status |
|---|---|
| Verbinden / Trennen (WebSocket :9900) | ✅ |
| Temperatur & Akkustand | ✅ |
| Foto (Tele), Auto- & manueller Fokus | ✅ |
| Bewegen per Pfeiltasten (sicheres Stopp) | ✅ |
| Live Tele / Weitwinkel (RTSP → Rust-Proxy) | ✅ Software-H.265 (WASM) in der App |
| Stack-Vorschau | ✅ |
| Kamera: Belichtung, Gain, Filter (V3-Params) | ✅ |
| Atlas: Standort, Offline-Katalog, optional Aladin-Himmelskarte + FOV | ✅ |
| Kalibrierung / GoTo (Auto-Kalibrierung vor GoTo) | ✅ braucht Sternenhimmel |
| Transfer (HTTP `/DWARF3/`, FileZilla-ähnlich) | ✅ |
| Einstellungen: Darstellung, Sprache (EN/DE), Protokoll | ✅ |
| Einstellungen: Git-Pull-Updates + Rollback (braucht Git/Node/Rust) | ✅ |
| Version **1.0.0** Baseline-Installer | ✅ MSI / DMG / DEB+AppImage (Linux **ungetestet**) |

### Geplant
- Gerät im Netz finden, WLAN per Bluetooth  
- CI für Multi-Platform-Releases  
- Gerätetest der Linux-Pakete

---

## Installer & Updates (v1.0.0)

| Plattform | Installer | Bauen auf |
|---|---|---|
| **Windows** | `.msi` (+ optional portable `.exe`) | Windows (`cd app && npm run build`) |
| **macOS** | `.dmg` / `.app` | Mac — siehe `docs/cursor-prompt-mac-release.md` |
| **Linux** | `.deb` + `.AppImage` | Ohne Linux-PC: **GitHub Actions** (`.github/workflows/linux-release.yml`) oder **WSL** (`app/scripts/build-linux-wsl.ps1`). Am Gerät ungetestet. |

**Baseline:** GitHub-Release-Tag **`v1.0.0`** = erste installierbare Version.

**Updates in der App (Einstellungen → Updates):** nach der Installation kann die App Commits von GitHub **per Git-Pull** holen, die Version erhöhen (`1.0.9` → `1.1.0`), lokal neu bauen und eine **vorherige** Kopie zum Zurücksetzen behalten. Dafür braucht der Rechner **Git, Node.js und Rust** (plus VS Build Tools unter Windows / Xcode-CLT unter macOS / Build-Pakete unter Linux). Ohne diese Tools lieber einen neuen Installer aus den Releases nehmen.

Automatische Prüfung alle **5 Minuten** lässt sich in den Einstellungen abschalten.

**Live-Hinweise:** Hardware-HEVC in WebView2 ist oft schwarz/verrauscht — die App nutzt standardmäßig den Software-Decoder. Tele-RTSP (`ch0`) bleibt nach bloßem `OPEN_CAMERA` oft stumm; die App setzt zuerst eine Tele-Belichtung (Prime), dann nach Proxy-Connect den Zielwert, damit die Firmware den Stream publiziert.

**Atlas-Hinweise:** Offline-Messier-Katalog (`catalog.json`) mit Suche, Typfilter, Favoriten, Sichtbarkeit. Optional online Aladin Lite (CDS, LGPL) mit Tele-/Weit-FOV — ohne Netz ausgeblendet; GoTo bleibt nutzbar. GoTo startet bei Bedarf automatisch die Kalibrierung; die braucht **Sterne draußen** (drinnen klare Fehlermeldung). Nach Kalibrierung (ok/fail) zurück zum Live-Tab und Vorschau wiederherstellen.

---

## Technik

```
Dwarflab/
├── app/                 ← Entwicklung (Tauri 2)
│   ├── src/             TypeScript UI + dwarf.ts (einzige SDK-Stelle)
│   └── src-tauri/       Rust: RTSP-Proxy, Transfer, Stack-Thumbnail
├── docs/                Notizen, Prompt
└── app-electron/        alter Stand — nicht weiterentwickeln
```

| Schicht | Rolle |
|---|---|
| **TypeScript / Vite** | UI, SDK-WebSocket in der Webview |
| **Rust** | RTSP/H.265-Proxy, HTTP-Transfer, Bluetooth (geplant) |
| **SDK** | `@alikh/dwarflab-sdk` — Protobuf Port **9900** |
| **Gerät** | HTTP **8082**, Dateien unter `/DWARF3/`, RTSP **554** (`ch0` Tele, `ch1` Wide) |

**Joystick:** `0` = rechts, `90` = oben (Community-Viewer).

**Livebild:** Software-H.265 (libde265 WASM) ist der Standardweg. Optionale [HEVC-Videoerweiterungen](https://apps.microsoft.com/detail/9nmzlz57r3t7) sind für die Vorschau nicht mehr nötig.

---

## Schnellstart

### Voraussetzungen
- Node.js 20+
- Rust (stable)
- DWARF 3 im selben Netz (`192.168.x.x` oder DWARF-WLAN `192.168.88.1`)

```bash
cd app
npm install
npm run typecheck
npm run dev
```

Build / Installer:

```bash
cd app
npm run build
```

Windows: **MSI** (WiX). macOS-DMG: auf einem Mac bauen.

---

## Roadmap

```text
[1] Basissteuerung + Status           ████████░░  weitgehend
[2] Live Tele / Wide / Stacker        █████████░  Soft-HEVC + Tele-RTSP-Prime
[3] Kameraparameter                   ████████░░  weitgehend
[4] Astro (Atlas, Kalib, GoTo, Stack) ████████░░  Aladin-FOV + Auto-Kalib
[5] Transfer / Album                  ███████░░░  weitgehend
[6] Discovery + Bluetooth-WLAN        ░░░░░░░░░░
[7] MSI + DMG + Lizenztexte           ░░░░░░░░░░
```

Kleine Schritte · `npm run typecheck` · Motorbefehle immer mit sicherem Stopp.

---

## Sicherheit & Fair Play

- Keine Werkseinstellungen, Firmware-Updates oder SD-Löschungen ohne Bestätigung  
- Kein Code aus GPL-Projekten (`dwarfAlp`) oder ungeklärten Lizenzen  
- Erlaubt mit Hinweis: Community-SDK, Viewer, Python-API (MIT) sowie Apache-2.0-Referenzen

---

## Mitmachen

1. Fork → Branch → PR  
2. Nur in `app/` entwickeln  
3. `npm run typecheck` vor dem PR  

Issues/PRs willkommen — besonders Liveview, Astro und Installer.

---

## Lizenz

[MIT](./LICENSE) © 2026 Jaulustus

Community-Abhängigkeiten behalten ihre Lizenzen; beim Weitergeben der App Lizenztexte beilegen.

---

<p align="center">
  <sub>
    Built for clear nights and cluttered desks.<br />
    DWARF® / DWARFLAB® are trademarks of their respective owners.
  </sub>
</p>
