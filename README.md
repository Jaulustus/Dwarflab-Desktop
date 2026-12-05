# Dwarf Desktop

**Languages:** [English](README.md) · [Deutsch](README.de.md)

<p align="center">
  <img src="app/src-tauri/icons/128x128.png" alt="Dwarf Desktop" width="96" />
</p>

<p align="center">
  <strong>Unofficial desktop app for Windows, macOS &amp; Linux</strong><br />
  Control your <a href="https://dwarflab.com/">DWARFLAB DWARF&nbsp;3</a> smart telescope from your computer —
  live view, camera, atlas/astro, file transfer.
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#stack">Stack</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-0B6E4F?style=flat-square" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-1B1F24?style=flat-square" />
  <img alt="Stack" src="https://img.shields.io/badge/Tauri%202-Rust%20%2B%20TypeScript-5B9FD4?style=flat-square" />
  <img alt="Device" src="https://img.shields.io/badge/DWARF%203-unofficial-C45C26?style=flat-square" />
</p>

---

> **Not an official DWARFLAB product.**  
> Community desktop control built on the open SDK  
> [`@alikh/dwarflab-sdk`](https://github.com/alikh31/dwarflab-sdk) (MIT).  
> Firmware updates, factory resets, and destructive device actions stay blocked or require explicit confirmation.

---

## Why desktop?

- **Large live view** (tele, wide, stack preview)
- **Keyboard & mouse** for fine control
- **Multitask** with Stellarium, logs, downloads
- **One app** for Windows, macOS, and Linux

**Tauri 2** — slim native shell, Rust where the webview falls short (RTSP, transfer, later Bluetooth), TypeScript for the UI.

---

## Features

### Available now
| Area | Status |
|---|---|
| Connect / disconnect (WebSocket :9900) | ✅ |
| Temperature & battery | ✅ |
| Photo (tele), auto & manual focus | ✅ |
| Move with arrow keys (safe stop) | ✅ |
| Live tele / wide (RTSP → Rust proxy) | ✅ Software H.265 (WASM) in-app |
| Stack preview | ✅ |
| Camera: exposure, gain, filter (V3 params) | ✅ |
| Atlas: location, offline catalog, optional Aladin sky map + FOV | ✅ |
| Calibration / GoTo (auto-calibrate before GoTo) | ✅ needs clear night sky |
| Transfer (HTTP `/DWARF3/`, FileZilla-style) | ✅ |
| Settings: appearance, language (EN/DE), device log | ✅ |
| Settings: Git-Pull updates + rollback (needs Git/Node/Rust) | ✅ |
| Version **1.0.0** baseline installers | ✅ MSI / DMG / DEB+AppImage (Linux **untested**) |

### Planned
- Network discovery, Wi‑Fi setup via Bluetooth  
- CI for multi-platform release uploads  
- Device testing of Linux packages

---

## Installers & updates (v1.0.0)

| Platform | Installer | Built on |
|---|---|---|
| **Windows** | `.msi` (+ optional portable `.exe`) | Windows (`cd app && npm run build`) |
| **macOS** | `.dmg` / `.app` | Mac — see `docs/cursor-prompt-mac-release.md` |
| **Linux** | `.deb` + `.AppImage` | No Linux PC needed: **GitHub Actions** (`.github/workflows/linux-release.yml`) or **WSL** (`app/scripts/build-linux-wsl.ps1`). Untested on device. |

**Baseline:** GitHub Release tag **`v1.0.0`** = first installable build.

**In-app updates (Settings → Updates):** after install, the app can **git-pull** `main` from GitHub, bump the version (`1.0.9` → `1.1.0`), rebuild locally, and keep a **previous** copy for rollback. This needs **Git, Node.js, and Rust** on the machine (plus VS Build Tools on Windows / Xcode CLT on macOS / build deps on Linux). Without those tools, use a new installer from Releases instead.

Auto-check every **5 minutes** can be toggled in Settings.

**Live notes:** Hardware HEVC in WebView2 is often black/noisy — the app uses a software decoder by default. Tele RTSP (`ch0`) may stay silent after `OPEN_CAMERA` alone; the app primes tele exposure, then settles to the preview value once the proxy client is connected so the firmware publishes the stream.

**Atlas notes:** Offline Messier catalog (`catalog.json`) with search, type filters, favorites, visibility. Optional online Aladin Lite sky map (CDS, LGPL) with DWARF 3 Tele/Wide FOV frame — hidden cleanly offline; GoTo still works. GoTo auto-starts calibration if needed; calibration **requires stars outdoors** (indoors it fails with a clear message). After calibration success or failure the app returns to the Live tab and restores the preview.

---

## Stack

```
Dwarflab/
├── app/                 ← development (Tauri 2)
│   ├── src/             TypeScript UI + dwarf.ts (only SDK boundary)
│   └── src-tauri/       Rust: RTSP proxy, transfer, stack thumbnail
├── docs/                notes, prompt
└── app-electron/        legacy — do not extend
```

| Layer | Role |
|---|---|
| **TypeScript / Vite** | UI, SDK WebSocket in the webview |
| **Rust** | RTSP/H.265 proxy, HTTP transfer, Bluetooth (planned) |
| **SDK** | `@alikh/dwarflab-sdk` — Protobuf port **9900** |
| **Device** | HTTP **8082**, files under `/DWARF3/`, RTSP **554** (`ch0` tele, `ch1` wide) |

**Joystick:** `0` = right, `90` = up (community viewer convention).

**Live view:** software H.265 (libde265 WASM) is the default path. Optional system [HEVC Video Extensions](https://apps.microsoft.com/detail/9nmzlz57r3t7) are no longer required for preview.

---

## Quick start

### Requirements
- Node.js 20+
- Rust (stable)
- DWARF 3 on the same network (`192.168.x.x` or DWARF Wi‑Fi `192.168.88.1`)

```bash
cd app
npm install
npm run typecheck
npm run dev
```

Build / installer:

```bash
cd app
npm run build
```

Windows: **MSI** (needs WiX). macOS DMG: build on a Mac.

---

## Roadmap

```text
[1] Basic control + status            ████████░░  mostly done
[2] Live tele / wide / stacker        █████████░  soft HEVC + tele RTSP prime
[3] Camera parameters                 ████████░░  mostly done
[4] Astro (Atlas, calib, GoTo, stack) ████████░░  Aladin FOV + auto-calib
[5] Transfer / album                  ███████░░░  mostly done
[6] Discovery + Bluetooth Wi‑Fi       ░░░░░░░░░░
[7] MSI + DMG + license texts         ░░░░░░░░░░
```

Small steps · `npm run typecheck` · motor commands always with a safe stop.

---

## Safety & fair play

- No factory reset, firmware update, or SD wipe without explicit confirmation  
- No code from GPL projects (`dwarfAlp`) or unclear licenses  
- Allowed with attribution: community SDK, viewer, Python API (MIT) and Apache-2.0 references

---

## Contributing

1. Fork → branch → PR  
2. Develop only under `app/`  
3. Run `npm run typecheck` before opening a PR  

Issues/PRs welcome — especially live view, astro, and installers.

---

## License

[MIT](./LICENSE) © 2026 Jaulustus

Community dependencies keep their own licenses; include license texts when redistributing the app.

---

<p align="center">
  <sub>
    Built for clear nights and cluttered desks.<br />
    DWARF® / DWARFLAB® are trademarks of their respective owners.
  </sub>
</p>
