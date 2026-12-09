# Launcher versions in this fork

- `main` and `codex/fix-hyper-meh-v155`: original V1.5.5 offline application plus the Hyper/Meh repair. The user confirmed the repair works on their hardware on December 9, 2026.
- `codex/fix-hyper-meh-v156`: official V1.5.6 application retrieved from https://launcher.keychron.com/ on December 9, 2026, with the same repair ported to its renamed minified code. V1.5.6 requires separate hardware validation.

V1.5.6 is the current version reported by the official `/vapi/v2/version` endpoint at retrieval. The downloaded unmodified converter was executed with its actual enum tables: all five supported protocol tables still produce `0x0F00`/`0x0700` for modifier-only Hyper/Meh. The repair therefore remains necessary for Keychron ZMK's explicit-modifier handling.

The wire correction remains `0x0FE0` and `0x07E0`. The converter/protocol module IDs and wire layout are unchanged. Serializer local names and UI chunk hashes changed; both the guarded patch and tests are ported to the actual V1.5.6 methods. This branch includes the complete current web bundle, preserving its release-specific lazy chunks and assets rather than mixing versions.

Both versions include J2 HE 8K and B11 Pro ANSI metadata and the same pinned local Chrome server, diagnostics and rollback workflow. Use a separate clone or checkout for each branch. Running the newer branch does not upgrade the original hardware-tested checkout.
