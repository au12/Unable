#!/usr/bin/env bash
# Puts Unable on the emulator that is running, or a phone that is plugged in, and uses it by touch: see RunsTest.kt.
# The game first: npm ci && npm run build. A picture of each step ends up in shots/android.
set -uo pipefail
cd "$(dirname "$0")/../../.." || exit 1
P=com.au12.unable.debug
Q=com.au12.unable
OUT=shots/android
mkdir -p "$OUT"
rm -f "$OUT/went-down"
# An emulator can go down half-way, and adb then waits for it for ever.
dev() { timeout "${T:-90}" adb "$@"; }
dev shell settings put global hide_error_dialogs 1
# The system tells people once how to leave the full screen. It lies over the game and takes the first Back.
dev shell settings put secure immersive_mode_confirmations confirmed
(cd apps/android && gradle --no-daemon -q :app:assembleDebug :app:assembleDebugAndroidTest :app:assembleRelease) || exit 1
T=300 dev install -r apps/android/app/build/outputs/apk/debug/app-debug.apk && T=300 dev install -r apps/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk || exit 1
dev shell am force-stop com.google.android.apps.nexuslauncher
sleep 5
run() { T=1200 dev shell am instrument -w $P.test/androidx.test.runner.AndroidJUnitRunner | tee "$OUT/said.txt"; grep -q "^OK (" "$OUT/said.txt"; }
there() { T=20 dev shell true > /dev/null 2>&1 || { echo "error: the emulator itself went down"; touch "$OUT/went-down"; return 1; }; }
run
ok=$?
# Once more if it didn't go well: one that has just started is slow.
if [ $ok != 0 ] && there; then
  dev logcat -d -t 4000 > "$OUT/logcat-1.txt"
  dev pull "/sdcard/Android/data/$P/files/." "$OUT/first-try" > /dev/null
  echo "== once more"
  run
  ok=$?
fi
if there; then dev logcat -d -t 4000 > "$OUT/logcat.txt"; dev pull "/sdcard/Android/data/$P/files/." "$OUT" > /dev/null; else ok=1; fi

# What people get is squeezed, and what is tested above isn't. So that one is installed and started as well.
released() {
  T=300 dev install -r apps/android/app/build/outputs/apk/release/app-release.apk > /dev/null || return 1
  dev logcat -c
  dev shell am start -W -n $Q/.MainActivity | grep -E "Status|TotalTime"
  local k
  for k in $(seq 1 45); do
    dev shell uiautomator dump /sdcard/on.xml > /dev/null 2>&1
    if dev shell cat /sdcard/on.xml 2> /dev/null | grep -q 'Settings and help'; then
      sleep 3
      dev exec-out screencap -p > "$OUT/11-released.png"
      echo "the released app starts and shows the game"
      return 0
    fi
    sleep 2
  done
  echo "error: the released app never shows its first screen"
  return 1
}
if there; then released || { dev exec-out screencap -p > "$OUT/12-released-wrong.png"; dev logcat -d -t 2000 > "$OUT/logcat-released.txt"; ok=1; }; fi
exit $ok
