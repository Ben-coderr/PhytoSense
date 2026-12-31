import { Text, TextInput } from 'react-native';
import { fonts } from './tokens';

/**
 * Make every <Text> use the loaded faces, and switch script with the language.
 *
 * React Native has no font fallback chain: unlike CSS, `fontFamily` takes one
 * family and a glyph it does not have renders from the system face instead.
 * IBM Plex Sans carries no Arabic, so Arabic text under it silently falls back
 * -- which is the state the app was already in, since no font was loaded at
 * all. Switching the default with the language is therefore the only way Cairo
 * reaches Arabic without annotating every style in the app.
 *
 * `defaultProps` on Text is long-standing React Native practice for exactly
 * this and still works on 0.86. It is applied under the component's own style,
 * so any explicit fontFamily in a StyleSheet still wins.
 */
export function applyDefaultFont(isArabic: boolean): void {
  const family = isArabic ? fonts.arRegular : fonts.regular;

  for (const Component of [Text, TextInput] as any[]) {
    Component.defaultProps = Component.defaultProps || {};
    const existing = Component.defaultProps.style;
    Component.defaultProps.style = Array.isArray(existing)
      ? [{ fontFamily: family }, ...existing.slice(1)]
      : [{ fontFamily: family }];
    // Arabic numerals and punctuation sit better with the Latin face's
    // metrics; letting the family drive line height keeps both scripts legible.
    Component.defaultProps.allowFontScaling = true;
  }
}

/**
 * Weight needs the matching face, not a numeric weight: with a custom family,
 * `fontWeight: '700'` asks the system to synthesise bold and the result is
 * uneven. Use this in StyleSheets where a weight is meant.
 */
export function weighted(weight: 'regular' | 'medium' | 'semibold' | 'bold', isArabic = false) {
  const latin = { regular: fonts.regular, medium: fonts.medium, semibold: fonts.semibold, bold: fonts.bold };
  const arabic = { regular: fonts.arRegular, medium: fonts.arMedium, semibold: fonts.arSemibold, bold: fonts.arBold };
  return { fontFamily: (isArabic ? arabic : latin)[weight] };
}
