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
# Started here and not by the tests: one that they start is gone again before anything can be asked of it.
up() { xcrun simctl boot "$phone" 2>/dev/null; perl -e 'alarm shift; exec @ARGV' 300 xcrun simctl bootstatus "$phone" -b > /dev/null; }
up
touch "$out/.began"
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
  xcrun simctl spawn "$phone" log show --style compact --last 15m --predicate 'process == "Unable" OR process BEGINSWITH "com.apple.WebKit"' 2>&1 | grep -vE "CFNetwork|boringssl|BackBoard|RunningBoard" | grep -iE "webgl|angle|metal|mtl|gpu|error|fault|fail|crash|terminat|memory|audio|unable" > "$out/.log"
  # The end of it, and from all of it what speaks of the graphics chip refusing something.
  { grep -iE "command.?buffer|insufficient|not permitted|out of memory|(gpu|mtl|metal|angle|webgl).*(error|fault|fail|lost|reject)" "$out/.log" | head -500; echo "== the end"; tail -2500 "$out/.log"; } > "$out/fly-$n/system.txt"
  rm -f "$out/.log"
  grep -hE "page|start|up$" "$out/fly-$n/trace.txt" 2>/dev/null | tail -12
  # Everything can work and the ground still be black.
  read -r on all <<< "$(sed -nE 's/.* ([0-9]+) of ([0-9]+) pieces on the chip.*/\1 \2/p' "$out/fly-$n/trace.txt" 2>/dev/null | tail -1)"
  if [ "$ok" = 0 ] && [ "${on:-none}" != "${all:-one}" ]; then echo "error: part of the ground is black"; ok=1; fi
  [ "$ok" = 0 ] && break
  [ "$n" = 1 ] && { echo "== once more"; xcrun simctl shutdown all || true; up; }
done
# A process that goes down in the simulator leaves its report on the Mac.
mkdir -p "$out/crashes"
find ~/Library/Logs/DiagnosticReports -name '*.ips' -newer "$out/.began" -exec cp {} "$out/crashes/" \; 2>/dev/null
for f in "$out"/crashes/*.ips; do [ -f "$f" ] && { echo "went down: $(basename "$f")"; tail -n +2 "$f" | jq -r '[.termination.indicator?, .exception.type?, .asi?] | tostring' 2>/dev/null | cut -c1-600; }; done
exit $ok
