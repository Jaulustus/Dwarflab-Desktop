# Prompt für Cursor auf dem MacBook — Release v1.0.1 (DMG)

Repo klonen oder öffnen, dann **alles unterhalb der Linie** in den Chat kopieren.

Repo: https://github.com/Jaulustus/Dwarflab-Desktop.git  
Branch: `main`  
Ziel: **DMG für GitHub Release `v1.0.1`** (Windows-MSI und Linux-Pakete sind schon dort).

---

## Auftrag
Du arbeitest auf **macOS** am Projekt **Dwarf Desktop** (inoffizielle Tauri-2-App für DWARFLAB DWARF 3).

Antworte auf **Deutsch**.

### Ziel
1. Neuesten Stand von GitHub holen und einen **Release-Build als `.dmg`** erzeugen, den ich als Asset bei GitHub Release **v1.0.1** hochladen kann.
2. Version muss **1.0.1** sein (`app/package.json`, `tauri.conf.json`, `Cargo.toml`). Falls abweichend: `cd app && node scripts/bump-version.mjs --set 1.0.1`.

### Sofort
1. Repo aktualisieren:
   - Noch kein Klon: `git clone https://github.com/Jaulustus/Dwarflab-Desktop.git` und in Cursor öffnen
   - Sonst: `git checkout main && git pull origin main`
2. Toolchain (nur fehlendes):
   - Xcode Command Line Tools
   - Node.js 20+, Rust stable (`rustup`)
3. In `app/`:
   ```bash
   npm install
   npm run typecheck
   node scripts/bump-version.mjs --set 1.0.1
   npm run build
   ```
4. Artefakte kopieren nach `release/v1.0.1/` (Ordner anlegen):
   - `app/src-tauri/target/release/bundle/dmg/*.dmg`
5. Mir die **vollen Pfade** nennen und kurz in `docs/notizen.md` notieren (Mac, Datum, was gebaut wurde).
6. Optional: DMG per `gh release upload v1.0.1 … --clobber` anhängen, falls `gh` eingeloggt ist.

### Nicht
- Keinen Windows/Linux-Installer auf dem Mac erwarten
- Keine Secrets committen
- Kein Force-Push

### Kontext
- v1.0.1 = Offline-Himmelskarte + Windows npm.cmd-Fix
- macOS unsigniert → Nutzer: Rechtsklick → Öffnen
