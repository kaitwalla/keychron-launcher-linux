#!/usr/bin/env bash
set -euo pipefail

if command -v pacman >/dev/null 2>&1 && pacman -Qi keychron-launcher-linux >/dev/null 2>&1; then
  sudo pacman -Rns --noconfirm keychron-launcher-linux
else
  sudo rm -rf /opt/keychron-launcher-linux
  sudo rm -f /usr/local/bin/keychron-launcher \
    /usr/share/applications/keychron-launcher.desktop \
    /usr/share/icons/hicolor/scalable/apps/keychron-launcher.svg \
    /etc/udev/rules.d/70-keychron-launcher.rules
  sudo udevadm control --reload-rules || true
  sudo udevadm trigger --subsystem-match=hidraw --subsystem-match=usb --subsystem-match=tty || true
  command -v update-desktop-database >/dev/null 2>&1 && sudo update-desktop-database -q /usr/share/applications || true
fi

echo "Uninstalled keychron-launcher-linux cleanly."
