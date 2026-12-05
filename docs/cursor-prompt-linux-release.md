# Prompt für Cursor unter Linux — Release v1.0.0 (DEB / AppImage)

**Ohne Linux-PC (von Windows):** GitHub Actions `.github/workflows/linux-release.yml` anstoßen **oder** `app/scripts/build-linux-wsl.ps1` (WSL Ubuntu). Dieser Prompt nur, wenn du wirklich auf einer Linux-Maschine/VM arbeitest.

Repo klonen oder öffnen, dann **alles unterhalb der Linie** in den Chat kopieren.

Repo: https://github.com/Jaulustus/Dwarflab-Desktop.git  
Branch: `main`  
Ziel: **installierbare Linux-Pakete** für GitHub Release **v1.0.0** (ungetestet ok, klar so markieren).

---

## Auftrag
Du arbeitest unter **Linux** am Projekt **Dwarf Desktop** (inoffizielle Tauri-2-App für DWARFLAB DWARF 3).

Antworte auf **Deutsch**.

### Ziel
1. Neuesten Stand pullen und einen **Release-Build** als **`.deb`** und **`.AppImage`** erzeugen (Tauri-Targets in `tauri.conf.json`).
2. Version **1.0.0** prüfen; sonst: `cd app && node scripts/bump-version.mjs --set 1.0.0`.
3. Artefakte nach `release/v1.0.0/` kopieren und mir die Pfade nennen.
4. In `docs/notizen.md` kurz: Linux-Build (Distro, Datum, was gebaut wurde, **ungetestet**).

### Sofort
1. `git checkout main && git pull origin main` (oder frisch klonen).
2. Abhängigkeiten (Ubuntu/Debian-Beispiel, anpassen falls andere Distro):
   - `build-essential`, `curl`, `wget`, `file`, `libssl-dev`, `libgtk-3-dev`, `libwebkit2gtk-4.1-dev` (oder laut aktueller Tauri-2-Linux-Doku), `librsvg2-dev`, `patchelf`
   - Node.js **20+**, Rust stable (`rustup`)
3. In `app/`:
   ```bash
   npm install
   npm run typecheck
   npm run build
   ```
4. Erwartete Ausgaben (Namen können leicht abweichen):
   - `app/src-tauri/target/release/bundle/deb/*.deb`
   - `app/src-tauri/target/release/bundle/appimage/*.AppImage`
5. Nach `release/v1.0.0/` kopieren.

### Nicht tun
- Kein Commit/Push ohne ausdrückliche Aufforderung
- Kein Force-Push, keine Secrets, `app-electron/` / `referenzen/` nicht anfassen
- Keinen Windows/macOS-Installer auf Linux erwarten
- Gerätetest am DWARF nur wenn ich es sage

### Wenn der Build scheitert
- Fehlende `-dev`-Pakete laut Fehlermeldung nachinstallieren
- WebKitGTK-Version an Tauri-2-Doku anpassen
- Klar melden, was fehlt

## Kontext
- v1.0.0 = Baseline-Installer (Windows MSI / macOS DMG / Linux DEB+AppImage)
- In-App-Updates: Git-Pull + lokaler Rebuild (Git, Node, Rust nötig) — Einstellungen → Updates
