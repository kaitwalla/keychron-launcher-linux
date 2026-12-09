#!/usr/bin/env node
// Optional: npm-installed Playwright, or PLAYWRIGHT_MODULE pointing to its module.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createLocalServer } from '../scripts/serve-local.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server = await createLocalServer({port: 0});
let browser;
try {
  browser = await chromium.launch({channel:'chrome', headless:true});
  const context = await browser.newContext();
  // No device access; block remote requests even if the application tries one.
  const external = [], errors = [], consoleErrors = [];
  await context.route('**/*', route => {
    if (new URL(route.request().url()).hostname !== '127.0.0.1') {
      external.push(route.request().url());return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', e => {errors.push(e.message); console.log('Page error:',e.stack);});
  page.on('response', r=>{if(r.status()>=400)console.log('HTTP failure:',r.status(),r.url());});
  page.on('console', m => {if(m.type() === 'error') consoleErrors.push(m.text());});
  const origin = `http://127.0.0.1:${server.address().port}`;
  await page.goto(origin+'/?debug=1');
  await page.locator('app-root').waitFor();
  await page.waitForFunction(() => document.querySelector('app-root').textContent.trim().length > 30);
  await page.waitForTimeout(2500);
  console.log('Launcher:',(await page.locator('app-root').innerText()).slice(0,600));
  assert.equal(await page.evaluate(() => !!navigator.hid),true,'Chrome WebHID available on loopback');
  assert.equal(await page.evaluate(() => !!window.launcherDebug),true,'optional diagnostics enabled');
  assert.equal((await page.request.get(origin+'/assets/outline/sync.svg')).status(),200,'loading icon is cached');
  await page.goto(origin+'/keyboard-diagnostic.html');
  await page.waitForTimeout(300);
  assert.match(await page.title(),/diagnostic/i);
  assert.deepEqual(errors,[], 'No uncaught browser errors');
  assert.deepEqual(consoleErrors,[], 'No browser console errors');
  assert.deepEqual(external,[], 'No external resource requests');
  console.log('[PASS] Chrome startup, secure-context WebHID, diagnostics, no console errors or external requests');
} finally {await browser?.close();await new Promise(resolve => server.close(resolve));}
