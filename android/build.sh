#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$PWD/sdk}"
PLATFORM="$SDK/platforms/android-35/android.jar"
BT="$(find "$SDK/build-tools" -maxdepth 2 -name aapt2 | sort | tail -1 | xargs dirname)"
mkdir -p out/classes out/dex assets/web
cp -a ../docs/. assets/web/
if command -v javac >/dev/null; then javac -source 8 -target 8 -encoding UTF-8 -bootclasspath "$PLATFORM:$BT/core-lambda-stubs.jar" -d out/classes $(find src -name '*.java'); else java -jar ecj.jar -8 -encoding UTF-8 -bootclasspath "$PLATFORM:$BT/core-lambda-stubs.jar" -d out/classes $(find src -name '*.java'); fi
"$BT/d8" --min-api 26 --lib "$PLATFORM" --output out/dex $(find out/classes -name '*.class')
"$BT/aapt2" link -I "$PLATFORM" --manifest AndroidManifest.xml -A assets -o out/unsigned.apk
(cd out/dex && zip -q ../unsigned.apk classes.dex)
"$BT/zipalign" -f 4 out/unsigned.apk out/aligned.apk
if [ ! -f out/debug.jks ]; then keytool -genkeypair -keystore out/debug.jks -storepass android -keypass android -alias contextvoice -dname "CN=Context Chat Voice Debug" -keyalg RSA -keysize 2048 -validity 3650 >/dev/null; fi
"$BT/apksigner" sign --ks out/debug.jks --ks-pass pass:android --key-pass pass:android --out out/ContextChat-v0.2.apk out/aligned.apk
"$BT/apksigner" verify --verbose out/ContextChat-v0.2.apk
"$BT/aapt2" dump badging out/ContextChat-v0.2.apk | head -30
