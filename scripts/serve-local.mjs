#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const { OfflineVault, LAUNCHER_ORIGIN } = require('../src/vault.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const bundleDir = path.join(root, 'web-bundle');
export const contentSecurityPolicy = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";

// Localize only Launcher resources, never permit an external network fallback.
export function localize(text, origin) {
  return text.replaceAll('https://launcher.keychron.com/', `${origin}/`)
    .replaceAll('https://launcher.keychron.cn/', `${origin}/`)
    .replaceAll('https://erpapik.keychron.cn/', `${origin}/offline-telemetry/`)
    .replaceAll('https://statistic.keychron.com/', `${origin}/offline-telemetry/`);
}

export async function createLocalServer({ port = 8899 } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'keychron-offline-'));
  const vault = new OfflineVault({ bundledDir: bundleDir, userDataDir: temp });
  vault.forceOffline = true;
  // No user's auto-updated Electron cache is consulted. All code is pinned here.
  const server = http.createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const headers = { 'Content-Security-Policy': contentSecurityPolicy,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'X-Keychron-Local': 'pinned-offline-v1' };
    const send = (status, type, body) => {
      res.writeHead(status, { ...headers, 'Content-Type': type });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    try {
      if (req.headers.host !== new URL(origin).host) return send(403, 'text/plain', 'Invalid host');
      if (!['GET', 'HEAD', 'POST'].includes(req.method)) return send(405, 'text/plain', 'Method not allowed');
      const url = new URL(req.url, origin);
      const decoded = decodeURIComponent(url.pathname);
      // Reject both URL and platform path traversal before delegating to the vault.
      if (decoded.includes('\\') || decoded.includes('\0') || decoded.split('/').some(p => p === '..' || p.startsWith('.'))) {
        return send(400, 'text/plain', 'Invalid path');
      }
      const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
      const target = path.resolve(bundleDir, rel);
      if (!target.startsWith(`${bundleDir}${path.sep}`)) return send(400, 'text/plain', 'Invalid path');
      if (fs.existsSync(target) && !fs.realpathSync(target).startsWith(`${fs.realpathSync(bundleDir)}${path.sep}`)) {
        return send(403, 'text/plain', 'Symlink outside bundle');
      }
      if (url.pathname.startsWith('/offline-telemetry/')) {
        return url.pathname.endsWith('.js')
          ? send(200, 'application/javascript', '/* telemetry disabled locally */')
          : send(200, 'application/json', '{"code":200,"msg":"offline-noop"}');
      }
      if (req.method === 'POST') return send(405, 'text/plain', 'Offline server is read-only');
      const response = await vault.handleHttpsRequest(new Request(`${LAUNCHER_ORIGIN}${url.pathname}${url.search}`));
      let body = Buffer.from(await response.arrayBuffer());
      const type = response.headers.get('Content-Type') || 'application/octet-stream';
      if (type.includes('javascript') || type.includes('text/css') || type.includes('application/json')) {
        body = Buffer.from(localize(body.toString('utf8'), origin));
      }
      if (type.includes('text/html')) {
        let html = localize(body.toString('utf8'), origin)
          .replace(/<script async src="https:\/\/www\.googletagmanager\.com\/[^\"]+"><\/script>/g, '');
        if (rel === 'index.html' && fs.existsSync(path.join(bundleDir, 'launcher-debug.js'))) {
          html = html.replace('<head>', '<head><script src="/launcher-debug.js"></script>');
        }
        body = Buffer.from(html);
      }
      send(response.status, type, body);
    } catch (error) {
      send(error instanceof URIError ? 400 : 500, 'text/plain', error instanceof URIError ? 'Invalid URL encoding' : 'Local server error');
    }
  });
  server.once('close', () => fs.rmSync(temp, { recursive: true, force: true }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  }).catch(error => { fs.rmSync(temp, { recursive: true, force: true }); throw error; });
  return server;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const portIndex = args.indexOf('--port');
  const port = portIndex < 0 ? 8899 : Number(args[portIndex + 1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port must be between 1 and 65535');
  const server = await createLocalServer({ port });
  const origin = `http://127.0.0.1:${port}`;
  console.log(`Pinned offline Launcher: ${origin}/`);
  console.log(`Keyboard diagnostic: ${origin}/keyboard-diagnostic.html`);
  console.log('Press Control+C to stop. No automatic updates or network fallback.');
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
  if (!args.includes('--no-open') && process.platform === 'darwin') {
    const child = spawn('open', ['-a', 'Google Chrome', `${origin}/`], { stdio: 'inherit' });
    child.on('error', error => console.error(`Open Chrome manually at ${origin}/ (${error.message})`));
  }
}
