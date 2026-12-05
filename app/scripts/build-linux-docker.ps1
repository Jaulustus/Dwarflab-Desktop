# Baut Linux DEB/AppImage per Docker Desktop — von Windows:
#   powershell -ExecutionPolicy Bypass -File app\scripts\build-linux-docker.ps1
# Voraussetzung: Docker Desktop läuft.
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$out = Join-Path $repo 'release\v1.0.0'
New-Item -ItemType Directory -Force -Path $out | Out-Null

Write-Host "Repo: $repo"
Write-Host "Out:  $out"
Write-Host "Docker image bauen (erster Lauf kann 20–40 Min dauern)…"

docker build -f "$repo\app\scripts\Dockerfile.linux" -t dwarf-desktop-linux-build "$repo"
if ($LASTEXITCODE -ne 0) { throw "docker build fehlgeschlagen" }

# Windows-Pfad → Docker-Volume (vorwärtsgerichtete Slashes)
$vol = ($out -replace '\\', '/')
docker run --rm -v "${vol}:/out" dwarf-desktop-linux-build
if ($LASTEXITCODE -ne 0) { throw "docker run fehlgeschlagen" }

Write-Host "Fertig. Siehe release\v1.0.0\"
Get-ChildItem $out | Format-Table Name, Length
