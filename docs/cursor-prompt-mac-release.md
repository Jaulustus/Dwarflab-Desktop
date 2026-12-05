# Prompt für Cursor auf dem MacBook — Update-Build (DMG)

Repo klonen oder öffnen, dann **alles unterhalb der Linie** in den Chat kopieren.

Repo: https://github.com/Jaulustus/Dwarflab-Desktop.git  
Branch: `main`  
Ziel: **aktuellen Stand** bauen und die **`.dmg` an bestehendes GitHub Release `v1.0.2` anhängen** (Windows/Linux werden von Windows aus vorbereitet).

---

## Auftrag
Du arbeitest auf **macOS** am Projekt **Dwarf Desktop** (inoffizielle Tauri-2-App für DWARFLAB DWARF 3).

Antworte auf **Deutsch**.

### Was neu ist (soll im Build drin sein)
- Offline-Himmelskarte (DWARF-WLAN ohne Internet) + Button „Offline sichern“
- Live-Fortschritt bei **Einstellungen → Updates** (Phasen ①–⑦, Log streamt)
- Windows-Updater-Fix (`npm.cmd`) liegt im Repo (für Mac irrelevant, aber Code mitziehen)

### Ziel
1. `main` pullen und einen **Release-Build als `.dmg`** erzeugen.
2. Version prüfen — soll **1.0.2** sein. Falls abweichend:  
   `cd app && node scripts/bump-version.mjs --set 1.0.2`
3. DMG nach `release/v1.0.2/` kopieren, Pfade nennen.
4. **Pflicht:** DMG an GitHub Release **`v1.0.2`** hochladen (Release existiert bereits mit MSI/deb/AppImage — nur Mac nachziehen):  
   `gh release upload v1.0.2 ../release/v1.0.2/*.dmg --clobber`  
   Am Ende die **Release-URL** nennen: https://github.com/Jaulustus/Dwarflab-Desktop/releases/tag/v1.0.2  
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
   node scripts/bump-version.mjs --set 1.0.2
   npm run build
   ```
4. Artefakt:
   ```bash
   mkdir -p ../release/v1.0.2
   cp -v src-tauri/target/release/bundle/dmg/*.dmg ../release/v1.0.2/
   ls -la ../release/v1.0.2/
   ```
5. **DMG an bestehendes Release hängen** (`gh auth login` falls nötig):
   ```bash
   gh release upload v1.0.2 ../release/v1.0.2/*.dmg --clobber
   gh release view v1.0.2
   ```
   URL: https://github.com/Jaulustus/Dwarflab-Desktop/releases/tag/v1.0.2
6. In `docs/notizen.md` kurz: Mac-DMG v1.0.2, Datum, Pfad, Release-URL.

### Nicht
- Keinen Windows/Linux-Installer auf dem Mac erwarten
- Keine Secrets committen, kein Force-Push
- Aladin/HiPS nicht ins Repo spiegeln

### Kontext
- Windows: MSI v1.0.1 bereits released; In-App-Update zieht `main` und bumpt lokal weiter
- Linux: deb/AppImage bei v1.0.1
- Mac fehlte noch am Release — dieser Prompt schließt die Lücke mit dem **aktuellen** Feature-Stand
