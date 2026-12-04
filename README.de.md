# Dwarf Desktop

**Sprachen:** [English](README.md) · [Deutsch](README.de.md)

<p align="center">
  <img src="app/src-tauri/icons/128x128.png" alt="Dwarf Desktop" width="96" />
</p>

<p align="center">
  <strong>Inoffizielle Desktop-App für Windows &amp; macOS</strong><br />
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
  <img alt="Plattform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-1B1F24?style=flat-square" />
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
- **eine App** für Windows und macOS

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
| Live Tele / Weitwinkel (RTSP → Rust-Proxy) | ✅ (H.265 / HEVC-Codec nötig) |
| Stack-Vorschau | ✅ |
| Kamera: Belichtung, Gain, Filter | ✅ |
| Atlas: Standort (Karte/PC-GPS), Kalibrierung, GoTo, Live-Stacking | ✅ |
| Transfer (HTTP `/DWARF3/`, FileZilla-ähnlich) | ✅ |
| Einstellungen: Darstellung, Sprache (EN/DE), Protokoll | ✅ |

### Geplant
- Gerät im Netz finden, WLAN per Bluetooth  
- Installer: **MSI** (Windows), **DMG** (macOS)  
- Software-H.265-Fallback falls kein System-Decoder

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

**Livebild unter Windows:** oft die [HEVC-Videoerweiterungen](https://apps.microsoft.com/detail/9nmzlz57r3t7) aus dem Microsoft Store nötig.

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
[2] Live Tele / Wide / Stacker        ████████░░  weitgehend
[3] Kameraparameter                   ████████░░  weitgehend
[4] Astro (Standort, GoTo, Stack)     ███████░░░  weitgehend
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
