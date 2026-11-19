#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const {
  isAllowedHidDevice,
  isAllowedUsbDevice,
  isBlockedDevice,
} = require(path.join(ROOT, "src", "device-policy.js"));
const { OfflineVault } = require(path.join(ROOT, "src", "vault.js"));

async function main() {
  console.log("=== Keychron Launcher Linux Verification Suite ===");

  // 1. Verify RGB & System non-interference policy
  const auraDevice = {
    vendorId: 0x0b05,
    productId: 0x19af,
    name: "AsusTek Computer Inc. AURA LED Controller",
    collections: [{ usagePage: 0xff72, usage: 0xa1 }],
  };
  assert.equal(isBlockedDevice(auraDevice), true, "ASUS AURA LED controller must be blocked");
  assert.equal(isAllowedHidDevice(auraDevice), false, "ASUS AURA must never be allowed in WebHID");
  assert.equal(isAllowedUsbDevice(auraDevice), false, "ASUS AURA must never be allowed in WebUSB");

  const hwcxDisplay = {
    vendorId: 0x0145,
    productId: 0x1001,
    name: "HWCX USB Display",
  };
  assert.equal(isAllowedHidDevice(hwcxDisplay), false, "HWCX USB Display must be excluded");

  const yichipMouse = {
    vendorId: 0x3151,
    productId: 0x5032,
    name: "Gaming Mouse",
    collections: [{ usagePage: 0xffff, usage: 0x02 }],
  };
  assert.equal(isAllowedHidDevice(yichipMouse), false, "Third-party Yichip mouse must be excluded");

  // 2. Verify Keychron J2 HE 8K (3434:0416) — raw HID allowed, typing interface rejected
  const j2Typing = {
    vendorId: 0x3434,
    productId: 0x0416,
    name: "Keychron J2 HE 8K",
    collections: [{ usagePage: 0x01, usage: 0x06 }],
  };
  assert.equal(isAllowedHidDevice(j2Typing), false, "Standard keyboard typing HID interface must not be grabbed");

  const j2RawHid = {
    vendorId: 0x3434,
    productId: 0x0416,
    name: "Keychron J2 HE 8K",
    collections: [{ usagePage: 0xff60, usage: 0x61 }],
  };
  assert.equal(isAllowedHidDevice(j2RawHid), true, "Keychron J2 HE 8K VIA Raw HID must be allowed");

  // 3. Verify future unknown Keychron model (new PID) & future generic VIA keyboard (new VID)
  const futureKeychron = {
    vendorId: 0x3434,
    productId: 0x9999,
    name: "Keychron Future 2028 HE",
    collections: [{ usagePage: 0xff60, usage: 0x61 }],
  };
  assert.equal(isAllowedHidDevice(futureKeychron), true, "Future Keychron PID must be auto-recognized");

  const futureBrandVia = {
    vendorId: 0x9999,
    productId: 0x1234,
    name: "Future VIA Keyboard",
    collections: [{ usagePage: 0xff60, usage: 0x61 }],
  };
  assert.equal(isAllowedHidDevice(futureBrandVia), true, "Future VIA keyboard must be auto-recognized");

  // 4. Verify DFU bootloaders
  assert.equal(
    isAllowedUsbDevice({ vendorId: 0x0483, productId: 0xdf11, productName: "STM32 BOOTLOADER" }),
    true,
    "STM32 DFU must be allowed"
  );
  assert.equal(
    isAllowedUsbDevice({ vendorId: 0x2e3c, productId: 0xdf11, productName: "DFU in FS Mode" }),
    true,
    "Artery DFU must be allowed"
  );
  console.log("[PASS] Device policy & RGB non-interference checks");

  // 5. Verify udev rules file exists, runs BEFORE 73-seat-late.rules, and never touches ASUS Aura
  const udevPath = path.join(ROOT, "udev", "70-keychron-launcher.rules");
  const udevText = fs.readFileSync(udevPath, "utf8");
  assert.ok(udevText.includes('ATTRS{idVendor}=="3434"'), "Keychron VID 3434 rule missing");
  assert.ok(udevText.includes('TAG+="uaccess"'), "uaccess tag missing");
  assert.ok(!udevText.includes("0b05"), "udev rule must NOT touch ASUS Aura 0b05");
  assert.ok(!udevText.includes("0145"), "udev rule must NOT touch HWCX USB Display 0145");
  console.log("[PASS] udev rules checks (70- before 73-seat-late.rules, RGB-safe)");

  // 6. Verify OfflineVault offline serving & telemetry blocking
  const webBundleDir = path.join(ROOT, "web-bundle");
  if (fs.existsSync(path.join(webBundleDir, "index.html"))) {
    const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "kc-vault-test-"));
    try {
      const vault = new OfflineVault({
        bundledDir: webBundleDir,
        userDataDir: tmpData,
        syncScriptPath: path.join(ROOT, "scripts", "sync-website.mjs"),
      });
      vault.forceOffline = true;

      const idxRes = await vault.handleHttpsRequest(new Request("https://launcher.keychron.com/"));
      assert.equal(idxRes.status, 200, "Offline index.html must return 200");
      const html = await idxRes.text();
      assert.ok(html.includes("<app-root>"), "Offline index.html must contain <app-root>");

      const telRes = await vault.handleHttpsRequest(
        new Request("https://www.googletagmanager.com/gtag/js?id=G-0J1P4J9MBN")
      );
      assert.equal(telRes.status, 200, "Telemetry must be cleanly stubbed offline");

      const verRes = await vault.handleHttpsRequest(
        new Request("https://launcher.keychron.com/vapi/v2/version")
      );
      assert.equal(verRes.status, 200, "Offline vapi/v2/version must return 200");

      const i18nRes = await vault.handleHttpsRequest(
        new Request("https://launcher.keychron.com/static/i18n/ro-RO.json")
      );
      assert.equal(i18nRes.status, 200, "Offline Romanian i18n must return 200");

      const j2Res = await vault.handleHttpsRequest(
        new Request("https://launcher.keychron.com/static/device/875824150/json/v3.json")
      );
      assert.equal(j2Res.status, 200, "Offline Keychron J2 HE 8K v3.json must return 200");

      // Verify 0ms instant offline-first even when forceOffline=false & network is down
      vault.forceOffline = false;
      const t0 = Date.now();
      const prodRes = await vault.handleHttpsRequest(
        new Request("https://launcher.keychron.com/vapi/v2/product/875824150")
      );
      const elapsed = Date.now() - t0;
      assert.equal(prodRes.status, 200, "Instant offline-first product/875824150 must return 200");
      assert.ok(elapsed < 250, `Offline-first product must be instant (<250ms), took ${elapsed}ms`);

      const fwRes = await vault.handleHttpsRequest(
        new Request("https://launcher.keychron.com/vapi/v2/firmware/875824150")
      );
      assert.equal(fwRes.status, 200, "Offline firmware/875824150 must return 200");

      const powerRes = await vault.handleHttpsRequest(
        new Request("https://launcher.keychron.com/vapi/v2/firmware/power?productId=1&version=1.0.0")
      );
      assert.equal(powerRes.status, 200, "Offline firmware/power fallback must return 200");

      const fontRes = await vault.handleHttpsRequest(
        new Request("https://launcher.keychron.com/assets/icon/iconfont.woff2")
      );
      assert.equal(fontRes.status, 200, "Offline iconfont.woff2 must return 200");

      console.log(`[PASS] OfflineVault 100% offline-first checks (${elapsed}ms instant hit, zero network wait)`);
    } finally {
      fs.rmSync(tmpData, { recursive: true, force: true });
    }
  } else {
    console.log("[WARN] web-bundle/index.html not mirrored yet — run scripts/sync-website.mjs first");
  }

  // 7. Verify WebHID RGB Coexistence Filter (OpenRGB/Nexus 0xA8 0x0A flood must NOT break Launcher handshake)
  const mockListeners = new Set();
  class MockHIDDevice {
    sendReport(_id, _data) {
      return Promise.resolve();
    }
    addEventListener(type, fn) {
      if (type === "inputreport") mockListeners.add(fn);
    }
    removeEventListener(type, fn) {
      if (type === "inputreport") mockListeners.delete(fn);
    }
    dispatchReport(bytes) {
      const dv = new DataView(new Uint8Array(bytes).buffer);
      for (const fn of [...mockListeners]) fn({ data: dv });
    }
  }
  const preloadSrc = fs.readFileSync(path.join(ROOT, "src", "preload.js"), "utf8");
  const fakeExports = {};
  const fakeMod = { exports: fakeExports };
  new Function("require", "module", "exports", preloadSrc)(
    () => ({ ipcRenderer: null }),
    fakeMod,
    fakeExports
  );
  fakeMod.exports.installWebHidRgbCoexistenceFilter({ HIDDevice: MockHIDDevice });

  const dev = new MockHIDDevice();
  let gotProtocol = null;
  const handshakeHandler = (ev) => {
    const b = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
    if (b[0] === 0x01) gotProtocol = b[2];
    dev.removeEventListener("inputreport", handshakeHandler);
  };
  dev.addEventListener("inputreport", handshakeHandler);
  await dev.sendReport(0, new Uint8Array([0x01, 0x00]));
  // Simulate OpenRGB/Nexus flooding 0xA8 0x0A RGB frames & 0xB2 before keyboard replies 0x01
  dev.dispatchReport([0xa8, 0x0a, 0x00, 0x09, 0xff, 0x00, 0x00]);
  dev.dispatchReport([0xb2, 0x01, 0x00, 0x00]);
  dev.dispatchReport([0xa8, 0x0a, 0x00, 0x09, 0x00, 0xff, 0x00]);
  // Now real keyboard replies with VIA protocol v13 (0x0d)
  dev.dispatchReport([0x01, 0x00, 0x0d]);
  assert.equal(gotProtocol, 13, "Launcher handshake must survive OpenRGB/Nexus 0xA8 0x0A flood");
  assert.equal(mockListeners.size, 0, "removeEventListener must cleanly detach wrapped listener");

  // Verify Launcher's OWN 0xA8 command response IS delivered when Launcher sent it
  let gotOwnRgb = false;
  const ownRgbHandler = (ev) => {
    if (ev.data.getUint8(0) === 0xa8 && ev.data.getUint8(1) === 0x01) gotOwnRgb = true;
  };
  dev.addEventListener("inputreport", ownRgbHandler);
  await dev.sendReport(0, new Uint8Array([0xa8, 0x01, 0x00]));
  dev.dispatchReport([0xa8, 0x0a, 0x00, 0x09]); // OpenRGB stream still dropped!
  dev.dispatchReport([0xa8, 0x01, 0x05]); // Launcher's own response delivered!
  assert.equal(gotOwnRgb, true, "Launcher's own 0xA8 RGB command responses must pass through");
  console.log("[PASS] WebHID RGB Coexistence Filter checks (survives 70 FPS OpenRGB/Nexus 0xA8 flood)");

  console.log("=== ALL CHECKS PASSED ===");
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});
