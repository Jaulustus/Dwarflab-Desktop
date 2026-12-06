//! Git-Pull-Updates (Mandy-Stil): Repo unter LocalAppData, Build, current/previous.

use serde::Serialize;
use std::fs;
use std::io::{self, BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

const REPO_URL: &str = "https://github.com/Jaulustus/Dwarflab-Desktop.git";
const REPO_BRANCH: &str = "main";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolPrereqs {
    pub git: bool,
    pub node: bool,
    pub npm: bool,
    pub rustc: bool,
    pub cargo: bool,
    pub ok: bool,
    pub missing: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub app_version: String,
    pub repo_path: String,
    pub current_path: String,
    pub previous_path: String,
    pub has_previous: bool,
    pub repo_ready: bool,
    pub head_short: Option<String>,
    pub remote_short: Option<String>,
    pub ahead: u32,
    pub last_check_unix: Option<u64>,
    pub tools: ToolPrereqs,
    pub log_tail: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub ahead: u32,
    pub head_short: String,
    pub remote_short: String,
    pub log: Vec<String>,
    pub tools: ToolPrereqs,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateApplyResult {
    pub version: String,
    pub log: Vec<String>,
    pub current_exe: String,
}

fn data_root() -> Result<PathBuf, String> {
    let base = dirs::data_local_dir().ok_or("LocalAppData nicht gefunden")?;
    Ok(base.join("DwarfDesktop"))
}

fn repo_dir() -> Result<PathBuf, String> {
    Ok(data_root()?.join("repo"))
}

fn current_dir() -> Result<PathBuf, String> {
    Ok(data_root()?.join("current"))
}

fn previous_dir() -> Result<PathBuf, String> {
    Ok(data_root()?.join("previous"))
}

fn state_file() -> Result<PathBuf, String> {
    Ok(data_root()?.join("update-state.json"))
}

fn ensure_dirs() -> Result<(), String> {
    let root = data_root()?;
    fs::create_dir_all(&root).map_err(|e| format!("Ordner anlegen: {e}"))?;
    fs::create_dir_all(current_dir()?).map_err(|e| format!("current: {e}"))?;
    cleanup_stale_binaries();
    Ok(())
}

/// Kein aufblitzendes CMD-Fenster bei Auto-Check / Build (Windows).
#[cfg(windows)]
fn hide_console(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

/// Windows: npm/npx über `cmd /C` (`.cmd`-Shim) + CREATE_NO_WINDOW.
#[cfg(windows)]
fn command_hidden(cmd: &str, args: &[&str]) -> Command {
    let mut c = match cmd {
        "npm" | "npx" | "yarn" | "pnpm" => {
            let mut c = Command::new("cmd");
            c.arg("/D").arg("/C").arg(cmd);
            c.args(args);
            c
        }
        other => {
            let mut c = Command::new(other);
            c.args(args);
            c
        }
    };
    hide_console(&mut c);
    c
}

#[cfg(not(windows))]
fn command_hidden(cmd: &str, args: &[&str]) -> Command {
    let mut c = Command::new(cmd);
    c.args(args);
    c
}

fn which_ok(cmd: &str) -> bool {
    command_hidden(cmd, &["--version"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .stdin(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn check_tools() -> ToolPrereqs {
    let git = which_ok("git");
    let node = which_ok("node");
    let npm = which_ok("npm");
    let rustc = which_ok("rustc");
    let cargo = which_ok("cargo");
    let mut missing = Vec::new();
    if !git {
        missing.push("git".into());
    }
    if !node {
        missing.push("node".into());
    }
    if !npm {
        missing.push("npm".into());
    }
    if !rustc {
        missing.push("rustc".into());
    }
    if !cargo {
        missing.push("cargo".into());
    }
    let ok = missing.is_empty();
    ToolPrereqs {
        git,
        node,
        npm,
        rustc,
        cargo,
        ok,
        missing,
    }
}

fn run_capture(cmd: &str, args: &[&str], cwd: Option<&Path>) -> Result<(i32, String), String> {
    let mut c = command_hidden(cmd, args);
    c.stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    if let Some(dir) = cwd {
        c.current_dir(dir);
    }
    let out = c
        .output()
        .map_err(|e| format!("Befehl fehlgeschlagen ({cmd}): {e}"))?;
    let mut text = String::from_utf8_lossy(&out.stdout).to_string();
    let err = String::from_utf8_lossy(&out.stderr);
    if !err.trim().is_empty() {
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str(&err);
    }
    let code = out.status.code().unwrap_or(-1);
    Ok((code, text))
}

fn run_ok(cmd: &str, args: &[&str], cwd: Option<&Path>, log: &mut Vec<String>) -> Result<(), String> {
    run_ok_progress(cmd, args, cwd, log, &mut |_| {})
}

/// Wie `run_ok`, streamt stdout/stderr zeilenweise an `on_line` (Live-UI).
fn run_ok_progress(
    cmd: &str,
    args: &[&str],
    cwd: Option<&Path>,
    log: &mut Vec<String>,
    on_line: &mut dyn FnMut(&str),
) -> Result<(), String> {
    let code = run_streaming(cmd, args, cwd, log, on_line)?;
    if code != 0 {
        return Err(format!("{cmd} beendet mit Code {code}"));
    }
    Ok(())
}

fn run_streaming(
    cmd: &str,
    args: &[&str],
    cwd: Option<&Path>,
    log: &mut Vec<String>,
    on_line: &mut dyn FnMut(&str),
) -> Result<i32, String> {
    let headline = format!("$ {cmd} {}", args.join(" "));
    log.push(headline.clone());
    on_line(&headline);

    let mut c = command_hidden(cmd, args);
    c.stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    if let Some(dir) = cwd {
        c.current_dir(dir);
    }

    let mut child = c
        .spawn()
        .map_err(|e| format!("Befehl fehlgeschlagen ({cmd}): {e}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let (tx, rx) = mpsc::channel::<String>();

    if let Some(out) = stdout {
        let txo = tx.clone();
        thread::spawn(move || {
            let reader = BufReader::new(out);
            for line in reader.lines().flatten() {
                let t = line.trim_end().to_string();
                if !t.is_empty() {
                    let _ = txo.send(t);
                }
            }
        });
    }
    if let Some(err) = stderr {
        let txe = tx.clone();
        thread::spawn(move || {
            let reader = BufReader::new(err);
            for line in reader.lines().flatten() {
                let t = line.trim_end().to_string();
                if !t.is_empty() {
                    let _ = txe.send(t);
                }
            }
        });
    }
    drop(tx);

    while let Ok(line) = rx.recv() {
        log.push(line.clone());
        on_line(&line);
    }

    let status = child
        .wait()
        .map_err(|e| format!("Warten auf {cmd}: {e}"))?;
    Ok(status.code().unwrap_or(-1))
}

fn progress_phase(on_line: &mut dyn FnMut(&str), log: &mut Vec<String>, msg: &str) {
    log.push(msg.to_string());
    on_line(msg);
}

fn git_short(repo: &Path, rev: &str) -> Option<String> {
    let (code, text) = run_capture("git", &["rev-parse", "--short", rev], Some(repo)).ok()?;
    if code != 0 {
        return None;
    }
    Some(text.trim().to_string())
}

fn commits_ahead(repo: &Path) -> Result<u32, String> {
    let (code, text) = run_capture(
        "git",
        &["rev-list", "--count", &format!("HEAD..origin/{REPO_BRANCH}")],
        Some(repo),
    )?;
    if code != 0 {
        return Err(format!("git rev-list: {text}"));
    }
    text.trim()
        .parse()
        .map_err(|_| format!("Ungültige Ahead-Zahl: {}", text.trim()))
}

fn ensure_repo(log: &mut Vec<String>) -> Result<PathBuf, String> {
    ensure_dirs()?;
    let repo = repo_dir()?;
    if repo.join(".git").is_dir() {
        log.push(format!("Repo vorhanden: {}", repo.display()));
        run_ok(
            "git",
            &["remote", "set-url", "origin", REPO_URL],
            Some(&repo),
            log,
        )
        .ok();
        return Ok(repo);
    }
    if repo.exists() {
        fs::remove_dir_all(&repo).map_err(|e| format!("Altes Repo entfernen: {e}"))?;
    }
    fs::create_dir_all(data_root()?).map_err(|e| e.to_string())?;
    log.push(format!("Klone {REPO_URL} …"));
    run_ok(
        "git",
        &[
            "clone",
            "--branch",
            REPO_BRANCH,
            "--single-branch",
            REPO_URL,
            repo.to_str().ok_or("Repo-Pfad")?,
        ],
        None,
        log,
    )?;
    Ok(repo)
}

fn read_last_check() -> Option<u64> {
    let path = state_file().ok()?;
    let raw = fs::read_to_string(path).ok()?;
    let v: serde_json::Value = serde_json::from_str(&raw).ok()?;
    v.get("lastCheckUnix")?.as_u64()
}

fn write_last_check(ts: u64) {
    if let Ok(path) = state_file() {
        let _ = fs::write(
            path,
            serde_json::json!({ "lastCheckUnix": ts }).to_string(),
        );
    }
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> io::Result<()> {
    if dst.exists() {
        clear_dir_best_effort(dst)?;
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let name = entry.file_name();
        // Keine .old-Reste ins Backup übernehmen
        if name.to_string_lossy().ends_with(".old") {
            continue;
        }
        let to = dst.join(&name);
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &to)?;
        } else {
            fs::copy(entry.path(), to)?;
        }
    }
    Ok(())
}

/// Windows sperrt laufende Exes: Löschen schlägt fehl, Umbenennen geht meist.
fn move_aside(path: &Path) -> io::Result<()> {
    if !path.exists() {
        return Ok(());
    }
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let base = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".into());
    let stamp = now_unix();
    let aside = parent.join(format!("{base}.{stamp}.old"));
    match fs::rename(path, &aside) {
        Ok(()) => Ok(()),
        Err(e) => {
            // Falls schon weg / anderer Prozess: als Erfolg behandeln, wenn Ziel fehlt
            if !path.exists() {
                Ok(())
            } else {
                Err(e)
            }
        }
    }
}

fn remove_path_best_effort(path: &Path) -> io::Result<()> {
    if !path.exists() {
        return Ok(());
    }
    let result = if path.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };
    match result {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::PermissionDenied => move_aside(path),
        Err(e) => {
            // Windows: oft „Zugriff verweigert“ als Other/os error 5
            if cfg!(windows) {
                let _ = move_aside(path);
                if !path.exists() {
                    return Ok(());
                }
            }
            Err(e)
        }
    }
}

fn clear_dir_best_effort(dir: &Path) -> io::Result<()> {
    if !dir.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        remove_path_best_effort(&entry.path())?;
    }
    // Ordner selbst behalten (current/ bleibt, Inhalt weg / .old)
    Ok(())
}

/// Räumt nach Relaunch umbenannte Exes auf (nicht mehr gesperrt).
pub fn cleanup_stale_binaries() {
    let Ok(cur) = current_dir() else {
        return;
    };
    let _ = cleanup_old_in_dir(&cur);
    if let Ok(prev) = previous_dir() {
        let _ = cleanup_old_in_dir(&prev);
    }
    if let Ok(root) = data_root() {
        let failed = root.join("current-failed");
        let _ = cleanup_old_in_dir(&failed);
    }
}

fn cleanup_old_in_dir(dir: &Path) -> io::Result<()> {
    if !dir.is_dir() {
        return Ok(());
    }
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if entry.file_type()?.is_dir() {
            let _ = cleanup_old_in_dir(&path);
            continue;
        }
        if path
            .file_name()
            .map(|n| n.to_string_lossy().ends_with(".old"))
            .unwrap_or(false)
        {
            let _ = fs::remove_file(&path);
        }
    }
    Ok(())
}

fn normalize_path(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

#[cfg(windows)]
fn is_program_files_dwarf_install(exe: &Path) -> bool {
    let s = exe.to_string_lossy().to_lowercase();
    (s.contains("\\program files\\") || s.contains("\\program files (x86)\\"))
        && s.contains("dwarf desktop")
}

#[cfg(windows)]
fn file_product_version(exe: &Path) -> Option<String> {
    let exe_s = exe.display().to_string().replace('\'', "''");
    let script = format!(
        "( [System.Diagnostics.FileVersionInfo]::GetVersionInfo('{exe_s}') ).ProductVersion"
    );
    let (code, out) = run_capture(
        "powershell",
        &["-NoProfile", "-NonInteractive", "-Command", &script],
        None,
    )
    .ok()?;
    if code != 0 {
        return None;
    }
    let v = out.trim().to_string();
    if v.is_empty() {
        None
    } else {
        Some(v)
    }
}

#[cfg(not(windows))]
fn file_product_version(_exe: &Path) -> Option<String> {
    None
}

/// Startmenü/Desktop auf current-Exe legen + Windows-Anzeigeversion setzen.
fn publish_windows_install(version: &str, exe: &Path, log: &mut Vec<String>) {
    publish_windows_install_inner(version, exe, log, false);
}

fn publish_windows_install_elevated(version: &str, exe: &Path, log: &mut Vec<String>) {
    publish_windows_install_inner(version, exe, log, true);
}

fn publish_windows_install_inner(
    version: &str,
    exe: &Path,
    log: &mut Vec<String>,
    elevate_registry: bool,
) {
    #[cfg(windows)]
    {
        let work = exe
            .parent()
            .map(|p| p.display().to_string())
            .unwrap_or_default();
        let exe_s = exe.display().to_string();
        let version = version.trim();
        if version.is_empty() {
            return;
        }

        let exe_ps = exe_s.replace('\'', "''");
        let work_ps = work.replace('\'', "''");
        let ver_ps = version.replace('\'', "''");

        let shortcut_script = format!(
            r#"
$ErrorActionPreference = 'SilentlyContinue'
$exe = '{exe_ps}'
$work = '{work_ps}'
$shell = New-Object -ComObject WScript.Shell
$roots = @(
  [Environment]::GetFolderPath('CommonStartMenu') + '\Programs',
  [Environment]::GetFolderPath('StartMenu') + '\Programs',
  [Environment]::GetFolderPath('Desktop'),
  [Environment]::GetFolderPath('CommonDesktopDirectory')
) | Where-Object {{ $_ -and (Test-Path $_) }}
$n = 0
Get-ChildItem -Path $roots -Filter '*.lnk' -Recurse -Force | ForEach-Object {{
  try {{
    $s = $shell.CreateShortcut($_.FullName)
    $t = [string]$s.TargetPath
    if ($t -match 'dwarf-control\.exe$' -or $t -match 'Dwarf Desktop\\dwarf-control\.exe$') {{
      $s.TargetPath = $exe
      $s.WorkingDirectory = $work
      $s.IconLocation = "$exe,0"
      $s.Save()
      $n++
    }}
  }} catch {{}}
}}
# Benutzer-Startmenü immer auf current legen (ohne Admin-Rechte)
$userDir = Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs\Dwarf Desktop'
New-Item -ItemType Directory -Force -Path $userDir | Out-Null
$lnk = Join-Path $userDir 'Dwarf Desktop.lnk'
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $exe
$s.WorkingDirectory = $work
$s.IconLocation = "$exe,0"
$s.Description = 'Dwarf Desktop'
$s.Save()
$n++
Write-Output "shortcuts:$n"
"#
        );

        match run_capture(
            "powershell",
            &["-NoProfile", "-NonInteractive", "-Command", &shortcut_script],
            None,
        ) {
            Ok((0, out)) => {
                let n = out
                    .lines()
                    .find_map(|l| l.strip_prefix("shortcuts:"))
                    .unwrap_or("?");
                log.push(format!("Startmenü/Desktop-Verknüpfungen aktualisiert ({n})."));
            }
            Ok((_, out)) => log.push(format!("Verknüpfungen: {out}")),
            Err(e) => log.push(format!("Verknüpfungen fehlgeschlagen: {e}")),
        }

        let reg_script = format!(
            r#"
$ErrorActionPreference = 'SilentlyContinue'
$ver = '{ver_ps}'
$exe = '{exe_ps}'
$paths = @(
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$n = 0
Get-ItemProperty -Path $paths | Where-Object {{ $_.DisplayName -eq 'Dwarf Desktop' }} | ForEach-Object {{
  try {{
    Set-ItemProperty -LiteralPath $_.PSPath -Name DisplayVersion -Value $ver -Force
    Set-ItemProperty -LiteralPath $_.PSPath -Name DisplayIcon -Value $exe -Force
    $n++
  }} catch {{}}
}}
Write-Output "registry:$n"
"#
        );

        match run_capture(
            "powershell",
            &["-NoProfile", "-NonInteractive", "-Command", &reg_script],
            None,
        ) {
            Ok((0, out)) => {
                let n = out
                    .lines()
                    .find_map(|l| l.strip_prefix("registry:"))
                    .unwrap_or("0");
                if n != "0" {
                    log.push(format!("Windows-Anzeigeversion → {version}."));
                } else if elevate_registry {
                    log.push(
                        "MSI-Ordner + Anzeigeversion brauchen Admin — UAC-Dialog falls nötig …"
                            .into(),
                    );
                    // Registry + Program-Files-Exe auf current synchronisieren (eine aktive Version).
                    let elevate = format!(
                        r#"Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command','$ver=''{ver_ps}'';$src=''{exe_ps}'';$paths=@(''HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'',''HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'');Get-ItemProperty $paths -EA SilentlyContinue | Where-Object {{ $_.DisplayName -eq ''Dwarf Desktop'' }} | ForEach-Object {{ Set-ItemProperty -LiteralPath $_.PSPath -Name DisplayVersion -Value $ver -Force; Set-ItemProperty -LiteralPath $_.PSPath -Name DisplayIcon -Value $src -Force; $dst = if ($_.InstallLocation) {{ Join-Path $_.InstallLocation.TrimEnd(''\'') ''dwarf-control.exe'' }} else {{ ''C:\Program Files\Dwarf Desktop\dwarf-control.exe'' }}; Copy-Item -LiteralPath $src -Destination $dst -Force; $lnk=''C:\ProgramData\Microsoft\Windows\Start Menu\Programs\Dwarf Desktop\Dwarf Desktop.lnk''; if (Test-Path $lnk) {{ $sh=New-Object -ComObject WScript.Shell; $s=$sh.CreateShortcut($lnk); $s.TargetPath=$src; $s.WorkingDirectory=(Split-Path $src); $s.IconLocation=\"$src,0\"; $s.Save() }} }}'"#
                    );
                    match run_capture(
                        "powershell",
                        &["-NoProfile", "-NonInteractive", "-Command", &elevate],
                        None,
                    ) {
                        Ok((0, _)) => {
                            log.push(format!(
                                "Program Files + Anzeigeversion → {version} (Admin)."
                            ));
                        }
                        Ok(_) => log.push(
                            "Admin abgelehnt — aktiv bleibt current/; previous/ nur für Rollback."
                                .into(),
                        ),
                        Err(e) => log.push(format!("Admin-Sync: {e}")),
                    }
                } else {
                    log.push(
                        "Windows-Anzeigeversion: kein Schreibrecht — Startmenü zeigt trotzdem auf current/."
                            .into(),
                    );
                }
            }
            Ok((_, out)) => log.push(format!("Registry: {out}")),
            Err(e) => log.push(format!("Registry fehlgeschlagen: {e}")),
        }
    }

    #[cfg(not(windows))]
    {
        let _ = (version, exe, log, elevate_registry);
    }
}

fn find_built_exe(app_dir: &Path) -> Result<PathBuf, String> {
    let release = app_dir.join("src-tauri").join("target").join("release");
    #[cfg(windows)]
    let name = "dwarf-control.exe";
    #[cfg(not(windows))]
    let name = "dwarf-control";
    let exe = release.join(name);
    if exe.is_file() {
        return Ok(exe);
    }
    Err(format!(
        "Build-Ausgabe nicht gefunden: {}",
        exe.display()
    ))
}

fn bundle_dir(app_dir: &Path, kind: &str) -> PathBuf {
    app_dir
        .join("src-tauri")
        .join("target")
        .join("release")
        .join("bundle")
        .join(kind)
}

fn newest_bundle_entry(dir: &Path, pred: impl Fn(&Path) -> bool) -> Result<PathBuf, String> {
    if !dir.is_dir() {
        return Err(format!("Bundle-Ordner fehlt: {}", dir.display()));
    }
    let mut files: Vec<(SystemTime, PathBuf)> = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if pred(&path) {
            let modified = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            files.push((modified, path));
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    files
        .pop()
        .map(|(_, p)| p)
        .ok_or_else(|| format!("Kein passendes Artefakt in {}", dir.display()))
}

fn newest_bundle_file(dir: &Path, ext: &str) -> Result<PathBuf, String> {
    newest_bundle_entry(dir, |p| {
        p.is_file()
            && p.extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case(ext))
                .unwrap_or(false)
    })
}

#[cfg(windows)]
fn find_built_msi(app_dir: &Path) -> Result<PathBuf, String> {
    newest_bundle_file(&bundle_dir(app_dir, "msi"), "msi")
}

/// Systemweite Installation der gebauten MSI (Program Files + Apps & Features).
#[cfg(windows)]
fn install_msi_system(msi: &Path, log: &mut Vec<String>) -> Result<(), String> {
    let msi_ps = msi.display().to_string().replace('\'', "''");
    log.push(format!("MSI installieren: {}", msi.display()));
    let elevate = format!(
        r#"Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-Command','$msi=''{msi_ps}'';$pfDir=''C:\Program Files\Dwarf Desktop'';$pf=Join-Path $pfDir ''dwarf-control.exe''; if (Test-Path -LiteralPath $pf) {{ Rename-Item -LiteralPath $pf -NewName (''dwarf-control.exe.'' + [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + ''.old'') -Force -ErrorAction SilentlyContinue }}; $p=Start-Process -FilePath msiexec.exe -ArgumentList @(''/i'',$msi,''/qn'',''/norestart'') -Wait -PassThru; Get-ChildItem -LiteralPath $pfDir -Filter ''*.old'' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue; if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) {{ exit $p.ExitCode }}; Write-Output (''msiexec:'' + $p.ExitCode)'"#
    );
    match run_capture(
        "powershell",
        &["-NoProfile", "-NonInteractive", "-Command", &elevate],
        None,
    ) {
        Ok((0, out)) => {
            let code = out
                .lines()
                .find_map(|l| l.strip_prefix("msiexec:"))
                .unwrap_or("0");
            log.push(format!("MSI-Installation ok (msiexec {code})."));
            Ok(())
        }
        Ok((code, out)) => Err(format!(
            "MSI-Installation fehlgeschlagen (exit {code}): {}",
            out.trim()
        )),
        Err(e) => Err(format!("MSI-Installation fehlgeschlagen: {e}")),
    }
}

#[cfg(target_os = "macos")]
fn find_built_macos_app(app_dir: &Path) -> Result<PathBuf, String> {
    newest_bundle_entry(&bundle_dir(app_dir, "macos"), |p| {
        p.is_dir()
            && p.extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("app"))
                .unwrap_or(false)
    })
}

#[cfg(target_os = "macos")]
fn install_macos_app(app_bundle: &Path, log: &mut Vec<String>) -> Result<(), String> {
    log.push(format!("macOS-App installieren: {}", app_bundle.display()));
    let src = app_bundle.display().to_string();
    let src_q = src.replace('\'', "'\\''");

    // 1) Systemweit /Applications (Admin-Dialog)
    let osa = format!(
        r#"do shell script "rm -rf '/Applications/Dwarf Desktop.app' && cp -R '{src_q}' '/Applications/Dwarf Desktop.app' && xattr -dr com.apple.quarantine '/Applications/Dwarf Desktop.app' || true" with administrator privileges"#
    );
    match run_capture("osascript", &["-e", &osa], None) {
        Ok((0, _)) => {
            log.push("Installiert nach /Applications/Dwarf Desktop.app".into());
            return Ok(());
        }
        Ok((_, out)) => log.push(format!("/Applications fehlgeschlagen: {}", out.trim())),
        Err(e) => log.push(format!("/Applications fehlgeschlagen: {e}")),
    }

    // 2) Fallback: ~/Applications (ohne Admin)
    let home = dirs::home_dir().ok_or("Home-Verzeichnis nicht gefunden")?;
    let user_apps = home.join("Applications");
    fs::create_dir_all(&user_apps).map_err(|e| e.to_string())?;
    let dest = user_apps.join("Dwarf Desktop.app");
    if dest.exists() {
        fs::remove_dir_all(&dest).map_err(|e| format!("Alte App entfernen: {e}"))?;
    }
    copy_dir_recursive(app_bundle, &dest).map_err(|e| format!("App kopieren: {e}"))?;
    let _ = run_capture(
        "xattr",
        &["-dr", "com.apple.quarantine", &dest.display().to_string()],
        None,
    );
    log.push(format!("Installiert nach {}", dest.display()));
    Ok(())
}

#[cfg(target_os = "linux")]
fn find_built_deb(app_dir: &Path) -> Result<PathBuf, String> {
    newest_bundle_file(&bundle_dir(app_dir, "deb"), "deb")
}

#[cfg(target_os = "linux")]
fn find_built_appimage(app_dir: &Path) -> Result<PathBuf, String> {
    newest_bundle_entry(&bundle_dir(app_dir, "appimage"), |p| {
        p.is_file()
            && p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.to_ascii_lowercase().ends_with(".appimage"))
                .unwrap_or(false)
    })
}

#[cfg(target_os = "linux")]
fn install_linux_deb(deb: &Path, log: &mut Vec<String>) -> Result<(), String> {
    log.push(format!(".deb installieren: {}", deb.display()));
    let deb_s = deb.display().to_string();
    // pkexec zeigt grafischen Auth-Dialog; sudo -n nur wenn NOPASSWD
    for (cmd, args) in [
        ("pkexec", vec!["dpkg", "-i", deb_s.as_str()]),
        ("sudo", vec!["-n", "dpkg", "-i", deb_s.as_str()]),
    ] {
        if !which_ok(cmd) {
            continue;
        }
        match run_capture(cmd, args.as_slice(), None) {
            Ok((0, _)) => {
                log.push(format!("dpkg-Installation ok ({cmd})."));
                return Ok(());
            }
            Ok((code, out)) => log.push(format!("{cmd} dpkg exit {code}: {}", out.trim())),
            Err(e) => log.push(format!("{cmd} dpkg: {e}")),
        }
    }
    Err("deb-Installation braucht pkexec/sudo (abgelehnt oder fehlend).".into())
}

#[cfg(target_os = "linux")]
fn install_linux_appimage(appimage: &Path, log: &mut Vec<String>) -> Result<(), String> {
    log.push(format!("AppImage installieren: {}", appimage.display()));
    let home = dirs::home_dir().ok_or("Home-Verzeichnis nicht gefunden")?;
    let bin_dir = home.join(".local").join("bin");
    fs::create_dir_all(&bin_dir).map_err(|e| e.to_string())?;
    let dest = bin_dir.join("dwarf-desktop.AppImage");
    fs::copy(appimage, &dest).map_err(|e| format!("AppImage kopieren: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = fs::metadata(&dest)
            .map_err(|e| e.to_string())?
            .permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&dest, perms).map_err(|e| e.to_string())?;
    }
    let apps = home.join(".local").join("share").join("applications");
    fs::create_dir_all(&apps).map_err(|e| e.to_string())?;
    let desktop = apps.join("dwarf-desktop.desktop");
    let body = format!(
        "[Desktop Entry]\nType=Application\nName=Dwarf Desktop\nExec=\"{}\"\nIcon=dwarf-desktop\nTerminal=false\nCategories=Utility;\n",
        dest.display()
    );
    fs::write(&desktop, body).map_err(|e| e.to_string())?;
    let _ = run_capture(
        "update-desktop-database",
        &[&apps.display().to_string()],
        None,
    );
    log.push(format!(
        "AppImage + Desktop-Eintrag: {} / {}",
        dest.display(),
        desktop.display()
    ));
    Ok(())
}

/// Platform-Installer: Windows MSI, macOS .app, Linux .deb/AppImage.
fn install_system_update(
    app_dir: &Path,
    version: &str,
    exe: &Path,
    log: &mut Vec<String>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        match find_built_msi(app_dir) {
            Ok(msi) => match install_msi_system(&msi, log) {
                Ok(()) => return Ok(()),
                Err(e) => {
                    log.push(e);
                    log.push("Fallback: Exe nach Program Files kopieren …".into());
                    publish_windows_install_elevated(version, exe, log);
                    return Ok(());
                }
            },
            Err(e) => {
                log.push(e);
                log.push("Keine MSI — Fallback Program-Files-Kopie …".into());
                publish_windows_install_elevated(version, exe, log);
                return Ok(());
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let _ = (version, exe);
        let app = find_built_macos_app(app_dir)?;
        return install_macos_app(&app, log);
    }

    #[cfg(target_os = "linux")]
    {
        let _ = (version, exe);
        if let Ok(deb) = find_built_deb(app_dir) {
            match install_linux_deb(&deb, log) {
                Ok(()) => return Ok(()),
                Err(e) => log.push(e),
            }
        } else {
            log.push("Kein .deb gefunden — versuche AppImage …".into());
        }
        let appimage = find_built_appimage(app_dir)?;
        return install_linux_appimage(&appimage, log);
    }

    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = (app_dir, version, exe);
        log.push("Kein System-Installer für diese Plattform.".into());
        Ok(())
    }
}

fn install_build_to_current(app_dir: &Path, log: &mut Vec<String>) -> Result<PathBuf, String> {
    let exe_src = find_built_exe(app_dir)?;
    let cur = current_dir()?;
    let prev = previous_dir()?;

    if cur.exists() && cur.read_dir().map(|mut d| d.next().is_some()).unwrap_or(false) {
        log.push("Sichere current → previous …".into());
        copy_dir_recursive(&cur, &prev).map_err(|e| format!("Backup previous: {e}"))?;
    }

    // Nicht remove_dir_all: laufende Exe ist unter Windows gesperrt.
    // Inhalt best-effort löschen; gesperrte Dateien → *.old umbenennen.
    if cur.exists() {
        log.push("current vorbereiten (gesperrte Exe ggf. umbenennen) …".into());
        clear_dir_best_effort(&cur).map_err(|e| format!("current leeren: {e}"))?;
    }
    fs::create_dir_all(&cur).map_err(|e| e.to_string())?;

    let exe_name = exe_src
        .file_name()
        .ok_or("exe name")?
        .to_string_lossy()
        .to_string();
    let exe_dst = cur.join(&exe_name);
    if exe_dst.exists() {
        remove_path_best_effort(&exe_dst).map_err(|e| format!("Alte Exe ersetzen: {e}"))?;
    }
    fs::copy(&exe_src, &exe_dst).map_err(|e| format!("Exe kopieren: {e}"))?;
    log.push(format!("Installiert: {}", exe_dst.display()));

    // Ressourcen neben der exe (falls vorhanden)
    let resources = app_dir
        .join("src-tauri")
        .join("target")
        .join("release")
        .join("resources");
    if resources.is_dir() {
        let dest_res = cur.join("resources");
        copy_dir_recursive(&resources, &dest_res).map_err(|e| format!("resources: {e}"))?;
    }

    Ok(exe_dst)
}

fn read_pkg_version(app_dir: &Path) -> String {
    let path = app_dir.join("package.json");
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("version")?.as_str().map(|s| s.to_string()))
        .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_string())
}

pub fn status() -> Result<UpdateStatus, String> {
    let tools = check_tools();
    let _ = ensure_dirs();
    let repo = repo_dir()?;
    let repo_ready = repo.join(".git").is_dir();
    let mut head_short = None;
    let mut remote_short = None;
    let mut ahead = 0u32;
    if repo_ready && tools.git {
        let _ = run_capture("git", &["fetch", "origin", REPO_BRANCH], Some(&repo));
        head_short = git_short(&repo, "HEAD");
        remote_short = git_short(&repo, &format!("origin/{REPO_BRANCH}"));
        ahead = commits_ahead(&repo).unwrap_or(0);
    }
    let prev = previous_dir()?;
    Ok(UpdateStatus {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        repo_path: repo.display().to_string(),
        current_path: current_dir()?.display().to_string(),
        previous_path: prev.display().to_string(),
        has_previous: prev.join("dwarf-control.exe").is_file()
            || prev
                .read_dir()
                .map(|mut d| d.next().is_some())
                .unwrap_or(false),
        repo_ready,
        head_short,
        remote_short,
        ahead,
        last_check_unix: read_last_check(),
        tools,
        log_tail: vec![],
    })
}

pub fn check() -> Result<UpdateCheckResult, String> {
    let tools = check_tools();
    let mut log = Vec::new();
    if !tools.git {
        return Err(format!(
            "Git fehlt. Bitte installieren: {}",
            tools.missing.join(", ")
        ));
    }
    let repo = ensure_repo(&mut log)?;
    run_ok("git", &["fetch", "origin", REPO_BRANCH], Some(&repo), &mut log)?;
    let ahead = commits_ahead(&repo)?;
    let head_short = git_short(&repo, "HEAD").unwrap_or_else(|| "?".into());
    let remote_short =
        git_short(&repo, &format!("origin/{REPO_BRANCH}")).unwrap_or_else(|| "?".into());
    write_last_check(now_unix());
    if ahead == 0 {
        log.push("Aktuell — keine neuen Commits.".into());
    } else {
        log.push(format!("{ahead} Commit(s) verfügbar."));
        let (_, oneline) = run_capture(
            "git",
            &[
                "log",
                "--oneline",
                &format!("HEAD..origin/{REPO_BRANCH}"),
            ],
            Some(&repo),
        )?;
        for line in oneline.lines().take(15) {
            log.push(line.to_string());
        }
    }
    Ok(UpdateCheckResult {
        ahead,
        head_short,
        remote_short,
        log,
        tools,
    })
}

pub fn apply(mut on_progress: impl FnMut(&str)) -> Result<UpdateApplyResult, String> {
    let tools = check_tools();
    let mut log = Vec::new();
    if !tools.ok {
        return Err(format!(
            "Build-Werkzeuge fehlen: {}. Git, Node.js und Rust (inkl. Visual Studio Build Tools) werden für Updates benötigt.",
            tools.missing.join(", ")
        ));
    }
    progress_phase(&mut on_progress, &mut log, "① Repo prüfen / klonen …");
    let repo = ensure_repo(&mut log)?;
    for line in log.iter().cloned().rev().take(3).collect::<Vec<_>>().into_iter().rev() {
        on_progress(&line);
    }

    progress_phase(&mut on_progress, &mut log, "② Git fetch …");
    run_ok_progress(
        "git",
        &["fetch", "origin", REPO_BRANCH],
        Some(&repo),
        &mut log,
        &mut on_progress,
    )?;
    // Lokale Reste eines abgebrochenen Bumps (package.json etc.) verwerfen,
    // sonst scheitert pull mit „local changes would be overwritten“.
    progress_phase(
        &mut on_progress,
        &mut log,
        "②b Lokale Arbeitskopie zurücksetzen …",
    );
    run_ok_progress(
        "git",
        &["reset", "--hard", "HEAD"],
        Some(&repo),
        &mut log,
        &mut on_progress,
    )?;
    let _ = run_ok_progress(
        "git",
        &["clean", "-fd"],
        Some(&repo),
        &mut log,
        &mut on_progress,
    );
    let ahead = commits_ahead(&repo)?;
    if ahead == 0 {
        progress_phase(&mut on_progress, &mut log, "Nichts zu aktualisieren.");
        return Err("Bereits aktuell — keine neuen Commits.".into());
    }
    progress_phase(
        &mut on_progress,
        &mut log,
        &format!("③ Git pull ({ahead} Commit(s)) …"),
    );
    run_ok_progress(
        "git",
        &["pull", "--ff-only", "origin", REPO_BRANCH],
        Some(&repo),
        &mut log,
        &mut on_progress,
    )?;

    let app_dir = repo.join("app");
    if !app_dir.is_dir() {
        return Err("Im Repo fehlt der Ordner app/.".into());
    }

    progress_phase(&mut on_progress, &mut log, "④ Version erhöhen …");
    run_ok_progress(
        "node",
        &["scripts/bump-version.mjs"],
        Some(&app_dir),
        &mut log,
        &mut on_progress,
    )?;

    progress_phase(
        &mut on_progress,
        &mut log,
        "⑤ npm ci (Abhängigkeiten) …",
    );
    let npm_code = run_streaming("npm", &["ci"], Some(&app_dir), &mut log, &mut on_progress)?;
    if npm_code != 0 {
        progress_phase(
            &mut on_progress,
            &mut log,
            "npm ci fehlgeschlagen — versuche npm install …",
        );
        run_ok_progress(
            "npm",
            &["install"],
            Some(&app_dir),
            &mut log,
            &mut on_progress,
        )?;
    } else {
        progress_phase(&mut on_progress, &mut log, "npm ci ok");
    }

    progress_phase(
        &mut on_progress,
        &mut log,
        "⑥ npm run build — kann mehrere Minuten dauern …",
    );
    run_ok_progress(
        "npm",
        &["run", "build"],
        Some(&app_dir),
        &mut log,
        &mut on_progress,
    )?;

    progress_phase(
        &mut on_progress,
        &mut log,
        "⑦ Build nach current/ kopieren …",
    );
    let before_len = log.len();
    let exe = install_build_to_current(&app_dir, &mut log)?;
    for line in &log[before_len..] {
        on_progress(line);
    }
    let version = read_pkg_version(&app_dir);
    write_last_check(now_unix());

    progress_phase(
        &mut on_progress,
        &mut log,
        "⑧ Neue Version systemweit installieren …",
    );
    let sys_at = log.len();
    if let Err(e) = install_system_update(&app_dir, &version, &exe, &mut log) {
        log.push(format!("System-Installation: {e}"));
    }
    for line in &log[sys_at..] {
        on_progress(line);
    }

    progress_phase(
        &mut on_progress,
        &mut log,
        "⑨ Verknüpfungen / Desktop-Eintrag aktualisieren …",
    );
    let meta_at = log.len();
    publish_windows_install(&version, &exe, &mut log);
    for line in &log[meta_at..] {
        on_progress(line);
    }
    progress_phase(
        &mut on_progress,
        &mut log,
        &format!("Fertig. Version {version} ist installiert."),
    );

    Ok(UpdateApplyResult {
        version,
        log,
        current_exe: exe.display().to_string(),
    })
}

pub fn rollback() -> Result<UpdateApplyResult, String> {
    let mut log = Vec::new();
    let prev = previous_dir()?;
    let cur = current_dir()?;
    #[cfg(windows)]
    let exe_name = "dwarf-control.exe";
    #[cfg(not(windows))]
    let exe_name = "dwarf-control";

    if !prev.join(exe_name).is_file() {
        return Err("Keine vorherige Version unter previous/ gefunden.".into());
    }

    // current beiseite; bei gesperrter Exe Umbenennen statt Ordner-Move
    let stash = data_root()?.join("current-failed");
    if cur.exists() {
        if stash.exists() {
            let _ = clear_dir_best_effort(&stash);
            let _ = fs::remove_dir_all(&stash);
        }
        match fs::rename(&cur, &stash) {
            Ok(()) => log.push("Aktuelle Version nach current-failed verschoben.".into()),
            Err(_) => {
                fs::create_dir_all(&stash).map_err(|e| e.to_string())?;
                copy_dir_recursive(&cur, &stash)
                    .map_err(|e| format!("current-failed Backup: {e}"))?;
                clear_dir_best_effort(&cur).map_err(|e| format!("current leeren: {e}"))?;
                log.push(
                    "Aktuelle Version kopiert (Ordner-Move blockiert — Exe umbenannt).".into(),
                );
            }
        }
    }
    copy_dir_recursive(&prev, &cur).map_err(|e| format!("Rollback kopieren: {e}"))?;
    log.push("previous → current wiederhergestellt.".into());

    let exe = cur.join(exe_name);
    let version = file_product_version(&exe).unwrap_or_else(|| "(previous)".into());
    publish_windows_install_elevated(&version, &exe, &mut log);
    Ok(UpdateApplyResult {
        version,
        log,
        current_exe: exe.display().to_string(),
    })
}

/// Wenn Startmenü noch auf Program Files (MSI) zeigt: auf current umleiten.
pub fn prefer_current_over_msi_install() {
    #[cfg(windows)]
    {
        let Ok(me) = std::env::current_exe() else {
            return;
        };
        if !is_program_files_dwarf_install(&me) {
            return;
        }
        if std::env::var_os("DWARF_DESKTOP_CURRENT").is_some() {
            return;
        }
        let Ok(cur) = current_dir() else {
            return;
        };
        let cur_exe = cur.join("dwarf-control.exe");
        if !cur_exe.is_file() {
            return;
        }
        let me_n = normalize_path(&me);
        let cur_n = normalize_path(&cur_exe);
        if me_n == cur_n {
            return;
        }
        let mut child = Command::new(&cur_exe);
        child.current_dir(&cur);
        child.env("DWARF_DESKTOP_CURRENT", "1");
        hide_console(&mut child);
        if child.spawn().is_ok() {
            std::process::exit(0);
        }
    }
}

/// Nach Start aus current/: Shortcuts + Anzeigeversion anpassen (auch ohne neues Update).
pub fn sync_install_meta_if_current() {
    #[cfg(windows)]
    {
        let Ok(me) = std::env::current_exe() else {
            return;
        };
        let Ok(cur) = current_dir() else {
            return;
        };
        let cur_exe = cur.join("dwarf-control.exe");
        if !cur_exe.is_file() {
            return;
        }
        if normalize_path(&me) != normalize_path(&cur_exe) {
            return;
        }
        let version = file_product_version(&me)
            .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_string());
        let mut log = Vec::new();
        publish_windows_install(&version, &me, &mut log);
    }
}

pub fn launch_current_and_exit() -> Result<(), String> {
    let cur = current_dir()?;
    #[cfg(windows)]
    let exe = cur.join("dwarf-control.exe");
    #[cfg(not(windows))]
    let exe = cur.join("dwarf-control");
    if !exe.is_file() {
        return Err("Keine current-Exe zum Starten.".into());
    }
    let mut child = Command::new(&exe);
    child.current_dir(&cur);
    #[cfg(windows)]
    hide_console(&mut child);
    child
        .spawn()
        .map_err(|e| format!("Start fehlgeschlagen: {e}"))?;
    std::process::exit(0);
}
