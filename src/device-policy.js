"use strict";

const fs = require("node:fs");
const path = require("node:path");

// Explicitly blocked non-Keychron RGB controllers & system peripherals
// Ensures Keychron Launcher NEVER probes, opens, or interferes with OpenRGB / Nexus / motherboard RGB / USB displays.
const BLOCKED_RGB_AND_SYSTEM_VENDORS = new Set([
  0x0b05, // ASUS (AURA LED Controller 0b05:19af, motherboards)
  0x0145, // HWCX USB Display (System Monitoring)
  0x12b7, // XKW USB Display
  0x1c57, // XKW USB Display
  0x2c65, // XKW USB Display
  0x1b1c, // Corsair (iCUE / DRAM / AIO)
  0x1532, // Razer
  0x046d, // Logitech
  0x1038, // SteelSeries
  0x0db0, // MSI Mystic Light
  0x048d, // ITE / Gigabyte RGB Fusion
  0x26ce, // ASRock Polychrome
  0x1e71, // NZXT
  0x1462, // MSI
  0x03f0, // HP / HyperX audio/peripherals
  0x3151, // Third-party Yichip mouse
]);

// Known Keychron, Lemokey, QMK, and Bootloader/DFU Vendor IDs
const KNOWN_LAUNCHER_VENDORS = new Set([
  0x3434, // Keychron (all keyboards, mice, receivers, HE, 8K, future models)
  0x362d, // Lemokey (all current & future models)
  0xfeed, // QMK / VIA standard
  0x34b7, // XJ HID Bootloader
  0x19f5, // Nations N32 HID Bootloader
  0x0483, // STMicroelectronics STM32 DFU
  0x2e3c, // Artery AT32 DFU
  0x342d, // Westberry WB32 DFU
  0x1fc9, // NXP LPC5516 Bootloader
  0x15a2, // Freescale/NXP Bootloader
  0x320f, // Sonix
  0x0c45, // Microdia / Sonix
  0x03eb, // Atmel DFU
  0x1eaf, // Maple DFU
  0x1c11, // Input Club / QMK
  0x3553, // QMK/Keychron compatible
  0x3727, // Keychron/compatible
]);

// Specific Realtek CFU dongle PID (0x0bda:0x4762) used by Keychron Launcher
const SPECIFIC_ALLOWED_VID_PIDS = new Set(["0bda:4762"]);

// Usage pages used by Keychron Launcher WebHID protocol
const LAUNCHER_HID_USAGE_PAIRS = new Set([
  (0xff60 << 16) | 0x61, // QMK/VIA Raw HID (65376 / 97)
  (0x008c << 16) | 0x01, // Keychron Wireless / Bluetooth DFU (140 / 1)
  (0xffc1 << 16) | 0x01, // Keychron Mouse / Receiver (65473 / 1)
  (0xff0a << 16) | 0x01, // Keychron 8K / Nordic Mouse (65290 / 1)
  (0xff00 << 16) | 0x01, // Keychron / NXP / XJ HID Bootloader (65280 / 1)
]);

function hex4(n) {
  return Number(n || 0).toString(16).padStart(4, "0").toLowerCase();
}

function vidPidKey(vendorId, productId) {
  return `${hex4(vendorId)}:${hex4(productId)}`;
}

function isBlockedDevice(device) {
  if (!device) return true;
  const vid = Number(device.vendorId);
  if (BLOCKED_RGB_AND_SYSTEM_VENDORS.has(vid)) return true;

  // Never allow ASUS AURA usage page 0xFF72 or standard keyboard/mouse typing interfaces alone
  if (Array.isArray(device.collections) && device.collections.length > 0) {
    const hasAura = device.collections.some((c) => c.usagePage === 0xff72);
    if (hasAura) return true;
  }
  return false;
}

function hasLauncherHidUsage(device) {
  if (!device || !Array.isArray(device.collections)) return false;
  return device.collections.some((c) => {
    const pair = ((c.usagePage & 0xffff) << 16) | (c.usage & 0xffff);
    return LAUNCHER_HID_USAGE_PAIRS.has(pair);
  });
}

function isAllowedHidDevice(device) {
  if (isBlockedDevice(device)) return false;
  const vid = Number(device.vendorId);
  const pid = Number(device.productId);
  if (SPECIFIC_ALLOWED_VID_PIDS.has(vidPidKey(vid, pid))) return true;

  // Allow any Keychron/Lemokey/QMK/Bootloader VID (including future PIDs automatically)
  if (KNOWN_LAUNCHER_VENDORS.has(vid)) {
    // If collections are reported, prefer launcher usage pages OR bootloader names
    if (Array.isArray(device.collections) && device.collections.length > 0) {
      if (hasLauncherHidUsage(device)) return true;
      if (/DFU|Bootloader|Boot ROM|XJ|Nations|OTA/i.test(device.name || device.productName || "")) {
        return true;
      }
      // Reject pure keyboard/mouse typing collection (0x01/0x06 or 0x01/0x02) when collections exist
      const onlyStandardInput = device.collections.every(
        (c) => c.usagePage === 0x01 || c.usagePage === 0x0c || c.usagePage === 0x07
      );
      return !onlyStandardInput;
    }
    return true;
  }

  // Future-proof: any brand-new non-blocked keyboard/mouse exposing VIA Raw HID (0xFF60:0x61)
  // or Keychron Launcher usage pages is automatically recognized!
  return hasLauncherHidUsage(device);
}

function isAllowedUsbDevice(device) {
  if (isBlockedDevice(device)) return false;
  const vid = Number(device.vendorId);
  const pid = Number(device.productId);
  if (KNOWN_LAUNCHER_VENDORS.has(vid)) return true;
  if (SPECIFIC_ALLOWED_VID_PIDS.has(vidPidKey(vid, pid))) return true;
  if (/STM|WB|DFU|Bootloader|Keychron|Lemokey|OTA/i.test(device.productName || device.name || "")) {
    return true;
  }
  return false;
}

class PermittedDeviceStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.devices = new Set();
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const data = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
        if (Array.isArray(data.allowed)) {
          for (const k of data.allowed) this.devices.add(k);
        }
      }
    } catch {
      // Ignore corrupt file
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(
        this.filePath,
        JSON.stringify({ allowed: [...this.devices].sort() }, null, 2)
      );
    } catch {
      // Ignore write error
    }
  }

  remember(device) {
    if (!device || device.vendorId == null || device.productId == null) return;
    const key = vidPidKey(device.vendorId, device.productId);
    if (!this.devices.has(key)) {
      this.devices.add(key);
      this.save();
    }
  }

  isRemembered(device) {
    if (!device || device.vendorId == null || device.productId == null) return false;
    return this.devices.has(vidPidKey(device.vendorId, device.productId));
  }
}

module.exports = {
  BLOCKED_RGB_AND_SYSTEM_VENDORS,
  KNOWN_LAUNCHER_VENDORS,
  isBlockedDevice,
  isAllowedHidDevice,
  isAllowedUsbDevice,
  hasLauncherHidUsage,
  vidPidKey,
  PermittedDeviceStore,
};
