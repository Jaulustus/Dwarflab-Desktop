# Prompt für Cursor auf dem MacBook — Update-Build (DMG)

Repo klonen oder öffnen, dann **alles unterhalb der Linie** in den Chat kopieren.

Repo: https://github.com/Jaulustus/Dwarflab-Desktop.git  
Branch: `main`  
Ziel: **aktuellen Stand** bauen und als **`.dmg`** an GitHub Release anhängen (Windows/Linux sind schon bei v1.0.1; Mac nachziehen mit allen neuen Änderungen).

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
2. Version auf **1.0.2** setzen (einheitlich mit dem nächsten In-App-Update unter Windows):  
   `cd app && node scripts/bump-version.mjs --set 1.0.2`
3. DMG nach `release/v1.0.2/` kopieren, Pfade nennen.
4. **Pflicht:** GitHub-Release **`v1.0.2`** anlegen (falls noch nicht) und die **DMG direkt hochladen** (`gh release create` / `gh release upload`).  
   Release-Notes kurz DE+EN: Offline-Karte, Update-Fortschritt; macOS unsigniert → Rechtsklick → Öffnen.  
   Am Ende die **Release-URL** nennen.
5. Version-Bump **committen und nach `main` pushen** (nur die Versionsdateien + Notiz), damit Windows/Linux denselben Stand haben. Kein Force-Push.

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
5. **DMG auf GitHub hochladen** (`gh` muss eingeloggt sein — sonst `gh auth login`):
   ```bash
   # Release neu:
   gh release create v1.0.2 ../release/v1.0.2/*.dmg \
     --title "Dwarf Desktop 1.0.2" \
     --notes "$(cat <<'EOF'
   ## DE
   Offline-Himmelskarte + Live-Fortschritt bei Updates.
   macOS unsigniert → Rechtsklick → Öffnen.

   ## EN
   Offline sky map + live update progress.
   macOS unsigned → right-click → Open.
   EOF
   )"
   ```
   Falls Tag/Release schon existiert:
   ```bash
   gh release upload v1.0.2 ../release/v1.0.2/*.dmg --clobber
   ```
   Danach: `gh release view v1.0.2 --web` bzw. URL ausgeben.
6. In `docs/notizen.md` kurz: Mac-DMG v1.0.2, Datum, Pfad, Release-URL.

### Nicht
- Keinen Windows/Linux-Installer auf dem Mac erwarten
- Keine Secrets committen, kein Force-Push
- Aladin/HiPS nicht ins Repo spiegeln

### Kontext
- Windows: MSI v1.0.1 bereits released; In-App-Update zieht `main` und bumpt lokal weiter
- Linux: deb/AppImage bei v1.0.1
- Mac fehlte noch am Release — dieser Prompt schließt die Lücke mit dem **aktuellen** Feature-Stand
