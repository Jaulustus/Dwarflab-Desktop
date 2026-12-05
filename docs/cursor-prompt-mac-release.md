# Prompt für Cursor auf dem MacBook — Release v1.0.0 (DMG)

Repo klonen oder öffnen, dann **alles unterhalb der Linie** in den Chat kopieren.

Repo: https://github.com/Jaulustus/Dwarflab-Desktop.git  
Branch: `main`  
Ziel: **DMG für GitHub Release `v1.0.0`** (entspricht der Windows-MSI-Baseline).

---

## Auftrag
Du arbeitest auf **macOS** am Projekt **Dwarf Desktop** (inoffizielle Tauri-2-App für DWARFLAB DWARF 3).

Antworte auf **Deutsch**.

### Ziel
1. Neuesten Stand von GitHub holen und einen **Release-Build als `.dmg`** (plus `.app`) erzeugen, den ich als Asset bei GitHub Release **v1.0.0** hochladen kann — analog zur Windows-MSI `Dwarf Desktop_1.0.0_x64_de-DE.msi`.
2. Version muss **1.0.0** sein (`app/package.json`, `app/src-tauri/tauri.conf.json`, `app/src-tauri/Cargo.toml`). Falls abweichend: `cd app && node scripts/bump-version.mjs --set 1.0.0`.

### Sofort
1. Repo aktualisieren:
   - Noch kein Klon: `git clone https://github.com/Jaulustus/Dwarflab-Desktop.git` und in Cursor öffnen
   - Sonst: `git checkout main && git pull origin main`
2. Toolchain (nur fehlendes):
   - Xcode Command Line Tools
   - Node.js **20+**
   - Rust stable (`rustup`)
   - Tauri-macOS-Abhängigkeiten laut Tauri-2-Doku
3. In `app/`:
   ```bash
   npm install
   npm run typecheck
   npm run build
   ```
4. Artefakte finden und mir die **vollen Pfade** nennen, typischerweise:
   - `app/src-tauri/target/release/bundle/dmg/*.dmg`
   - `app/src-tauri/target/release/bundle/macos/*.app`
5. Eine Kopie nach `release/v1.0.0/` im Repo-Root legen (Ordner anlegen falls nötig), z. B.:
   - `release/v1.0.0/Dwarf Desktop_1.0.0_*.dmg`
6. Kurz in `docs/notizen.md` unter macOS-Stand: DMG gebaut, Datum, Pfad, ob Codesign/Notarization fehlt (unsigniert ist für den ersten Release ok, wenn ich nichts anderes sage).

### Nicht tun
- **Kein** Commit/Push, außer ich verlange es ausdrücklich
- **Kein** `git push --force`, keine git-config-Änderungen, keine Secrets
- Keine Windows-MSI auf dem Mac erwarten
- Keine Notarization/Apple Developer Signatur erzwingen, außer ich liefere Zertifikat/Account
- `app-electron/` und `referenzen/` nicht anfassen

### Wenn der Build scheitert
- Fehler beheben (Signing „ad-hoc“ / `CSC_IDENTITY_AUTO_DISCOVERY=false` nur falls nötig und dokumentiert)
- `typecheck` und Build erneut
- Klar auf Deutsch sagen, was blockiert

## Kontext Release-Modell
- **v1.0.0** = Grundversion (Installer: Windows MSI / macOS DMG)
- Spätere Updates in der App: Git-Pull + lokaler Rebuild (Einstellungen → Updates), nicht zwingend neue MSI/DMG pro Commit
- Versionsbump-Regel: Patch 0–9, dann Minor++ (`1.0.9` → `1.1.0`)

## Wichtige Pfade
- `app/` — App (nur hier entwickeln/bauen)
- `app/src-tauri/tauri.conf.json` — Bundle-Targets `app`, `dmg`
- `release/v1.0.0/` — Ablage für Release-Assets
- `docs/notizen.md` — Stand notieren
