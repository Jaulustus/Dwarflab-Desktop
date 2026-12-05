# Baut Linux DEB/AppImage über WSL (Ubuntu) — von Windows:
#   powershell -ExecutionPolicy Bypass -File app\scripts\build-linux-wsl.ps1
# Voraussetzung: WSL-User darf sudo ohne Passwort (sonst hängt apt), z.B.:
#   wsl -d Ubuntu-24.04 -- bash -lc "echo \"\$USER ALL=(ALL) NOPASSWD:ALL\" | sudo tee /etc/sudoers.d/nopasswd"
# Alternativ: GitHub Actions (.github/workflows/linux-release.yml) — kein sudo lokal nötig.
$ErrorActionPreference = 'Stop'
$repoWin = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$distro = 'Ubuntu-24.04'

Write-Host "Repo: $repoWin"
$wslPath = (wsl -d $distro -- wslpath -a "$repoWin").Trim()
Write-Host "WSL:  $wslPath"
Write-Host "Starte Build (kann 20–40 Min dauern beim ersten Mal)…"

wsl -d $distro -- bash "$wslPath/app/scripts/build-linux-wsl.sh"
if ($LASTEXITCODE -ne 0) { throw "WSL-Build fehlgeschlagen (Exit $LASTEXITCODE)" }
Write-Host "Fertig. Siehe release\v1.0.0\"
