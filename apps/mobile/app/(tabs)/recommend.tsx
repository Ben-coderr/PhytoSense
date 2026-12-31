import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  Sparkles,
  ShieldAlert,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  Info,
} from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import { apiFetch } from '../../src/lib/api/client';
import { recommendOffline, offlineNeeds } from '../../src/lib/recommend/offline';
import { colors, shadows, radii } from '../../src/lib/theme/tokens';

// Taken from the ontology that actually drives scoring, so the chips cannot
// drift from the keys the engine knows. The list used to be retyped here.
const NEEDS_LIST = offlineNeeds().map((n) => ({
  key: n.key,
  label: n.label_en,
  category: n.category,
}));


export default function RecommendScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [selectedNeed, setSelectedNeed] = useState('skin.acne');
  const [isPregnant, setIsPregnant] = useState(false);
  const [isChild, setIsChild] = useState(false);
  const [hasAsteraceaeAllergy, setHasAsteraceaeAllergy] = useState(false);

  const [loading, setLoading] = useState(false);
  const [isOfflineEngine, setIsOfflineEngine] = useState(false);
  const [results, setResults] = useState<any[]>([]);
  const [excludedCount, setExcludedCount] = useState(0);
  const [totalMatches, setTotalMatches] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [disclaimer, setDisclaimer] = useState<string | null>(null);


  const fetchRecommendations = async (
    needKey: string,
    pregnant: boolean,
    child: boolean,
    allergy: boolean
  ) => {
    setLoading(true);
    setErrorMsg(null);
    const profile = {
      pregnant,
      child,
      allergy_families: allergy ? ['Asteraceae'] : [],
    };

    try {
      const data = await apiFetch('/v1/recommend', {
        method: 'POST',
        body: JSON.stringify({ needs: [needKey], profile, limit: 5 }),
        timeoutMs: 6000,
      });

      setResults(data.results || []);
      setExcludedCount(data.excluded_for_safety || 0);
      setTotalMatches(data.total_matches ?? (data.results || []).length);
      setDisclaimer(data.disclaimer || null);
      setIsOfflineEngine(false);
    } catch (e: any) {
      if (!e?.offline) {
        setResults([]);
        setErrorMsg(e?.message || 'Recommendation failed.');
        setLoading(false);
        return;
      }

      // Offline: score the bundled catalogue with the same rules the server
      // uses. This used to return a hardcoded list of plants that are not in
      // the catalogue, each with an invented Grade A and a written rationale.
      const data = recommendOffline([needKey], profile, 5);
      setResults(data.results);
      setExcludedCount(data.excluded_for_safety);
      setTotalMatches(data.total_matches);
      setDisclaimer(null);
      setIsOfflineEngine(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecommendations(selectedNeed, isPregnant, isChild, hasAsteraceaeAllergy);
  }, [selectedNeed, isPregnant, isChild, hasAsteraceaeAllergy]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* Header Banner */}
      <View style={styles.headerCard}>
        <View style={styles.badge}>
          <Sparkles size={13} color={colors.primary} />
          <Text style={styles.badgeText}>{t('mobile.recommend.badge', { defaultValue: 'Curated Algerian catalogue' })}</Text>
        </View>
        <Text style={styles.headerTitle}>{t('mobile.recommend.title', { defaultValue: 'Therapeutic Care Advisor' })}</Text>
        <Text style={styles.headerSubtitle}>
          {t('mobile.recommend.subtitle', { defaultValue: 'Plants are ranked by the activities recorded for them in the catalogue and by what the source study measured. Contraindicated plants are removed before ranking.' })}
        </Text>
      </View>

      {/* Needs Chips */}
      <Text style={styles.sectionTitle}>{t('mobile.recommend.needQuestion', { defaultValue: 'What do you need help with?' })}</Text>
      <View style={styles.chipsContainer}>
        {NEEDS_LIST.map((item) => {
          const isSelected = selectedNeed === item.key;
          const shortKey = item.key.split('.')[1];
          const translatedLabel = t(`mobile.recommend.needs.${shortKey}`, { defaultValue: item.label });
          return (
            <TouchableOpacity
              key={item.key}
              style={[styles.chip, isSelected && styles.chipSelected]}
              onPress={() => setSelectedNeed(item.key)}
              activeOpacity={0.75}
            >
              <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                {translatedLabel}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Safety & Contraindication Filters */}
      <View style={styles.safetyCard}>
        <View style={styles.safetyHeader}>
          <ShieldAlert size={18} color={colors.accentAmber} />
          <Text style={styles.safetyTitle}>{t('mobile.recommend.safetyTitle', { defaultValue: 'Safety & Tolerance Profile' })}</Text>
        </View>
        <Text style={styles.safetySubtitle}>
          {t('mobile.recommend.safetySubtitle', { defaultValue: 'Deterministic safety barriers automatically exclude risky or contraindicated species.' })}
        </Text>

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t('mobile.recommend.pregnantLabel', { defaultValue: 'Pregnant or Lactating Patient' })}</Text>
          <Switch
            value={isPregnant}
            onValueChange={setIsPregnant}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={isPregnant ? colors.surface : colors.surface}
          />
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t('mobile.recommend.pediatricLabel', { defaultValue: 'Pediatric Subject (< 12 years)' })}</Text>
          <Switch
            value={isChild}
            onValueChange={setIsChild}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={isChild ? colors.surface : colors.surface}
          />
        </View>

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>{t('mobile.recommend.allergyLabel', { defaultValue: 'Asteraceae Allergy (Chamomile, Arnica)' })}</Text>
          <Switch
            value={hasAsteraceaeAllergy}
            onValueChange={setHasAsteraceaeAllergy}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor={hasAsteraceaeAllergy ? colors.surface : colors.surface}
          />
        </View>

        {excludedCount > 0 && (
          <View style={styles.excludedBanner}>
            <ShieldCheck size={14} color={colors.primary} />
            <Text style={styles.excludedText}>
              {t('mobile.recommend.excludedBanner', {
                count: excludedCount,
                defaultValue: `${excludedCount} species excluded for medical safety compliance`
              })}
            </Text>
          </View>
        )}
      </View>

      {/* Recommended Plants List */}
      <View style={styles.resultsHeaderRow}>
        <Text style={styles.sectionTitle}>{t('mobile.recommend.rankedTitle', { defaultValue: 'Ranked Recommendations' })}</Text>
        {loading && <ActivityIndicator size="small" color={colors.primary} />}
      </View>

      {isOfflineEngine && (
        <View style={styles.offlineNotice}>
          <Sparkles size={13} color={colors.primary} />
          <Text style={styles.offlineNoticeText}>
            {t('mobile.recommend.offlineNotice', { defaultValue: 'Offline — ranked from the catalogue stored on this device, with the same rules as the server.' })}
          </Text>
        </View>
      )}

      {errorMsg && !loading && (
        <View style={styles.errorBox}>
          <AlertTriangle size={18} color={colors.accentRose} />
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      )}

      {!loading && !errorMsg && results.length === 0 && (
        <View style={styles.emptyBox}>
          <Info size={20} color={colors.textSecondary} />
          <Text style={styles.emptyText}>
            {excludedCount > 0
              ? t('mobile.recommend.allExcluded', {
                  count: excludedCount,
                  defaultValue: `No plant in the catalogue matches this need once your safety filters are applied (${excludedCount} excluded).`,
                })
              : t('mobile.recommend.noMatch', {
                  defaultValue: 'No plant in the catalogue has a documented activity for this need.',
                })}
          </Text>
        </View>
      )}

      {results.map((plant, index) => {
        // Only real scores. This used to fall back to 85%, and to label the
        // first result "Grade A" and the rest "Grade B" purely by position.
        const scorePercent =
          typeof plant.score === 'number' ? Math.round(plant.score * 100) : null;
        const basis = plant.evidence_basis as string | undefined;
        const basisLabel =
          basis === 'in_vivo'
            ? t('mobile.recommend.inVivo', { defaultValue: 'In vivo study' })
            : basis === 'in_vitro'
            ? t('mobile.recommend.inVitro', { defaultValue: 'In vitro study' })
            : t('mobile.recommend.basisUnspecified', { defaultValue: 'Study type unspecified' });

        return (
          <TouchableOpacity
            key={plant.plant_id || index}
            style={styles.resultCard}
            onPress={() => router.push(`/plant/${plant.plant_id}`)}
            activeOpacity={0.85}
          >
            <View style={styles.resultTopRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.resultLatin}>{plant.accepted_name}</Text>
                {(plant.names?.ar || plant.names?.fr) && (
                  <Text style={styles.resultVernacular}>
                    {[plant.names?.ar, plant.names?.fr].filter(Boolean).join(' • ')}
                  </Text>
                )}
              </View>

              {scorePercent !== null && (
                <View style={styles.scoreBadge}>
                  <Text style={styles.scoreText}>
                    {t('mobile.recommend.match', {
                      percent: scorePercent,
                      defaultValue: `${scorePercent}% match`,
                    })}
                  </Text>
                </View>
              )}
            </View>

            {/* What the match is actually based on */}
            <View style={styles.rationaleBox}>
              <View style={styles.gradeBadge}>
                <Text style={styles.gradeText}>{basisLabel}</Text>
              </View>
              {plant.matched_activities?.length > 0 && (
                <Text style={styles.matchedActivities}>
                  {plant.matched_activities.join(' · ')}
                </Text>
              )}
              {plant.evidence_excerpt ? (
                <Text style={styles.rationaleText} numberOfLines={3}>
                  “{plant.evidence_excerpt}”
                </Text>
              ) : null}
              {plant.source_study ? (
                <Text style={styles.sourceStudy}>
                  {t('mobile.recommend.source', { defaultValue: 'Source' })}: {plant.source_study}
                </Text>
              ) : null}
            </View>

            {plant.safety_banners?.length > 0 && (
              <View style={styles.warningBanner}>
                <AlertTriangle size={14} color={colors.accentAmber} />
                <Text style={styles.warningText} numberOfLines={3}>
                  {plant.safety_banners[0].note}
                </Text>
              </View>
            )}

            <View style={styles.cardFooter}>
              <Text style={styles.viewDetailsText}>
                {t('mobile.recommend.viewMonograph', { defaultValue: 'View monograph' })}
              </Text>
              <ChevronRight size={16} color={colors.primary} />
            </View>
          </TouchableOpacity>
        );
      })}

      {results.length > 0 && totalMatches > results.length && (
        <Text style={styles.moreMatches}>
          {t('mobile.recommend.moreMatches', {
            shown: results.length,
            total: totalMatches,
            defaultValue: `Showing ${results.length} of ${totalMatches} matching plants.`,
          })}
        </Text>
      )}

      {disclaimer && (
        <View style={styles.disclaimerBox}>
          <Info size={15} color={colors.textSecondary} />
          <Text style={styles.disclaimerText}>{disclaimer}</Text>
        </View>
      )}

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.accentRoseTint ?? colors.accentRoseTint,
    borderRadius: radii.lg,
    padding: 14,
    marginTop: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.accentRose,
  },
  emptyBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 16,
    marginTop: 14,
  },
  emptyText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  matchedActivities: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primary,
    marginTop: 7,
  },
  sourceStudy: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 7,
    fontStyle: 'italic',
  },
  moreMatches: {
    fontSize: 12.5,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 4,
  },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 13,
    marginTop: 14,
  },
  disclaimerText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: 18,
    paddingBottom: 100,
  },

  headerCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 24,
    ...shadows.card,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.full,
    alignSelf: 'flex-start',
    marginBottom: 12,
  },
  badgeText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  headerSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 12,
  },
  chipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 24,
  },
  chip: {
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.subtle,
  },
  chipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chipTextSelected: {
    color: colors.surface,
    fontWeight: '700',
  },
  safetyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 24,
    ...shadows.card,
  },
  safetyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  safetyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  safetySubtitle: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
    marginBottom: 14,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  excludedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryTint,
    padding: 10,
    borderRadius: radii.md,
    marginTop: 14,
  },
  excludedText: {
    fontSize: 12,
    color: colors.primaryDark,
    fontWeight: '600',
  },
  resultsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  resultCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
    ...shadows.card,
  },
  resultTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  resultLatin: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    fontStyle: 'italic',
  },
  resultVernacular: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
    marginTop: 2,
  },
  scoreBadge: {
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.primaryMuted,
  },
  scoreText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
  },
  rationaleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surfaceSubtle,
    padding: 12,
    borderRadius: radii.md,
    marginBottom: 12,
  },
  gradeBadge: {
    backgroundColor: colors.accentAmberTint,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.xs,
    borderWidth: 1,
    borderColor: colors.accentAmber,
  },
  gradeText: {
    color: colors.accentAmber,
    fontSize: 10,
    fontWeight: '800',
  },
  rationaleText: {
    flex: 1,
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accentAmberTint,
    padding: 8,
    borderRadius: radii.sm,
    marginBottom: 12,
  },
  warningText: {
    fontSize: 11,
    color: colors.accentAmber,
    fontWeight: '600',
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  viewDetailsText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  offlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryTint,
    borderColor: colors.primaryMuted,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.md,
    marginBottom: 14,
  },
  offlineNoticeText: {
    fontSize: 12,
    color: colors.primaryDark,
    fontWeight: '700',
  },
});
