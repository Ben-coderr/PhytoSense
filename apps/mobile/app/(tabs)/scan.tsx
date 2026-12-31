import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera,
  Image as ImageIcon,
  Sparkles,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  Layers,
} from 'lucide-react-native';
import { useTranslation } from 'react-i18next';

import { apiFetch } from '../../src/lib/api/client';
import { addJournalEntry } from '../../src/lib/db/sqlite';
import { colors, shadows, radii } from '../../src/lib/theme/tokens';

const ORGANS = [
  { key: 'auto', labelKey: 'mobile.scan.autoDetect', defaultLabel: 'Auto Detect' },
  { key: 'leaf', labelKey: 'mobile.scan.leaf', defaultLabel: 'Leaf' },
  { key: 'flower', labelKey: 'mobile.scan.flower', defaultLabel: 'Flower' },
  { key: 'fruit', labelKey: 'mobile.scan.fruit', defaultLabel: 'Fruit' },
  { key: 'bark', labelKey: 'mobile.scan.bark', defaultLabel: 'Bark' },
];

export default function ScanScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  const [selectedOrgan, setSelectedOrgan] = useState('auto');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [currentBase64, setCurrentBase64] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resultData, setResultData] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<{ title: string; body: string; canSave: boolean } | null>(null);
  const [saved, setSaved] = useState(false);

  const pickImage = async (fromCamera: boolean) => {
    try {
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.8,
        base64: true,
      };

      let result;
      if (fromCamera) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          setErrorMsg('Camera permission required to capture specimens.');
          return;
        }
        result = await ImagePicker.launchCameraAsync(options);
      } else {
        result = await ImagePicker.launchImageLibraryAsync(options);
      }

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        setSelectedImage(asset.uri);
        setCurrentBase64(asset.base64 || null);
        setSaved(false);
        uploadAndIdentify(asset.uri, selectedOrgan, asset.base64 || null);
      }
    } catch (e: any) {
      setErrorMsg(e.message || 'Failed to select image.');
    }
  };

  const uploadAndIdentify = async (uri: string, organ: string, b64Data?: string | null) => {
    setLoading(true);
    setErrorMsg(null);
    setUnavailable(null);
    setResultData(null);

    try {
      const b64 = b64Data || currentBase64;
      if (!b64) {
        throw new Error('Image data not available for recognition.');
      }

      const bodyPayload: Record<string, any> = { image_base64: b64 };
      if (organ !== 'auto') {
        bodyPayload.organ = organ;
      }

      const data = await apiFetch('/v1/identify', {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
        timeoutMs: 20000,
      });

      const match = data.found_local && data.results?.length ? data.results[0] : null;
      setResultData({
        scientific_name: match?.scientific_name ?? data.scientific_name,
        vernacular_name: match?.french_name ?? null,
        arabic_name: match?.arabic_name ?? null,
        // Only a real score, never a stand-in. The card hides the meter when
        // this is null rather than showing an invented 88%.
        match_score: match?.similarity_score ?? null,
        found_in_local_db: Boolean(data.found_local),
        candidates: data.candidates ?? [],
        plant_id: match?.id ?? null,
        provider: data.meta?.provider ?? null,
        message: data.message ?? null,
      });
    } catch (e: any) {
      // Identification requires a vision provider over the network. There is
      // no offline substitute, so this reports what is actually wrong.
      //
      // It used to guess instead: the catch block searched the local catalogue
      // for a term picked from the chosen organ ('flower' -> Lavandula) and
      // presented the result as an identification at 85% confidence, without
      // ever having looked at the photo.
      if (e?.offline) {
        setUnavailable({
          title: t('mobile.scan.offlineTitle', { defaultValue: 'No connection' }),
          body: t('mobile.scan.offlineBody', {
            defaultValue:
              'Photo identification runs on a vision service and needs a connection. Your photo can be saved to the herbarium and identified later.',
          }),
          canSave: true,
        });
      } else if (e?.requiresApiKey) {
        setUnavailable({
          title: t('mobile.scan.unconfiguredTitle', { defaultValue: 'Identification not configured' }),
          body: e.message,
          canSave: true,
        });
      } else if (e?.status === 404) {
        setUnavailable({
          title: t('mobile.scan.noMatchTitle', { defaultValue: 'No plant recognised' }),
          body: t('mobile.scan.noMatchBody', {
            defaultValue:
              'No species could be recognised in this photo. Try a closer, well-lit shot of a single leaf, flower or fruit.',
          }),
          canSave: true,
        });
      } else {
        setErrorMsg(e?.message || 'Identification failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const saveToHerbarium = async () => {
    if (!selectedImage) return;
    try {
      await addJournalEntry({
        plant_name: t('mobile.scan.unidentified', { defaultValue: 'Unidentified specimen' }),
        notes: t('mobile.scan.pendingNote', {
          defaultValue: 'Captured offline — awaiting identification.',
        }),
        photo_uri: selectedImage,
      });
      setSaved(true);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Could not save to herbarium.');
    }
  };


  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* Header Banner */}
      <View style={styles.headerCard}>
        <View style={styles.badge}>
          <Sparkles size={13} color={colors.primary} />
          <Text style={styles.badgeText}>{t('mobile.scan.badge', { defaultValue: 'Multi-Provider Vision' })}</Text>
        </View>
        <Text style={styles.headerTitle}>{t('mobile.scan.title', { defaultValue: 'Botanical Recognition' })}</Text>
        <Text style={styles.headerSubtitle}>
          {t('mobile.scan.subtitle', { defaultValue: 'Capture a focused photo of leaves, flowers, or fruit. The resilient vision router balances Pl@ntNet and Kindwise automatically.' })}
        </Text>
      </View>

      {/* Organ Selector Chips */}
      <Text style={styles.sectionLabel}>{t('mobile.scan.targetOrgan', { defaultValue: 'Target Plant Organ:' })}</Text>
      <View style={styles.organsRow}>
        {ORGANS.map((org) => {
          const active = selectedOrgan === org.key;
          return (
            <TouchableOpacity
              key={org.key}
              style={[styles.organChip, active && styles.organChipActive]}
              onPress={() => setSelectedOrgan(org.key)}
              activeOpacity={0.7}
            >
              <Text style={[styles.organChipText, active && styles.organChipTextActive]}>
                {t(org.labelKey, { defaultValue: org.defaultLabel })}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Photo Frame / Viewfinder */}
      <View style={styles.viewfinderCard}>
        {selectedImage ? (
          <View style={styles.previewContainer}>
            <Image source={{ uri: selectedImage }} style={styles.previewImage} resizeMode="cover" />
            <TouchableOpacity
              style={styles.retakeButton}
              onPress={() => setSelectedImage(null)}
              activeOpacity={0.8}
            >
              <RefreshCw size={14} color="#FFFFFF" />
              <Text style={styles.retakeText}>{t('mobile.scan.retake', { defaultValue: 'Retake Photo' })}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.placeholderContainer}>
            <View style={styles.cameraIconBox}>
              <Camera size={36} color={colors.primary} />
            </View>
            <Text style={styles.placeholderTitle}>{t('mobile.scan.noPhotoTitle', { defaultValue: 'No photo captured yet' })}</Text>
            <Text style={styles.placeholderDesc}>
              {t('mobile.scan.noPhotoDesc', { defaultValue: 'Ensure specimen is well-lit and centered for optimal accuracy.' })}
            </Text>
          </View>
        )}
      </View>

      {/* Capture Actions */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          style={styles.cameraBtn}
          onPress={() => pickImage(true)}
          activeOpacity={0.85}
        >
          <Camera size={20} color="#FFFFFF" />
          <Text style={styles.cameraBtnText}>{t('mobile.scan.takePhoto', { defaultValue: 'Take Live Photo' })}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.galleryBtn}
          onPress={() => pickImage(false)}
          activeOpacity={0.85}
        >
          <ImageIcon size={20} color={colors.primary} />
          <Text style={styles.galleryBtnText}>{t('mobile.scan.openGallery', { defaultValue: 'Open Gallery' })}</Text>
        </TouchableOpacity>
      </View>

      {/* Loading Indicator */}
      {loading && (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingTitle}>{t('mobile.scan.analyzing', { defaultValue: 'Analyzing botanical morphology...' })}</Text>
          <Text style={styles.loadingSubtitle}>{t('mobile.scan.analyzingSub', { defaultValue: 'Evaluating taxonomic features via multi-tier vision router' })}</Text>
        </View>
      )}

      {/* Error Message */}
      {errorMsg && (
        <View style={styles.errorBox}>
          <AlertCircle size={20} color={colors.accentRose} />
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      )}

      {/* Feature unavailable / no match -- an honest state, not a guess */}
      {unavailable && !loading && (
        <View style={styles.unavailableCard}>
          <View style={styles.unavailableIconBox}>
            <AlertCircle size={22} color={colors.accentAmber} />
          </View>
          <Text style={styles.unavailableTitle}>{unavailable.title}</Text>
          <Text style={styles.unavailableBody}>{unavailable.body}</Text>

          {unavailable.canSave && selectedImage && (
            <TouchableOpacity
              style={[styles.saveSpecimenBtn, saved && styles.saveSpecimenBtnDone]}
              onPress={saveToHerbarium}
              disabled={saved}
              activeOpacity={0.85}
            >
              {saved ? <CheckCircle2 size={17} color={colors.primary} /> : <Layers size={17} color="#FFFFFF" />}
              <Text style={[styles.saveSpecimenText, saved && styles.saveSpecimenTextDone]}>
                {saved
                  ? t('mobile.scan.savedToHerbarium', { defaultValue: 'Saved to herbarium' })
                  : t('mobile.scan.saveToHerbarium', { defaultValue: 'Save photo to herbarium' })}
              </Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.searchInsteadBtn}
            onPress={() => router.push('/(tabs)/search')}
            activeOpacity={0.85}
          >
            <Text style={styles.searchInsteadText}>
              {t('mobile.scan.searchByName', { defaultValue: 'Search by name instead' })}
            </Text>
            <ArrowRight size={16} color={colors.primary} />
          </TouchableOpacity>
        </View>
      )}

      {/* Identification Results Card */}
      {resultData && !loading && (
        <View style={styles.resultCard}>
          <View style={styles.resultHeader}>
            <View style={styles.resultBadgeRow}>
              <View style={styles.successBadge}>
                <CheckCircle2 size={13} color={colors.primary} />
                <Text style={styles.successBadgeText}>
                  {t('mobile.scan.visualMatch', { defaultValue: 'Visual match found' })}
                </Text>
              </View>
              {resultData.provider && (
                <View style={styles.providerBadge}>
                  <Text style={styles.providerBadgeText}>{resultData.provider}</Text>
                </View>
              )}
            </View>

            <Text style={styles.resultLatin}>{resultData.scientific_name}</Text>
            {(resultData.vernacular_name || resultData.arabic_name) && (
              <Text style={styles.resultVernacular}>
                {resultData.vernacular_name || resultData.arabic_name}
              </Text>
            )}
          </View>

          {/* Catalogue match strength. Shown only when the API returned a real
              score -- it used to default to 88% whenever none was present. */}
          {typeof resultData.match_score === 'number' && (
            <View style={styles.confidenceSection}>
              <View style={styles.confidenceHeader}>
                <Text style={styles.confidenceLabel}>
                  {t('mobile.scan.nameMatch', { defaultValue: 'Name match with catalogue' })}
                </Text>
                <Text style={styles.confidenceValue}>{Math.round(resultData.match_score)}%</Text>
              </View>
              <View style={styles.progressBarBg}>
                <View
                  style={[styles.progressBarFill, { width: `${Math.round(resultData.match_score)}%` }]}
                />
              </View>
            </View>
          )}

          <View style={styles.localMatchBox}>
            <Layers size={16} color={resultData.found_in_local_db ? colors.primary : colors.accentAmber} />
            <Text style={styles.localMatchText}>
              {resultData.found_in_local_db
                ? t('mobile.scan.curatedRecordNote', {
                    defaultValue: 'Record found in the curated Algerian flora dataset.',
                  })
                : resultData.message ||
                  t('mobile.scan.notInCatalogue', {
                    defaultValue:
                      'Recognised, but this species is not in the curated Algerian dataset, so there is no local monograph for it.',
                  })}
            </Text>
          </View>

          {/* Other species the vision service considered */}
          {resultData.candidates?.length > 1 && (
            <View style={styles.candidatesBox}>
              <Text style={styles.candidatesLabel}>
                {t('mobile.scan.otherCandidates', { defaultValue: 'Also considered' })}
              </Text>
              {resultData.candidates.slice(1, 4).map((c: any, i: number) => (
                <Text key={i} style={styles.candidateItem}>
                  • {typeof c === 'string' ? c : c.scientific_name}
                  {typeof c?.score === 'number' ? `  ${Math.round(c.score * 100)}%` : ''}
                </Text>
              ))}
            </View>
          )}

          {resultData.plant_id ? (
            <TouchableOpacity
              style={styles.openDossierBtn}
              onPress={() => router.push(`/plant/${resultData.plant_id}`)}
              activeOpacity={0.85}
            >
              <Text style={styles.openDossierText}>
                {t('mobile.scan.openDossier', { defaultValue: 'View botanical dossier' })}
              </Text>
              <ArrowRight size={18} color="#FFFFFF" />
            </TouchableOpacity>
          ) : null}
        </View>
      )}

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  unavailableCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: 18,
    alignItems: 'center',
    ...shadows.card,
  },
  unavailableIconBox: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accentAmberTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  unavailableTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 6,
  },
  unavailableBody: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 16,
  },
  saveSpecimenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: radii.lg,
    alignSelf: 'stretch',
  },
  saveSpecimenBtnDone: {
    backgroundColor: colors.primaryTint,
  },
  saveSpecimenText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '700',
  },
  saveSpecimenTextDone: {
    color: colors.primary,
  },
  searchInsteadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    marginTop: 4,
  },
  searchInsteadText: {
    color: colors.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  candidatesBox: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  candidatesLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 7,
  },
  candidateItem: {
    fontSize: 13,
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginBottom: 4,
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
    marginBottom: 20,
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
    marginBottom: 10,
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
  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 10,
  },
  organsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
    flexWrap: 'wrap',
  },
  organChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.subtle,
  },
  organChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  organChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  organChipTextActive: {
    color: colors.surface,
    fontWeight: '700',
  },
  viewfinderCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    height: 240,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
    ...shadows.card,
  },
  previewContainer: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  retakeButton: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  retakeText: {
    color: colors.surface,
    fontSize: 11,
    fontWeight: '700',
  },
  placeholderContainer: {
    alignItems: 'center',
    paddingHorizontal: 30,
  },
  cameraIconBox: {
    width: 68,
    height: 68,
    borderRadius: radii.full,
    backgroundColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  placeholderTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  placeholderDesc: {
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 20,
  },
  cameraBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radii.lg,
    ...shadows.card,
  },
  cameraBtnText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '700',
  },
  galleryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    paddingVertical: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  galleryBtnText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  loadingBox: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 20,
    ...shadows.card,
  },
  loadingTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 12,
    marginBottom: 4,
  },
  loadingSubtitle: {
    fontSize: 12,
    color: colors.textMuted,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.accentRoseTint,
    borderRadius: radii.md,
    padding: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.accentRose,
  },
  errorText: {
    color: colors.accentRose,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  resultCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  resultHeader: {
    marginBottom: 16,
  },
  resultBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  successBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryTint,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.full,
  },
  successBadgeText: {
    color: colors.primaryDark,
    fontSize: 11,
    fontWeight: '700',
  },
  providerBadge: {
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  providerBadgeText: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '600',
  },
  resultLatin: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.textPrimary,
    fontStyle: 'italic',
  },
  resultVernacular: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 2,
    fontWeight: '500',
  },
  confidenceSection: {
    marginBottom: 16,
  },
  confidenceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  confidenceLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  confidenceValue: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  progressBarBg: {
    height: 8,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.full,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: colors.primary,
    borderRadius: radii.full,
  },
  localMatchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primaryTint,
    padding: 12,
    borderRadius: radii.md,
    marginBottom: 18,
  },
  localMatchText: {
    fontSize: 12,
    color: colors.primaryDark,
    fontWeight: '600',
    flex: 1,
  },
  openDossierBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radii.lg,
    ...shadows.elevated,
  },
  openDossierText: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '700',
  },
});
