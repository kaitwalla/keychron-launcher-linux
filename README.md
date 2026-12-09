# Keychron Launcher for Linux (1:1 Offline-First Native App)

> **Language:** **English** | **[Română (README.ro.md)](README.ro.md)**
>
> **Primary Focus:** Built and optimized primarily for **Arch Linux** & Arch-based distributions (**CachyOS**, EndeavourOS, Manjaro) with a native `PKGBUILD` / `pacman` package, while supporting **all Linux distributions** (Debian, Ubuntu, Fedora, openSUSE, Void, NixOS, etc.) via the universal installer.

A native 1:1 Linux desktop application for **[Keychron Launcher](https://launcher.keychron.com/)** featuring **100% offline execution**, **automatic background syncing** for new official website updates & newly released peripherals, **native Linux WebHID/WebUSB/WebSerial permissions**, and **zero interference with RGB software** (OpenRGB, Nexus, ASUS Aura, etc.).

---

## macOS: pinned Hyper / Meh repair (Launcher V1.5.6)

Run `./start-macos.command` to serve the patched existing Launcher locally and open Chrome. See [the repair guide](docs/hyper-meh-fix.md) for root cause, offline device-cache limits, diagnostics, rollback and hardware validation. Physical behavior still requires keyboard testing.

## Features

- **1:1 Official Keychron Launcher Experience (No `#/unsupported`)**: Runs natively via Chromium/Electron in the `https://launcher.keychron.com/` secure origin with full Wayland, WebHID, WebUSB, and WebSerial support — works even if your default browser is Firefox or Zen.
- **100% Offline-First Architecture**:
  - Bundles the complete offline mirror of `https://launcher.keychron.com/` (`index.html`, all 44 webpack chunks, 253+ assets, fonts, sounds, 35 languages including English & Romanian, 38 keyboard layouts, and device definitions).
  - Serves all cached UI assets and peripheral profiles instantaneously (~7ms) directly from disk without waiting for network connectivity.
  - Telemetry/analytics (`googletagmanager`, `statistic.keychron.com`, `erpapik.keychron.cn`) are cleanly stubbed locally — zero hangs or errors offline.
  - Includes a persistent **Force 100% Offline Mode (No Network)** toggle in the app menu.
- **Automatic Future Device & Driver Sync (Zero Code Changes Required)**:
  - Whenever internet is available, the app checks `https://launcher.keychron.com/` in the background and atomically mirrors any new official website/driver update into `~/.local/share/keychron-launcher-linux/vault/`.
  - Any newly released Keychron, Lemokey, or QMK/VIA peripheral (keyboards, HE magnetic keyboards, mice, 2.4G/8K wireless receivers, trackballs) is automatically recognized, downloaded once while online, and cached permanently for **100% offline** use afterwards.
- **Zero Interference with RGB Apps & Other Programs**:
  - Explicitly blocks non-Keychron RGB controllers & system hardware (`0b05:19af` ASUS AURA LED Controller, HWCX USB displays, Corsair, Razer, MSI, Gigabyte, etc.) from WebHID/WebUSB and `udev` rules.
  - Uses non-exclusive Linux `/dev/hidraw*` via WebHID — never detaches the kernel `usbhid`/`hid-generic` driver and never touches standard typing interfaces (`/dev/input/event*`).
  - Cleanly closes all HID/USB handles on window close (and via **Keychron Launcher → Release HID Handles**) with zero background daemons left behind, so OpenRGB, Nexus, games, and other apps continue working seamlessly.
- **Native Linux `udev` Rules (`70-keychron-launcher.rules`)**:
  - Numbered `70-` so it executes **before** systemd's `73-seat-late.rules`, ensuring `TAG+="uaccess"` properly grants active desktop user `rw` ACLs without root.
  - Covers all current and future Keychron (`3434`), Lemokey (`362d`), QMK (`feed`), Sonix (`320f`, `0c45`), and DFU bootloaders (STM32, Artery, Westberry WB32, XJ, Nations, NXP, Realtek CFU, Nordic/PCA Serial).

---

## Installation

### 1. Arch Linux / CachyOS / EndeavourOS / Manjaro (Recommended — Primary Target)

Download the `.pkg.tar.zst` package from **[Releases](../../releases)** and install natively with `pacman`:

```bash
sudo pacman -U keychron-launcher-linux-*.pkg.tar.zst
```

Or build and install directly from source:

```bash
git clone https://github.com/RaulKong878/keychron-launcher-linux.git
cd keychron-launcher-linux
./install.sh
```

### 2. Universal Linux (Ubuntu, Debian, Fedora, openSUSE, Void, etc.)

Download the universal `.tar.gz` archive from **[Releases](../../releases)** (or clone the repo) and run:

```bash
tar -xzf keychron-launcher-linux-*-linux-universal.tar.gz
cd keychron-launcher-linux
./install.sh --universal
```

This installs the app to `/opt/keychron-launcher-linux`, launcher binary to `/usr/local/bin/keychron-launcher`, desktop entry & official Keychron icon, and `udev` rules to `/etc/udev/rules.d/70-keychron-launcher.rules`.

---

## Usage & Commands

- Launch from your desktop application menu (**Keychron Launcher**) or run `keychron-launcher`.
- **Menu → Keychron Launcher → Force 100% Offline Mode (No Network)**: locks the app to strict offline-only mode (persisted across restarts).
- **Menu → Keychron Launcher → Sync Website & All Peripherals Now**: manually pulls the latest official Keychron Launcher release and caches all connected/known peripherals offline.
- **Menu → Keychron Launcher → Release HID Handles (RGB-Safe Disconnect)**: releases all active HID handles immediately.
- **Uninstall**: run `./uninstall.sh` (or `sudo pacman -Rns keychron-launcher-linux` on Arch Linux).
- **Run tests**: `node tests/verify.mjs`

## License

MIT License — see [LICENSE](LICENSE).
