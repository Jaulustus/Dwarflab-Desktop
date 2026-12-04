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

## Livebild (Stand 04.12.2026)
- Rust-Proxy: RTSP H.265 → `http://127.0.0.1:47829/tele|wide` (Vorlage dwarflab-viewer, MIT)
- Frontend: jmuxer + MSE; Stacker: `stacked_thumbnail.jpg` per Rust-HTTP
- Neue Abhängigkeit: `jmuxer` (fMP4-Mux für H.265 in der Webview)
- Akkustand: Feld heißt `percentage` (nicht `level`)

## Noch offen
- Livebild und Stacker am Gerät verifizieren; ggf. Software-H.265-Fallback
- GoTo, Kalibrierung, Live-Stacking starten/stoppen
- WLAN-Einrichtung per Bluetooth
- Installer: MSI (Windows), DMG (Mac)
