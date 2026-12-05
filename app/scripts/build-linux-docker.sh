#!/usr/bin/env bash
# Build Linux DEB/AppImage with Docker (any host with Docker).
#   bash app/scripts/build-linux-docker.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/release/v1.0.0"
mkdir -p "$OUT"

echo "Repo: $ROOT"
echo "Out:  $OUT"
docker build -f "$ROOT/app/scripts/Dockerfile.linux" -t dwarf-desktop-linux-build "$ROOT"
docker run --rm -v "$OUT:/out" dwarf-desktop-linux-build
ls -la "$OUT"
