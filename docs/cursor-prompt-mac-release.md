# Prompt für Cursor auf dem MacBook — Update-Build (DMG)

Repo klonen oder öffnen, dann **alles unterhalb der Linie** in den Chat kopieren.

Repo: https://github.com/Jaulustus/Dwarflab-Desktop.git  
Branch: `main`  
Ziel: **aktuellen Stand** bauen und die **`.dmg` an bestehendes GitHub Release `v1.0.8` anhängen** (Windows/Linux werden von Windows aus vorbereitet).

---

## Auftrag
Du arbeitest auf **macOS** am Projekt **Dwarf Desktop** (inoffizielle Tauri-2-App für DWARFLAB DWARF 3).

Antworte auf **Deutsch**.

### Was neu ist (soll im Build drin sein)
- Updates werden systemweit installiert (macOS → `/Applications`, sonst `~/Applications`)
- Auto-Install wenn Commits verfügbar sind
- OBS-Overlays, Custom Theme/Logo, scrollbare Einstellungen, Offline-Atlas

### Ziel
1. `main` pullen und einen **Release-Build als `.dmg`** erzeugen.
2. Version prüfen — soll **1.0.8** sein. Falls abweichend:  
   `cd app && node scripts/bump-version.mjs --set 1.0.8`
3. DMG nach `release/v1.0.8/` kopieren, Pfade nennen.
4. **Pflicht:** DMG an GitHub Release **`v1.0.8`** hochladen (Release existiert bereits mit MSI/deb/AppImage — nur Mac nachziehen):  
   `gh release upload v1.0.8 ../release/v1.0.8/*.dmg --clobber`  
   Am Ende die **Release-URL** nennen: https://github.com/Jaulustus/Dwarflab-Desktop/releases/tag/v1.0.8  
5. Falls du die Version lokal gesetzt hast: committen und pushen. Kein Force-Push. Sonst nur Notiz in `docs/notizen.md`.

### Sofort
1. Repo:
   - Neu: `git clone https://github.com/Jaulustus/Dwarflab-Desktop.git`
   - Sonst: `git checkout main && git pull origin main`
2. Toolchain falls fehlend: Xcode CLT, Node 20+, Rust stable (`rustup`)
3. Build:
   ```bash
   cd app
   npm install
   npm run typecheck
   node scripts/bump-version.mjs --set 1.0.8
   npm run build
   ```
4. Artefakt:
   ```bash
   mkdir -p ../release/v1.0.8
   cp -v src-tauri/target/release/bundle/dmg/*.dmg ../release/v1.0.8/
   ls -la ../release/v1.0.8/
   ```
5. **DMG an bestehendes Release hängen** (`gh auth login` falls nötig):
   ```bash
   gh release upload v1.0.8 ../release/v1.0.8/*.dmg --clobber
   gh release view v1.0.8
   ```
   URL: https://github.com/Jaulustus/Dwarflab-Desktop/releases/tag/v1.0.8
6. In `docs/notizen.md` kurz: Mac-DMG v1.0.8, Datum, Pfad, Release-URL.

### Nicht
- Keinen Windows/Linux-Installer auf dem Mac erwarten
- Keine Secrets committen, kein Force-Push
- Aladin/HiPS nicht ins Repo spiegeln

### Kontext
- Windows: MSI v1.0.8 wird von Windows aus released
- Linux: deb/AppImage via GitHub Actions
- Mac: dieser Prompt hängt die **DMG** an Release `v1.0.8`
