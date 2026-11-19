"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const LAUNCHER_HOST = "launcher.keychron.com";
const LAUNCHER_ORIGIN = `https://${LAUNCHER_HOST}`;

const TELEMETRY_HOSTS = new Set([
  "www.googletagmanager.com",
  "googletagmanager.com",
  "www.google-analytics.com",
  "google-analytics.com",
  "statistic.keychron.com",
  "erpapik.keychron.cn",
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".eot": "application/vnd.ms-fontobject",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".bin": "application/octet-stream",
  ".hex": "application/octet-stream",
  ".zip": "application/zip",
  ".wasm": "application/wasm",
};

function guessMime(filePath, fallback = "application/octet-stream") {
  const ext = path.extname(filePath).toLowerCase();
  if (MIME_TYPES[ext]) return MIME_TYPES[ext];
  if (filePath.includes("/vapi/") || filePath.startsWith("vapi/")) {
    return "application/json; charset=utf-8";
  }
  return fallback;
}

function sanitizePath(pathname) {
  let rel = decodeURIComponent(pathname || "/").replace(/^\/+/, "");
  if (!rel || rel.endsWith("/")) rel += "index.html";
  const normalized = path.posix.normalize(rel);
  if (normalized.startsWith("..") || normalized.includes("/../")) return null;
  return normalized;
}

class OfflineVault {
  constructor({ bundledDir, userDataDir, syncScriptPath }) {
    this.bundledDir = bundledDir;
    this.userDataDir = userDataDir;
    this.userWebDir = path.join(userDataDir, "vault", "web");
    this.userDynamicDir = path.join(userDataDir, "vault", "dynamic");
    this.settingsPath = path.join(userDataDir, "settings.json");
    this.syncScriptPath = syncScriptPath;
    this.forceOffline = false;
    this.syncInProgress = false;
    this._bgRefreshInFlight = new Set();

    fs.mkdirSync(this.userWebDir, { recursive: true });
    fs.mkdirSync(this.userDynamicDir, { recursive: true });
    this.loadSettings();
  }

  loadSettings() {
    try {
      if (fs.existsSync(this.settingsPath)) {
        const s = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
        if (typeof s.forceOffline === "boolean") {
          this.forceOffline = s.forceOffline;
        }
      }
    } catch {
      // Ignore corrupt settings
    }
  }

  setForceOffline(enabled) {
    this.forceOffline = Boolean(enabled);
    try {
      fs.writeFileSync(
        this.settingsPath,
        JSON.stringify({ forceOffline: this.forceOffline }, null, 2)
      );
    } catch {
      // Ignore write errors
    }
  }

  getActiveWebDir() {
    if (fs.existsSync(path.join(this.userWebDir, "index.html"))) {
      return this.userWebDir;
    }
    return this.bundledDir;
  }

  getManifest() {
    for (const dir of [this.userWebDir, this.bundledDir]) {
      const mf = path.join(dir, "vault-manifest.json");
      if (fs.existsSync(mf)) {
        try {
          return JSON.parse(fs.readFileSync(mf, "utf8"));
        } catch {}
      }
    }
    return null;
  }

  readLocalFile(relPath, { checkDynamicFirst = false } = {}) {
    const searchDirs = checkDynamicFirst
      ? [this.userDynamicDir, this.userWebDir, this.bundledDir]
      : [this.getActiveWebDir(), this.userDynamicDir, this.bundledDir];

    for (const dir of searchDirs) {
      const full = path.join(dir, relPath);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        return { full, buf: fs.readFileSync(full) };
      }
    }
    return null;
  }

  writeDynamicCache(relPath, buf) {
    try {
      const full = path.join(this.userDynamicDir, relPath);
      const tmp = `${full}.tmp.${process.pid}`;
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, full);
    } catch {
      // Ignore cache write errors
    }
  }

  isDynamicDeviceOrFirmwarePath(relPath) {
    return (
      relPath.startsWith("vapi/v2/product/") ||
      relPath.startsWith("vapi/v2/firmware/") ||
      relPath.startsWith("static/device/") ||
      relPath.startsWith("static/upload/")
    );
  }

  async fetchLiveAndCache(urlStr, cacheRelPath, { timeoutMs = 4000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(urlStr, {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36",
        },
      });
      clearTimeout(timer);
      if (!res.ok) return { ok: false, status: res.status };
      const buf = Buffer.from(await res.arrayBuffer());
      const ct = res.headers.get("content-type") || guessMime(cacheRelPath);
      if (
        !cacheRelPath.endsWith(".html") &&
        ct.includes("text/html") &&
        buf.toString("utf8", 0, 200).includes("<title>404</title>")
      ) {
        return { ok: false, status: 404 };
      }
      this.writeDynamicCache(cacheRelPath, buf);
      return { ok: true, status: res.status, buf, contentType: ct };
    } catch {
      clearTimeout(timer);
      return { ok: false, status: 0 };
    }
  }

  triggerBackgroundRefresh(urlStr, cacheKey) {
    if (this.forceOffline || this._bgRefreshInFlight.has(cacheKey)) return;
    this._bgRefreshInFlight.add(cacheKey);
    this.fetchLiveAndCache(urlStr, cacheKey, { timeoutMs: 4000 })
      .catch(() => {})
      .finally(() => this._bgRefreshInFlight.delete(cacheKey));
  }

  async handleHttpsRequest(request) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();

    // 1. Block telemetry / analytics cleanly (zero offline errors or hangs)
    if (TELEMETRY_HOSTS.has(host)) {
      if (url.pathname.endsWith(".js")) {
        return new Response("/* telemetry disabled in offline-first native app */", {
          status: 200,
          headers: { "Content-Type": "application/javascript; charset=utf-8" },
        });
      }
      return new Response(JSON.stringify({ code: 200, msg: "ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    // 2. Offline-first Shopify CDN firmware binaries (cached automatically when downloaded online)
    if (host === "cdn.shopify.com") {
      const cacheKey = path.posix.join("cdn-shopify", sanitizePath(url.pathname) || "file.bin");
      const cached = this.readLocalFile(cacheKey, { checkDynamicFirst: true });
      if (cached) {
        return new Response(cached.buf, {
          status: 200,
          headers: {
            "Content-Type": guessMime(cacheKey),
            "Access-Control-Allow-Origin": "*",
            "X-Keychron-Offline-Vault": "hit",
          },
        });
      }
      if (!this.forceOffline) {
        const live = await this.fetchLiveAndCache(request.url, cacheKey, { timeoutMs: 30000 });
        if (live.ok) {
          return new Response(live.buf, {
            status: 200,
            headers: {
              "Content-Type": live.contentType,
              "Access-Control-Allow-Origin": "*",
            },
          });
        }
      }
      return new Response("Offline: firmware binary not yet cached locally", { status: 503 });
    }

    // 3. External HTTPS hosts
    if (host !== LAUNCHER_HOST && host !== "launcher.keychron.cn") {
      if (this.forceOffline) {
        return new Response("Offline Mode Active", { status: 503 });
      }
      try {
        return await fetch(request);
      } catch {
        return new Response("Offline", { status: 503 });
      }
    }

    // 4. Handle https://launcher.keychron.com/* (100% OFFLINE-FIRST!)
    const relPath = sanitizePath(url.pathname);
    if (!relPath) {
      return new Response("Bad Request", { status: 400 });
    }

    // Non-GET requests (e.g., feedback/notify POST)
    if (request.method !== "GET" && request.method !== "HEAD") {
      if (this.forceOffline) {
        return new Response(JSON.stringify({ code: 200, msg: "offline-noop" }), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }
      try {
        return await fetch(request);
      } catch {
        return new Response(JSON.stringify({ code: 200, msg: "offline-fallback" }), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }
    }

    // 4a. Dynamic Device / Firmware endpoints:
    // TRUE 100% OFFLINE-FIRST: serve from local vault in 0ms if cached (+ silent background refresh when online),
    // and auto-fetch + cache on-the-fly when a brand-new uncached device is plugged in online!
    if (this.isDynamicDeviceOrFirmwarePath(relPath)) {
      const cacheKey = url.search
        ? `${relPath}__q_${Buffer.from(url.search).toString("hex").slice(0, 24)}`
        : relPath;

      const cached = this.readLocalFile(cacheKey, { checkDynamicFirst: true });
      if (cached) {
        // Serve immediately in 0ms (100% offline-safe!), silently refresh in background if online
        this.triggerBackgroundRefresh(request.url, cacheKey);
        return new Response(cached.buf, {
          status: 200,
          headers: {
            "Content-Type": guessMime(relPath),
            "Cache-Control": "no-store",
            "X-Keychron-Offline-Vault": "hit",
          },
        });
      }

      if (!this.forceOffline) {
        const live = await this.fetchLiveAndCache(request.url, cacheKey, { timeoutMs: 4000 });
        if (live.ok) {
          return new Response(live.buf, {
            status: 200,
            headers: {
              "Content-Type": live.contentType,
              "Cache-Control": "no-store",
            },
          });
        }
      }

      // Graceful offline fallback for optional battery curve API
      if (relPath === "vapi/v2/firmware/power") {
        return new Response(JSON.stringify({ code: 200, msg: "offline", data: { power: [] } }), {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        });
      }

      return new Response(
        JSON.stringify({ code: 404, msg: "Device definition not cached offline yet" }),
        {
          status: 404,
          headers: { "Content-Type": "application/json; charset=utf-8" },
        }
      );
    }

    // 4b. Static App Shell, JS, CSS, Chunks, Assets, i18n, Layouts, Version: 100% Offline-First (0ms!)
    const local = this.readLocalFile(relPath);
    if (local) {
      return new Response(local.buf, {
        status: 200,
        headers: {
          "Content-Type": guessMime(relPath),
          "Cache-Control": "no-cache",
          "X-Keychron-Offline-Vault": "hit",
        },
      });
    }

    // Not in local bundle yet: fetch live & cache if online
    if (!this.forceOffline) {
      const live = await this.fetchLiveAndCache(request.url, relPath, { timeoutMs: 5000 });
      if (live.ok) {
        return new Response(live.buf, {
          status: 200,
          headers: {
            "Content-Type": live.contentType,
            "Cache-Control": "no-cache",
          },
        });
      }
    }

    return new Response("Not Found", { status: 404 });
  }

  async checkAndSyncWebsite({ force = false, onLog = () => {} } = {}) {
    if (this.forceOffline || this.syncInProgress) {
      return { updated: false, skipped: true };
    }
    this.syncInProgress = true;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const headRes = await fetch(LAUNCHER_ORIGIN + "/", {
        method: "HEAD",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!headRes.ok) return { updated: false, offline: true };

      const remoteEtag = headRes.headers.get("etag") || "";
      const remoteLastMod = headRes.headers.get("last-modified") || "";
      const currentManifest = this.getManifest();

      if (
        !force &&
        currentManifest &&
        ((remoteEtag && currentManifest.etag === remoteEtag) ||
          (!remoteEtag && remoteLastMod && currentManifest.lastModified === remoteLastMod))
      ) {
        onLog("[AutoSync] Local offline vault is already up to date.");
        return { updated: false, upToDate: true, manifest: currentManifest };
      }

      onLog("[AutoSync] New Keychron Launcher website version detected! Syncing offline vault...");
      const stagingDir = path.join(this.userDataDir, "vault", `staging-${Date.now()}`);
      const mod = await import(pathToFileURL(this.syncScriptPath).href);
      const manifest = await mod.syncWebsite(stagingDir, { log: onLog });

      // Atomic swap into userWebDir
      const backupDir = path.join(this.userDataDir, "vault", `web-prev-${Date.now()}`);
      if (fs.existsSync(this.userWebDir)) {
        fs.renameSync(this.userWebDir, backupDir);
      }
      fs.renameSync(stagingDir, this.userWebDir);
      fs.rmSync(backupDir, { recursive: true, force: true });

      onLog(`[AutoSync] Offline vault updated to ${manifest.launcherVersion}!`);
      return { updated: true, manifest };
    } catch (err) {
      onLog(`[AutoSync] Offline or sync failed: ${err.message}`);
      return { updated: false, error: err.message };
    } finally {
      this.syncInProgress = false;
    }
  }

  async syncDevicesOffline(extraVpids = [], { onLog = () => {} } = {}) {
    if (this.forceOffline) return { synced: [] };
    const vpids = new Set(extraVpids.filter((v) => Number.isFinite(v) && v > 0));

    // Auto-discover all currently connected Keychron / Lemokey / QMK USB peripherals from sysfs
    const knownVendors = new Set([0x3434, 0x362d, 0xfeed, 0x320f, 0x0c45, 0x3553, 0x3727]);
    try {
      const usbRoot = "/sys/bus/usb/devices";
      if (fs.existsSync(usbRoot)) {
        for (const entry of fs.readdirSync(usbRoot)) {
          const vPath = path.join(usbRoot, entry, "idVendor");
          const pPath = path.join(usbRoot, entry, "idProduct");
          if (fs.existsSync(vPath) && fs.existsSync(pPath)) {
            const vid = parseInt(fs.readFileSync(vPath, "utf8").trim(), 16);
            const pid = parseInt(fs.readFileSync(pPath, "utf8").trim(), 16);
            if (knownVendors.has(vid) && !Number.isNaN(pid)) {
              vpids.add(65536 * vid + pid);
            }
          }
        }
      }
    } catch {
      // Ignore sysfs errors
    }

    const synced = [];
    for (const vpid of vpids) {
      const endpoints = [
        `vapi/v2/product/${vpid}`,
        `vapi/v2/firmware/${vpid}`,
        `static/device/${vpid}/json/v3.json`,
      ];
      let anyOk = false;
      const texts = [];
      for (const ep of endpoints) {
        const res = await this.fetchLiveAndCache(`${LAUNCHER_ORIGIN}/${ep}`, ep, { timeoutMs: 4000 });
        if (res.ok) {
          anyOk = true;
          texts.push(res.buf.toString("utf8"));
        }
      }
      if (!anyOk) {
        const v2 = await this.fetchLiveAndCache(
          `${LAUNCHER_ORIGIN}/static/device/${vpid}/json/v2.json`,
          `static/device/${vpid}/json/v2.json`,
          { timeoutMs: 4000 }
        );
        if (v2.ok) {
          anyOk = true;
          texts.push(v2.buf.toString("utf8"));
        }
      }
      if (anyOk) {
        synced.push(vpid);
        // Cache any cover / background images referenced by this peripheral
        for (const txt of texts) {
          for (const m of txt.matchAll(/"((?:upload\/|device\/)[^"]+\.(?:png|jpg|jpeg|svg|webp))"/gi)) {
            const imgRel = "static/" + m[1].replace(/^upload\//, "");
            await this.fetchLiveAndCache(`${LAUNCHER_ORIGIN}/${imgRel}`, imgRel, { timeoutMs: 5000 });
          }
        }
        onLog(`[AutoSync] Cached peripheral VPID ${vpid} for 100% offline use.`);
      }
    }
    return { synced };
  }
}

module.exports = { OfflineVault, LAUNCHER_ORIGIN, LAUNCHER_HOST };
