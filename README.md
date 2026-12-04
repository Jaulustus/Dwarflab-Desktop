# Dwarf Desktop

<p align="center">
  <img src="app/src-tauri/icons/128x128.png" alt="Dwarf Desktop" width="96" />
</p>

<p align="center">
  <strong>Inoffizielle Desktop-App für Windows &amp; macOS</strong><br />
  Steuere dein <a href="https://dwarflab.com/">DWARFLAB DWARF&nbsp;3</a> Smart-Teleskop direkt vom Rechner —
  Livebild, Kamera, Astro-Workflows.
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#zielbild">Zielbild</a> ·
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
> Wir bauen eine Community-Desktop-Steuerung auf Basis der offenen Community-SDK  
> [`@alikh/dwarflab-sdk`](https://github.com/alikh31/dwarflab-sdk) (MIT).  
> Firmware-Updates, Werkseinstellungen und destruktive Geräteaktionen bleiben bewusst gesperrt bzw. brauchen klare Bestätigung.

---

## Warum Desktop?

Handy ist super unterwegs — am Schreibtisch will man aber:

- **großes Livebild** (Tele, Weitwinkel, Stack-Vorschau)
- **Tastatur & Maus** für Feinjustierung
- **nebenbei** Stellarium, Logs, Downloads laufen lassen
- **eine App**, die Windows und später macOS ernst nimmt

Deshalb: **Tauri 2** — schlanke native Hülle, Rust dort wo die Webview nicht reicht (RTSP, später Bluetooth), TypeScript für die Oberfläche.

---

## Features

### Bereits nutzbar
| Bereich | Status |
|---|---|
| Verbinden / Trennen (WebSocket :9900) | ✅ |
| Temperatur & Akkustand (wenn das Gerät meldet) | ✅ |
| Foto (Tele), Autofokus | ✅ (am Gerät nochmals prüfen) |
| Bewegen per Pfeiltasten (sicheres Stopp) | ✅ |
| Live Tele / Weitwinkel (RTSP → Rust-Proxy → Webview) | 🚧 |
| Stacker-Cam (`stacked_thumbnail.jpg`) | 🚧 |

### Geplant (an der offiziellen App orientiert)
- Kameraparameter: Belichtung, Gain, Filter, manueller Fokus  
- Astro: Standort, Kalibrierung, GoTo, Live-Stacking mit Fortschritt  
- Album: Bilder & FITS vom Gerät laden  
- Gerät im Netz finden, WLAN per Bluetooth einrichten  
- Installer: **MSI** (Windows), **DMG** (macOS)

---

## Zielbild

Die folgenden Aufnahmen stammen aus der **offiziellen DWARF-App** und zeigen, welche Erlebnisse wir auf dem Desktop abbilden wollen — nicht 1:1 als Handy-Klon, sondern als klare Desktop-Arbeitsfläche.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/01-home.png" alt="Startseite mit Gerät, Akku und Speicher" />
      <p align="center"><sub>Start: Gerät, Akku, Speicher, Einstieg in Foto</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/02-live-shutter.jpg" alt="Livebild mit Joystick und Auslöser" />
      <p align="center"><sub>Live: Joystick, Fokus, Auslöser, Statusleiste</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/03-menu.jpg" alt="Seitenmenü mit Himmelsfinder und EQ-Modus" />
      <p align="center"><sub>Menü: Himmelsfinder, EQ-Modus, Kurven, Darkframe</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/04-camera-settings.jpg" alt="Kameraeinstellungen Tele und Weitwinkel" />
      <p align="center"><sub>Kamera: Tele / Weit, Filter, Belichtung, Auto-Parameter</sub></p>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/05-modes.jpg" alt="Moduswahl Deep Sky Sonnensystem und mehr" width="70%" />
      <p><sub>Modi: Allgemein, Deep Sky, Sonnensystem, Milchstraße, Sternspuren, Auto-Capture, Pano</sub></p>
    </td>
  </tr>
</table>

<p align="center"><em>Screenshots: offizielle DWARFLAB-App — nur als Funktionsreferenz.</em></p>

---

## Technik

```
Dwarflab-Desktop/
├── app/                 ← hier wird entwickelt (Tauri 2)
│   ├── src/             TypeScript UI + dwarf.ts (einzige SDK-Stelle)
│   └── src-tauri/       Rust: RTSP-Proxy, Stack-Thumbnail, später BLE
├── docs/                Notizen, Prompt, Screenshots
├── app-electron/        alter Stand — nicht weiterentwickeln
└── referenzen/          fremde Projekte (nur lokal, nicht im Repo)
```

| Schicht | Rolle |
|---|---|
| **TypeScript / Vite** | UI, SDK-WebSocket in der Webview |
| **Rust** | RTSP/H.265-Proxy, HTTP zum Gerät, Bluetooth (geplant) |
| **SDK** | `@alikh/dwarflab-sdk` — Protobuf auf Port **9900** |
| **Gerät** | HTTP API Port **8082**, RTSP Port **554** (`ch0` Tele, `ch1` Wide) |

**Joystick-Winkel** (wie im Community-Viewer): `0` = rechts, `90` = oben.

---

## Schnellstart

### Voraussetzungen
- Node.js 20+
- Rust (stable)
- DWARF 3 im selben Netz  
  - Heimnetz: z. B. `192.168.x.x`  
  - DWARF-eigenes WLAN: `192.168.88.1`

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

Windows-Installer: **MSI** (WiX nötig). macOS-DMG: auf einem Mac bauen.

---

## Roadmap

```text
[1] Basissteuerung + Status          ████████░░  weitgehend
[2] Live Tele / Wide / Stacker       ██████░░░░  in Arbeit
[3] Kameraparameter                  ██░░░░░░░░
[4] Astro (GoTo, Kalibrierung, Stack)█░░░░░░░░░
[5] Album / Download                 ░░░░░░░░░░
[6] Discovery + Bluetooth-WLAN       ░░░░░░░░░░
[7] MSI + DMG + Lizenztexte          ░░░░░░░░░░
```

Kleine Schritte, nach jedem Schritt: `npm run typecheck` und App starten. Motorbefehle immer mit sicherem Stopp.

---

## Sicherheit & Fair Play

- Keine Werkseinstellungen, Firmware-Updates oder SD-Löschungen ohne ausdrückliche Bestätigung  
- Kein Code aus GPL-Projekten (`dwarfAlp`) oder ungeklärten Lizenzen  
- Erlaubt mit Hinweis: Community-SDK, Viewer, Python-API (MIT) sowie Apache-2.0-Referenzen

---

## Mitmachen

Issues und PRs sind willkommen — besonders zu Liveview, Kameraparametern und Astro-Workflows.

1. Fork → Branch → PR  
2. Nur in `app/` entwickeln  
3. `referenzen/` nicht committen (lokal zum Nachlesen)

---

## Lizenz

[MIT](./LICENSE) © 2026 Jaulustus

Community-Abhängigkeiten behalten ihre eigenen Lizenzen; beim Weitergeben der App bitte Lizenztexte beilegen.

---

<p align="center">
  <sub>
    Built for clear nights and cluttered desks.<br />
    DWARF® / DWARFLAB® are trademarks of their respective owners.
  </sub>
</p>
