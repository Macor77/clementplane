#!/usr/bin/env bash
# Build the throwaway WebView host offline. No Gradle, external dependencies or release key.
set -euo pipefail
umask 077
src=$(cd "$(dirname "$0")" && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Android SDK required}}
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
out=$(mktemp -d "${RUNNER_TEMP:?Temporary runner directory required}/cp-webview.XXXXXXXX")
trap 'rm -rf -- "$out"' EXIT
target="$RUNNER_TEMP/cp-android"
mkdir -p "$target"
(
  cd "$out"
  mkdir classes
  "$tools/aapt2" link -I "$platform" --manifest "$src/AndroidManifest.xml" -o base.apk
  javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$platform" -d classes "$src/MainActivity.java"
  "$tools/d8" --min-api 30 --lib "$platform" --output . classes/fr/clementplane/recette/*.class
  zip -q -0 base.apk classes.dex
  "$tools/zipalign" -f 4 base.apk aligned.apk
  # The signing key is generated for one emulator session and deleted on exit.
  keytool -genkeypair -keystore lab.p12 -storetype PKCS12 -storepass android -alias lab \
    -dname 'CN=CP Essai' -keyalg RSA -keysize 2048 -validity 2 -noprompt
  "$tools/apksigner" sign --ks lab.p12 --ks-pass pass:android --out lab.apk aligned.apk
  "$tools/apksigner" verify lab.apk
  mv lab.apk "$target/lab.apk"
) >&2
printf '%s\n' "$target/lab.apk"
