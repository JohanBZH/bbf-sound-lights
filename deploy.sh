#!/usr/bin/env bash
# Build the Linux .deb package and install it locally.
set -euo pipefail

usage() {
  cat <<EOF
Usage: ./deploy.sh [--version <version>]

  -v, --version <version>  Version to build: x.y.z, or patch, minor, major to bump the
                           current one. Written to package.json and package-lock.json.
                           Without it, the version in package.json is rebuilt as is.
  -h, --help               Show this help.
EOF
}

new_version=""
while [ $# -gt 0 ]; do
  case "$1" in
    -v | --version)
      if [ $# -lt 2 ]; then
        usage >&2
        exit 1
      fi
      new_version="$2"
      shift 2
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

cd "$(dirname "${BASH_SOURCE[0]}")"

if [ -n "$new_version" ]; then
  echo "==> Setting version ($new_version)"
  # package.json stays the single source of truth: electron-builder names and stamps the
  # package from it, and app.getVersion() reads it at runtime. Committing and tagging the
  # bump is left to the caller. --allow-same-version keeps a re-run with the same value
  # from failing.
  npm version "$new_version" --no-git-tag-version --allow-same-version
fi
version=$(node -p "require('./package.json').version")

echo "==> Building Linux package $version (npm run build:linux)"
npm run build:linux

# Match the exact version rather than the newest file: dist/ keeps one .deb per version.
deb_path=$(ls dist/bbf-sound-lights_"$version"_*.deb)
# apt only treats this as a local file (vs. a "pkgname/release" pin) if the path
# starts with ./ or /, so make it absolute.
deb_path=$(realpath "$deb_path")

echo "==> Installing $deb_path"
# A higher version upgrades the installed package in place, and --reinstall covers a rebuild
# of the same version. A lower version is refused, as apt needs --allow-downgrades for that.
sudo apt install -y --reinstall "$deb_path"

echo "==> Done. Installed: $deb_path"
