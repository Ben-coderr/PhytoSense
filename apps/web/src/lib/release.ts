/**
 * The single place the published Android release is named.
 *
 * The download link and the button label both derive from APK_VERSION, because
 * they drifted apart once already: the link was bumped to 2.2.0 while the label
 * in packages/i18n still read "(v2.0.0)", so the site advertised a version it
 * was not serving. Keeping one constant makes that mismatch impossible.
 *
 * When publishing a new release, change APK_VERSION here and nowhere else.
 */
export const APK_VERSION = "2.2.0";

export const REPO_URL = "https://github.com/Ben-coderr/PhytoSense";

/** 64-bit ARM: every Android phone sold for years. */
export const APK_URL =
  `${REPO_URL}/releases/download/v${APK_VERSION}/PhytoSense-${APK_VERSION}-arm64-v8a.apk`;

/** 32-bit ARM, for older devices that cannot run the arm64 build. */
export const APK_URL_32 =
  `${REPO_URL}/releases/download/v${APK_VERSION}/PhytoSense-${APK_VERSION}-armeabi-v7a.apk`;

/** The GitHub release page, which lists both builds and their checksums. */
export const RELEASE_URL = `${REPO_URL}/releases/tag/v${APK_VERSION}`;
