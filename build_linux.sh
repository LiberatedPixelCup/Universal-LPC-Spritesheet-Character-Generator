#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR="$PROJECT_DIR/build"
PYTHON="${PYTHON:-python3}"
APP_NAME="lpc"
APP_ALIAS="LPC-Spritesheet-Character-Generator"

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "This script must run on Linux." >&2
  exit 1
fi

for command in npm "$PYTHON"; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Required executable not found: $command" >&2
    exit 1
  fi
done

if ! "$PYTHON" -c 'import gi; gi.require_version("Gtk", "3.0"); gi.require_version("WebKit2", "4.1"); from gi.repository import Gtk, WebKit2' 2>/dev/null; then
  echo "GTK3 and WebKit2GTK 4.1 Python bindings are required to build the Linux app." >&2
  echo "On Ubuntu/Debian, install python3-gi, python3-gi-cairo, gir1.2-gtk-3.0, and gir1.2-webkit2-4.1." >&2
  exit 1
fi

mkdir -p "$BUILD_DIR"
BUILD_TMP="$(mktemp -d "$BUILD_DIR/.linux-build.XXXXXX")"
trap 'rm -rf -- "$BUILD_TMP"' EXIT

npm run build
DESKTOP_ICON_DIR="$BUILD_TMP/icons" npm run desktop:icons

VENV_DIR="$BUILD_TMP/venv"
"$PYTHON" -m venv --system-site-packages "$VENV_DIR"
VENV_PYTHON="$VENV_DIR/bin/python"
"$VENV_PYTHON" -m pip install --upgrade pip
"$VENV_PYTHON" -m pip install -r "$PROJECT_DIR/requirements.txt" pyinstaller

"$VENV_PYTHON" -m PyInstaller \
  --noconfirm \
  --clean \
  --onefile \
  --name "$APP_NAME" \
  --distpath "$BUILD_DIR" \
  --workpath "$BUILD_TMP/work" \
  --specpath "$BUILD_TMP" \
  --add-data "$PROJECT_DIR/dist:dist" \
  --add-data "$BUILD_TMP/icons/app.png:assets" \
  --collect-all webview \
  --exclude-module PyQt5 \
  --exclude-module PyQt6 \
  --exclude-module PySide2 \
  --exclude-module PySide6 \
  --exclude-module qtpy \
  --hidden-import gi.repository.Gtk \
  --hidden-import gi.repository.WebKit2 \
  "$PROJECT_DIR/desktop_app.py"

OUTPUT="$BUILD_DIR/$APP_NAME"
if [[ ! -x "$OUTPUT" ]]; then
  echo "PyInstaller did not create the expected executable: $OUTPUT" >&2
  exit 1
fi

LAUNCHER="$BUILD_DIR/$APP_NAME"
ln -sfn -- "$APP_NAME" "$BUILD_DIR/$APP_ALIAS"

printf 'Linux executable created: %s\n' "$OUTPUT"
printf 'Descriptive alias: %s\n' "$BUILD_DIR/$APP_ALIAS"
