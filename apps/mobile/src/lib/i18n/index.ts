import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as Localization from 'expo-localization';
import AsyncStorage from '@react-native-async-storage/async-storage';

import en from '../../../../../packages/i18n/en.json';
import fr from '../../../../../packages/i18n/fr.json';
import ar from '../../../../../packages/i18n/ar.json';

const resources = {
  en: { translation: en },
  fr: { translation: fr },
  ar: { translation: ar },
};

export const LANGUAGE_KEY = 'phytosense.language';

// Detect system locale as the first-run default only.
const deviceLocale = Localization.getLocales()[0]?.languageCode || 'fr';
const initialLang = ['en', 'fr', 'ar'].includes(deviceLocale) ? deviceLocale : 'fr';

i18n
  .use(initReactI18next)
  .init({
    compatibilityJSON: 'v4',
    resources,
    lng: initialLang,
    fallbackLng: 'fr',
    interpolation: {
      escapeValue: false,
    },
  });

/**
 * Restore the language the user chose.
 *
 * Without this, picking Arabic appeared to do nothing. Arabic flips the layout,
 * which means I18nManager.forceRTL and a reload (see ./rtl.ts) -- and the
 * reload started the app fresh, where i18n read the device locale again and
 * came back in French or English. The choice was lost in the very act of
 * applying it, so Arabic was unreachable on a non-Arabic device.
 *
 * init stays synchronous so no screen renders without a language; this runs
 * straight after and switches if a saved choice differs.
 */
export async function restoreSavedLanguage(): Promise<void> {
  try {
    const saved = await AsyncStorage.getItem(LANGUAGE_KEY);
    if (saved && ['en', 'fr', 'ar'].includes(saved) && saved !== i18n.language) {
      await i18n.changeLanguage(saved);
    }
  } catch {
    // Storage unavailable: the device locale remains, which is a reasonable
    // default rather than a failure worth surfacing.
  }
}

export async function saveLanguage(lang: string): Promise<void> {
  try {
    await AsyncStorage.setItem(LANGUAGE_KEY, lang);
  } catch {
    // Non-fatal: the switch still applies for this session.
  }
}

export default i18n;
