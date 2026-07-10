#!/usr/bin/env bash
# Build the Linux .deb package and install it locally.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

echo "==> Building Linux package (npm run build:linux)"
npm run build:linux

deb_path=$(ls -t dist/*.deb | head -1)
if [ -z "$deb_path" ]; then
  echo "No .deb file found in dist/ after build" >&2
  exit 1
fi
# apt only treats this as a local file (vs. a "pkgname/release" pin) if the path
# starts with ./ or /, so make it absolute.
deb_path=$(realpath "$deb_path")

echo "==> Installing $deb_path"
sudo apt install -y --reinstall "$deb_path"

echo "==> Done. Installed: $deb_path"
