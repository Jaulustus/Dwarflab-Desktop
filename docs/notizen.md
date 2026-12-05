# DWARF-Projekt: Notizen (Stand 04.12.2026)

## Aufbau
- `referenzen/` – fremde Projekte, unverändert, nur zum Nachlesen
- `app/` – eigene App (Tauri 2: Rust + TypeScript)
- `app-electron/` – früherer Electron-Stand
- `docs/` – Notizen

## Version / Installer / Updates (Stand 05.12.2026)
- **Aktuell:** `1.0.2` (+ OBS-Browserquellen `/obs/live`·`/obs/atlas`, Custom-Theme/Logo). Baseline war `1.0.0`. Bundle-Targets: `msi`, `app`/`dmg`, `deb`/`appimage`
- OBS: Einstellungen → OBS aktivieren; Atlas-Overlay = nur Himmelskarte, Standort/Koordinaten schwarz (Port 47830)
- Release https://github.com/Jaulustus/Dwarflab-Desktop/releases/tag/v1.0.2 — Win+Linux online; Mac-DMG per `docs/cursor-prompt-mac-release.md` anhängen
- Windows: `cd app && npm run build` → `src-tauri/target/release/bundle/msi/` (+ `dwarf-control.exe`)
- macOS: Prompt `docs/cursor-prompt-mac-release.md` → DMG
- Linux: DEB + AppImage (**am Gerät ungetestet**; CI-Build ok 05.12.2026). Ohne Linux-PC:
  - **GitHub Actions:** `.github/workflows/linux-release.yml` — Run [#1](https://github.com/Jaulustus/Dwarflab-Desktop/actions/runs/47509055398) erfolgreich; Artifact `dwarf-desktop-linux-v1.0.0` (~85 MB ZIP mit `.deb` + `.AppImage`) herunterladen
  - **WSL:** `app/scripts/build-linux-wsl.ps1` (braucht sudo ohne Passwort-Prompt)
  - **Docker:** `app/scripts/build-linux-docker.ps1` + `Dockerfile.linux`
  - Anleitung EN/DE: README-Abschnitte „Linux (WSL / Docker)“
  - Prompt falls echte Linux-VM: `docs/cursor-prompt-linux-release.md`
- GitHub-Release-Tag: `v1.0.0` (Baseline-Installer aller Plattformen)
- **Versionsbump** nach jedem Git-Update: Patch +1, nur 0–9 → dann Minor++ (`1.0.9` → `1.1.0`; `1.9.9` → `2.0.0`). Skript: `npm run bump:version`
- **Updates in der App (Einstellungen):** Git-Pull wie Mandy — Klon unter LocalAppData/`DwarfDesktop/repo` (Windows) bzw. entspr. `dirs::data_local_dir`, Build, `current/` / `previous/`, Auto-Check 5 Min.
- Voraussetzungen für Updates: **Git, Node.js, Rust** (+ VS Build Tools / Xcode CLT / Linux-dev-Pakete). Sonst nur neuer Installer aus Releases.
- Repo: `https://github.com/Jaulustus/Dwarflab-Desktop.git` (Branch `main`)

## Referenzen und Lizenzen
| Ordner | Quelle | Stand | Lizenz | Code übernehmen? |
|---|---|---|---|---|
| dwarflab-sdk | github.com/alikh31/dwarflab-sdk | 7c2ef1d | MIT | ja, mit Lizenzhinweis |
| dwarflab-viewer | github.com/alikh31/dwarflab-viewer | 7dbb322 | MIT | ja, mit Lizenzhinweis |
| dwarf_python_api | github.com/stevejcl/dwarf_python_api | 6aef150 | MIT | ja, mit Lizenzhinweis |
| dwarf3_webserver | github.com/ducklordvader1/dwarf3_webserver | 44c084e | Apache-2.0 | ja, Lizenzbedingungen beachten |
| dwarf3_to_stellarium | github.com/ducklordvader1/dwarf3_to_stellarium | 02b84c9 | Apache-2.0 | ja, Lizenzbedingungen beachten |
| dwarfAlp | github.com/acocalypso/dwarfAlp | d3b3acd | GPL-3.0 | nein (sonst muss die App unter GPL stehen) |
| dwarfii_api | github.com/acocalypso/dwarfii_api | 7591f43 | keine erkannt | nein |

Die App nutzt `@alikh/dwarflab-sdk` (MIT) als npm-Paket. Beim Weitergeben der App den Lizenztext beilegen.

## Protokoll (laut SDK, nicht selbst am Gerät geprüft)
- Steuerung: WebSocket, Port 9900, Protobuf
- Geräte-API: HTTP, Port 8082
- Standard-Adresse im DWARF-WLAN: 192.168.88.1
- Joystick-Winkel: 0 = rechts, 90 = oben (so im dwarflab-viewer vermerkt; der Kommentar in der SDK sagt etwas anderes)
- SDK laut Projekt mit DWARF 3, Firmware v1.5.x, getestet

## Starten (in `app/`)
    npm install
    npm run dev

## Geprüft am 04.12.2026
- Windows: Typprüfung und Release-Build ohne Installer laufen
- DWARF unter 192.168.0.116: Verbinden, Temperatur, Trennen funktionieren
- Nicht geprüft: Foto, Autofokus, Bewegung, macOS
- Akkustand blieb beim Test leer
- MSI noch nicht gebaut (Tauri braucht dafür das WiX-Werkzeug)

## Kamera-Parameter Live (Stand 04.12.2026)
- Tabellen in `camera-params.ts` (D3, aus dwarf_python_api MIT + App-Screenshots)
- Belichtung Tele 1/10000…120 s, Weit …90 s (Firmware-Index); Gain 0…240 (Anzeigewert)
- Anzahl 1…999 + geschätzte Zeit; `setBurstCount` an Gerät
- Filter: VIS / Astro / Duo-Band (HO), nur Tele

## Livebild (Stand 04.12.2026)
- Rust-Proxy: RTSP H.265 → `http://127.0.0.1:47829/tele|wide` (Vorlage dwarflab-viewer, MIT)
- Frontend: jmuxer + MSE; Stacker: `stacked_thumbnail.jpg` per Rust-HTTP
- Neue Abhängigkeit: `jmuxer` (fMP4-Mux für H.265 in der Webview)
- Akkustand: Feld heißt `percentage` (nicht `level`)
- Live: jmuxer/MSE wenn Hardware-HEVC; sonst / bei schwarzem Bild Fallback **Software-H.265** (`@yume-chan/libde265`, LGPL-3.0) per Worker
- Proxy cached VPS/SPS/PPS und schickt sie beim Client-Connect mit; Stall nur mit Client
- Neue Abhängigkeit: `@yume-chan/libde265` (LGPL-3.0 — WASM austauschbar)

## Atlas / Astro (Stand 05.12.2026)
- Manueller Fokus in Einstellungen (−/+ Schritt bzw. halten)
- Atlas-Tab: Standortkarte (Leaflet/OSM, Klick), PC-GPS oder manuell → Höhe via Open-Elevation (Fallback OpenTopoData) → `system.setLocation` (DWARF hat kein GPS), Kalibrierung, Katalog + Sonne/Mond, GoTo, Live-Stacking Start/Stop (Tele, `irIndex` = Filter, ohne `forceStart`)
- Neue Abhängigkeit: `leaflet` (OpenStreetMap-Karte ohne API-Key)
- Katalog: `app/src/catalog.json` aus **OpenNGC** (CC-BY-SA 4.0, Mattia Verga) via `npm run build:catalog` — helles Set (mag ≤ 12 + Nebel mit Größe); Suche NGC/M/Aliase; **keine** Daten aus der offiziellen DWARFLAB-App
- Himmelskarte: Größenkreise/-ellipsen (`MajAx`/`MinAx`) für ausgedehnte DSOs im Viewport (Aladin graphicOverlay)
- Atlas-Workspace: Himmelskarte + Sidebar (Empfohlen/Favoriten/Katalog, Typfilter, Zielfilter, Sichtbarkeit)
- Stufe 2: Aladin Lite + Viewfinder online; **ohne Netz** lokale Offline-Sternenkarte (Sterne/Katalog/FOV). Button „Offline sichern“ cached Aladin-JS (kein HiPS im Repo)
- GoTo: Standort erneut senden; **Kalibrierung Pflicht** (sonst oft SDK `-11505` „GoTo failed“); Fehlercodes auf DE gemappt
- Notify-Status: Kalibrierung / GoTo / Stacking in Atlas-Leiste
- Geräte-Rückmeldungen: Antwort-`code < 0` und Astro-Notify → deutsche Meldung (`dwarf-errors.ts`); Kalibrierungs-Ergebnis (Az/Alt)
- Viewfinder: Tele **2,95°×1,66°**, Weit **40,48°×30,36°** (öffentliche Specs)
- Am Gerät: Live OK; GoTo ohne Kalibrierung schlägt fehl (erwartet)

### OpenNGC (Katalog)
| Komponente | Lizenz | Konsequenz |
|---|---|---|
| OpenNGC DB ([mattiaverga/OpenNGC](https://github.com/mattiaverga/OpenNGC)) | **CC-BY-SA 4.0** | Attribution in UI + Notizen; abgeleitetes `catalog.json` unter gleicher Lizenz nutzbar/weitergebbar (ShareAlike). Roh-CSV nur in `.cache/` (gitignore). |

## Aladin Lite / HiPS — Lizenz & Nutzung (geprüft 04.12.2026)
Quellen: [cds-astro/aladin-lite](https://github.com/cds-astro/aladin-lite), [Aladin Lite Doc](https://cds-astro.github.io/aladin-lite/), [HiPS usage / IVOA](https://www.ivoa.net/documents/HiPS/), Survey-`properties` z. B. [DSS2 color](https://alasky.cds.unistra.fr/DSS/DSSColor/properties).

| Komponente | Lizenz / Regel | Konsequenz für uns |
|---|---|---|
| **Aladin Lite** (JS/WASM) | **LGPL-3.0-or-later** (CDS, Unistra/CNRS) | Dynamisch vom CDS-CDN laden (kein Fork/kein Bundle großer Builds ins Git). LGPL-Hinweise in Notizen/README; Library-Quelle bleibt CDS. |
| **Nutzungsbedingungen UI** | Einbinden & GUI anpassen erlaubt — **Aladin-Logo und -Link unten rechts unverändert lassen** | Kein Entfernen/Überdecken des Logos. |
| **HiPS-Kacheln** (Himmelsbilder) | Pro Survey in `properties`: `obs_copyright`, `obs_ack`, `hips_copyright`, oft `hips_license` (z. B. ODbL-1.0). IVOA: Rechte der Originaldaten + HiPS-Ersteller; Spiegeln nur wenn `hips_status` clonable & Rechte erlauben. | **Nur online streamen**, keine HiPS-Spiegelung und keine großen Kachelpakete im Repo. Kurzcredit in der UI. |
| **Default-Survey DSS2 color** (`P/DSS2/color`) | `obs_copyright`: Digitized Sky Survey – STScI/NASA, Colored & Healpixed by CDS; `hips_copyright`: CNRS/Unistra; `hips_license`: ODbL-1.0; langer `obs_ack` (STScI/DSS). | Credit: „CDS Aladin Sky Atlas, Unistra/CNRS – DSS colored (STScI/NASA)“. |
| **Umverteilung HiPS** | CDS erlaubt Redistribution nur unter den in den HiPS-Regeln genannten Bedingungen (u. a. Status clonable, Copyright erhalten). | Wir spiegeln nicht; nur Client-Zugriff zur Laufzeit. |

**CSP (eng, in `tauri.conf.json`):**
- Script/WASM: `https://aladin.cds.unistra.fr` (+ `'wasm-unsafe-eval'`, `worker-src` blob)
- HiPS: `https://alasky.cds.unistra.fr`, `https://alasky.u-strasbg.fr` (img + connect)
- Kein HiPS-/Aladin-Vendor im Repo; Script zur Laufzeit von CDS `…/api/v3/latest/aladin.js` (versionierte CDN-Pfade derzeit 404).

## Verbindung (Stand 04.12.2026)
- Connect/Disconnect als Umschalter (nur ein Button sichtbar)
- Nach Verbinden startet Live automatisch; „Live stoppen“ zum Pausieren
- Timeouts / Verbindungsabbrüche → Protokoll (Live rechts + Einstellungen)
- Auto-Reconnect nur nach unerwartetem Abbruch (nicht nach manuellem Trennen), max. 3 Versuche, danach manuell; bei Erfolg Tele/WW erneut öffnen

## AI-Bridge (Stand 04.12.2026)
- Lokal `http://127.0.0.1:47830` — nur localhost
- `GET /status` JSON (verbunden, Host, Akku, Temp, Live, Statustext)
- `GET /log` / `GET /log.txt` — Protokollzeilen
- `GET /health` — `{ok:true}`

## Offizielle App (Referenz)
- Inventar aus Screenshots (Einstellungen + Atlas): `docs/offizielle-app-ui.md`
- Enthält Abgleich „offiziell vs. Desktop“ und vorgeschlagene nächste Schritte

## Noch offen
- Livebild, Stacker, Atlas/GoTo/Kalibrierung am Gerät verifizieren
- Aladin-Himmelskarte + Tele-FOV online am Gerät prüfen (CSP/Tiles)
- Funktionen laut `offizielle-app-ui.md` nachziehen (Fokusposition, größerer Katalog, …)
- WLAN-Einrichtung per Bluetooth
- Installer: MSI (Windows), DMG (Mac)
