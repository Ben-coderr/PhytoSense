#!/usr/bin/env bash
#
# Build a signed release APK for Android.
#
# `expo prebuild` regenerates apps/mobile/android from scratch, and the
# template it writes signs release builds with the *debug* keystore -- a
# publicly known key that cannot be used to publish real updates. So the
# signing config is re-applied here on every build, and the keystore itself
# lives outside android/ in apps/mobile/credentials/, which is git-ignored.
#
# Usage:  bash scripts/build_apk.sh [--clean]
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE="$ROOT/apps/mobile"
CRED="$MOBILE/credentials"
TOOLCHAIN="${PHYTOSENSE_TOOLCHAIN:-$HOME/android-toolchain}"

JAVA_HOME="${JAVA_HOME:-$(find "$TOOLCHAIN/jdk" -maxdepth 3 -name Home -type d 2>/dev/null | head -1)}"
ANDROID_HOME="${ANDROID_HOME:-$TOOLCHAIN/sdk}"
export JAVA_HOME ANDROID_HOME
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"

if [ ! -x "$JAVA_HOME/bin/java" ]; then
  echo "No JDK 17 found. Set JAVA_HOME, or see docs/BUILD_ANDROID.md." >&2
  exit 1
fi
if [ ! -d "$ANDROID_HOME/platforms" ]; then
  echo "No Android SDK found at $ANDROID_HOME. See docs/BUILD_ANDROID.md." >&2
  exit 1
fi
if [ ! -f "$CRED/keystore.properties" ]; then
  echo "No signing keystore. See docs/BUILD_ANDROID.md to generate one." >&2
  exit 1
fi

echo "==> JDK:         $("$JAVA_HOME/bin/java" -version 2>&1 | head -1)"
echo "==> Android SDK: $ANDROID_HOME"

cd "$MOBILE"

if [ "${1:-}" = "--clean" ] || [ ! -d android ]; then
  echo "==> Generating the native project"
  rm -rf android
  pnpm exec expo prebuild --platform android --no-install
fi

echo "==> Applying the release signing config"
# shellcheck disable=SC1091
set -a; . "$CRED/keystore.properties"; set +a

cat > android/signing.gradle <<GRADLE
// Written by scripts/build_apk.sh. The keystore lives in
// apps/mobile/credentials/, which prebuild does not touch and git ignores.
android {
    signingConfigs {
        release {
            storeFile file("${CRED}/${PHYTOSENSE_STORE_FILE}")
            storePassword "${PHYTOSENSE_STORE_PASSWORD}"
            keyAlias "${PHYTOSENSE_KEY_ALIAS}"
            keyPassword "${PHYTOSENSE_KEY_PASSWORD}"
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.release
        }
    }
}
GRADLE
chmod 600 android/signing.gradle

# Apply it after the app plugin so the android {} block exists.
if ! grep -q 'signing.gradle' android/app/build.gradle; then
  printf '\napply from: "../signing.gradle"\n' >> android/app/build.gradle
fi

echo "==> Building (this takes a while on a first run)"
cd android
./gradlew assembleRelease --no-daemon

APK="$MOBILE/android/app/build/outputs/apk/release/app-release.apk"
if [ ! -f "$APK" ]; then
  echo "Build finished but no APK at $APK" >&2
  exit 1
fi

echo
echo "==> APK: $APK"
ls -lh "$APK" | awk '{print "    size: " $5}'
"$ANDROID_HOME"/build-tools/*/apksigner verify --print-certs "$APK" 2>/dev/null | head -4 || true
