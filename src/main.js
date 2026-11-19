"use strict";

const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { OfflineVault, LAUNCHER_ORIGIN } = require("./vault");
const {
  isAllowedHidDevice,
  isAllowedUsbDevice,
  vidPidKey,
  PermittedDeviceStore,
} = require("./device-policy");

const APP_ID = "keychron-launcher-linux";
const APP_ROOT = path.resolve(__dirname, "..");
const BUNDLED_WEB_DIR = path.join(APP_ROOT, "web-bundle");
const SYNC_SCRIPT_PATH = path.join(APP_ROOT, "scripts", "sync-website.mjs");
const ICON_PATH = path.join(APP_ROOT, "assets", "keychron-launcher.svg");

// Store persistent cache & permitted devices in XDG_DATA_HOME/keychron-launcher-linux
const XDG_DATA_HOME =
  process.env.XDG_DATA_HOME || path.join(app.getPath("home"), ".local", "share");
const USER_DATA_DIR = path.join(XDG_DATA_HOME, APP_ID);
fs.mkdirSync(USER_DATA_DIR, { recursive: true });
app.setPath("userData", path.join(USER_DATA_DIR, "electron-profile"));
app.setName("Keychron Launcher");

// Single instance lock so only one window holds WebHID handles at a time
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

// Linux / Wayland / WebHID smooth defaults
app.commandLine.appendSwitch("enable-features", "UseOzonePlatform,WebHID,WebUSB,WebSerial");
if (process.env.XDG_SESSION_TYPE === "wayland") {
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
}

const vault = new OfflineVault({
  bundledDir: BUNDLED_WEB_DIR,
  userDataDir: USER_DATA_DIR,
  syncScriptPath: SYNC_SCRIPT_PATH,
});

const permittedStore = new PermittedDeviceStore(
  path.join(USER_DATA_DIR, "permitted-devices.json")
);

let mainWindow = null;
let autoSelectSingleDevice = true;
let isQuitting = false;

function hex4(n) {
  return "0x" + Number(n || 0).toString(16).padStart(4, "0").toUpperCase();
}

function showDevicePicker(parentWin, { title, kind, devices }) {
  return new Promise((resolve) => {
    const picker = new BrowserWindow({
      parent: parentWin || undefined,
      modal: Boolean(parentWin),
      width: 460,
      height: 390,
      resizable: false,
      minimizable: false,
      maximizable: false,
      autoHideMenuBar: true,
      backgroundColor: "#141519",
      title,
      webPreferences: {
        nodeIntegration: true,
        contextIsolation: false,
      },
    });

    let settled = false;
    const finish = (id) => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener("picker:result", onResult);
      if (!picker.isDestroyed()) picker.close();
      resolve(id);
    };

    const onResult = (_ev, id) => finish(id);
    ipcMain.once("picker:result", onResult);
    picker.on("closed", () => finish(null));

    picker.loadFile(path.join(__dirname, "picker.html"));
    picker.webContents.once("did-finish-load", () => {
      picker.webContents.send("picker:data", {
        title,
        devices: devices.map((d) => ({
          id: d.deviceId || d.portId,
          name: d.name || d.productName || d.displayName || "Keychron Device",
          vid: hex4(d.vendorId),
          pid: hex4(d.productId),
          kind,
        })),
      });
    });
  });
}

async function releaseRendererHidDevices() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 600);
    ipcMain.once("keychron:hid-released", () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      mainWindow.webContents.send("keychron:release-hid");
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

function buildMenu() {
  const manifest = vault.getManifest();
  const verStr = manifest?.launcherVersion || "Offline";

  const template = [
    {
      label: "Keychron Launcher",
      submenu: [
        {
          label: `Version: ${verStr} (${vault.forceOffline ? "Offline Only" : "Offline + Auto-Sync"})`,
          enabled: false,
        },
        { type: "separator" },
        {
          label: "Force 100% Offline Mode (No Network)",
          type: "checkbox",
          checked: vault.forceOffline,
          click: (item) => {
            vault.setForceOffline(item.checked);
            buildMenu();
          },
        },
        {
          label: "Auto-Connect Single Matching Device",
          type: "checkbox",
          checked: autoSelectSingleDevice,
          click: (item) => {
            autoSelectSingleDevice = item.checked;
          },
        },
        { type: "separator" },
        {
          label: "Sync Website & All Peripherals Now",
          click: async () => {
            if (vault.forceOffline) {
              dialog.showMessageBox(mainWindow, {
                type: "info",
                title: "Offline Mode Enabled",
                message: "Disable 'Force 100% Offline Mode' first to sync updates from launcher.keychron.com.",
              });
              return;
            }
            const rememberedVpids = [...permittedStore.devices].map((k) => {
              const [v, p] = k.split(":").map((x) => parseInt(x, 16));
              return 65536 * v + p;
            });
            const devRes = await vault.syncDevicesOffline(rememberedVpids, { onLog: console.log });
            const res = await vault.checkAndSyncWebsite({ force: true, onLog: console.log });
            buildMenu();
            if (res.updated) {
              const choice = await dialog.showMessageBox(mainWindow, {
                type: "info",
                title: "Keychron Launcher Updated",
                message: `Synced version ${res.manifest?.launcherVersion || "latest"} and ${devRes.synced.length} peripheral(s) to your local offline vault.`,
                buttons: ["Reload Now", "Later"],
                defaultId: 0,
              });
              if (choice.response === 0 && mainWindow) mainWindow.webContents.reload();
            } else if (res.upToDate) {
              dialog.showMessageBox(mainWindow, {
                type: "info",
                title: "Up to Date",
                message: `Your local offline Keychron Launcher is up to date (${devRes.synced.length} peripheral(s) synced offline).`,
              });
            } else {
              dialog.showMessageBox(mainWindow, {
                type: "warning",
                title: "Sync Skipped (Offline)",
                message: `Could not reach launcher.keychron.com (${res.error || "offline"}). Continuing in full offline mode.`,
              });
            }
          },
        },
        {
          label: "Release HID Handles (RGB-Safe Disconnect)",
          click: async () => {
            await releaseRendererHidDevices();
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.reload();
            }
          },
        },
        { type: "separator" },
        { role: "quit", label: "Quit Keychron Launcher" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function setupHardwarePermissions(ses) {
  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
    if (!requestingOrigin.startsWith(LAUNCHER_ORIGIN)) return false;
    if (["hid", "usb", "serial", "clipboard-read", "clipboard-sanitized-write"].includes(permission)) {
      return true;
    }
    return false;
  });

  ses.setDevicePermissionHandler((details) => {
    if (!details.origin || !details.origin.startsWith(LAUNCHER_ORIGIN)) return false;

    if (details.deviceType === "hid") {
      if (!isAllowedHidDevice(details.device)) return false;
      // Grant access to allowed Keychron/QMK/VIA HID interfaces so getDevices() & auto-reconnect work natively
      return true;
    }

    if (details.deviceType === "usb") {
      return isAllowedUsbDevice(details.device);
    }

    if (details.deviceType === "serial") {
      return true;
    }

    return false;
  });

  // WebHID device selection (filtered strictly to exclude ASUS Aura / OpenRGB / USB Display!)
  ses.on("select-hid-device", async (event, details, callback) => {
    event.preventDefault();
    const candidates = (details.deviceList || []).filter((d) => isAllowedHidDevice(d));
    if (candidates.length === 0) {
      callback("");
      return;
    }

    if (autoSelectSingleDevice && candidates.length === 1) {
      permittedStore.remember(candidates[0]);
      callback(candidates[0].deviceId);
      return;
    }

    const pickedId = await showDevicePicker(mainWindow, {
      title: "Select Keychron HID Device",
      kind: "WebHID",
      devices: candidates,
    });
    if (pickedId) {
      const dev = candidates.find((d) => d.deviceId === pickedId);
      if (dev) permittedStore.remember(dev);
      callback(pickedId);
    } else {
      callback("");
    }
  });

  // WebUSB device selection (DFU firmware flashing)
  ses.on("select-usb-device", async (event, details, callback) => {
    event.preventDefault();
    const candidates = (details.deviceList || []).filter((d) => isAllowedUsbDevice(d));
    if (candidates.length === 0) {
      callback("");
      return;
    }

    if (autoSelectSingleDevice && candidates.length === 1) {
      permittedStore.remember(candidates[0]);
      callback(candidates[0].deviceId);
      return;
    }

    const pickedId = await showDevicePicker(mainWindow, {
      title: "Select DFU / USB Device",
      kind: "WebUSB",
      devices: candidates,
    });
    callback(pickedId || "");
  });

  // WebSerial device selection (PCA serial bootloader)
  ses.on("select-serial-port", async (event, portList, _webContents, callback) => {
    event.preventDefault();
    if (!portList || portList.length === 0) {
      callback("");
      return;
    }
    if (autoSelectSingleDevice && portList.length === 1) {
      callback(portList[0].portId);
      return;
    }
    const pickedId = await showDevicePicker(mainWindow, {
      title: "Select Serial Bootloader Port",
      kind: "WebSerial",
      devices: portList,
    });
    callback(pickedId || "");
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    title: "Keychron Launcher",
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    backgroundColor: "#141519",
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  // Open external documentation / blog links in user's default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      if (!url.startsWith(LAUNCHER_ORIGIN)) {
        shell.openExternal(url);
        return { action: "deny" };
      }
    }
    return { action: "allow" };
  });

  mainWindow.loadURL(`${LAUNCHER_ORIGIN}/`);

  let releasingOnClose = false;
  mainWindow.on("close", (event) => {
    if (releasingOnClose || !mainWindow || mainWindow.isDestroyed()) return;
    releasingOnClose = true;
    event.preventDefault();
    releaseRendererHidDevices().finally(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.destroy();
      }
    });
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on("before-quit", async (event) => {
  if (isQuitting) return;
  isQuitting = true;
  event.preventDefault();
  await releaseRendererHidDevices();
  app.quit();
});

app.on("window-all-closed", () => {
  app.quit();
});

app.whenReady().then(async () => {
  const ses = session.defaultSession;

  // Intercept HTTPS to serve 1:1 full offline mirror + live auto-caching for new devices/firmware
  ses.protocol.handle("https", (request) => vault.handleHttpsRequest(request));

  setupHardwarePermissions(ses);
  buildMenu();
  createWindow();

  // Non-blocking background sync: if online, automatically syncs:
  // 1) Any new website / driver / UI update from launcher.keychron.com into the offline vault
  // 2) All connected & previously seen peripherals (keyboards, mice, receivers, trackballs) for 100% offline use
  setTimeout(async () => {
    const rememberedVpids = [...permittedStore.devices].map((k) => {
      const [v, p] = k.split(":").map((x) => parseInt(x, 16));
      return 65536 * v + p;
    });
    vault.syncDevicesOffline(rememberedVpids, { onLog: (msg) => console.log(msg) }).catch(() => {});

    const res = await vault.checkAndSyncWebsite({
      force: false,
      onLog: (msg) => console.log(msg),
    });
    if (res.updated) {
      buildMenu();
      if (mainWindow && !mainWindow.isDestroyed()) {
        const choice = await dialog.showMessageBox(mainWindow, {
          type: "info",
          title: "Keychron Launcher Update Ready",
          message: `A new Keychron Launcher version (${res.manifest?.launcherVersion || "latest"}) was automatically downloaded to your offline vault.`,
          buttons: ["Reload Now", "Later"],
          defaultId: 0,
        });
        if (choice.response === 0 && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.reload();
        }
      }
    }
  }, 2500);
});
