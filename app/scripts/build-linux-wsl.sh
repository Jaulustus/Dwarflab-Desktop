#!/usr/bin/env bash
# Wird von build-linux-wsl.ps1 in WSL aufgerufen (Repo-Root = cwd/..)
set -euo pipefail
cd "$(dirname "$0")/.."
export DEBIAN_FRONTEND=noninteractive

echo "==> apt deps"
sudo apt-get update -qq
sudo apt-get install -y -qq \
  build-essential curl wget file libssl-dev \
  libgtk-3-dev librsvg2-dev patchelf libxdo-dev \
  libayatana-appindicator3-dev \
  || true

# webkit: 4.1 (Ubuntu 24.04) oder Fallback 4.0
if ! dpkg -s libwebkit2gtk-4.1-dev >/dev/null 2>&1; then
  sudo apt-get install -y -qq libwebkit2gtk-4.1-dev \
    || sudo apt-get install -y -qq libwebkit2gtk-4.0-dev
else
  sudo apt-get install -y -qq libwebkit2gtk-4.1-dev
fi

if ! command -v node >/dev/null 2>&1; then
  echo "==> Node 20"
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y -qq nodejs
fi

if ! command -v rustc >/dev/null 2>&1; then
  echo "==> Rust"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
fi
# shellcheck disable=SC1091
source "$HOME/.cargo/env" 2>/dev/null || true
export PATH="$HOME/.cargo/bin:$PATH"

echo "==> npm + build"
npm install
npm run typecheck
node scripts/bump-version.mjs --set 1.0.0
npm run build

mkdir -p ../release/v1.0.0
cp -v src-tauri/target/release/bundle/deb/*.deb ../release/v1.0.0/ 2>/dev/null || true
cp -v src-tauri/target/release/bundle/appimage/*.AppImage ../release/v1.0.0/ 2>/dev/null || true
echo "==> release/v1.0.0"
ls -la ../release/v1.0.0/
