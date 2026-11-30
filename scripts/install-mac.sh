#!/usr/bin/env bash
# Builds Switchboard on this Mac and installs it into /Applications.
# Usage:  ./scripts/install-mac.sh
# Your accounts live in ~/Library/Application Support/Switchboard, so
# re-running this to update keeps everyone signed in.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "$(uname)" != "Darwin" ]]; then
  echo "This script is for macOS."
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed."
  echo "Install the LTS version from https://nodejs.org (or run: brew install node), then run this script again."
  exit 1
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if (( NODE_MAJOR < 20 )); then
  echo "Node.js 20 or newer is needed (you have $(node -v)). Update it from https://nodejs.org"
  exit 1
fi

echo "==> Installing build tools (the first run takes a few minutes)..."
npm ci --no-audit --no-fund

echo "==> Building Switchboard..."
rm -rf dist
npm run dist

APP=$(find dist -maxdepth 2 -name "Switchboard.app" -type d | head -1)
if [[ -z "$APP" ]]; then
  echo "The build finished but Switchboard.app was not found in dist/."
  exit 1
fi

if pgrep -x Switchboard >/dev/null 2>&1; then
  echo "==> Quitting the running copy of Switchboard (your accounts stay signed in)..."
  osascript -e 'quit app "Switchboard"' >/dev/null 2>&1 || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    pgrep -x Switchboard >/dev/null 2>&1 || break
    sleep 1
  done
fi

# Safety copy of your accounts before replacing the app. The new version uses
# the same data folder, so this is only a fallback. The two newest copies are kept.
DATA="$HOME/Library/Application Support/Switchboard"
BACKUPS="$HOME/Library/Application Support/Switchboard Backups"
if [[ -d "$DATA" ]]; then
  STAMP=$(date +%Y-%m-%d_%H-%M-%S)
  echo "==> Backing up your accounts to: $BACKUPS/$STAMP"
  mkdir -p "$BACKUPS"
  ditto "$DATA" "$BACKUPS/$STAMP" 2>/dev/null || echo "   (backup skipped a few temporary files, that's fine)"
  { ls -1d "$BACKUPS"/*/ 2>/dev/null || true; } | sort -r | tail -n +3 | while IFS= read -r old; do rm -rf "$old"; done
fi

echo "==> Installing to /Applications..."
rm -rf /Applications/Switchboard.app
ditto "$APP" /Applications/Switchboard.app

echo ""
echo "Done. Opening Switchboard."
echo "If macOS asks about \"Switchboard Safe Storage\", enter your Mac password and click \"Always Allow\"."
echo "That lets the new version read your saved logins."
open /Applications/Switchboard.app
