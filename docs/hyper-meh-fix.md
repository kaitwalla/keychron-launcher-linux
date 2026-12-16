# Hyper and Meh repair — Launcher V1.5.5

## Run on macOS

From this checkout, double-click `start-macos.command`, or run:

```sh
./start-macos.command
```

Requires Node.js 20+ and Google Chrome. The server prints its URL and opens Chrome at http://127.0.0.1:8899/. Keep the terminal running; Control+C stops it. `./start-macos.command --no-open --port 8900` changes the port and skips opening Chrome. WebHID works on the loopback secure context; no Electron installation is needed.

Connect your keyboard yourself. In the key selector's **Special** category choose **Hyper** or **Meh**. Existing modifier combinations that end in KC_NO are also corrected when assigned. Reassign existing broken bindings: changing the app cannot rewrite bindings already stored on a keyboard. No hardware was written or firmware flashed during this work.

**Offline cache:** the supplied application included only the J2 HE 8K device definition (`3434:0416`, combined ID `875824150`). This repair additionally caches the official definition, product and firmware-version metadata for the B11 Pro ANSI (`3434:07B0`, ID `875825072`) and the V10 Max ANSI Knob (`3434:09A0`, ID `875825568`). The combined ID is `VID << 16 | PID`. Only those small JSON resources were fetched; no replacement Launcher code or firmware payload was downloaded. Other devices need their matching definition/product metadata in the local cache, or an existing supported local definition imported through Launcher's own UI. The server deliberately returns a missing-cache error instead of silently downloading anything. Firmware/model names and the VIA protocol version alone do not establish the installed firmware family. This patch fixes the common keycode path; physical/model compatibility still needs validation. The V10 Max runs Keychron QMK, not ZMK: it never had the ZMK implicit-modifier fault, and the anchored Hyper/Meh encodings are ordinary QMK codes it accepts. The Fn(1)/Fn(2) rewrite does apply to it, so those keys lose QMK's both-Fn layer-3 shortcut.

## Finding and evidence

The original shared converter (webpack module **44148**, main bundle `main.9ac9d4627bb69ceb.js`) ORs modifier masks with the basic key. `HYPR(KC_NO)` becomes `0x0F00`; `MEH(KC_NO)` becomes `0x0700`. Nested `C(S(A(G(KC_NO))))` has the same result. That behavior is executable and reproduced by regression tests.

Keychron ZMK firmware accepts QMK-format 16-bit codes through its Launcher bridge. For QK_MODS, it translates the upper modifier mask into ZMK's encoded modifier field and retains the low-byte basic key. ZMK classifies the modifiers as **explicit** when that basic key is a modifier (`0xE0`–`0xE7`); otherwise they are **implicit**. Its HID handler replaces implicit modifiers on the next key press. KC_NO therefore explains the reported sequence: all modifiers appear, remain while idle, then disappear before J or Space.

Source evidence:

- [Keychron B Pro bridge](https://github.com/Keychron/zmk/blob/keychron_bpro/app/src/launcher/map_keycode.c), QK_MODS conversion around lines 257–259.
- [Keychron Ultra bridge](https://github.com/Keychron/zmk/blob/rtl8762g/app/src/launcher/map_keycode.c), around lines 277–280.
- [ZMK event classification](https://github.com/Keychron/zmk/blob/rtl8762g/app/include/zmk/events/keycode_state_changed.h), around lines 35–39; [B Pro equivalent](https://github.com/Keychron/zmk/blob/keychron_bpro/app/include/zmk/events/keycode_state_changed.h).
- [ZMK HID implementation](https://github.com/Keychron/zmk/blob/rtl8762g/app/src/hid.c), implicit modifier replacement around lines 248–259 and reference-counted explicit modifier handling.
- [QMK action handling](https://github.com/qmk/qmk_firmware/blob/master/quantum/action.c), ACT_LMODS/ACT_RMODS handling around lines 383–405; [QMK modifier bitmask operations](https://github.com/qmk/qmk_firmware/blob/master/quantum/action_util.c).
- [ZMK modifier documentation](https://zmk.dev/docs/keymaps/modifiers); [B11 Pro specifications](https://www.keychron.com/products/keychron-b11-pro-ultra-slim-wireless-foldable-keyboard) identify ZMK firmware. The exact installed B11 firmware has not been inspected.

This establishes a credible source-level cause for Keychron ZMK. QMK already treats KC_NO modifier-only bindings as held modifiers, so the same symptom on an actual QMK device would need further diagnosis. There is no evidence here that every affected model runs ZMK or that firmware was recently changed. No older Launcher was acquired, so the historical commit that introduced the regression remains unknown. The user confirmed on December 9, 2026 that the patched application works on their hardware. The exact model/firmware and separate Hyper/Meh event logs were not recorded, so broader model compatibility is not claimed.

## Small patch and firmware considerations

| Binding | Original wire value | Patched wire value | Wire meaning |
| --- | --- | --- | --- |
| Hyper | `0x0F00` | `0x0FE0` | `HYPR(KC_LCTL)` |
| Meh | `0x0700` | `0x07E0` | `MEH(KC_LCTL)` |

Using a real modifier as the base makes the mask explicit on Keychron ZMK. Full-mask Ctrl plus base Ctrl is balanced by ZMK's reference counts; QMK uses idempotent modifier bit operations. QMK also supports these anchored encodings. This is a shared **QMK wire format** repair, not an assumption that native QMK and ZMK encodings are interchangeable. No native 32-bit ZMK code is put on the 16-bit wire.

Modified regular keys such as HYPR(KC_J), other modifier combinations, right modifiers, ordinary mappings, macros and mod-tap codes retain their encodings. This also leaves firmware-specific tap/hold features alone. The patch adds labeled Special presets at layout-load time, so all supplied language layouts retain their established content. Readback recognizes both old and corrected values as Hyper/Meh. Display aliases are `HYPR(KC_NO)` and `MEH(KC_NO)`; their patched encoder always produces the anchored values.

## Fn(1)/Fn(2) tri-layer keys

The Keychron B Pro ZMK bridge treats the Launcher’s tri-layer Fn codes as `NONE`, leaving the assigned keys dead. [Keychron ZMK keycode bridge](https://github.com/Keychron/zmk/blob/keychron_bpro/app/src/launcher/map_keycode.c#L235-L485)

The Layers menu now shows **Fn(1)** and **Fn(2)**. On every board, Launcher writes `FN_MO13` as `MO(1)` and `FN_MO23` as `MO(2)`, including during keymap import. These assignments remove the QMK shortcut that activates layer 3 when both Fn keys are held. Reassign any dead Fn keys already stored on the keyboard.

## Trace through the supplied application

1. Layout JSON loads into `44148.setJson`; the patch adds two Special presets.
2. Keyboard UI (chunk `554.15af81c42dc78195.js`) calls `exchangeKeys` with the selected symbolic code. The shared `code2Byte`/`advancedStringToKeycode` path normalizes writes.
3. Protocol table selector **13814** chooses legacy/default, 10, 11, or 12/13 QMK enums. It does not select native ZMK encodings. The detection path reads VIA protocol and JSON version, product VID/PID, and device features. Base, HE, SCREEN and receiver/transceiver implementations are distinct; firmware-family identification is not supplied by the VIA version.
4. The base keyboard implementations (`ve` and `Ge` in the main bundle) build a 32-byte report: `[0x05, layer, row, col, code>>8, code&255, ...zeros]`. Hyper on layer 0 row 1 col 2 is `[05 00 01 02 0f e0 ...]`. Their `setKeyMap` numeric path also normalizes legacy import values.
5. Keyboard writes go through the existing transceiver queue to `HIDDevice.sendReport`, report ID 0. The patch does not change packet layout, checksums, queueing or transport.
6. Readback reconstructs big-endian keycodes, then calls `code2Key`, which labels both versions correctly while retaining the raw numeric value for inspection. It does not silently rewrite devices on reads.
7. The real UI exports `{id,keymap,version,MD5}` with numeric `{row,col,val}` entries and restores them using `setKeyMap`. Corrected codes survive byte-exactly; legacy Hyper/Meh numeric imports are upgraded at the write boundary. The actual export/import handlers and MD5 rejection are exercised in tests.
8. Macros use separate action/buffer encodings. Hyper and Meh are ordinary held key bindings, not a press/release macro or one-shot modifier. No macro buffers are rewritten.

## Preservation, patching and rollback

Before any bundle edits, a complete untouched copy of the supplied web application was saved in `.launcher-original/web-bundle/` (22 MB, ignored by Git). Original main bundle SHA-256:

`05ce845d107c26905523db50467abc6a7efeb4a206732d5da3402596e6e47971`

```sh
node scripts/patch-hyper-meh.mjs verify
node scripts/patch-hyper-meh.mjs rollback
node scripts/patch-hyper-meh.mjs apply
```

Reload Chrome after switching. Rollback restores the original main bundle byte for byte; the local server and optional diagnostics stay available for comparison. On a fresh clone, the ignored backup is absent. The script can reconstruct the original main bundle by reversing each exact replacement and verifying the original SHA-256. `apply` creates a snapshot with that recovered original main; `verify` and `rollback` also work without the backup. The original local 22 MB snapshot remains untouched. Each replacement must occur exactly once. `apply` upgrades the previous Hyper/Meh patch and is idempotent on the current patch. `rollback` accepts either patch version, and `verify` requires the current version. Unknown or edited bundles are rejected.

The new Chrome path serves only this checkout's bundle and a temporary empty API cache with `forceOffline=true`. It does not start Electron, run the sync script, consult an auto-updated user vault, or fetch fallback data. Launcher resource URLs are localized in responses; telemetry endpoints are local no-ops. CSP permits only same-origin resource/network connections, blocks workers/service workers and external scripts. No service worker was present in the supplied bundle. Missing definitions remain missing; the B11 and V10 Max metadata additions are recorded in `docs/b11-cache-provenance.json` and `docs/v10-max-cache-provenance.json`. The original Linux Electron entrypoint still has its original update behavior: use **start-macos.command** for the pinned repair. Running `npm run sync` explicitly can replace bundled files and is outside this pinned path.

No source maps were included. Static bundle inspection and execution of actual bundled methods supplied the evidence above. REA's JavaScript analysis was attempted but its macOS ownership helper failed to compile; `rea doctor` also reported registration drift. No REA configuration was changed; no claims depend on incomplete REA output.

## Optional diagnostics

Open http://127.0.0.1:8899/?debug=1 and Chrome DevTools → Console. `launcherDebug.entries` holds at most 2,000 events; `launcherDebug.download()` downloads JSON, and `launcherDebug.clear()` clears it. Omit `debug=1` to disable logging.

Events include selected binding, pre-normalized/corrected code, modifier mask and base, protocol, decoded readback binding, device product name/VID/PID, and raw outgoing/incoming WebHID payloads. Bulk readback appears as raw incoming packets plus per-key decode events. Firmware family is explicitly unknown when only a VIA version is available. The logger never requests device access or initiates writes. It can record macro/keymap content during authorized operations, so review logs before sharing.

For an original/patched comparison: rollback, reload `?debug=1`, capture a selected assignment on a keyboard only if you choose to, then apply, reload and capture the same assignment. Preserve both logs. You must reassign with the patch afterward to correct a stored legacy binding.

## Automated checks and hardware validation

```sh
npm test
node tests/local-server.mjs
# Optional browser check requires Playwright and installed Google Chrome:
node tests/browser-smoke.mjs
```

`PLAYWRIGHT_MODULE=/absolute/path/to/playwright` can select an existing runtime. Regression tests execute the actual bundled converter/enums, both serializers with mocked WebHID, and the actual keymap UI export/import handlers. They cover five protocol tables, unrelated mappings, MD5 rejection, snapshot creation, reproducibility, idempotence, tamper rejection and rollback. Local server tests cover startup, offline APIs, missing definitions, localization, CSP and access boundaries. The browser smoke test checks Chrome rendering, WebHID availability, diagnostics and console/network errors without opening a physical device. An exploratory click on Try Without a Keyboard revealed that its Q1 demo profile (`875826720`) is absent from the supplied cache, so that demo cannot connect offline. It also revealed a missing loading icon; a local `assets/outline/sync.svg` now supplies that asset through the established icon loader. The clean-start smoke test verifies the loading asset is cached. The exploratory demo check confirmed the icon exception is gone, but its missing-profile request still produces a 404; a successful demo connection is not claimed. Automated tests cannot establish firmware behavior.

For each keyboard model:

1. Connect through the patched Launcher and assign Hyper to a key yourself.
2. Open http://127.0.0.1:8899/keyboard-diagnostic.html, choose Hyper and click Start with the mouse.
3. Hold Hyper for five seconds, then press/release J, Space, and three more letters while continuing to hold Hyper.
4. Release Hyper, then click Finish. All four flags must be present on every ordinary key-down, and modifier UP events must occur only after the physical release.
5. Repeat with Meh: Control, Shift and Option must remain active; Command must remain inactive.
6. Repeat several consecutive presses and on additional models; record model, VID/PID, protocol, firmware version and downloaded diagnostic logs.

The browser cannot know when your physical hand releases a key. Confirm event timing against your actions, and repeat if macOS consumes a shortcut or the page loses focus. A diagnostic PASS is limited to events actually observed; it is not a firmware certification.
