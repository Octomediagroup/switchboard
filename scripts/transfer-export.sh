#!/bin/bash
# Moves every Switchboard account to another Mac, signed in.
#
# Run this on the OLD Mac:   bash transfer-export.sh
# It creates ~/Switchboard-Transfer.dmg, an AES-256 encrypted disk image with a
# password you choose. Inside: your accounts folder, the app, the Keychain key
# that decrypts your saved logins, and import.sh for the new Mac.
#
# Nothing on this Mac is changed or deleted. Your accounts folder is only read.
set -euo pipefail

DATA="$HOME/Library/Application Support/Switchboard"
APP="/Applications/Switchboard.app"
SERVICE="Switchboard Safe Storage"
OUT="$HOME/Switchboard-Transfer.dmg"

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nStopped: %s\nNothing was changed.\n' "$*" >&2; exit 1; }

[ "$(uname)" = "Darwin" ] || die "run this on the Mac that has your accounts."
[ -d "$DATA" ] || die "no Switchboard accounts folder at: $DATA"
[ -e "$OUT" ] && die "$OUT already exists. Move or delete it first, then run this again."

say "Quitting Switchboard so every login is fully saved to disk"
osascript -e 'quit app "Switchboard"' >/dev/null 2>&1 || true
for _ in $(seq 1 30); do pgrep -x Switchboard >/dev/null || break; sleep 1; done
pgrep -x Switchboard >/dev/null && die "Switchboard is still running. Quit it (Cmd+Q) and run this again."

say "Reading the login encryption key from your Keychain"
echo "    macOS will ask for your Mac password. Type it and click Allow (or Always Allow)."
ACCT=$(security find-generic-password -s "$SERVICE" 2>/dev/null | awk -F'"' '/"acct"<blob>=/{print $4; exit}') || true
SECRET=$(security find-generic-password -s "$SERVICE" -w 2>/dev/null) || true
[ -n "${ACCT:-}" ] && [ -n "${SECRET:-}" ] || die "could not read \"$SERVICE\" from the Keychain. Run again and click Allow when macOS asks."

STAGE=$(mktemp -d "${TMPDIR:-/tmp}/switchboard-transfer.XXXXXX")
cleanup() { rm -rf "$STAGE"; }
trap cleanup EXIT

say "Copying your accounts (the original is not touched)"
ditto "$DATA" "$STAGE/Switchboard"
# Only throwaway caches are left out; they rebuild themselves. Logins are never in them.
find "$STAGE/Switchboard" -type d \( -name "Cache" -o -name "Code Cache" -o -name "GPUCache" \
  -o -name "DawnGraphiteCache" -o -name "DawnWebGPUCache" -o -name "ShaderCache" \) -prune -exec rm -rf {} +
rm -f "$STAGE/Switchboard"/Singleton* 2>/dev/null || true

if [ -d "$APP" ]; then
  say "Copying the app"
  ditto "$APP" "$STAGE/Switchboard.app"
fi

umask 077
printf '%s\n%s\n' "$ACCT" "$SECRET" > "$STAGE/keychain-key.txt"
unset SECRET

cat > "$STAGE/import.sh" <<'INNER'
#!/bin/bash
# Run on the NEW Mac, with Switchboard-Transfer.dmg open:
#   bash "/Volumes/Switchboard Transfer/import.sh"
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
DATA="$HOME/Library/Application Support/Switchboard"
BACKUPS="$HOME/Library/Application Support/Switchboard Backups"
SERVICE="Switchboard Safe Storage"
STAMP=$(date +%Y-%m-%d_%H%M%S)
say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }

[ -d "$SRC/Switchboard" ] && [ -f "$SRC/keychain-key.txt" ] || die "open Switchboard-Transfer.dmg first, then run this from inside it."
ACCT=$(sed -n 1p "$SRC/keychain-key.txt")
SECRET=$(sed -n 2p "$SRC/keychain-key.txt")
[ -n "$ACCT" ] && [ -n "$SECRET" ] || die "the key file in the transfer is empty."

osascript -e 'quit app "Switchboard"' >/dev/null 2>&1 || true
for _ in $(seq 1 30); do pgrep -x Switchboard >/dev/null || break; sleep 1; done
pgrep -x Switchboard >/dev/null && die "quit Switchboard (Cmd+Q) and run this again."

if [ -d "$DATA" ]; then
  say "This Mac already had a Switchboard folder. Moving it aside, not deleting it"
  mkdir -p "$BACKUPS/before-transfer-$STAMP"
  mv "$DATA" "$BACKUPS/before-transfer-$STAMP/Switchboard"
  OLDKEY=$(security find-generic-password -s "$SERVICE" -w 2>/dev/null || true)
  if [ -n "$OLDKEY" ]; then (umask 077; printf '%s\n' "$OLDKEY" > "$BACKUPS/before-transfer-$STAMP/old-keychain-key.txt"); fi
  echo "    Saved to: $BACKUPS/before-transfer-$STAMP"
fi

say "Restoring your accounts"
mkdir -p "$(dirname "$DATA")"
ditto "$SRC/Switchboard" "$DATA"

if [ -d "$SRC/Switchboard.app" ]; then
  say "Installing the app"
  rm -rf /Applications/Switchboard.app
  ditto "$SRC/Switchboard.app" /Applications/Switchboard.app
  xattr -dr com.apple.quarantine /Applications/Switchboard.app 2>/dev/null || true
fi
[ -d /Applications/Switchboard.app ] || die "no Switchboard app on this Mac. Your accounts are restored; install the app, then run this again so the key is added."

say "Adding the login key to this Mac's Keychain"
security add-generic-password -U -a "$ACCT" -s "$SERVICE" -w "$SECRET" -T /Applications/Switchboard.app
unset SECRET

say "Done. Opening Switchboard"
echo "    If macOS asks about \"$SERVICE\", type your Mac password and click Always Allow."
open /Applications/Switchboard.app
INNER
chmod +x "$STAGE/import.sh"

say "Creating the encrypted transfer file"
echo "    Choose a password now. You will need it on the new Mac. It cannot be recovered."
hdiutil create -quiet -encryption AES-256 -srcfolder "$STAGE" -volname "Switchboard Transfer" -format UDZO "$OUT" \
  || die "the encrypted file was not created."

say "Done: $OUT ($(du -h "$OUT" | cut -f1))"
cat <<'NEXT'

Next:
  1. Move Switchboard-Transfer.dmg to the new Mac (AirDrop or a USB drive).
  2. On the new Mac, double-click it and enter your password.
  3. In Terminal there, run:   bash "/Volumes/Switchboard Transfer/import.sh"

Important:
  - Do NOT use "Log out" on any account on this old Mac afterwards. For most services that
    cancels the login on the server, and the new Mac would be logged out too.
  - Don't run Switchboard on both Macs at the same time.
  - This file opens every account. Keep it off cloud drives and delete it once the move works.
NEXT
