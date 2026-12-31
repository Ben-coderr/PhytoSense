/**
 * PhytoSense design tokens, mobile.
 *
 * These are a direct port of the web tokens in apps/web/src/app/globals.css.
 * Before this, mobile ran a bright emerald palette on cool slate greys while
 * the web ran deep forest green on warm off-white -- the two halves of one
 * product looked like two different products.
 *
 * The key names are unchanged on purpose: nine files already import them, so
 * the values move and the call sites do not.
 */

export const colors = {
  // Backgrounds -- warm off-white, not slate.
  background: '#F6F7F6', // web --page
  surface: '#FFFFFF', // web --surface
  surfaceSubtle: '#F1F3F1', // web --surface-sunk
  surfaceHover: '#FAFBFA', // web --surface-hover

  // Botanical green. Deep and muted, not the bright Tailwind emerald.
  primary: '#1F6B45', // web --accent
  primaryDark: '#175234', // web --accent-deep
  primaryDeep: '#0F3A24',
  primaryLight: '#2A8A59', // web --accent-bright
  primaryMuted: '#BEDBCB', // web --accent-edge
  primaryTint: '#EEF5F1', // web --accent-wash

  // Supporting tones. Each is the web's semantic colour, so a caution on the
  // phone is the same caution on the site.
  accentBlue: '#1F5A86', // web --info
  accentBlueTint: '#EEF4FA', // web --info-wash
  accentBlueEdge: '#C5DAED', // web --info-edge
  accentAmber: '#8A5410', // web --caution
  accentAmberTint: '#FDF4E6', // web --caution-wash
  accentAmberEdge: '#F0DCB8', // web --caution-edge
  accentRose: '#9C2F26', // web --critical
  accentRoseTint: '#FDEEEC', // web --critical-wash
  accentRoseEdge: '#F2CDC9', // web --critical-edge
  // The web has no violet. Kept so existing screens compile, toned to the
  // same muted family rather than Tailwind's Violet 600.
  accentPurple: '#4B4A7A',
  accentPurpleTint: '#F0F0F6',

  // Text
  textPrimary: '#16201C', // web --ink
  textSecondary: '#41504A', // web --ink-mid
  textMuted: '#697772', // web --ink-muted
  textLight: '#949E99', // web --ink-faint
  textWhite: '#FFFFFF',
  onAccent: '#FFFFFF',

  // Rules
  border: '#E6E9E6', // web --rule
  borderSubtle: '#F1F3F1',
  borderStrong: '#D3D8D4', // web --rule-strong
  borderActive: '#1F6B45',

  // Semantic states
  success: '#1F6B45', // web --ok
  successTint: '#EEF5F1',
  warning: '#8A5410', // web --caution
  warningTint: '#FDF4E6',
  danger: '#9C2F26', // web --critical
  dangerTint: '#FDEEEC',
  info: '#1F5A86', // web --info
  infoTint: '#EEF4FA',
};

/**
 * Font families. Loaded in app/_layout.tsx; the names here must match the keys
 * passed to useFonts.
 *
 * Arabic gets Cairo, which is what the web uses for --font-ar and what the
 * app previously had no way to apply at all: no font was ever loaded, so
 * Arabic fell back to the system face.
 */
export const fonts = {
  regular: 'IBMPlexSans_400Regular',
  medium: 'IBMPlexSans_500Medium',
  semibold: 'IBMPlexSans_600SemiBold',
  bold: 'IBMPlexSans_700Bold',

  arRegular: 'Cairo_400Regular',
  arMedium: 'Cairo_500Medium',
  arSemibold: 'Cairo_600SemiBold',
  arBold: 'Cairo_700Bold',
};

type Weight = 'regular' | 'medium' | 'semibold' | 'bold';

/** Pick the right face for the active script. Pass `isArabic` from i18n. */
export function fontFamily(weight: Weight = 'regular', isArabic = false): string {
  if (!isArabic) return fonts[weight];
  const map: Record<Weight, string> = {
    regular: fonts.arRegular,
    medium: fonts.arMedium,
    semibold: fonts.arSemibold,
    bold: fonts.arBold,
  };
  return map[weight];
}

/** Matches the web's --t-* scale, converted from rem at 16px. */
export const typography = {
  xs: 12,
  sm: 13,
  base: 15,
  md: 17,
  lg: 21,
  xl: 28,
  xxl: 36,
};

/** Matches the web's --s-* scale exactly. */
export const spacing = {
  s1: 4,
  s2: 8,
  s3: 12,
  s4: 16,
  s5: 24,
  s6: 32,
  s7: 48,
  s8: 64,
  s9: 96,
};

/**
 * Shadows. Softened and tinted toward the ink colour rather than pure black,
 * which is what gives the web surfaces their quieter edge.
 */
export const shadows = {
  subtle: {
    shadowColor: '#16201C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  card: {
    shadowColor: '#16201C',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  elevated: {
    shadowColor: '#16201C',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 4,
  },
  floating: {
    shadowColor: '#16201C',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 24,
    elevation: 8,
  },
};

export const radii = {
  xs: 6,
  sm: 8,
  md: 10,
  lg: 14,
  xl: 18,
  full: 9999,
};
