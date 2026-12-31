import React, { useEffect, useCallback } from 'react';
import { Stack } from 'expo-router';
import { StatusBar, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import {
  Cairo_400Regular,
  Cairo_500Medium,
  Cairo_600SemiBold,
  Cairo_700Bold,
} from '@expo-google-fonts/cairo';
import {
  IBMPlexSans_400Regular,
  IBMPlexSans_500Medium,
  IBMPlexSans_600SemiBold,
  IBMPlexSans_700Bold,
} from '@expo-google-fonts/ibm-plex-sans';

import { colors, fonts } from '../src/lib/theme/tokens';
import { applyDefaultFont } from '../src/lib/theme/applyFont';
import { restoreSavedLanguage } from '../src/lib/i18n';

import '../src/lib/i18n';
import { applyDirection } from '../src/lib/i18n/rtl';
import i18n from '../src/lib/i18n';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 1000 * 60 * 60 * 24, // 24h caching for static botanical data
    },
  },
});

import { useTranslation, I18nextProvider } from 'react-i18next';

function InnerLayout() {
  const { t } = useTranslation();

  useEffect(() => {
    (async () => {
      // Restore first: the saved choice decides both the direction and the font.
      await restoreSavedLanguage();
      const currentLang = (i18n.language || 'fr') as 'en' | 'fr' | 'ar';
      applyDirection(currentLang);
      applyDefaultFont(currentLang === 'ar');
    })();
  }, []);

  // The default face has to follow the language, not just the first render:
  // switching to Arabic must bring Cairo with it.
  useEffect(() => {
    const onChange = (lng: string) => applyDefaultFont(lng === 'ar');
    i18n.on('languageChanged', onChange);
    return () => { i18n.off('languageChanged', onChange); };
  }, []);

  return (
    <Stack
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.surface,
        },
        headerTintColor: colors.primary,
        headerTitleStyle: {
          fontFamily: fonts.semibold,
          fontSize: 17,
          color: colors.textPrimary,
        },
        headerShadowVisible: false,
        contentStyle: {
          backgroundColor: colors.background,
        },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="plant/[id]"
        options={{
          title: t('mobile.plant.monograph', { defaultValue: 'Botanical Monograph' }),
          headerBackTitle: t('common.back', { defaultValue: 'Back' }),
        }}
      />
      <Stack.Screen
        name="research/[taxon]"
        options={{
          title: t('mobile.research.title', { defaultValue: 'Deep Research AI' }),
          headerBackTitle: t('common.back', { defaultValue: 'Back' }),
        }}
      />
      <Stack.Screen
        name="journal/index"
        options={{
          title: t('mobile.journal.title', { defaultValue: 'Field Herbarium' }),
          headerBackTitle: t('common.back', { defaultValue: 'Back' }),
        }}
      />
    </Stack>
  );
}

SplashScreen.preventAutoHideAsync().catch(() => {
  /* already hidden, or unavailable in this runtime */
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Cairo_400Regular,
    Cairo_500Medium,
    Cairo_600SemiBold,
    Cairo_700Bold,
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexSans_700Bold,
  });

  const onReady = useCallback(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded, fontError]);

  // A font that fails to load must not block the app: fontError lets it
  // through on the system face rather than hanging on the splash screen.
  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider onLayout={onReady}>
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <StatusBar barStyle="dark-content" />
          <InnerLayout />
        </QueryClientProvider>
      </I18nextProvider>
    </SafeAreaProvider>
  );
}
