# DWARF-Projekt: Notizen (Stand 04.12.2026)

## Aufbau
- `referenzen/` – fremde Projekte, unverändert, nur zum Nachlesen
- `app/` – eigene App (Tauri 2: Rust + TypeScript)
- `app-electron/` – früherer Electron-Stand
- `docs/` – Notizen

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

## Atlas / Astro (Stand 04.12.2026)
- Manueller Fokus in Einstellungen (−/+ Schritt bzw. halten)
- Atlas-Tab: Standortkarte (Leaflet/OSM, Klick), PC-GPS oder manuell → Höhe via Open-Elevation (Fallback OpenTopoData) → `system.setLocation` (DWARF hat kein GPS), Kalibrierung, Messier-Katalog + Sonne/Mond, GoTo, Live-Stacking Start/Stop (Tele, `irIndex` = Filter, ohne `forceStart`)
- Neue Abhängigkeit: `leaflet` (OpenStreetMap-Karte ohne API-Key)
- Katalog: `app/src/catalog.json` (offline); RA/Dec in Grad
- Notify-Status: Kalibrierung / GoTo / Stacking in Atlas-Leiste
- Geräte-Rückmeldungen: Antwort-`code < 0` und Astro-Notify → deutsche Meldung (`dwarf-errors.ts`); Kalibrierungs-Ergebnis (Az/Alt)
- Am Gerät noch nicht geprüft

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
- Livebild, Stacker, Atlas/GoTo/Kalibrierung am Gerät verifizieren; ggf. Software-H.265-Fallback
- Funktionen laut `offizielle-app-ui.md` nachziehen (Anzahl/Zeit, Fokusposition, Katalog/FOV, …)
- WLAN-Einrichtung per Bluetooth
- Installer: MSI (Windows), DMG (Mac)
