#!/usr/bin/env bash
# No physical device and no pre-existing emulator. GitHub-hosted CI only.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true && test "${CP_RUNNER_TYPE:-}" = github-hosted || exit 1
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$PATH"
export ANDROID_AVD_HOME
ANDROID_AVD_HOME=$(mktemp -d "$RUNNER_TEMP/cp-avd.XXXXXXXX")
export ANDROID_SERIAL=emulator-5554
device() { timeout --kill-after=5 45 adb -s "$ANDROID_SERIAL" "$@"; }
if adb devices | grep -q $'\t'; then echo 'Un appareil existe déjà, arrêt.' >&2; exit 1; fi
cleanup() {
  if [[ -n "${emulator_pid:-}" ]]; then
    device emu kill >/dev/null 2>&1 || true
    kill "$emulator_pid" 2>/dev/null || true
    for attempt in {1..10}; do
      if ! kill -0 "$emulator_pid" 2>/dev/null; then break; fi
      sleep 1
    done
    kill -KILL "$emulator_pid" 2>/dev/null || true
    wait "$emulator_pid" || true
  fi
  rm -rf -- "$ANDROID_AVD_HOME" "$RUNNER_TEMP/cp-android"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
[[ "$CP_API" = 35 || "$CP_API" = 36 ]] || exit 1
echo no | avdmanager create avd --name cp_test --package "system-images;android-$CP_API;google_apis;x86_64" --device pixel_6
emulator -avd cp_test -port 5554 -accel on -gpu swiftshader -no-window -no-snapshot -no-audio \
  -no-boot-anim -camera-back none -camera-front none -cores 2 -memory 3072 -no-metrics \
  >"$ANDROID_AVD_HOME/boot.log" 2>&1 &
emulator_pid=$!
booted=false
for attempt in {1..125}; do
  if ! kill -0 "$emulator_pid" 2>/dev/null; then break; fi
  if [[ $(timeout 5 adb -s "$ANDROID_SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true) == 1 ]]; then
    booted=true; break
  fi
  sleep 2
done
if [[ $booted != true ]]; then
  grep -Ei 'error|fatal|warning' "$ANDROID_AVD_HOME/boot.log" | tail -10 || true
  exit 1
fi
test "$(device shell getprop ro.kernel.qemu | tr -d '\r')" = 1
test "$(device shell getprop ro.build.version.sdk | tr -d '\r')" = "$CP_API"
echo "Android virtuel · émulateur SDK $CP_API démarré"
device shell settings put system screen_off_timeout 1800000
device shell locksettings set-disabled true
device shell input keyevent KEYCODE_WAKEUP
device shell wm dismiss-keyguard
if [[ "$CP_BROWSER" = webview ]]; then
  apk=$(bash tests/billing/android/build.sh)
  device install -t "$apk"
  device shell dumpsys webviewupdate | grep -m1 'Current WebView package' || true
elif [[ "$CP_BROWSER" = chrome ]]; then
  # Official SDK browser on this fresh emulator only. No account or Play Store.
  device shell pm path com.android.chrome | grep -q package
  device shell dumpsys package com.android.chrome | grep -m1 'versionName=' || true
  device shell am force-stop com.android.chrome
  device shell am set-debug-app --persistent com.android.chrome
  # No accounts or application data exist until a blank tab is reachable.
  ready=false
  for mode in default minimal; do
    flags="--disable-fre"
    if [[ "$mode" = default ]]; then flags="$flags --no-default-browser-check --no-first-run"; fi
    device shell "echo '_ $flags' > /data/local/tmp/chrome-command-line"
    device logcat -c
    device shell am start -W -a android.intent.action.VIEW -d about:blank -n com.android.chrome/com.google.android.apps.chrome.Main
    for attempt in {1..60}; do
      if device shell 'grep -q "@chrome_devtools_remote" /proc/net/unix'; then ready=true; break; fi
      if [[ $attempt -ge 5 ]] && ! device shell pidof com.android.chrome >/dev/null; then break; fi
      sleep 1
    done
    if [[ "$ready" = true ]]; then echo "Chrome · page de démarrage accessible ($mode)"; break; fi
    device shell dumpsys activity exit-info com.android.chrome | grep -E 'reason=|status=' | head -6 || true
    device shell dumpsys activity activities | grep -E 'topResumedActivity=|mResumedActivity' | head -2 || true
    device logcat -d -v brief | grep -Ei 'fatal exception|fatal signal|abort message|chromium.*(FATAL|error)|AndroidRuntime.*Exception|ANR in com.android.chrome' | head -10 || true
    device shell am force-stop com.android.chrome
  done
  if [[ "$ready" != true ]]; then echo 'Chrome indisponible sur la page vide.' >&2; exit 1; fi
else
  exit 1
fi
timeout --kill-after=20 420 python3 tests/billing/android/lab.py
