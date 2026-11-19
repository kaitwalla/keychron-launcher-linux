#!/usr/bin/env node
/**
 * Keychron Launcher 1:1 Offline Mirror & Sync Script
 * Downloads the complete web app (HTML, JS, CSS, webpack chunks, assets, fonts,
 * i18n, keyboard layouts, API snapshots, and connected device definitions)
 * from https://launcher.keychron.com/ into a target directory.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = "https://launcher.keychron.com/";

export function sanitizeRelPath(rel) {
  let clean = rel.replace(/^https?:\/\/[^/]+\//, "");
  clean = clean.split("?")[0].split("#")[0];
  clean = clean.replace(/^\/+/, "");
  return clean;
}

async function fetchWithRetry(url, retries = 3) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36",
        },
      });
      clearTimeout(timer);
      return res;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

async function downloadFile(baseUrl, relPath, outDir, { optional = false } = {}) {
  const clean = sanitizeRelPath(relPath);
  if (!clean || clean.includes("..")) return { ok: false, relPath: clean, status: 0 };
  const url = relPath.startsWith("http") ? relPath : new URL(clean, baseUrl).href;
  const dest = path.join(outDir, clean);

  try {
    const res = await fetchWithRetry(url, optional ? 2 : 3);
    if (!res.ok) {
      return { ok: false, relPath: clean, status: res.status };
    }
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer());
    // Guard against nginx HTML 404 fallback pages masquerading as JS/CSS/JSON/images
    if (
      !clean.endsWith(".html") &&
      ct.includes("text/html") &&
      buf.toString("utf8", 0, 200).includes("<title>404</title>")
    ) {
      return { ok: false, relPath: clean, status: 404 };
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    return { ok: true, relPath: clean, status: res.status, size: buf.length, buf, headers: res.headers };
  } catch (e) {
    return { ok: false, relPath: clean, error: String(e) };
  }
}

async function runPool(items, concurrency, fn) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

function detectConnectedKeychronVpids() {
  const vpids = new Set();
  const knownVendors = new Set([0x3434, 0x362d, 0xfeed]);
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
  return [...vpids];
}

function extractCssUrls(cssText, cssRelPath) {
  const urls = new Set();
  const cssDir = path.posix.dirname(cssRelPath);
  for (const m of cssText.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) {
    const raw = m[2].trim();
    if (!raw || raw.startsWith("data:") || raw.startsWith("#") || raw.startsWith("http")) continue;
    if (raw.startsWith("/")) {
      urls.add(sanitizeRelPath(raw));
    } else {
      const joined = path.posix.normalize(cssDir === "." ? raw : path.posix.join(cssDir, raw));
      urls.add(sanitizeRelPath(joined));
    }
  }
  return [...urls];
}

function expandKnownDynamicAssets() {
  const extra = new Set([
    "favicon.ico",
    "assets/firmware/keyboard-guide.svg",
    "assets/firmware/keyboard-guide-light.svg",
    "assets/firmware/no-firmware.svg",
    "assets/firmware/no-firmware-light.svg",
    "assets/keyboard/record-start.svg",
    "assets/keyboard/record-start-light.svg",
    "assets/keyboard/record-stop.svg",
    "assets/keyboard/record-stop-light.svg",
    "assets/mouse/radio/check.svg",
    "assets/mouse/radio/check-light.svg",
    "assets/slider/thumb-vertical.svg",
    "assets/slider/thumb-vertical-light.svg",
    "assets/slider/bubble.svg",
    "assets/slider/bubble-light.svg",
    "assets/slider/bubble-error.svg",
    "assets/tooltip/guide-arrow.svg",
    "assets/tooltip/guide-arrow-light.svg",
    "assets/tooltip/guide-arrow-dark.svg",
    "assets/help.svg",
    "assets/menu/disconnect.svg",
    "assets/menu/receiver2.svg",
    "assets/menu/receiver2-dark.svg",
    "assets/keyboard/plus.svg",
    "assets/keyboard/en.png",
    "assets/keyboard/en-light.png",
    "assets/keyboard/en-active.png",
    "assets/keyboard/en-light-active.png",
    "assets/keyboard/keycap.png",
    "assets/keyboard/keycap-light.png",
    "assets/keyboard/space.png",
    "assets/keyboard/space-light.png",
    "assets/keyboard/tab.png",
    "assets/keyboard/tab-light.png",
    "assets/keyboard/enter.png",
    "assets/keyboard/enter-light.png",
    "assets/keyboard/rotate.png",
    "assets/keyboard/rotate-light.png",
    "assets/keyLight/mixRgb.png",
    "assets/keyLight/mixRgb-light.png",
    "assets/keyLight/perKeyRgb.png",
    "assets/keyLight/perKeyRgb-light.png",
    "assets/keyLight/capsLock.png",
    "assets/keyLight/capsLock-light.png",
    "assets/keyLight/numLock.png",
    "assets/keyLight/numLock-light.png",
    "assets/keyLight/scrollLock.png",
    "assets/keyLight/scrollLock-light.png",
    "assets/keyLight/4. Cycle All.png",
    "assets/keyLight/5. Cycle Left Right.png",
    "assets/mouse/he-scalc-dark.svg",
    "assets/mouse/he-scalc-light.svg",
    "assets/mouse/dark-mouse-battery.svg",
    "assets/mouse/dark-mouse-battery-charge.svg",
    "assets/mouse/light-mouse-battery.svg",
    "assets/mouse/light-mouse-battery-charge.svg",
    "assets/keyboard/assist/Index_QS_Dark.png",
    "assets/keyboard/assist/Index_QS_Light.png",
    "assets/keyboard/assist/Index_QS.png",
    "assets/keyboard/assist/Index_QS-dark.png",
    "assets/keyboard/assist/Index_QS-light.png",
  ]);

  // Mouse wheel & flatwise variants
  for (const theme of ["dark", "light"]) {
    for (const dir of ["up", "down", "pressed", "left", "right", "up-down", "right-left"]) {
      extra.add(`assets/mouse/${theme}-mouse-wheel-${dir}.svg`);
    }
    extra.add(`assets/mouse/flatwise/${theme}-mouse.svg`);
    extra.add(`assets/mouse/flatwise/${theme}-mouse-highlight.svg`);
    for (const side of ["left", "right"]) {
      extra.add(`assets/mouse/flatwise/${theme}-mouse-${side}-highlight.svg`);
      extra.add(`assets/mouse/flatwise/${theme}-mouse-distinguish-${side}.svg`);
      extra.add(`assets/mouse/flatwise/${theme}-mouse-distinguish-${side}-highlight.svg`);
    }
  }

  // Magnet / HE axis & snap tap icons
  for (const axisType of ["purple", "red", "blue", "yellow", "green", "black", "silver", "white", "orange", "pink", "jade"]) {
    extra.add(`assets/keyboard/magnet/axis/${axisType}/axis.png`);
    for (let i = 1; i <= 4; i++) {
      extra.add(`assets/keyboard/magnet/axis/${axisType}/axis${i}.png`);
    }
  }
  for (let i = 1; i <= 8; i++) {
    extra.add(`assets/keyboard/magnet/a${i}.png`);
    extra.add(`assets/keyboard/magnet/lkp${i}.png`);
    extra.add(`assets/keyboard/magnet/ap${i}.png`);
    extra.add(`assets/keyboard/magnet/cm${i}.png`);
  }
  for (const n of [9, 10, 11, 12]) {
    extra.add(`assets/joystick/${n}.png`);
    extra.add(`assets/joystick/${n}-light.png`);
    extra.add(`assets/joystick/${n}-dark.png`);
  }

  return [...extra];
}

export async function syncWebsite(outDir, { log = console.log, extraVpids = [] } = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  log(`[Sync] Fetching index.html from ${BASE_URL}...`);

  const idxRes = await downloadFile(BASE_URL, "index.html", outDir);
  if (!idxRes.ok) {
    throw new Error(`Failed to fetch index.html: ${idxRes.status || idxRes.error}`);
  }
  const indexHtml = idxRes.buf.toString("utf8");
  const etag = idxRes.headers.get("etag") || "";
  const lastModified = idxRes.headers.get("last-modified") || "";

  // 1. Parse scripts & stylesheets from index.html
  const coreFiles = new Set();
  for (const m of indexHtml.matchAll(/<script[^>]+src="([^"]+)"/g)) {
    if (!m[1].startsWith("http")) coreFiles.add(sanitizeRelPath(m[1]));
  }
  for (const m of indexHtml.matchAll(/<link[^>]+href="([^"]+)"/g)) {
    if (!m[1].startsWith("http")) coreFiles.add(sanitizeRelPath(m[1]));
  }

  log(`[Sync] Downloading ${coreFiles.size} core bundles/stylesheets...`);
  const coreResults = await runPool([...coreFiles], 8, (f) => downloadFile(BASE_URL, f, outDir));
  const downloadedTexts = [];
  const cssAssets = new Set();

  let runtimeText = "";
  let mainText = "";

  for (const r of coreResults) {
    if (!r.ok) {
      log(`[Sync] WARN core file failed: ${r.relPath} (${r.status || r.error})`);
      continue;
    }
    const text = r.buf.toString("utf8");
    if (r.relPath.endsWith(".css")) {
      for (const u of extractCssUrls(text, r.relPath)) cssAssets.add(u);
    } else if (r.relPath.endsWith(".js")) {
      downloadedTexts.push(text);
      if (r.relPath.startsWith("runtime.")) runtimeText = text;
      if (r.relPath.startsWith("main.")) mainText = text;
    }
  }

  // 2. Extract all lazy webpack chunks from runtime.*.js
  const chunkFiles = [];
  if (runtimeText) {
    const mapMatch = runtimeText.match(/\{[0-9]+:"[0-9a-f]+"(?:,[0-9]+:"[0-9a-f]+")*\}/);
    if (mapMatch) {
      const commonMatch = runtimeText.match(/(\d+)===e\?"common":e/);
      const commonId = commonMatch ? commonMatch[1] : "76";
      for (const entry of mapMatch[0].matchAll(/(\d+):"([0-9a-f]+)"/g)) {
        const [, id, hash] = entry;
        const name = id === commonId ? "common" : id;
        chunkFiles.push(`${name}.${hash}.js`);
      }
    }
  }

  log(`[Sync] Downloading ${chunkFiles.length} webpack lazy chunks...`);
  const chunkResults = await runPool(chunkFiles, 10, (f) => downloadFile(BASE_URL, f, outDir));
  let chunksOk = 0;
  for (const r of chunkResults) {
    if (r.ok) {
      chunksOk++;
      downloadedTexts.push(r.buf.toString("utf8"));
    } else {
      log(`[Sync] WARN chunk failed: ${r.relPath}`);
    }
  }

  // 3. Collect all literal asset paths across JS/CSS + known dynamic variants
  const assetSet = new Set([...cssAssets, ...expandKnownDynamicAssets()]);
  for (const txt of downloadedTexts) {
    for (const m of txt.matchAll(/["'`]\/?(assets\/[a-zA-Z0-9_\-\/.]+)["'`]/g)) {
      const p = m[1];
      if (!p.endsWith("/") && p.includes(".")) assetSet.add(p);
    }
    for (const m of txt.matchAll(/url\(\s*['"]?\/?(assets\/[^'")\s]+)['"]?\s*\)/g)) {
      assetSet.add(sanitizeRelPath(m[1]));
    }
  }

  log(`[Sync] Downloading ${assetSet.size} static assets (images, SVGs, fonts, sounds, bins)...`);
  const assetResults = await runPool([...assetSet], 12, (f) =>
    downloadFile(BASE_URL, f, outDir, { optional: true })
  );
  const assetsOk = assetResults.filter((r) => r.ok).length;

  // 4. Download API snapshots: version, layouts
  log(`[Sync] Downloading API snapshots (version, layouts)...`);
  const verRes = await downloadFile(BASE_URL, "vapi/v2/version", outDir);
  const layRes = await downloadFile(BASE_URL, "vapi/v2/layouts", outDir);

  let launcherVersion = "unknown";
  if (verRes.ok) {
    try {
      launcherVersion = JSON.parse(verRes.buf.toString("utf8"))?.data?.version || "unknown";
    } catch {}
  }

  // 5. Extract & download all i18n language packs
  const langs = new Set(["en-US", "ro-RO", "zh-CN", "de-DE", "fr-FR", "es-ES"]);
  for (const m of mainText.matchAll(/value:"([a-z]{2}[-_][A-Z]{2})"/g)) {
    langs.add(m[1]);
  }
  log(`[Sync] Downloading ${langs.size} i18n language packs...`);
  const i18nResults = await runPool([...langs], 8, (lang) =>
    downloadFile(BASE_URL, `static/i18n/${lang}.json`, outDir, { optional: true })
  );
  const i18nOk = i18nResults.filter((r) => r.ok).length;

  // 6. Extract & download all keyboard layout JSONs
  const layoutNames = new Set();
  for (const m of mainText.matchAll(/layout:"(keycode-[a-zA-Z0-9_-]+)"/g)) {
    layoutNames.add(m[1]);
  }
  if (layRes.ok) {
    try {
      const layJson = JSON.parse(layRes.buf.toString("utf8"));
      for (const item of layJson?.data || []) {
        if (item.layout) {
          layoutNames.add(`keycode-${item.layout}-win`);
          layoutNames.add(`keycode-${item.layout}-mac`);
        }
      }
    } catch {}
  }
  log(`[Sync] Downloading ${layoutNames.size} keyboard layout JSONs...`);
  const layoutResults = await runPool([...layoutNames], 8, (name) =>
    downloadFile(BASE_URL, `static/layouts/${name}.json`, outDir, { optional: true })
  );
  const layoutsOk = layoutResults.filter((r) => r.ok).length;

  // 7. Pre-cache connected Keychron devices (e.g. Keychron J2 HE 8K = 875824150) + any requested VPIDs
  const vpids = new Set([...detectConnectedKeychronVpids(), ...extraVpids]);
  const cachedDevices = [];
  for (const vpid of vpids) {
    log(`[Sync] Pre-caching device VPID ${vpid}...`);
    const pRes = await downloadFile(BASE_URL, `vapi/v2/product/${vpid}`, outDir, { optional: true });
    const fRes = await downloadFile(BASE_URL, `vapi/v2/firmware/${vpid}`, outDir, { optional: true });
    const v3Res = await downloadFile(BASE_URL, `static/device/${vpid}/json/v3.json`, outDir, { optional: true });
    const v2Res = v3Res.ok
      ? { ok: false }
      : await downloadFile(BASE_URL, `static/device/${vpid}/json/v2.json`, outDir, { optional: true });

    if (pRes.ok || v3Res.ok || v2Res.ok) {
      cachedDevices.push(vpid);
      // Download any cover/bg images referenced in product or device json
      const imgs = new Set();
      for (const r of [pRes, v3Res, v2Res]) {
        if (!r.ok) continue;
        const txt = r.buf.toString("utf8");
        for (const m of txt.matchAll(/"((?:upload\/|device\/)[^"]+\.(?:png|jpg|jpeg|svg|webp))"/gi)) {
          imgs.add("static/" + m[1].replace(/^upload\//, ""));
        }
      }
      if (imgs.size > 0) {
        await runPool([...imgs], 4, (img) => downloadFile(BASE_URL, img, outDir, { optional: true }));
      }
    }
  }

  const manifest = {
    source: BASE_URL,
    syncedAt: new Date().toISOString(),
    etag,
    lastModified,
    launcherVersion,
    stats: {
      core: coreResults.filter((r) => r.ok).length,
      chunks: chunksOk,
      assets: assetsOk,
      i18n: i18nOk,
      layouts: layoutsOk,
      cachedDevices,
    },
  };
  fs.writeFileSync(path.join(outDir, "vault-manifest.json"), JSON.stringify(manifest, null, 2));
  log(`[Sync] Complete! Launcher ${launcherVersion} — ${chunksOk} chunks, ${assetsOk} assets, ${i18nOk} locales, ${layoutsOk} layouts, ${cachedDevices.length} devices cached.`);
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const targetDir = process.argv[2] || path.resolve(__dirname, "..", "web-bundle");
  syncWebsite(targetDir).catch((err) => {
    console.error("[Sync] FATAL:", err);
    process.exit(1);
  });
}
