#!/bin/bash
# Unable in the simulator, on a Mac with Xcode: npm ci && npm run build, tools/web.sh, tools/generate.sh, then this.
# The pictures end up in shots/ios.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
out="$(cd ../.. && pwd)/shots/ios"; V=${V:-0.0.0}
mkdir -p "$out"
newest() { xcrun simctl list devices available -j | jq -r --arg n "$1" '[.devices | to_entries[] | select(.key | test("iOS")) | .value[] | select(.name | test($n))] | last | .udid'; }
phone=$(newest '^iPhone [0-9]+( Pro)?$')
slow=1; [ "$(uname -m)" = x86_64 ] && slow=2
# macOS has no timeout command; the minutes come first.
x() { local most=$(($1 * 60 * slow)); shift; perl -e 'alarm shift; exec @ARGV' "$most" xcodebuild "$@" -project Unable.xcodeproj -scheme Unable -derivedDataPath build CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO MARKETING_VERSION="$V" 2>&1; }
if ! x 25 build-for-testing -destination "id=$phone" > "$out/build.log"; then grep -E "error:|FAILED" -A3 "$out/build.log" | head -60; exit 1; fi
ok=1
for n in 1 2; do
  x 15 test-without-building -destination "id=$phone" -resultBundlePath "$out/fly-$n.xcresult" > "$out/fly-$n.log"; ok=$?
  grep -E 'error:|Test Case|Executed|TEST .*(SUCCEEDED|FAILED)' "$out/fly-$n.log"
  mkdir -p "$out/fly-$n"
  xcrun xcresulttool export attachments --path "$out/fly-$n.xcresult" --output-path "$out/fly-$n" > /dev/null 2>&1
  if [ -f "$out/fly-$n/manifest.json" ]; then
    jq -r '.[].attachments[] | [.exportedFileName, .suggestedHumanReadableName] | @tsv' "$out/fly-$n/manifest.json" |
      while IFS=$'\t' read -r file words; do
        # Xcode names its own pictures after what went wrong, quotes and all.
        name=$(printf '%s' "${words%%_*}" | tr -c 'A-Za-z0-9 .-' '-' | cut -c1-60)
        mv "$out/fly-$n/$file" "$out/fly-$n/$name.${file##*.}" 2>/dev/null
      done
  fi
  # What the app wrote down by itself, and what the system said about it and its page.
  box=$(xcrun simctl get_app_container "$phone" com.au12.unable data 2>/dev/null) && cp "$box/Library/Application Support/record/trace.log" "$out/fly-$n/trace.txt" 2>/dev/null
  xcrun simctl spawn "$phone" log show --style compact --last 12m --predicate 'process == "Unable" OR process BEGINSWITH "com.apple.WebKit"' 2>/dev/null | grep -vE "CFNetwork|boringssl|BackBoard|RunningBoard" | tail -1500 > "$out/fly-$n/system.txt"
  [ "$ok" = 0 ] && break
  [ "$n" = 1 ] && { echo "== once more"; xcrun simctl shutdown all || true; }
done
exit $ok
