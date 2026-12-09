#!/usr/bin/env node
// Execute shipped converter and serializer code, without bootstrapping Angular or hardware.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import os from 'node:os';
import crypto from 'node:crypto';
import { applyPatch, rollbackPatch, verifyPatch, readOriginalBundle, BUNDLE } from '../scripts/patch-hyper-meh.mjs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundle = fs.readFileSync(path.join(root, 'web-bundle/main.9ac9d4627bb69ceb.js'), 'utf8');
const modules = {};
const storage = new Map();
const localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
const context = vm.createContext({ self: { webpackChunkkeyboard: { push: entry => Object.assign(modules, entry[1]) } }, console, localStorage, name: '' });
vm.runInContext(bundle, context);
class Subject { next() {} }
class Observable {
  constructor(run) { this.run = run; }
  subscribe(observer) {
    const dest = typeof observer === 'function' ? { next: observer } : observer ?? {};
    this.run({ next: v => dest.next?.(v), error: e => { if (dest.error) dest.error(e); else throw e; }, complete: () => dest.complete?.() });
    return { unsubscribe() {} };
  }
}
const stubs = {
  60915: { XW: { hex2Oct: s => Number.parseInt(s, 16) } },
  16104: { B: Subject },
  50446: { JW: { isMac: true }, yh: x => x },
  12544: { G: { get: () => null } },
};
const cache = new Map();
function load(id) {
  if (stubs[id]) return stubs[id];
  if (cache.has(id)) return cache.get(id);
  assert.ok(modules[id], `module ${id} exists`);
  const module = { exports: {} };
  cache.set(id, module.exports);
  modules[id](module, module.exports, load);
  return module.exports;
}
load.d = (exports, getters) => Object.defineProperties(exports, Object.fromEntries(Object.entries(getters).map(([key, get]) => [key, { enumerable: true, get }])));
const protocol = load(13814).t;
const converter = load(44148).Eh;
const layout = JSON.parse(fs.readFileSync(path.join(root, 'web-bundle/static/layouts/keycode-us-mac.json')));
converter.setJson(layout);

let checks = 0;
function equal(actual, expected, label) { assert.equal(actual, expected, label); checks++; }
for (const version of [5, 10, 11, 12, 13]) {
  protocol.prototol = version;
  for (const [symbol, wire, label] of [['HYPR', 0x0fe0, 'Hyper'], ['MEH', 0x07e0, 'Meh']]) {
    equal(converter.code2Byte(`${symbol}(KC_NO)`), wire, `${version}: ${label} held encoding`);
    equal(converter.advancedStringToKeycode(`${symbol}(KC_NO)`), wire, `${version}: advanced path`);
    equal(converter.code2Byte(`0x${(wire & 0xff00).toString(16)}`), wire, `${version}: legacy numeric import`);
    for (const value of [wire & 0xff00, wire]) {
      const decoded = converter.code2Key(value);
      equal(decoded.keyName, label, `${version}: ${label} readback label`);
      equal(converter.code2Byte(decoded.keyCode), wire, `${version}: ${label} symbolic export/import`);
      const exported = JSON.stringify({ layers: [[decoded.keyCode]] });
      equal(converter.code2Byte(JSON.parse(exported).layers[0][0]), wire, `${version}: saved JSON round trip`);
    }
  }
  for (const [text, wire] of [
    ['KC_J', 0x0d], ['KC_SPC', 0x2c], ['KC_NO', 0], ['KC_LCTL', 0xe0],
    ['C(KC_J)', 0x010d], ['HYPR(KC_J)', 0x0f0d], ['MEH(KC_SPC)', 0x072c],
    ['C(S(A(G(KC_NO))))', 0x0fe0], ['C(S(A(KC_NO)))', 0x07e0],
    ['C(A(KC_NO))', 0x0500], ['RCTL(KC_NO)', 0x1100],
  ]) equal(converter.code2Byte(text), wire, `${version}: ${text}`);
  for (const text of ['C(KC_J)', 'MT(MOD_LCTL,KC_J)', 'LT(1,KC_SPC)', 'MO(1)']) {
    const value = converter.code2Byte(text);
    assert.ok(value > 0, text);
    equal(converter.code2Byte(converter.code2Key(value).keyCode), value, `${version}: preserve ${text}`);
  }
}
const presets = converter.getJson().find(category => category.id === 'special').keycodes;
for (const code of ['HYPR(KC_NO)', 'MEH(KC_NO)']) equal(presets.filter(key => key.code === code).length, 1, `preset ${code}`);
converter.setJson(converter.getJson());
for (const code of ['HYPR(KC_NO)', 'MEH(KC_NO)']) equal(converter.getJson().flatMap(category => category.keycodes).filter(key => key.code === code).length, 1, `preset dedup ${code}`);

// The class is extracted from the real bundle; no protocol implementation is duplicated.
const serializerStart = bundle.indexOf('class Ge{constructor(ee){this.keyboard=ee}');
const serializerEnd = bundle.indexOf('var Ve=function', serializerStart);
assert.ok(serializerStart > 0 && serializerEnd > serializerStart, 'serializer boundaries');
const Ge = vm.runInNewContext(`(${bundle.slice(serializerStart, serializerEnd)})`, {
  e: { c: Observable }, W: { Buffer: () => new Uint8Array(32) },
  h: { WL: { DYNAMIC_KEYMAP_SET_KEYCODE: 5 } }, _: { Eh: converter },
  w: { yt: { colorfulLog() {} } }, S: { A3: { KeymapBuffer: 1 } }, localStorage,
});
const reports = [];
const mockHid = { sendReport: async (id, bytes) => { reports.push({ id, bytes: [...bytes] }); } };
const keyboard = {
  id: 123, selectLayer: 2, definition: { matrix: { cols: 4 } }, keyBufferResult: [],
  event$: { next() {} }, write: bytes => new Observable(observer => { mockHid.sendReport(0, bytes); observer.next(true); }),
};
const serializer = new Ge(keyboard);
for (const [binding, high] of [['HYPR(KC_NO)', 15], ['MEH(KC_NO)', 7]]) {
  serializer.exchangeKeys({ source: { row: 1, col: 3, code: 'KC_J' }, target: { code: binding } }).subscribe();
  assert.deepEqual(reports.at(-1), { id: 0, bytes: [5, 2, 1, 3, high, 224, ...Array(26).fill(0)] });
  equal(keyboard.keyBufferResult[7].val, high << 8 | 224, 'written value reflected in keymap');
  equal(converter.code2Byte(keyboard.keyBufferResult[7].code), high << 8 | 224, 'readback symbol preserved');
  serializer.setKeyMap(3, { row: 0, col: 1, code: converter.code2Byte(binding) }).subscribe();
  assert.deepEqual(reports.at(-1).bytes.slice(0, 6), [5, 3, 0, 1, high, 224]);
  serializer.setKeyMap(3, { row: 0, col: 1, code: high << 8 }).subscribe();
  assert.deepEqual(reports.at(-1).bytes.slice(0, 6), [5, 3, 0, 1, high, 224], 'legacy numeric import normalized');
}
// Both shipped keyboard base-command implementations receive numeric imports.
const olderStart = bundle.indexOf('class ve{constructor(U){this.keyboard=U}');
const olderEnd = bundle.indexOf('class Ne{constructor(U)', olderStart);
assert.ok(olderStart > 0 && olderEnd > olderStart, 'older serializer boundaries');
const OlderSerializer = vm.runInNewContext(`(${bundle.slice(olderStart, olderEnd)})`, {
  e: { c: Observable }, T: { x: { Buffer: () => new Uint8Array(32) } },
  h: { WL: { DYNAMIC_KEYMAP_SET_KEYCODE: 5 } }, _: { Eh: converter },
});
const older = new OlderSerializer(keyboard);
for (const [value, expected] of [[0x0f00, [15, 224]], [0x0700, [7, 224]], [13, [0, 13]], [0x010d, [1, 13]]]) {
  older.setKeyMap(1, { row: 2, col: 3, code: value }).subscribe();
  assert.deepEqual(reports.at(-1).bytes.slice(0, 6), [5, 1, 2, 3, ...expected], 'older numeric import serialization');
}
serializer.setKeyMap(0, { row: 0, col: 0, code: 13 }).subscribe();
assert.deepEqual(reports.at(-1).bytes.slice(0, 6), [5, 0, 0, 0, 0, 13], 'ordinary numeric import unchanged');
console.log(`[PASS] ${checks} converter/readback checks across five protocol tables; actual mocked WebHID serializers; UI presets`);

// Exercise real guarded patch and rollback on a disposable original application.
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-patch-test-'));
try {
  fs.mkdirSync(path.join(sandbox, 'web-bundle'));
  const original = readOriginalBundle(root);
  const live = path.join(sandbox, 'web-bundle', BUNDLE);
  fs.writeFileSync(live, original);
  fs.writeFileSync(path.join(sandbox, 'web-bundle/index.html'), '<original>');
  equal(applyPatch(sandbox), 'patched', 'apply patch');
  equal(verifyPatch(sandbox), 'patch verified', 'verify patch');
  equal(applyPatch(sandbox), 'already patched', 'idempotent apply');
  equal(fs.readFileSync(path.join(sandbox, '.launcher-original/web-bundle/index.html'), 'utf8'), '<original>', 'complete application snapshot');
  assert.deepEqual(fs.readFileSync(live), Buffer.from(bundle), 'reproducible bundle');
  equal(rollbackPatch(sandbox), 'rolled back', 'rollback');
  assert.deepEqual(fs.readFileSync(live), original, 'byte exact rollback');
  assert.throws(() => verifyPatch(sandbox), /missing or modified/);
  applyPatch(sandbox);
  fs.appendFileSync(live, '\n// foreign edit');
  assert.throws(() => applyPatch(sandbox), /refusing overwrite/);
  assert.throws(() => rollbackPatch(sandbox), /refusing rollback/);
  const foreign = fs.readFileSync(live);
  fs.rmSync(path.join(sandbox, '.launcher-original'), { recursive: true });
  assert.throws(() => applyPatch(sandbox), /SHA-256 mismatch/);
  assert.deepEqual(fs.readFileSync(live), foreign, 'failed patch leaves foreign bundle untouched');
  assert.equal(fs.existsSync(path.join(sandbox, '.launcher-original')), false, 'unsupported bundle creates no misleading backup');
  // A newly cloned fork contains only the patched bundle, with no ignored backup.
  fs.writeFileSync(live, bundle);
  equal(verifyPatch(sandbox), 'patch verified', 'fresh clone verification');
  equal(applyPatch(sandbox), 'already patched', 'fresh clone snapshot recovery');
  assert.deepEqual(fs.readFileSync(path.join(sandbox, '.launcher-original/web-bundle', BUNDLE)), original);
  fs.rmSync(path.join(sandbox, '.launcher-original'), {recursive:true});
  equal(rollbackPatch(sandbox), 'rolled back', 'fresh clone rollback');
  assert.deepEqual(fs.readFileSync(live), original);
  console.log('[PASS] Reproducible patch, complete snapshot, idempotence, byte-exact rollback, and fail-closed mutation safeguards');
} finally { fs.rmSync(sandbox, { recursive: true, force: true }); }

// Run the actual UI export and import methods, including their numeric format and checksum gate.
const uiSource = fs.readFileSync(path.join(root, 'web-bundle/554.15af81c42dc78195.js'), 'utf8');
const importStart = uiSource.indexOf('onFileSelected(e){const t=e.target;');
const importEnd = uiSource.indexOf('knobIds(){', importStart);
const exportStart = uiSource.indexOf('export(){const e=this.currentHidDevice.layerCount');
const exportEnd = uiSource.indexOf('setKey(e){', exportStart);
assert.ok(importStart > 0 && exportStart > 0, 'UI method anchors exist');
const asyncGenerator = generator => function (...args) {
  const iterator = generator.apply(this, args);
  return new Promise((resolve, reject) => {
    function advance(method, value) {
      let result;
      try { result = iterator[method](value); } catch (error) { reject(error); return; }
      if (result.done) resolve(result.value);
      else Promise.resolve(result.value).then(v => advance('next', v), e => advance('throw', e));
    }
    advance('next');
  });
};
let exportedResolve;
const exportedPromise = new Promise(resolve => { exportedResolve = resolve; });
const uiErrors = [];
const uiMethods = vm.runInNewContext(`({${uiSource.slice(importStart, importEnd)},${uiSource.slice(exportStart, exportEnd)}})`, {
  FileReader: class { readAsText(file) { this.onload({ target: { result: file.text } }); } },
  bn: () => ({ MD5: text => ({ toString: () => crypto.createHash('md5').update(text).digest('hex') }) }),
  cn: { cj: () => null }, q: { A: asyncGenerator }, O: { JW: { KeyboardJsonVersion: 3 } },
  setTimeout: callback => { queueMicrotask(callback); return 0; },
  document: {
    createElement: () => ({ style: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, click() { exportedResolve(JSON.parse(decodeURIComponent(this.attrs.href.split(',').slice(1).join(',')))); } }),
    body: { appendChild() {}, removeChild() {} },
  },
});
const saved = [[{ row: 0, col: 0, val: 0x0fe0 }, { row: 0, col: 1, val: 0x07e0 }, { row: 0, col: 2, val: 13 }]];
let importDone;
const importPromise = new Promise(resolve => { importDone = resolve; });
const uiDevice = {
  id: 123, layerCount: 1, selectLayer: 0, feature: {}, name: 'Mock keyboard', definition: { layouts: { keys: [] } },
  loadKeyMapBuffer: layer => ({ subscribe(next) { queueMicrotask(() => next(saved[layer])); return { unsubscribe() {} }; } }),
  setKeyMap: (layer, binding) => serializer.setKeyMap(layer, binding),
  changeLayer: (_layer, callback) => { callback(); queueMicrotask(importDone); },
};
const ui = {
  currentHidDevice: uiDevice, keyboardService: { getCurrentHidDevice: () => uiDevice },
  msgService: { error: error => uiErrors.push(error) }, i18n: { instant: s => s },
  readTapHolds: async () => [], readKnobs: async () => [], readMarkedKeys: async () => new Set(),
};
uiMethods.export.call(ui);
const exported = await exportedPromise;
assert.deepEqual(exported.keymap, saved, 'actual UI exports corrected numeric bindings');
equal(exported.id, 123, 'actual export device identity');
const reportCount = reports.length;
uiMethods.onFileSelected.call(ui, { target: { files: [{ text: JSON.stringify(exported) }], value: 'selected' } });
await importPromise;
assert.deepEqual(reports.slice(reportCount).map(report => report.bytes.slice(0, 6)), [
  [5, 0, 0, 0, 15, 224], [5, 0, 0, 1, 7, 224], [5, 0, 0, 2, 0, 13],
], 'actual UI numeric export/import routes through bundled serializer');
assert.deepEqual(uiErrors, [], 'valid UI round trip has no errors');
const beforeInvalid = reports.length;
uiMethods.onFileSelected.call(ui, { target: { files: [{ text: JSON.stringify({ ...exported, MD5: 'invalid' }) }], value: 'selected' } });
equal(reports.length, beforeInvalid, 'invalid checksum performs no writes');
equal(uiErrors.length, 1, 'invalid checksum rejected');
console.log('[PASS] Actual UI numeric keymap export/import, checksum validation, and ordinary-binding preservation');
