#!/bin/bash
# Every icon from assets/icon.svg. Needs rsvg-convert (librsvg2-bin).
set -euo pipefail
cd "$(dirname "$0")/.."
r() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; }
cp assets/icon.svg public/icon.svg
r assets/icon.svg 512 icon.png
r assets/icon.svg 192 public/icon-192.png
r assets/icon.svg 512 public/icon-512.png
r assets/icon-maskable.svg 512 public/icon-maskable-512.png
r assets/icon.svg 1024 apps/ios/Unable/Resources/Assets.xcassets/AppIcon.appiconset/icon.png
