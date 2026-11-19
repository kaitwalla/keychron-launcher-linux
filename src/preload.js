"use strict";

const { ipcRenderer } = require("electron");

// ---------------------------------------------------------------------------
// RGB Coexistence Filter for WebHID (OpenRGB / Nexus / SignalRGB compatibility)
// ---------------------------------------------------------------------------
// On Linux, /dev/hidraw broadcasts every incoming HID report from the keyboard
// to all open file descriptors. When OpenRGB / Nexus streams Direct RGB frames
// (e.g. 0xA8 0x0A ... at 60-70 FPS or 0xB2 QMK OpenRGB), those unsolicited RGB
// echoes arrive on Keychron Launcher's HIDDevice and break Keychron's handshake
// (which unconditionally removes its inputreport listener on the first packet).
//
// By tracking commands actually sent by Keychron Launcher via sendReport(), we
// drop foreign unsolicited RGB echo packets (0xA8, 0xB2, 0x07, 0x08, 0x09)
// while passing all Keychron Launcher responses (including its own RGB edits)
// and all keyboard push events (HE travel, layer change, matrix) untouched.
// ---------------------------------------------------------------------------
const FOREIGN_RGB_CMDS = new Set([0xa8, 0xb2, 0x07, 0x08, 0x09]);
const CMD_WINDOW_MS = 1800;

function installWebHidRgbCoexistenceFilter(targetGlobal) {
  const HIDDeviceCtor = targetGlobal && targetGlobal.HIDDevice;
  if (!HIDDeviceCtor || !HIDDeviceCtor.prototype) return false;
  const proto = HIDDeviceCtor.prototype;
  if (proto.__keychronRgbFilterInstalled) return true;
  proto.__keychronRgbFilterInstalled = true;

  const sentCmdMap = new WeakMap(); // device -> Map<key, expireMs>
  const listenerMap = new WeakMap(); // device -> Map<origFn, wrappedFn>
  const onInputMap = new WeakMap(); // device -> { orig, wrapped }

  function getSentMap(dev) {
    let m = sentCmdMap.get(dev);
    if (!m) {
      m = new Map();
      sentCmdMap.set(dev, m);
    }
    return m;
  }

  function recordSentPacket(dev, data) {
    try {
      let bytes;
      if (data instanceof Uint8Array) {
        bytes = data;
      } else if (ArrayBuffer.isView(data)) {
        bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      } else if (data instanceof ArrayBuffer) {
        bytes = new Uint8Array(data);
      } else {
        return;
      }
      if (bytes.length === 0) return;
      const cmd = bytes[0];
      const sub = bytes.length > 1 ? bytes[1] : 0;
      const expire = Date.now() + CMD_WINDOW_MS;
      const m = getSentMap(dev);
      m.set(`cmd:${cmd}`, expire);
      m.set(`pair:${cmd}:${sub}`, expire);
    } catch {
      // Never break sendReport
    }
  }

  function shouldDropForeignRgbReport(dev, ev) {
    try {
      const dv = ev && ev.data;
      if (!dv || dv.byteLength < 1) return false;
      const cmd = dv.getUint8(0);
      if (!FOREIGN_RGB_CMDS.has(cmd)) return false;

      const sub = dv.byteLength > 1 ? dv.getUint8(1) : 0;
      const now = Date.now();
      const m = sentCmdMap.get(dev);
      if (!m) return true;

      // For 0xA8 (KC_RGB), match exact (cmd, subcmd) so OpenRGB's 0xA8 0x0A stream
      // never leaks into Launcher even if Launcher recently queried another 0xA8 subcmd.
      if (cmd === 0xa8) {
        const exp = m.get(`pair:${cmd}:${sub}`) || 0;
        return exp < now;
      }

      const exp = m.get(`cmd:${cmd}`) || 0;
      return exp < now;
    } catch {
      return false;
    }
  }

  const origSendReport = proto.sendReport;
  if (typeof origSendReport === "function") {
    proto.sendReport = function (reportId, data) {
      recordSentPacket(this, data);
      return origSendReport.call(this, reportId, data);
    };
  }

  const origAdd = proto.addEventListener;
  const origRemove = proto.removeEventListener;

  if (typeof origAdd === "function" && typeof origRemove === "function") {
    proto.addEventListener = function (type, listener, options) {
      if (type !== "inputreport" || !listener) {
        return origAdd.call(this, type, listener, options);
      }
      let devListeners = listenerMap.get(this);
      if (!devListeners) {
        devListeners = new Map();
        listenerMap.set(this, devListeners);
      }
      let wrapped = devListeners.get(listener);
      if (!wrapped) {
        const dev = this;
        wrapped = function (ev) {
          if (shouldDropForeignRgbReport(dev, ev)) return;
          if (typeof listener === "function") {
            return listener.call(this, ev);
          }
          if (typeof listener.handleEvent === "function") {
            return listener.handleEvent(ev);
          }
        };
        devListeners.set(listener, wrapped);
      }
      return origAdd.call(this, type, wrapped, options);
    };

    proto.removeEventListener = function (type, listener, options) {
      if (type !== "inputreport" || !listener) {
        return origRemove.call(this, type, listener, options);
      }
      const devListeners = listenerMap.get(this);
      const wrapped = devListeners && devListeners.get(listener);
      if (wrapped) {
        devListeners.delete(listener);
        return origRemove.call(this, type, wrapped, options);
      }
      return origRemove.call(this, type, listener, options);
    };
  }

  const desc = Object.getOwnPropertyDescriptor(proto, "oninputreport");
  if (desc && typeof desc.set === "function") {
    Object.defineProperty(proto, "oninputreport", {
      configurable: true,
      enumerable: desc.enumerable,
      get() {
        const entry = onInputMap.get(this);
        return entry ? entry.orig : null;
      },
      set(fn) {
        if (typeof fn !== "function") {
          onInputMap.delete(this);
          desc.set.call(this, fn);
          return;
        }
        const dev = this;
        const wrapped = function (ev) {
          if (shouldDropForeignRgbReport(dev, ev)) return;
          return fn.call(this, ev);
        };
        onInputMap.set(this, { orig: fn, wrapped });
        desc.set.call(this, wrapped);
      },
    });
  }

  return true;
}

if (typeof window !== "undefined") {
  installWebHidRgbCoexistenceFilter(window);
}

// Ensure clean HID release on app quit or manual "Release HID for RGB Apps" action
// so OpenRGB / Nexus / other RGB software never encounters a held HID handle.
async function releaseAllHidDevices() {
  try {
    if (navigator.hid && typeof navigator.hid.getDevices === "function") {
      const devices = await navigator.hid.getDevices();
      for (const dev of devices) {
        try {
          if (dev.opened) {
            await dev.close();
          }
        } catch {
          // Ignore close errors
        }
      }
    }
  } catch {
    // Ignore errors
  }
  try {
    if (navigator.usb && typeof navigator.usb.getDevices === "function") {
      const usbDevices = await navigator.usb.getDevices();
      for (const dev of usbDevices) {
        try {
          if (dev.opened) {
            await dev.close();
          }
        } catch {
          // Ignore close errors
        }
      }
    }
  } catch {
    // Ignore errors
  }
}

if (ipcRenderer) {
  ipcRenderer.on("keychron:release-hid", async () => {
    await releaseAllHidDevices();
    ipcRenderer.send("keychron:hid-released");
  });
}

// Guard against landing on #/unsupported when WebHID is natively supported
if (typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    if ("hid" in navigator && window.location.hash === "#/unsupported") {
      window.location.hash = "#/not-connect";
    }
  });
}

module.exports = { installWebHidRgbCoexistenceFilter };
