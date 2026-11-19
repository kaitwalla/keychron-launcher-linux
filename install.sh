#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

MODE="auto"
for arg in "$@"; do
  case "$arg" in
    --arch) MODE="arch" ;;
    --universal) MODE="universal" ;;
    -h|--help)
      cat <<EOF
Usage: ./install.sh [--arch | --universal]
  --arch       Build and install native Arch Linux / CachyOS package via makepkg + pacman
  --universal  Install to /opt/keychron-launcher-linux for any Linux distribution
EOF
      exit 0
      ;;
  esac
done

if [[ ! -f "$SCRIPT_DIR/web-bundle/index.html" ]]; then
  echo "==> Mirroring https://launcher.keychron.com/ into offline web-bundle..."
  node "$SCRIPT_DIR/scripts/sync-website.mjs" "$SCRIPT_DIR/web-bundle"
fi

echo "==> Running verification tests..."
node "$SCRIPT_DIR/tests/verify.mjs"

if [[ "$MODE" == "auto" ]]; then
  if command -v pacman >/dev/null 2>&1 && command -v makepkg >/dev/null 2>&1 && [[ -f "$SCRIPT_DIR/PKGBUILD" ]]; then
    MODE="arch"
  else
    MODE="universal"
  fi
fi

if [[ "$MODE" == "arch" ]]; then
  echo "==> Arch Linux / CachyOS detected — building native pacman package..."
  rm -f "$SCRIPT_DIR"/keychron-launcher-linux-*.pkg.tar.*
  makepkg -f --noconfirm
  rm -rf "$SCRIPT_DIR/pkg"
  PKG_FILE="$(ls -1 "$SCRIPT_DIR"/keychron-launcher-linux-*.pkg.tar.* | head -n 1)"
  echo "==> Installing $PKG_FILE via pacman..."
  sudo pacman -U --noconfirm "$PKG_FILE"
else
  echo "==> Installing Keychron Launcher (Universal Linux mode -> /opt/keychron-launcher-linux)..."
  sudo install -dm755 /opt/keychron-launcher-linux
  sudo cp -r --no-preserve=ownership "$SCRIPT_DIR/package.json" "$SCRIPT_DIR/src" "$SCRIPT_DIR/scripts" "$SCRIPT_DIR/assets" "$SCRIPT_DIR/web-bundle" /opt/keychron-launcher-linux/
  sudo install -Dm755 "$SCRIPT_DIR/bin/keychron-launcher" /usr/local/bin/keychron-launcher
  sudo sed 's|Exec=/usr/bin/keychron-launcher|Exec=/usr/local/bin/keychron-launcher|' "$SCRIPT_DIR/keychron-launcher.desktop" | sudo tee /usr/share/applications/keychron-launcher.desktop >/dev/null
  sudo install -Dm644 "$SCRIPT_DIR/assets/keychron-launcher.svg" /usr/share/icons/hicolor/scalable/apps/keychron-launcher.svg
  sudo install -Dm644 "$SCRIPT_DIR/udev/70-keychron-launcher.rules" /etc/udev/rules.d/70-keychron-launcher.rules

  if ! command -v electron44 >/dev/null 2>&1 && ! command -v electron >/dev/null 2>&1; then
    if command -v npm >/dev/null 2>&1; then
      echo "==> No system Electron found — installing local Electron runtime in /opt/keychron-launcher-linux..."
      sudo npm --prefix /opt/keychron-launcher-linux install --no-save electron || true
    else
      echo "WARN: Please install Electron (or npm) so 'keychron-launcher' can run."
    fi
  fi

  sudo udevadm control --reload-rules || true
  sudo udevadm trigger --subsystem-match=hidraw --subsystem-match=usb --subsystem-match=tty || true
  command -v update-desktop-database >/dev/null 2>&1 && sudo update-desktop-database -q /usr/share/applications || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && sudo gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi

echo ""
echo "Installation complete! Launch via your application menu ('Keychron Launcher') or run: keychron-launcher"
