# Keychron Launcher pentru Linux (Aplicație Nativă 1:1 Offline-First)

> **Limbă:** **[English (README.md)](README.md)** | **Română**
>
> **Focus Principal:** Concepută și optimizată în special pentru **Arch Linux** și distribuțiile bazate pe Arch (**CachyOS**, EndeavourOS, Manjaro) cu pachet nativ `PKGBUILD` / `pacman`, dar compatibilă cu **orice distribuție Linux** (Ubuntu, Debian, Fedora, openSUSE, Void, NixOS etc.) prin scriptul universal de instalare.

Aplicație desktop nativă 1:1 pentru Linux bazată pe **[Keychron Launcher](https://launcher.keychron.com/)**, cu funcționare **100% offline**, **auto-sincronizare automată** pentru versiuni și periferice noi de pe site-ul oficial, **permisiuni native Linux WebHID/WebUSB/WebSerial** și **zero interferență cu aplicațiile RGB** (OpenRGB, Nexus, ASUS Aura etc.).

---

## Caracteristici principale

- **Conversie nativă 1:1 a versiunii web (fără `#/unsupported`)**: rulează nativ prin Chromium/Electron în originea securizată `https://launcher.keychron.com/` cu suport complet Wayland, WebHID, WebUSB și WebSerial — funcționează chiar dacă browserul tău implicit este Firefox sau Zen.
- **Arhitectură 100% Offline-First**:
  - Include local întreaga oglindă offline a site-ului `https://launcher.keychron.com/` (`index.html`, toate cele 44 de chunk-uri webpack, 253+ resurse, fonturi, sunete, 35 de limbi inclusiv **Română**, 38 de layout-uri și definiții de dispozitive).
  - Servește instant (~7ms) de pe disk toate fișierele UI și profilurile perifericelor, fără să aștepte conexiunea la internet.
  - Telemetria (`googletagmanager`, `statistic.keychron.com`, `erpapik.keychron.cn`) este blocată curat local — zero erori sau blocaje offline.
  - Include opțiunea persistentă **Force 100% Offline Mode (No Network)** direct din meniul aplicației.
- **Detectare și actualizare automată pentru periferice & drivere noi (fără modificări în aplicație)**:
  - Când ai internet, aplicația verifică automat în fundal `https://launcher.keychron.com/` și actualizează atomic seiful offline din `~/.local/share/keychron-launcher-linux/vault/`.
  - Orice periferic nou Keychron, Lemokey sau QMK/VIA (tastaturi mecanice/HE magnetice, mouse-uri, receivere wireless 2.4G/8K, trackball-uri) este recunoscut automat, descărcat o singură dată când ești online și salvat permanent pentru utilizare **100% offline**.
- **Zero interferență cu aplicațiile RGB și cu celelalte programe**:
  - Blochează explicit controllerele RGB și perifericele non-Keychron (`0b05:19af` ASUS AURA LED Controller, ecrane USB HWCX, Corsair, Razer, MSI, Gigabyte etc.) din WebHID/WebUSB și din regulile `udev`.
  - Folosește `/dev/hidraw*` ne-exclusiv prin WebHID — nu detașează niciodată driverul `usbhid`/`hid-generic` și nu atinge interfața de tastare (`/dev/input/event*`).
  - Eliberează curat toate handle-urile HID/USB la închidere (și din **Keychron Launcher → Release HID Handles**) fără procese în fundal, astfel încât tastatura și aplicațiile RGB (OpenRGB, Nexus, jocuri etc.) funcționează fără probleme.
- **Reguli `udev` native Linux (`70-keychron-launcher.rules`)**:
  - Numerotate cu `70-` pentru a rula **înainte** de `73-seat-late.rules` din systemd, astfel încât `TAG+="uaccess"` aplică corect permisiunile ACL utilizatorului activ fără `root`.
  - Acoperă toate dispozitivele prezente și viitoare Keychron (`3434`), Lemokey (`362d`), QMK (`feed`), Sonix (`320f`, `0c45`) și toate bootloaderele DFU (STM32, Artery, WB32, XJ, Nations, NXP, Realtek CFU, Serial).

---

## Instalare

### 1. Arch Linux / CachyOS / EndeavourOS / Manjaro (Recomandat — Ținta Principală)

Descarcă pachetul `.pkg.tar.zst` din secțiunea **[Releases](../../releases)** și instalează-l nativ cu `pacman`:

```bash
sudo pacman -U keychron-launcher-linux-*.pkg.tar.zst
```

Sau compilează și instalează direct din sursă:

```bash
git clone https://github.com/RaulKong878/keychron-launcher-linux.git
cd keychron-launcher-linux
./install.sh
```

### 2. Orice altă distribuție Linux (Ubuntu, Debian, Fedora, openSUSE, Void etc.)

Descarcă arhiva universală `.tar.gz` din **[Releases](../../releases)** (sau clonează repo-ul) și rulează:

```bash
tar -xzf keychron-launcher-linux-*-linux-universal.tar.gz
cd keychron-launcher-linux
./install.sh --universal
```

Instalează aplicația în `/opt/keychron-launcher-linux`, executabilul în `/usr/local/bin/keychron-launcher`, scurtătura cu logo-ul oficial Keychron în meniu și regulile `udev` în `/etc/udev/rules.d/70-keychron-launcher.rules`.

---

## Utilizare & Comenzi utile

- Pornește aplicația din meniul sistemului (**Keychron Launcher**) sau din terminal cu `keychron-launcher`.
- **Meniu → Keychron Launcher → Force 100% Offline Mode (No Network)**: blochează complet orice acces la rețea (setare persistentă).
- **Meniu → Keychron Launcher → Sync Website & All Peripherals Now**: sincronizează manual cea mai nouă versiune de pe site-ul oficial și toate perifericele conectate/cunoscute pentru uz offline.
- **Meniu → Keychron Launcher → Release HID Handles (RGB-Safe Disconnect)**: eliberează imediat conexiunile HID pentru aplicațiile RGB.
- **Dezinstalare**: `./uninstall.sh` (sau `sudo pacman -Rns keychron-launcher-linux` pe Arch Linux).
- **Teste automate**: `node tests/verify.mjs`

## Licență

MIT License — vezi [LICENSE](LICENSE).
