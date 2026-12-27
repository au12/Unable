#!/bin/bash
# The web build (npm ci && npm run build, at the root) into the app, without what only a browser needs.
set -euo pipefail
cd "$(dirname "$0")/.."; dist=../../dist
[ -f "$dist/index.html" ] || { echo "Build the web app first: npm ci && npm run build" >&2; exit 1; }
rm -rf web; mkdir web; cp -R "$dist/." web/
rm -f web/sw.js web/manifest.webmanifest web/icon-*.png
