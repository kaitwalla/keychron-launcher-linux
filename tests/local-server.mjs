import assert from 'node:assert/strict';
import http from 'node:http';
import { createLocalServer, localize } from '../scripts/serve-local.mjs';

const server = await createLocalServer({ port: 0 });
const base = `http://127.0.0.1:${server.address().port}`;
try {
  const index = await fetch(base);
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-security-policy'), /connect-src 'self'/);
  assert.match(index.headers.get('content-security-policy'), /worker-src 'none'/);
  assert.doesNotMatch(await index.text(), /<script async src="https:\/\/www.googletagmanager/);
  const diagnostic = await fetch(`${base}/keyboard-diagnostic.html`);
  assert.equal(diagnostic.status, 200);
  assert.match(await diagnostic.text(), /FOCUS_LOST/);
  const telemetry = await fetch(`${base}/offline-telemetry/script.js`);
  assert.equal(telemetry.status, 200);
  assert.match(telemetry.headers.get('content-type'), /javascript/);
  const missing = await fetch(`${base}/static/device/999999/json/v3.json`);
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /not cached/);
  const cached = await fetch(`${base}/static/device/875824150/json/v3.json`);
  assert.equal(cached.status, 200);
  const b11 = await fetch(`${base}/static/device/875825072/json/v3.json`);
  assert.equal(b11.status, 200);
  assert.equal((await b11.json()).vendorProductId, 875825072);
  const v10Max = await fetch(`${base}/static/device/875825568/json/v3.json`);
  assert.equal(v10Max.status, 200);
  assert.equal((await v10Max.json()).vendorProductId, 0x343409a0);
  const v10MaxProduct = await fetch(`${base}/vapi/v2/product/875825568`);
  assert.equal(v10MaxProduct.status, 200);
  assert.equal((await v10MaxProduct.json()).data.product.pid, '0x09A0');
  const api = await fetch(`${base}/vapi/v2/version`);
  assert.equal(api.status, 200);
  assert.equal((await fetch(`${base}/.git/config`)).status, 400);
  assert.equal((await fetch(`${base}/%ZZ`)).status, 400);
  assert.equal((await fetch(`${base}/vapi/test`, { method: 'POST' })).status, 405);
  assert.equal(localize('https://launcher.keychron.cn/static/test.json', base), `${base}/static/test.json`);
  await new Promise((resolve, reject) => {
    http.get(`${base}/`, { headers: { Host: 'evil.example' } }, response => {
      assert.equal(response.statusCode, 403); response.resume(); response.on('end', resolve);
    }).on('error', reject);
  });
  console.log('Local server: startup, CSP, cached APIs, missing definitions, diagnostic, URL localization, host/path/method guards passed.');
} finally {
  await new Promise(resolve => server.close(resolve));
}
