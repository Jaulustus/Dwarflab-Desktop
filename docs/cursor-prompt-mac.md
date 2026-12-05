# Prompt für Cursor auf dem MacBook

Repo klonen oder öffnen, dann **alles unterhalb der Linie** in den Chat kopieren.

Repo: https://github.com/Jaulustus/Dwarflab-Desktop.git  
Branch: `main`

---

## Auftrag
Du arbeitest auf **macOS** am Projekt **Dwarf Desktop** (inoffizielle Tauri-2-App für DWARFLAB DWARF 3).

Antworte auf **Deutsch**. App-UI bleibt DE/EN wie im Repo (i18n).

### Sofort
1. Repo von GitHub holen bzw. auf den neuesten Stand bringen:
   - Falls noch kein Klon: `git clone https://github.com/Jaulustus/Dwarflab-Desktop.git` und Ordner in Cursor öffnen
   - Falls schon vorhanden: `git checkout main`, `git pull origin main`
2. macOS-Toolchain prüfen/installieren (nur was fehlt):
   - Xcode Command Line Tools (`xcode-select --install`)
   - Node.js **20+**
   - Rust stable (`rustup`)
   - ggf. weitere Tauri-macOS-Abhängigkeiten laut aktueller Tauri-2-Doku
3. In `app/`:
   ```bash
   npm install
   npm run typecheck
   npm run dev
   ```
4. Die App soll auf dem Mac **starten und laufen** (Verbinden, Live, Atlas, Transfer so weit wie unter Windows). macOS-spezifische Fehler (Permissions, WebKit, Bundle-IDs, Sandbox, Netzwerk, Codesign nur falls nötig für lokal `dev`) beheben.
5. Kurz in `docs/notizen.md` notieren: macOS-Stand (was läuft / was nicht), Datum.

### Später / wenn ich „pushen“ sage
- Nur committen und pushen, wenn ich es **ausdrücklich** verlange
- `git status` / `git diff` / `git log` prüfen, sinnvolle Commit-Message, dann `git push origin HEAD`
- **Kein** `git push --force` auf `main`, **kein** git-config ändern, **keine** Secrets committen
- Vor Push: `npm run typecheck` grün

### Optional Build (wenn ich danach frage)
```bash
cd app
npm run build
```
Ziel unter macOS: **`.app` / DMG** (in `tauri.conf.json` sind `app` und `dmg` vorgesehen). MSI ist Windows-only — auf dem Mac nicht erwarten.

## Projektkurzstand (nicht neu erfinden)
- Stack: Tauri 2 + Vite + TypeScript, Rust für RTSP-Proxy / Transfer / AI-Bridge
- SDK nur in `app/src/dwarf.ts` (`@alikh/dwarflab-sdk`)
- Live: Software-H.265 (WASM); Tele-RTSP braucht Exposure-Prime/Settle
- Atlas: Offline-Katalog + optional Aladin Lite (CSP eng); GoTo mit Auto-Kalibrierung (braucht Sternenhimmel)
- Entwicklung **nur** unter `app/` — `app-electron/` und `referenzen/` nicht erweitern / nicht ändern
- Lizenzen: kein GPL aus `dwarfAlp`; Aladin Lite LGPL via CDN, HiPS nicht ins Repo spiegeln

## Regeln
- Kleine Schritte; nach Änderungen `npm run typecheck`
- Motorbefehle immer mit sicherem Stopp
- Nie Werkseinstellungen / Firmware-Update / SD löschen ohne ausdrückliche Bestätigung
- Gerätetest am DWARF erst, wenn ich sage, dass ich neu gebaut/hochgeladen habe (oder lokal `npm run dev` zum Testen nutze)
- Nichts über SDK-Methoden raten — im Repo/SDK nachlesen
- Windows-only-Annahmen vermeiden (Pfade, WebView2, WiX). Stattdessen macOS/WebKit prüfen

## Wichtige Pfade
- `app/` — App
- `app/src-tauri/` — Rust, `tauri.conf.json`, `Info.plist`, Capabilities
- `README.md` / `README.de.md` — Überblick
- `docs/notizen.md` — Stand & Lizenzen
- `docs/offizielle-app-ui.md` — UI-Inventar (Referenz, kein 1:1 Mobile-Nachbau)
