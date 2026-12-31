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

# Where the built app will send its requests. v2.1.0 shipped pointing at
# 10.0.2.2:8000 -- the Android emulator's loopback -- because nothing set this
# and nothing printed it, so an app that could never reach its API looked fine
# all the way to the release page. It is printed below for that reason.
export EXPO_PUBLIC_API_URL="${EXPO_PUBLIC_API_URL:-https://phyto-sense-rose.vercel.app}"

case "$EXPO_PUBLIC_API_URL" in
  https://*) ;;
  http://10.0.2.2*|http://localhost*|http://127.0.0.1*)
    echo "REFUSING TO BUILD: EXPO_PUBLIC_API_URL is $EXPO_PUBLIC_API_URL" >&2
    echo "That address only exists on this machine. An installed app cannot reach it." >&2
    exit 1 ;;
  *)
    echo "WARNING: EXPO_PUBLIC_API_URL is not https ($EXPO_PUBLIC_API_URL)." >&2
    echo "Android 9+ blocks cleartext traffic, so requests will fail on a device." >&2 ;;
esac

echo "==> API the build will talk to: $EXPO_PUBLIC_API_URL"

echo "==> Syncing the version from app.config.ts"
# app.config.ts is the source of truth, but its values only reach build.gradle
# when prebuild regenerates android/. Without this, bumping the version and
# rebuilding silently ships the previous versionCode -- which Android then
# refuses to install over an existing copy.
python3 - "$MOBILE/app.config.ts" "$MOBILE/android/app/build.gradle" <<'PY'
import re, sys, pathlib
cfg, gradle = (pathlib.Path(a) for a in sys.argv[1:3])
c = cfg.read_text()
name = re.search(r"version:\s*'([^']+)'", c).group(1)
code = re.search(r"versionCode:\s*(\d+)", c)
code = code.group(1) if code else "1"
g = gradle.read_text()
g = re.sub(r"versionCode\s+\d+", f"versionCode {code}", g, count=1)
g = re.sub(r'versionName\s+"[^"]*"', f'versionName "{name}"', g, count=1)
gradle.write_text(g)
print(f"    versionName {name}, versionCode {code}")
PY

echo "==> Raising the Gradle JVM limits"
# The template ships -Xmx2048m -XX:MaxMetaspaceSize=512m. That metaspace is not
# enough for this dependency graph: the build ran all 738 tasks and then died
# with OutOfMemoryError: Metaspace while closing the session. prebuild rewrites
# gradle.properties, so this is re-applied on every build rather than committed.
python3 - "$MOBILE/android/gradle.properties" <<'PY'
import re, sys, pathlib
p = pathlib.Path(sys.argv[1]); s = p.read_text()
want = "org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1536m"
if re.search(r"^org\.gradle\.jvmargs=.*$", s, re.M):
    s = re.sub(r"^org\.gradle\.jvmargs=.*$", want, s, count=1, flags=re.M)
else:
    s += "\n" + want + "\n"
p.write_text(s)
PY
grep -E '^org\.gradle\.jvmargs' "$MOBILE/android/gradle.properties"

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
