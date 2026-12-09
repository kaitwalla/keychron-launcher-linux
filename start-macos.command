#!/bin/zsh
set -eu
cd -- "${0:A:h}"
if ! command -v node >/dev/null 2>&1; then
  print -u2 'Node.js 20 or later is required. Install Node.js, then run this script again.'
  exit 1
fi
exec node scripts/serve-local.mjs "$@"
