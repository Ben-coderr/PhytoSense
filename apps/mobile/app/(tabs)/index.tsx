import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Image,
  ImageBackground,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Camera,
  Search,
  Sparkles,
  Sprout,
  ArrowRight,
  BookOpen,
  CloudSun,
  ShieldCheck,
  Leaf,
  Droplets,
  MapPin,
  ChevronRight,
  Zap,
  ThermometerSun,
  Award,
  Activity,
  Layers,
  Compass,
} from 'lucide-react-native';

import { colors, shadows, radii } from '../../src/lib/theme/tokens';
import plantsSeed from '../../src/lib/db/plants_seed.json';
import { apiFetch } from '../../src/lib/api/client';

const QUICK_FILTERS = [
  { label: 'Thyme (Zaatar)', query: 'Thymus' },
  { label: 'Lavender', query: 'Lavandula' },
  { label: 'Chih (Wormwood)', query: 'Artemisia' },
  { label: 'Rosemary (Iklil)', query: 'Rosmarinus' },
  { label: 'Numidian Fir', query: 'Abies' },
];

/**
 * The spotlight is built from the bundled catalogue, not written by hand.
 *
 * The hand-written version was wrong in every way a list can be: the ids did
 * not match the names beside them (id 48 was labelled Artemisia herba-alba but
 * is Echium trygorrhizum; id 46 was labelled Rosmarinus officinalis but is
 * Daucus carota), so tapping a card opened a different species. The bioactives
 * ("Thymoquinone & Nigellone") and the efficacies ("Bronchodilator & Immune
 * Defense") were not in the data at all, and every card claimed "Grade A" --
 * a scale this catalogue does not use. What it does record is the basis for
 * each activity: in vitro, in vivo, or unspecified.
 *
 * Deriving it means the card cannot drift from the record again.
 */
type Spotlight = {
  id: number;
  scientific: string;
  vernacular: string;
  family: string;
  basis: string | null;
  compounds: string;
  activities: string;
};

const CATALOGUE_STATS = {
  taxa: (plantsSeed as any[]).length,
  families: new Set((plantsSeed as any[]).map((p) => p.family).filter(Boolean)).size,
  activities: new Set(
    (plantsSeed as any[]).flatMap((p) => (p.activities || []).map((a: any) => a.code))
  ).size,
  compounds: new Set((plantsSeed as any[]).flatMap((p) => p.compounds || [])).size,
};

function buildSpotlight(lang: string): Spotlight[] {
  const labelFor = (a: any) =>
    (lang === 'ar' ? a.label_ar : lang === 'en' ? a.label_en : a.label_fr) || a.code;

  return (plantsSeed as any[])
    // Only plants that actually carry both an activity and a compound: a
    // spotlight with nothing recorded to show is just a name.
    .filter((p) => (p.activities?.length ?? 0) > 0 && (p.compounds?.length ?? 0) > 0)
    // Prefer the strongest basis the catalogue records.
    .sort((a, b) => {
      const rank = (p: any) =>
        p.activities.some((x: any) => x.basis === 'in_vivo') ? 0 :
        p.activities.some((x: any) => x.basis === 'in_vitro') ? 1 : 2;
      return rank(a) - rank(b) || (b.activities.length - a.activities.length);
    })
    .slice(0, 6)
    .map((p) => {
      const vern = [p.french_name, p.arabic_name].filter(Boolean).join(' • ');
      const bases = new Set(p.activities.map((a: any) => a.basis).filter(Boolean));
      return {
        id: p.id,
        scientific: String(p.accepted_name || '').trim(),
        vernacular: vern,
        family: p.family || '',
        // Shown only when the catalogue states one, rather than inventing a grade.
        basis: bases.has('in_vivo') ? 'in vivo'
             : bases.has('in_vitro') ? 'in vitro'
             : null,
        compounds: (p.compounds as string[]).slice(0, 3).join(', '),
        activities: p.activities.slice(0, 3).map(labelFor).join(', '),
      };
    });
}

/**
 * Regions carry their coordinates; the figures come from the agronomy engine.
 *
 * They used to be written in: Algiers was fixed at "3.2 mm/d" ET0, "8.8 L/m2"
 * and "7.4 pH" whatever the date. The card presented them as readings. The
 * real value for Algiers on the day this was written is 1.6 mm/d -- the
 * constants were not merely unsourced, they were seasonally wrong, because
 * ET0 in a Mediterranean winter is about half its summer figure.
 *
 * Soil pH is gone rather than computed: nothing in this system measures it,
 * and no amount of weather data substitutes for a soil test.
 */
const REGIONS_DATA = [
  { name: 'Algiers', title: 'Algiers (Coastal Tell)', lat: 36.75, lon: 3.06, climate: 'Sub-humid Mediterranean' },
  { name: 'Oran', title: 'Oran (Western Coast)', lat: 35.70, lon: -0.63, climate: 'Semi-arid Coastal' },
  { name: 'Constantine', title: 'Constantine (High Plain)', lat: 36.37, lon: 6.61, climate: 'Continental Mediterranean' },
  { name: 'Batna', title: 'Batna (Aurès)', lat: 35.56, lon: 6.17, climate: 'Semi-arid Highland' },
  { name: 'Biskra', title: 'Biskra (Saharan Gateway)', lat: 34.85, lon: 5.73, climate: 'Arid Oasis Ecosystem' },
];

export default function HomeScreen() {
  const router = useRouter();
  const { t, i18n } = useTranslation();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRegionIdx, setSelectedRegionIdx] = useState(0);
  const [regionAgro, setRegionAgro] = useState<any>(null);
  const [regionState, setRegionState] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [selectedSpotlightIdx, setSelectedSpotlightIdx] = useState(0);

  const activeRegion = REGIONS_DATA[selectedRegionIdx];

  // Fetch the selected region's current figures. There is no offline
  // equivalent -- ET0 needs today's weather -- so when the call fails the
  // card says so instead of falling back to numbers nobody measured.
  useEffect(() => {
    let cancelled = false;
    setRegionState('loading');
    setRegionAgro(null);
    apiFetch(
      `/v1/cultivation/irrigation?lat=${activeRegion.lat}&lon=${activeRegion.lon}` +
        `&scientific_name=${encodeURIComponent('Thymus')}`,
      { timeoutMs: 15000 }
    )
      .then((res: any) => {
        if (cancelled) return;
        setRegionAgro(res);
        setRegionState('ready');
      })
      .catch(() => {
        if (!cancelled) setRegionState('offline');
      });
    return () => { cancelled = true; };
  }, [selectedRegionIdx]);

  const today = regionAgro?.daily_plan?.[0];
  const spotlightTaxa = React.useMemo(() => buildSpotlight(i18n.language || 'fr'), [i18n.language]);
  const activeSpotlight = spotlightTaxa[selectedSpotlightIdx] ?? spotlightTaxa[0];

  const handleSearchSubmit = () => {
    if (searchQuery.trim().length > 0) {
      router.push(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    } else {
      router.push('/search');
    }
  };

  const handleFilterClick = (query: string) => {
    router.push(`/search?q=${encodeURIComponent(query)}`);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* 1. Immersive Botanical Mountain Hero Card */}
      <ImageBackground
        source={require('../../assets/hero_bg.jpg')}
        style={styles.heroCard}
        imageStyle={styles.heroCardImage}
        resizeMode="cover"
      >
        {/* Subtle white-to-transparent gradient on the left for maximum text readability, leaving the lush dewy leaves and mountain panorama on the right 100% visible */}
        <LinearGradient
          colors={[
            'rgba(255, 255, 255, 0.94)',
            'rgba(255, 255, 255, 0.82)',
            'rgba(255, 255, 255, 0.35)',
            'rgba(255, 255, 255, 0.0)',
          ]}
          locations={[0, 0.35, 0.65, 0.9]}
          start={{ x: 0, y: 0.2 }}
          end={{ x: 1, y: 0.2 }}
          style={StyleSheet.absoluteFill}
        />

        {/* Hero Content Layer */}
        <View style={styles.heroContent}>
          {/* Brand & Tech Hierarchy Badges */}
          <View style={styles.badgeRow}>
            <View style={styles.brandEmblemPill}>
              <Leaf size={14} color="#059669" strokeWidth={2.5} />
              <Text style={styles.brandEmblemText}>PhytoSense</Text>
            </View>
            <View style={styles.badgeOffline}>
              <ShieldCheck size={13} color="#2563EB" />
              <Text style={styles.badgeOfflineText}>
                {t('mobile.home.badgeOffline', { defaultValue: '100% Offline SQLite' })}
              </Text>
            </View>
          </View>

          {/* Left-Aligned Botanical Typography */}
          <View style={styles.heroHeadlineBlock}>
            <Text style={styles.heroTitle}>
              {t('mobile.home.heroTitle', { defaultValue: "Decode Nature's Chemistry" })}
            </Text>
            <Text style={styles.heroSubtitle}>
              {t('mobile.home.heroSubtitle', { defaultValue: 'AI Botanical Intelligence • 155 Curated Taxa' })}
            </Text>
          </View>

          {/* Primary Action: Prominent Rounded Search Bar */}
          <View style={styles.searchBar}>
            <Search size={20} color="#059669" style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('mobile.home.searchPlaceholder', { defaultValue: 'Search Latin, French, or Arabic name...' })}
              placeholderTextColor="#64748B"
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleSearchSubmit}
              returnKeyType="search"
            />
            <TouchableOpacity
              style={styles.searchBtn}
              onPress={handleSearchSubmit}
              activeOpacity={0.8}
              accessibilityLabel="Search"
            >
              <ArrowRight size={17} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {/* Suggested / Popular Searches */}
          <View style={styles.popularRow}>
            <Text style={styles.popularLabel}>{t('mobile.home.popular', { defaultValue: 'Popular:' })}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickFiltersScroll}
            >
              {QUICK_FILTERS.map((f, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.filterChip}
                  onPress={() => handleFilterClick(f.query)}
                  activeOpacity={0.7}
                >
                  <Leaf size={11} color="#059669" />
                  <Text style={styles.filterChipText}>{f.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </ImageBackground>

      {/* 2. Visual Statistics & Proof of Knowledge Cards */}
      <View style={styles.statsGrid}>
        <View style={[styles.statCard, { borderColor: colors.primaryMuted }]}>
          <View style={[styles.statIconBox, { backgroundColor: colors.primaryTint }]}>
            <Leaf size={15} color="#059669" />
          </View>
          <Text style={[styles.statValue, { color: colors.primary }]}>{CATALOGUE_STATS.taxa}</Text>
          <Text style={styles.statLabel}>{t('mobile.home.taxa', { defaultValue: 'Curated Taxa' })}</Text>
        </View>

        <View style={[styles.statCard, { borderColor: colors.accentBlueTint }]}>
          <View style={[styles.statIconBox, { backgroundColor: colors.accentBlueTint }]}>
            <Layers size={15} color="#2563EB" />
          </View>
          <Text style={[styles.statValue, { color: colors.accentBlue }]}>{CATALOGUE_STATS.families}</Text>
          <Text style={styles.statLabel}>{t('mobile.home.families', { defaultValue: 'Families' })}</Text>
        </View>

        <View style={[styles.statCard, { borderColor: colors.accentAmberTint }]}>
          <View style={[styles.statIconBox, { backgroundColor: colors.accentAmberTint }]}>
            <Zap size={15} color="#D97706" />
          </View>
          <Text style={[styles.statValue, { color: colors.warning }]}>{CATALOGUE_STATS.compounds}</Text>
          <Text style={styles.statLabel}>{t('mobile.home.compounds', { defaultValue: 'Compounds' })}</Text>
        </View>

        <View style={[styles.statCard, { borderColor: colors.accentPurpleTint }]}>
          <View style={[styles.statIconBox, { backgroundColor: colors.accentPurpleTint }]}>
            <Sprout size={15} color="#7C3AED" />
          </View>
          <Text style={[styles.statValue, { color: colors.accentPurple }]}>{CATALOGUE_STATS.activities}</Text>
          <Text style={styles.statLabel}>{t('mobile.home.activities', { defaultValue: 'Activities' })}</Text>
        </View>
      </View>

      {/* 3. Product Feature Modules (Controlled Color Coding & Watermarks) */}
      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>
          {t('mobile.home.modulesTitle', { defaultValue: 'Essential Modules' })}
        </Text>
        <Text style={styles.sectionSubtitle}>
          {t('mobile.home.modulesSub', { defaultValue: 'Select a tool to launch' })}
        </Text>
      </View>

      <View style={styles.actionGrid}>
        {/* Module 1: Scan & Identify (Nature / AI Vision - Green) */}
        <TouchableOpacity
          style={[styles.actionCard, { borderColor: colors.primaryMuted }]}
          onPress={() => router.push('/scan')}
          activeOpacity={0.82}
        >
          {/* Subtle Corner Motif */}
          <Camera size={56} color="#059669" style={styles.cardWatermark} />

          <View style={styles.actionCardHeader}>
            <View style={[styles.actionIconBox, { backgroundColor: colors.primaryTint, borderColor: colors.primaryMuted }]}>
              <Camera size={20} color="#059669" />
            </View>
            <View style={[styles.actionBadge, { backgroundColor: colors.primaryTint }]}>
              <Text style={[styles.actionBadgeText, { color: colors.primary }]}>{t('mobile.home.badgeVision', { defaultValue: 'Photo ID' })}</Text>
            </View>
          </View>
          <View style={styles.actionBody}>
            <Text style={styles.actionTitle} numberOfLines={1}>
              {t('mobile.home.scanTitle', { defaultValue: 'Scan & Identify' })}
            </Text>
            <Text style={styles.actionDesc} numberOfLines={2}>
              {t('mobile.home.scanDesc', { defaultValue: 'Real-time leaf, flower & bark recognition' })}
            </Text>
          </View>
          <View style={styles.actionFooter}>
            <Text style={[styles.actionFooterLink, { color: colors.primary }]}>
              {t('mobile.home.scanAction', { defaultValue: 'Launch Camera' })}
            </Text>
            <ArrowRight size={13} color="#059669" />
          </View>
        </TouchableOpacity>

        {/* Module 2: Botanical Catalog (Data / Offline - Blue) */}
        <TouchableOpacity
          style={[styles.actionCard, { borderColor: colors.accentBlueTint }]}
          onPress={() => router.push('/search')}
          activeOpacity={0.82}
        >
          {/* Subtle Corner Motif */}
          <Search size={56} color="#2563EB" style={styles.cardWatermark} />

          <View style={styles.actionCardHeader}>
            <View style={[styles.actionIconBox, { backgroundColor: colors.accentBlueTint, borderColor: colors.accentBlueEdge }]}>
              <Search size={20} color="#2563EB" />
            </View>
            <View style={[styles.actionBadge, { backgroundColor: colors.accentBlueTint }]}>
              <Text style={[styles.actionBadgeText, { color: colors.accentBlue }]}>{t('mobile.home.badgeSearch', { defaultValue: 'Works offline' })}</Text>
            </View>
          </View>
          <View style={styles.actionBody}>
            <Text style={styles.actionTitle} numberOfLines={1}>
              {t('mobile.home.catalogTitle', { defaultValue: 'Botanical Catalog' })}
            </Text>
            <Text style={styles.actionDesc} numberOfLines={2}>
              {t('mobile.home.catalogDesc', { defaultValue: '155 endemic taxa with verified chemistry' })}
            </Text>
          </View>
          <View style={styles.actionFooter}>
            <Text style={[styles.actionFooterLink, { color: colors.accentBlue }]}>
              {t('mobile.home.catalogAction', { defaultValue: 'Browse Catalog' })}
            </Text>
            <ArrowRight size={13} color="#2563EB" />
          </View>
        </TouchableOpacity>

        {/* Module 3: Care Advisor (Care / Remedies - Amber/Orange) */}
        <TouchableOpacity
          style={[styles.actionCard, { borderColor: colors.accentAmberTint }]}
          onPress={() => router.push('/recommend')}
          activeOpacity={0.82}
        >
          {/* Subtle Corner Motif */}
          <Sparkles size={56} color="#D97706" style={styles.cardWatermark} />

          <View style={styles.actionCardHeader}>
            <View style={[styles.actionIconBox, { backgroundColor: colors.accentAmberTint, borderColor: colors.accentAmberEdge }]}>
              <Sparkles size={20} color="#D97706" />
            </View>
            <View style={[styles.actionBadge, { backgroundColor: colors.accentAmberTint }]}>
              <Text style={[styles.actionBadgeText, { color: colors.warning }]}>
                {t('mobile.home.advisorBadge', { defaultValue: 'With cautions' })}
              </Text>
            </View>
          </View>
          <View style={styles.actionBody}>
            <Text style={styles.actionTitle} numberOfLines={1}>
              {t('mobile.home.advisorTitle', { defaultValue: 'Care Advisor' })}
            </Text>
            <Text style={styles.actionDesc} numberOfLines={2}>
              {t('mobile.home.advisorDesc', { defaultValue: 'Traditional uses and recorded cautions' })}
            </Text>
          </View>
          <View style={styles.actionFooter}>
            <Text style={[styles.actionFooterLink, { color: colors.warning }]}>
              {t('mobile.home.advisorAction', { defaultValue: 'Find Remedies' })}
            </Text>
            <ArrowRight size={13} color="#D97706" />
          </View>
        </TouchableOpacity>

        {/* Module 4: Agronomy & Climate (Agriculture - Purple) */}
        <TouchableOpacity
          style={[styles.actionCard, { borderColor: colors.accentPurpleTint }]}
          onPress={() => router.push('/garden')}
          activeOpacity={0.82}
        >
          {/* Subtle Corner Motif */}
          <Sprout size={56} color="#7C3AED" style={styles.cardWatermark} />

          <View style={styles.actionCardHeader}>
            <View style={[styles.actionIconBox, { backgroundColor: colors.accentPurpleTint, borderColor: colors.accentPurpleTint }]}>
              <Sprout size={20} color="#7C3AED" />
            </View>
            <View style={[styles.actionBadge, { backgroundColor: colors.accentPurpleTint }]}>
              <Text style={[styles.actionBadgeText, { color: colors.accentPurple }]}>{t('mobile.home.badgeAgronomy', { defaultValue: 'Irrigation' })}</Text>
            </View>
          </View>
          <View style={styles.actionBody}>
            <Text style={styles.actionTitle} numberOfLines={1}>
              {t('mobile.home.gardenTitle', { defaultValue: 'Agronomy & Climate' })}
            </Text>
            <Text style={styles.actionDesc} numberOfLines={2}>
              {t('mobile.home.gardenDesc', { defaultValue: 'Bioclimatic suitability & irrigation schedules' })}
            </Text>
          </View>
          <View style={styles.actionFooter}>
            <Text style={[styles.actionFooterLink, { color: colors.accentPurple }]}>
              {t('mobile.home.gardenAction', { defaultValue: 'View Calendar' })}
            </Text>
            <ArrowRight size={13} color="#7C3AED" />
          </View>
        </TouchableOpacity>
      </View>

      {/* 4. Regional Agronomy Glance Widget */}
      <View style={styles.regionalCard}>
        <View style={styles.regionalHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <MapPin size={17} color="#059669" />
            <Text style={styles.regionalTitle}>
              {t('mobile.home.regionalTitle', { defaultValue: 'Regional Agronomy' })}
            </Text>
          </View>
          <View style={styles.seasonBadge}>
            <Text style={styles.seasonBadgeText}>
              {regionState === 'ready'
                ? t('mobile.home.liveFigures', { defaultValue: 'Today, from Open-Meteo' })
                : regionState === 'loading'
                  ? t('common.loading', { defaultValue: 'Loading…' })
                  : t('mobile.home.needsConnection', { defaultValue: 'Needs a connection' })}
            </Text>
          </View>
        </View>

        {/* Region Pills Selector */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.regionsScroll}
        >
          {REGIONS_DATA.map((reg, idx) => {
            const isSelected = selectedRegionIdx === idx;
            return (
              <TouchableOpacity
                key={reg.name}
                style={[styles.regionChip, isSelected && styles.regionChipActive]}
                onPress={() => setSelectedRegionIdx(idx)}
                activeOpacity={0.7}
              >
                <Text style={[styles.regionChipText, isSelected && styles.regionChipTextActive]}>
                  {reg.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <Text style={styles.regionSub}>{activeRegion.title} • {activeRegion.climate}</Text>

        {/* Regional Visual Telemetry Cards */}
        <View style={styles.regionalMetricsRow}>
          <View style={styles.regionalMetricBox}>
            <View style={[styles.metricIconCircle, { backgroundColor: colors.accentAmberTint }]}>
              <CloudSun size={15} color="#D97706" />
            </View>
            <Text style={styles.regionalMetricVal}>
              {today ? `${today.et0_mm} mm` : regionState === 'loading' ? '—' : '—'}
            </Text>
            <Text style={styles.regionalMetricLabel}>{t('mobile.home.et0Rate', { defaultValue: 'ET₀ Rate' })}</Text>
          </View>
          <View style={styles.regionalMetricBox}>
            <View style={[styles.metricIconCircle, { backgroundColor: colors.accentBlueTint }]}>
              <Droplets size={15} color="#0284C7" />
            </View>
            <Text style={styles.regionalMetricVal}>
              {today ? `${today.water_need_litres_per_m2} L/m²` : '—'}
            </Text>
            <Text style={styles.regionalMetricLabel}>{t('mobile.home.waterNeed', { defaultValue: 'Water Need' })}</Text>
          </View>
          <View style={styles.regionalMetricBox}>
            <View style={[styles.metricIconCircle, { backgroundColor: colors.primaryTint }]}>
              <ThermometerSun size={15} color="#059669" />
            </View>
            <Text style={styles.regionalMetricVal}>
              {today?.temp_max != null ? `${today.temp_max}°C` : '—'}
            </Text>
            <Text style={styles.regionalMetricLabel}>{t('mobile.home.tempMax', { defaultValue: 'Max today' })}</Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.regionalActionBtn}
          onPress={() => router.push('/garden')}
          activeOpacity={0.8}
        >
          <Text style={styles.regionalActionText}>
            {t('mobile.home.regionalAction', { defaultValue: 'Open Precision Agronomy Model' })}
          </Text>
          <ArrowRight size={15} color="#059669" />
        </TouchableOpacity>
      </View>

      {/* 5. Endemic Flora Spotlight */}
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Award size={17} color="#059669" />
          <Text style={styles.sectionTitle}>
            {t('mobile.home.spotlightTitle', { defaultValue: 'Endemic Flora Spotlight' })}
          </Text>
        </View>
        <TouchableOpacity onPress={() => router.push('/search')} activeOpacity={0.7}>
          <Text style={styles.seeAllText}>
            {t('mobile.home.exploreAll', { defaultValue: 'Explore 155 Taxa' })}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Species Selector Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.spotlightScroll}
      >
        {spotlightTaxa.map((taxon, idx) => {
          const isSelected = selectedSpotlightIdx === idx;
          return (
            <TouchableOpacity
              key={taxon.id}
              style={[styles.spotlightChip, isSelected && styles.spotlightChipActive]}
              onPress={() => setSelectedSpotlightIdx(idx)}
              activeOpacity={0.7}
            >
              <Text style={[styles.spotlightChipText, isSelected && styles.spotlightChipTextActive]}>
                {taxon.scientific.split(' ')[0]} {taxon.scientific.split(' ')[1]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Active Spotlight Plant Card */}
      <TouchableOpacity
        style={styles.featuredCard}
        onPress={() => router.push(`/plant/${activeSpotlight.id}`)}
        activeOpacity={0.85}
      >
        <View style={styles.featuredHeader}>
          <View style={styles.featuredIconBox}>
            <Sprout size={22} color="#059669" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featuredLatin}>{activeSpotlight.scientific}</Text>
            <Text style={styles.featuredVernacular}>{activeSpotlight.vernacular}</Text>
          </View>
          {activeSpotlight.basis ? (
            <View style={styles.gradeBadge}>
              <Text style={styles.gradeBadgeText}>{activeSpotlight.basis}</Text>
            </View>
          ) : null}
        </View>

        {/* Clinical Efficacy Highlight Badge */}
        <View style={styles.efficacyBox}>
          <Zap size={14} color="#059669" />
          <Text style={styles.efficacyText}>{activeSpotlight.activities}</Text>
        </View>

        {/* Telemetry Tag Row */}
        <View style={styles.tagRow}>
          <View style={styles.familyTag}>
            <Text style={styles.familyTagText}>{activeSpotlight.family}</Text>
          </View>
          <View style={styles.compoundTag}>
            <Activity size={10} color="#065F46" style={{ marginRight: 3 }} />
            <Text style={styles.compoundTagText}>{activeSpotlight.compounds}</Text>
          </View>

        </View>

        <View style={styles.featuredFooter}>
          <Text style={styles.featuredFooterText}>
            {t('mobile.recommend.viewMonograph', { defaultValue: 'View Clinical Monograph' })}
          </Text>
          <ChevronRight size={16} color="#059669" />
        </View>
      </TouchableOpacity>

      {/* 6. Field Herbarium & Digital Logbook Card */}
      <TouchableOpacity
        style={styles.journalCard}
        onPress={() => router.push('/journal')}
        activeOpacity={0.85}
      >
        <View style={styles.journalIconBox}>
          <BookOpen size={22} color="#059669" />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.journalHeaderRow}>
            <Text style={styles.journalTitle}>
              {t('mobile.home.journalTitle', { defaultValue: 'Field Herbarium & Journal' })}
            </Text>
            <ChevronRight size={16} color="#059669" />
          </View>
          <Text style={styles.journalDesc}>
            {t('mobile.home.journalDesc', { defaultValue: 'Geo-tagged specimen observations & offline logs.' })}
          </Text>
          <View style={styles.journalPillRow}>
            <View style={styles.journalPill}>
              <Text style={styles.journalPillText}>{t('mobile.home.gpsTagged', { defaultValue: 'GPS Tagged' })}</Text>
            </View>
            <View style={styles.journalPill}>
              <Text style={styles.journalPillText}>{t('mobile.home.offlineReady', { defaultValue: 'Offline Ready' })}</Text>
            </View>
            <View style={styles.journalPill}>
              <Text style={styles.journalPillText}>{t('mobile.home.photoDossier', { defaultValue: 'Photo Dossier' })}</Text>
            </View>
          </View>
        </View>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: 16,
    paddingBottom: 110,
  },

  /* Hero Section */
  heroCard: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#0F291E',
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.85)',
    marginBottom: 16,
    minHeight: 275,
    ...shadows.card,
  },
  heroCardImage: {
    borderRadius: 26,
    width: '100%',
    height: '100%',
  },
  heroContent: {
    padding: 18,
    zIndex: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  brandEmblemPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: colors.primaryMuted,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radii.full,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 1,
  },
  brandEmblemText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  badgeOffline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: colors.accentBlueEdge,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: radii.full,
    shadowColor: colors.accentBlue,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 1,
  },
  badgeOfflineText: {
    color: colors.accentBlue,
    fontSize: 11.5,
    fontWeight: '700',
  },
  heroHeadlineBlock: {
    maxWidth: '75%',
    marginBottom: 16,
  },
  heroTitle: {
    color: colors.textPrimary,
    fontSize: 25,
    fontWeight: '900',
    letterSpacing: -0.6,
    lineHeight: 31,
    marginBottom: 4,
  },
  heroSubtitle: {
    color: colors.textSecondary,
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: -0.1,
    lineHeight: 18,
  },

  /* Search Bar inside Hero */
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 20,
    paddingLeft: 14,
    paddingRight: 6,
    height: 52,
    borderWidth: 1.5,
    borderColor: 'rgba(226, 232, 240, 0.95)',
    marginBottom: 12,
    shadowColor: colors.textPrimary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  searchIcon: {
    marginRight: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  searchBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Popular Searches Row */
  popularRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  popularLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  quickFiltersScroll: {
    gap: 7,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderColor: 'rgba(226, 232, 240, 0.9)',
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 5.5,
    borderRadius: radii.full,
    shadowColor: colors.textPrimary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  filterChipText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },

  /* 4-Item Statistics Grid */
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    ...shadows.subtle,
  },
  statIconBox: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  statValue: {
    fontSize: 14.5,
    fontWeight: '900',
    marginBottom: 1,
  },
  statLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.textMuted,
    textAlign: 'center',
  },

  /* Section Headers */
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    marginTop: 2,
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 16.5,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  sectionSubtitle: {
    color: colors.textMuted,
    fontSize: 11.5,
    fontWeight: '600',
  },
  seeAllText: {
    color: colors.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },

  /* Feature Modules 2x2 Grid */
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 20,
  },
  actionCard: {
    position: 'relative',
    overflow: 'hidden',
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    justifyContent: 'space-between',
    minHeight: 144,
    ...shadows.subtle,
  },
  cardWatermark: {
    position: 'absolute',
    right: -10,
    bottom: -10,
    opacity: 0.06,
  },
  actionCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  actionIconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  actionBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: radii.xs,
  },
  actionBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  actionBody: {
    marginBottom: 8,
  },
  actionTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 3,
    letterSpacing: -0.2,
  },
  actionDesc: {
    fontSize: 11,
    color: colors.textMuted,
    lineHeight: 15,
  },
  actionFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: colors.background,
  },
  actionFooterLink: {
    fontSize: 11,
    fontWeight: '700',
  },

  /* Regional Agronomy Card */
  regionalCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 20,
    ...shadows.card,
  },
  regionalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  regionalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  seasonBadge: {
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: radii.full,
  },
  seasonBadgeText: {
    color: colors.primary,
    fontSize: 10.5,
    fontWeight: '700',
  },
  regionsScroll: {
    gap: 7,
    marginBottom: 10,
  },
  regionChip: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 5.5,
    borderRadius: radii.md,
  },
  regionChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  regionChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  regionChipTextActive: {
    color: colors.surface,
    fontWeight: '700',
  },
  regionSub: {
    fontSize: 11.5,
    color: colors.textMuted,
    fontWeight: '500',
    marginBottom: 12,
  },
  regionalMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  regionalMetricBox: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: colors.surfaceSubtle,
  },
  metricIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  regionalMetricVal: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 1,
  },
  regionalMetricLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    color: colors.textMuted,
  },
  regionalActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: colors.primaryTint,
  },
  regionalActionText: {
    color: colors.primary,
    fontSize: 12.5,
    fontWeight: '700',
  },

  /* Spotlight Section */
  spotlightScroll: {
    gap: 7,
    marginBottom: 12,
  },
  spotlightChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 5.5,
    borderRadius: radii.full,
    ...shadows.subtle,
  },
  spotlightChipActive: {
    backgroundColor: colors.primaryTint,
    borderColor: colors.primary,
  },
  spotlightChipText: {
    fontSize: 11.5,
    fontStyle: 'italic',
    fontWeight: '600',
    color: colors.textSecondary,
  },
  spotlightChipTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },

  /* Featured Plant Card */
  featuredCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 18,
    ...shadows.card,
  },
  featuredHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  featuredIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredLatin: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
    fontStyle: 'italic',
  },
  featuredVernacular: {
    fontSize: 11.5,
    color: colors.textMuted,
    fontWeight: '600',
    marginTop: 1,
  },
  gradeBadge: {
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: radii.xs,
    borderWidth: 1,
    borderColor: colors.primaryMuted,
  },
  gradeBadgeText: {
    color: colors.primary,
    fontSize: 10.5,
    fontWeight: '700',
  },
  efficacyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryTint,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.primaryTint,
  },
  efficacyText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#166534',
    flex: 1,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  familyTag: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: radii.xs,
  },
  familyTagText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  compoundTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: radii.xs,
  },
  compoundTagText: {
    fontSize: 9.5,
    color: colors.primary,
    fontWeight: '700',
  },
  indicationTag: {
    backgroundColor: colors.accentAmberTint,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: radii.xs,
  },
  indicationTagText: {
    fontSize: 9.5,
    color: colors.warning,
    fontWeight: '700',
  },
  featuredFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceSubtle,
  },
  featuredFooterText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },

  /* Field Herbarium Card */
  journalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
    ...shadows.card,
  },
  journalIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  journalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  journalTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  journalDesc: {
    fontSize: 11,
    color: colors.textMuted,
    lineHeight: 15,
    marginBottom: 6,
  },
  journalPillRow: {
    flexDirection: 'row',
    gap: 5,
  },
  journalPill: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.xs,
  },
  journalPillText: {
    fontSize: 9,
    color: colors.textMuted,
    fontWeight: '600',
  },
});
