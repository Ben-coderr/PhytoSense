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

echo "==> Setting architectures and shrinking"
# v2.1.0 was 137 MB. 59 MB of that was lib/x86 and lib/x86_64 -- emulator
# architectures that no real phone can execute -- and 57 MB was unminified
# dex, because the template leaves enableMinifyInReleaseBuilds off.
#
# --testing keeps x86_64 and skips minification: this machine is an Intel Mac,
# so its emulator needs an x86_64 image and cannot run the ARM-only release.
#
# The emulator build stays minified. ProGuard rewrites architecture-independent
# bytecode, so stripping a rule it needed breaks x86_64 and ARM identically --
# testing an unminified build would leave exactly that class of failure, the
# kind that only appears in release, completely unexercised. Only the ABI
# differs between the two.
MINIFY="true"
if [ "${BUILD_FOR_EMULATOR:-0}" = "1" ]; then
  ARCHS="x86_64"
  echo "    emulator build: x86_64, minified (same ProGuard pass as release)"
else
  ARCHS="armeabi-v7a,arm64-v8a"
  GRADLE_SPLIT_FLAG="-PsplitApks"
  echo "    release build: $ARCHS, minified, split per ABI"
fi

python3 - "$MOBILE/android/gradle.properties" "$ARCHS" "$MINIFY" <<'PY'
import re, sys, pathlib
p, archs, minify = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3]
s = p.read_text()
def setprop(text, key, value):
    pattern = rf"^{re.escape(key)}=.*$"
    if re.search(pattern, text, re.M):
        return re.sub(pattern, f"{key}={value}", text, count=1, flags=re.M)
    return text.rstrip() + f"\n{key}={value}\n"
s = setprop(s, "reactNativeArchitectures", archs)
s = setprop(s, "android.enableMinifyInReleaseBuilds", minify)
s = setprop(s, "android.enableShrinkResourcesInReleaseBuilds", minify)
p.write_text(s)
PY
grep -E '^(reactNativeArchitectures|android\.enable(Minify|ShrinkResources))' \
  "$MOBILE/android/gradle.properties" | sed 's/^/    /'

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

echo "==> Enabling per-ABI splits"
# A universal APK carries both ARM architectures, and every phone uses exactly
# one: on a 67 MB universal build about 46 MB of it can never execute on the
# device that downloaded it. Splitting gives each phone only its own.
# universalApk stays on as a fallback for sideloading onto an unknown device.
python3 - "$MOBILE/android/app/build.gradle" <<'PYSPLIT'
import re, sys, pathlib
p = pathlib.Path(sys.argv[1]); s = p.read_text()
if "splits {" not in s:
    block = """
    splits {
        abi {
            enable project.hasProperty('splitApks')
            reset()
            include 'armeabi-v7a', 'arm64-v8a'
            universalApk false
        }
    }
"""
    s = s.replace("    buildTypes {", block + "    buildTypes {", 1)
    p.write_text(s)
    print("    splits block added")
else:
    print("    splits block already present")
PYSPLIT

echo "==> Writing ProGuard keep rules"
# Minification is on, so anything reached by reflection or JNI has to be kept
# explicitly or it is stripped and fails at runtime -- in release only. The
# template ships two rules; these cover what this app actually loads.
cat > "$MOBILE/android/app/proguard-rules.pro" <<'PROGUARD'
# Written by scripts/build_apk.sh; android/ is regenerated by prebuild.

# React Native core and the bridge
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.jni.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }
-keepclassmembers class * { @com.facebook.react.bridge.ReactMethod <methods>; }
-keepclassmembers class * { @com.facebook.proguard.annotations.DoNotStrip *; }
-keep @com.facebook.proguard.annotations.DoNotStrip class * { *; }

# Expo modules are resolved by name at runtime
-keep class expo.modules.** { *; }
-keep class host.exp.exponent.** { *; }
-keepclassmembers class * { @expo.modules.core.interfaces.ExpoProp <methods>; }

# Native JNI surfaces: the catalogue lives in SQLite, so losing this loses
# every screen that reads it
-keep class io.requery.android.database.** { *; }
-keep class org.sqlite.** { *; }

-keep class com.swmansion.reanimated.** { *; }
-keep class com.swmansion.gesturehandler.** { *; }

# okhttp/okio ship their own consumer rules but warn loudly without these
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**

# Keep line numbers so a release crash is still readable
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,Exceptions
PROGUARD
echo "    $(grep -c '^-' "$MOBILE/android/app/proguard-rules.pro") rules"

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
./gradlew assembleRelease ${GRADLE_SPLIT_FLAG:-} --no-daemon

OUT_DIR="$MOBILE/android/app/build/outputs/apk/release"
# Naming depends on how the build was configured: app-release.apk without
# splits, app-universal-release.apk with splits and a universal, and only the
# per-ABI files when the universal is off. Take whichever exists, preferring
# arm64 since that is what a current phone runs.
APK=""
for candidate in \
  "$OUT_DIR/app-release.apk" \
  "$OUT_DIR/app-universal-release.apk" \
  "$OUT_DIR/app-arm64-v8a-release.apk" \
  "$OUT_DIR/app-armeabi-v7a-release.apk" \
  "$OUT_DIR/app-x86_64-release.apk"; do
  [ -f "$candidate" ] && { APK="$candidate"; break; }
done
if [ -z "$APK" ]; then
  echo "Build finished but no APK in $OUT_DIR" >&2
  ls -la "$OUT_DIR" >&2 || true
  exit 1
fi

echo
echo "==> APKs built"
for f in "$OUT_DIR"/*.apk; do
  [ -f "$f" ] || continue
  printf "    %-34s %s\n" "$(basename "$f")" "$(ls -lh "$f" | awk '{print $5}')"
done

APKSIGNER="$(ls -1 "$ANDROID_HOME"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -1)"
if [ ! -x "$APKSIGNER" ]; then
  echo "No apksigner found under $ANDROID_HOME/build-tools" >&2
  exit 1
fi

echo
echo "==> Signature"
"$APKSIGNER" verify --print-certs "$APK" 2>/dev/null | grep -v '^WARNING' | head -4

# Every artefact has to be signed with the project key, not the debug key the
# template leaves in place -- a split APK is a separate artefact and gets the
# same check.
for f in "$OUT_DIR"/*.apk; do
  [ -f "$f" ] || continue
  if ! "$APKSIGNER" verify "$f" >/dev/null 2>&1; then
    echo "REFUSING: $(basename "$f") does not verify" >&2
    exit 1
  fi
done
echo "    all APKs verify"
