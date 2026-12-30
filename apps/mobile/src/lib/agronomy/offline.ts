/**
 * Offline agronomy: real computation from stored crop parameters and the last
 * weather this device actually received.
 *
 * What this replaces: the previous version returned a suitability of 92% for
 * everywhere in Algeria except three cities it checked by name, together with
 * an annual rainfall figure chosen from the city, "2850 hours/year" of
 * sunshine, an irrigation plan whose dates were hardcoded to October, and
 * diagnoses carrying invented confidences of 0.92 and 0.94. None of it was
 * computed, and none of it was labelled as an estimate.
 *
 * The rules here:
 *   - Crop ranges, Kc, GDD base and sowing windows come from crop_params.json,
 *     exported from the same config the server uses. These are stored facts and
 *     need no network.
 *   - Anything that depends on weather is computed from the cached forecast, and
 *     carries how old that cache is.
 *   - With no cache, the function returns `available: false` and an explanation.
 *     It never falls back to a figure.
 */

import cropParams from '../db/crop_params.json';
import diagnosticRules from '../db/diagnostic_rules.json';
import { loadWeather, cacheAgeDays, CachedWeather } from './weatherCache';

interface Range {
  abs_min: number;
  opt_min: number;
  opt_max: number;
  abs_max: number;
}

interface CropProfile {
  names?: string[];
  temp: Range;
  rain: Range;
  ph: Range;
  kc_mid: number;
  gdd_base: number;
  gdd_to_harvest?: number;
  sowing_months: number[];
  harvest_months: number[];
  harvest_advice?: string;
}

const PARAMS = cropParams as unknown as {
  default_mediterranean: CropProfile;
  crops: Record<string, CropProfile>;
};

const RULES = diagnosticRules as unknown as Array<{
  id: string;
  name_fr: string;
  name_en: string;
  name_ar: string;
  category: string;
  triggers: string[];
  description: string;
  organic_treatment: string[];
  prevention: string;
}>;

/**
 * FAO-ECOCROP trapezoidal membership function. Identical to `trapezoid` in
 * services/api/app/services/cultivation_service.py.
 */
export function trapezoid(x: number, a: number, b: number, c: number, d: number): number {
  if (x <= a || x >= d) return 0;
  if (x >= b && x <= c) return 1;
  if (x < b) return b - a !== 0 ? (x - a) / (b - a) : 1;
  return d - c !== 0 ? (d - x) / (d - c) : 1;
}

export function findCropProfile(name?: string | null): { key: string; profile: CropProfile } {
  if (name) {
    const needle = name.toLowerCase();
    for (const [key, profile] of Object.entries(PARAMS.crops ?? {})) {
      if (key.toLowerCase() === needle) return { key, profile };
      for (const alias of profile.names ?? []) {
        if (needle.includes(alias.toLowerCase()) || alias.toLowerCase().includes(needle)) {
          return { key, profile };
        }
      }
    }
  }
  // Falling back to the generic Mediterranean profile is reported to the
  // caller, so the UI can say the figures are not crop-specific.
  return { key: 'default_mediterranean', profile: PARAMS.default_mediterranean };
}

export interface OfflineUnavailable {
  available: false;
  reason: string;
}

interface CacheMeta {
  from_cache: true;
  cached_at: string;
  cache_age_days: number;
  is_generic_profile: boolean;
  crop_profile: string;
}

function meta(cache: CachedWeather, key: string): CacheMeta {
  return {
    from_cache: true,
    cached_at: cache.cached_at,
    cache_age_days: cacheAgeDays(cache),
    is_generic_profile: key === 'default_mediterranean',
    crop_profile: key,
  };
}

const NO_CACHE =
  'No weather has been received for this location yet, so no estimate can be made offline. Open this screen once while connected and it will work offline afterwards.';

// --------------------------------------------------------------------------
// Suitability
// --------------------------------------------------------------------------

/** Shaped to match the server's response so the UI has one contract. */
export interface OfflineSuitability extends CacheMeta {
  available: true;
  suitability_score: number;
  suitability_percent: number;
  category: string;
  category_label: string;
  badge_color: string;
  limiting_factor: { name: string; score: number; detail: string; mitigation_tip: string };
  factors: Record<
    string,
    { score: number; current_val: number; unit: string; optimal: string; measured?: boolean }
  >;
  not_assessed: string[];
}

function classify(score: number): { category: string; label: string; color: string } {
  if (score >= 0.8) return { category: 'excellent', label: 'Excellente adaptation', color: '#10b981' };
  if (score >= 0.5) return { category: 'good', label: 'Bonne adaptation', color: '#3b82f6' };
  if (score >= 0.25) return { category: 'marginal', label: 'Adaptation marginale', color: '#f59e0b' };
  return { category: 'not_suitable', label: 'Conditions défavorables', color: '#ef4444' };
}

export async function getOfflineSuitability(
  cropName: string | null,
  lat: number,
  lon: number,
  soilPh?: number | null
): Promise<OfflineSuitability | OfflineUnavailable> {
  const cache = await loadWeather(lat, lon);
  if (!cache) return { available: false, reason: NO_CACHE };

  const { key, profile } = findCropProfile(cropName);
  const days = cache.days;

  const meanMax = days.reduce((s, d) => s + d.temp_max, 0) / days.length;
  const meanMin = days.reduce((s, d) => s + d.temp_min, 0) / days.length;
  const meanTemp = (meanMax + meanMin) / 2;

  const weekMin = Math.min(...days.map((d) => d.temp_min));

  const factors: OfflineSuitability['factors'] = {
    temperature_min: {
      score:
        Math.round(
          trapezoid(
            weekMin,
            profile.temp.abs_min,
            profile.temp.opt_min,
            profile.temp.opt_max,
            profile.temp.abs_max
          ) * 1000
        ) / 1000,
      current_val: Math.round(weekMin * 10) / 10,
      unit: '°C',
      optimal: `${profile.temp.opt_min} - ${profile.temp.opt_max} °C`,
      measured: true,
    },
    temperature_mean: {
      score:
        Math.round(
          trapezoid(
            meanTemp,
            profile.temp.abs_min,
            profile.temp.opt_min,
            profile.temp.opt_max,
            profile.temp.abs_max
          ) * 1000
        ) / 1000,
      current_val: Math.round(meanTemp * 10) / 10,
      unit: '°C',
      optimal: `${profile.temp.opt_min} - ${profile.temp.opt_max} °C`,
      measured: true,
    },
  };

  // Rainfall is only scored when the cached response actually carried an
  // annual figure; a week of forecast cannot be extrapolated to a year.
  if (typeof cache.annual_rain_mm === 'number') {
    factors.precipitation = {
      score:
        Math.round(
          trapezoid(
            cache.annual_rain_mm,
            profile.rain.abs_min,
            profile.rain.opt_min,
            profile.rain.opt_max,
            profile.rain.abs_max
          ) * 1000
        ) / 1000,
      current_val: cache.annual_rain_mm,
      unit: 'mm/an',
      optimal: `${profile.rain.opt_min} - ${profile.rain.opt_max} mm/an`,
      measured: true,
    };
  }

  // Soil pH is scored only if the user supplied a measurement. There is no
  // default: the old engine reported 7.4 everywhere as though measured.
  if (typeof soilPh === 'number') {
    factors.soil_ph = {
      score:
        Math.round(
          trapezoid(
            soilPh,
            profile.ph.abs_min,
            profile.ph.opt_min,
            profile.ph.opt_max,
            profile.ph.abs_max
          ) * 1000
        ) / 1000,
      current_val: soilPh,
      unit: 'pH',
      optimal: `${profile.ph.opt_min} - ${profile.ph.opt_max}`,
      measured: true,
    };
  }

  // Limiting-factor rule, as on the server: the score is the worst factor, not
  // an average, because one fatal condition is not offset by three good ones.
  const entries = Object.entries(factors);
  const limiting = entries.reduce((worst, e) => (e[1].score < worst[1].score ? e : worst));
  const score = limiting[1].score;
  const klass = classify(score);

  return {
    available: true,
    suitability_score: Math.round(score * 100) / 100,
    suitability_percent: Math.round(score * 100),
    category: klass.category,
    category_label: klass.label,
    badge_color: klass.color,
    limiting_factor: {
      name: limiting[0],
      score: limiting[1].score,
      detail: `${limiting[1].current_val} ${limiting[1].unit} (Optimum: ${limiting[1].optimal})`,
      mitigation_tip:
        limiting[0] === 'temperature_min'
          ? "Protéger par paillage ou voile d'hivernage en cas de gel nocturne."
          : limiting[0] === 'precipitation'
          ? 'Compléter par une irrigation goutte-à-goutte régulière.'
          : limiting[0] === 'soil_ph'
          ? 'Amender le sol avec de la matière organique bien décomposée.'
          : 'Créer un ombrage partiel aux heures les plus chaudes.',
    },
    factors,
    not_assessed: [
      ...(typeof cache.annual_rain_mm === 'number' ? [] : ['precipitation']),
      ...(typeof soilPh === 'number' ? [] : ['soil_ph']),
    ],
    ...meta(cache, key),
  };
}

// --------------------------------------------------------------------------
// Irrigation
// --------------------------------------------------------------------------

export interface OfflineIrrigation extends CacheMeta {
  available: true;
  weekly_total_litres_m2: number;
  crop_coefficient_kc: number;
  daily_plan: Array<{
    date: string;
    et0_mm: number;
    rain_mm: number;
    temp_max: number;
    water_need_litres_per_m2: number;
  }>;
}

export async function getOfflineIrrigation(
  cropName: string | null,
  lat: number,
  lon: number
): Promise<OfflineIrrigation | OfflineUnavailable> {
  const cache = await loadWeather(lat, lon);
  if (!cache) return { available: false, reason: NO_CACHE };

  const { key, profile } = findCropProfile(cropName);
  const kc = profile.kc_mid;

  // Net irrigation need = ETc - effective rainfall, where ETc = ET0 x Kc.
  // 1 mm over 1 m^2 is 1 litre.
  const daily = cache.days.map((d) => {
    const etc = d.et0_mm * kc;
    const need = Math.max(0, etc - d.rain_mm);
    return {
      date: d.date,
      et0_mm: Math.round(d.et0_mm * 100) / 100,
      rain_mm: d.rain_mm,
      temp_max: d.temp_max,
      water_need_litres_per_m2: Math.round(need * 10) / 10,
    };
  });

  return {
    available: true,
    weekly_total_litres_m2:
      Math.round(daily.reduce((s, d) => s + d.water_need_litres_per_m2, 0) * 10) / 10,
    crop_coefficient_kc: kc,
    daily_plan: daily,
    ...meta(cache, key),
  };
}

// --------------------------------------------------------------------------
// Calendar
// --------------------------------------------------------------------------

export interface OfflineCalendar {
  available: true;
  calendar_grid: Array<{
    month_num: number;
    can_sow: boolean;
    can_harvest: boolean;
    is_current: boolean;
  }>;
  harvest_advice: string | null;
  /** Null when no cached weather is available; GDD cannot be computed without it. */
  gdd_accumulated_7d: number | null;
  gdd_base_c: number;
  gdd_window_days: number | null;
  from_cache: boolean;
  cached_at: string | null;
  cache_age_days: number | null;
  is_generic_profile: boolean;
  crop_profile: string;
}

/**
 * Sowing and harvest windows are stored crop parameters, so this works with no
 * weather at all. Accumulated GDD needs temperatures and is null without them,
 * rather than the fixed 82 the previous version returned.
 */
export async function getOfflineCalendar(
  cropName: string | null,
  lat: number,
  lon: number
): Promise<OfflineCalendar> {
  const { key, profile } = findCropProfile(cropName);
  const currentMonth = new Date().getMonth() + 1;
  const cache = await loadWeather(lat, lon);

  let gdd: number | null = null;
  if (cache) {
    gdd =
      Math.round(
        cache.days.reduce(
          (sum, d) => sum + Math.max(0, (d.temp_max + d.temp_min) / 2 - profile.gdd_base),
          0
        ) * 10
      ) / 10;
  }

  return {
    available: true,
    calendar_grid: Array.from({ length: 12 }, (_, i) => ({
      month_num: i + 1,
      can_sow: (profile.sowing_months ?? []).includes(i + 1),
      can_harvest: (profile.harvest_months ?? []).includes(i + 1),
      is_current: i + 1 === currentMonth,
    })),
    harvest_advice: profile.harvest_advice ?? null,
    gdd_accumulated_7d: gdd,
    gdd_base_c: profile.gdd_base,
    gdd_window_days: cache ? cache.days.length : null,
    from_cache: Boolean(cache),
    cached_at: cache?.cached_at ?? null,
    cache_age_days: cache ? cacheAgeDays(cache) : null,
    is_generic_profile: key === 'default_mediterranean',
    crop_profile: key,
  };
}

// --------------------------------------------------------------------------
// Diagnosis
// --------------------------------------------------------------------------

export interface OfflineDiagnosis {
  id: string;
  name_fr: string;
  name_en: string;
  name_ar: string;
  category: string;
  description: string;
  organic_treatment: string[];
  prevention: string;
  matched_symptoms: string[];
  confidence_score: number;
}

/**
 * Matches the same rules the server matches, and derives confidence the same
 * way: the share of a rule's symptoms that were observed. No rule carries a
 * fixed confidence.
 */
export function getOfflineDiagnosis(symptoms: string[]): {
  results: OfflineDiagnosis[];
  diagnoses_count: number;
  offline: true;
} {
  const observed = new Set(symptoms);
  const results: OfflineDiagnosis[] = [];

  for (const rule of RULES) {
    const matched = rule.triggers.filter((tr) => observed.has(tr));
    if (matched.length === 0) continue;
    results.push({
      id: rule.id,
      name_fr: rule.name_fr,
      name_en: rule.name_en,
      name_ar: rule.name_ar,
      category: rule.category,
      description: rule.description,
      organic_treatment: rule.organic_treatment,
      prevention: rule.prevention,
      matched_symptoms: matched,
      confidence_score: Math.round((matched.length / rule.triggers.length) * 100) / 100,
    });
  }

  results.sort((a, b) => b.confidence_score - a.confidence_score);
  return { results, diagnoses_count: results.length, offline: true };
}

/** The symptom keys the bundled rules recognise, for the offline UI. */
export function offlineSymptomKeys(): string[] {
  return Array.from(new Set(RULES.flatMap((r) => r.triggers))).sort();
}
