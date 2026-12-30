/**
 * Offline therapeutic recommendation.
 *
 * This is the same deterministic scoring the server runs, over the same
 * catalogue, bundled with the app. It replaces OFFLINE_RECOMMENDATION_DB in
 * app/(tabs)/recommend.tsx: ~200 lines of plants that were not in the
 * catalogue at all, each carrying an invented "Grade A" and a written-out
 * pharmacological rationale, presented to the user as a real result.
 *
 * Every number here comes from `plants_seed.json`, exported from the curated
 * database by data/pipelines/08_export_mobile_seed.py, and from the same
 * `need_ontology.json`. Keep the weights below in step with
 * services/api/app/services/recommend_service.py.
 */

import plantsSeed from '../db/plants_seed.json';
import needOntology from '../db/need_ontology.json';

const BASIS_WEIGHTS: Record<string, number> = {
  in_vivo: 1.0,
  in_vitro: 0.7,
  unspecified: 0.5,
};

const STRENGTH_WEIGHTS: Record<string, number> = {
  strong: 1.0,
  unspecified: 0.75,
  weak: 0.4,
};

export interface SafetyFlag {
  flag: string;
  severity: string;
  route: string | null;
  note: string;
  basis: string | null;
}

export interface OfflineActivity {
  code: string;
  label_fr: string;
  label_en: string;
  label_ar: string;
  basis: string;
  strength: string;
  excerpt: string | null;
}

export interface SeedPlant {
  id: number;
  accepted_name: string;
  family: string | null;
  genus: string | null;
  french_name: string | null;
  arabic_name: string | null;
  alt_names: string[];
  region: string | null;
  part_used: string | null;
  composition_raw: string | null;
  activity_raw: string | null;
  author: string | null;
  compounds: string[];
  activities: OfflineActivity[];
  safety_flags: SafetyFlag[];
}

export interface RecommendProfile {
  pregnant?: boolean;
  child?: boolean;
  allergy_families?: string[];
}

export interface OfflineResult {
  plant_id: number;
  accepted_name: string;
  names: { la: string; fr: string; ar: string };
  family: string | null;
  score: number;
  score_breakdown: {
    activity_match: number;
    evidence: number;
    local_availability: number;
    route_suitability: number;
  };
  evidence_basis: string;
  reported_strength: string;
  evidence_excerpt: string | null;
  source_study: string | null;
  matched_activities: string[];
  part_used: string | null;
  compounds: string[];
  safety_banners: SafetyFlag[];
  region: string | null;
}

export interface OfflineRecommendation {
  results: OfflineResult[];
  excluded_for_safety: number;
  total_matches: number;
  unknown_needs: string[];
  message: string | null;
}

const PLANTS = plantsSeed as unknown as SeedPlant[];
const ONTOLOGY = needOntology as Record<
  string,
  { route_preference?: string; activities?: Record<string, number> }
>;

export interface NeedOption {
  key: string;
  category: string;
  label_en: string;
  label_fr: string;
  label_ar: string;
}

/** The needs the bundled ontology actually defines, for the UI to render. */
export function offlineNeeds(): NeedOption[] {
  return Object.entries(ONTOLOGY).map(([key, def]: [string, any]) => ({
    key,
    category: def.category ?? '',
    label_en: def.label_en ?? key,
    label_fr: def.label_fr ?? key,
    label_ar: def.label_ar ?? key,
  }));
}

function targetWeights(needs: string[]): {
  weights: Record<string, number>;
  route: string | null;
  unknown: string[];
} {
  const weights: Record<string, number> = {};
  let route: string | null = null;
  const unknown: string[] = [];

  for (const key of needs) {
    const def = ONTOLOGY[key];
    if (!def) {
      unknown.push(key);
      continue;
    }
    if (route === null) route = def.route_preference ?? 'any';
    for (const [code, weight] of Object.entries(def.activities ?? {})) {
      weights[code] = (weights[code] ?? 0) + weight;
    }
  }

  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  if (total > 0) {
    for (const code of Object.keys(weights)) weights[code] /= total;
  }
  return { weights, route, unknown };
}

export function recommendOffline(
  needs: string[],
  profile: RecommendProfile = {},
  limit = 5
): OfflineRecommendation {
  const { weights, route: preferredRoute, unknown } = targetWeights(needs);

  if (Object.keys(weights).length === 0) {
    return {
      results: [],
      excluded_for_safety: 0,
      total_matches: 0,
      unknown_needs: unknown,
      message: 'No known need was selected.',
    };
  }

  const isPregnant = Boolean(profile.pregnant);
  const isChild = Boolean(profile.child);
  const allergies = (profile.allergy_families ?? []).map((a) => a.toLowerCase());

  const scored: OfflineResult[] = [];
  let excluded = 0;

  for (const plant of PLANTS) {
    // Safety first: a contraindicated plant is dropped before scoring, so it
    // can never surface however well it would have scored.
    const banners: SafetyFlag[] = [];
    let exclude = false;

    for (const flag of plant.safety_flags) {
      const applies = flag.route;
      if (
        applies &&
        applies !== 'any' &&
        preferredRoute &&
        preferredRoute !== 'any' &&
        applies !== preferredRoute
      ) {
        continue;
      }
      if (
        (flag.flag === 'pregnancy_avoid' && isPregnant) ||
        (flag.flag === 'child_avoid' && isChild) ||
        (flag.flag === 'allergen_asteraceae' && allergies.includes('asteraceae'))
      ) {
        exclude = true;
        break;
      }
      banners.push(flag);
    }

    if (exclude) {
      excluded += 1;
      continue;
    }

    const byCode = new Map(plant.activities.map((a) => [a.code, a]));
    const matched = Object.keys(weights).filter((code) => byCode.has(code));
    if (matched.length === 0) continue;

    const sActivity = matched.reduce((sum, code) => sum + weights[code], 0);

    const evidenceOf = (code: string): number => {
      const a = byCode.get(code)!;
      return (
        (BASIS_WEIGHTS[a.basis] ?? 0.5) * (STRENGTH_WEIGHTS[a.strength] ?? 0.75)
      );
    };

    const bestCode = matched.reduce((best, code) =>
      evidenceOf(code) > evidenceOf(best) ? code : best
    );
    const best = byCode.get(bestCode)!;
    const sEvidence = evidenceOf(bestCode);
    const sRoute = !preferredRoute || preferredRoute === 'any' ? 1.0 : 0.8;

    // 0.50 activity match + 0.25 evidence + 0.15 local availability + 0.10 route.
    // Every catalogue plant is Algerian, so availability is constant at 1.0.
    const finalScore =
      0.5 * sActivity + 0.25 * sEvidence + 0.15 * 1.0 + 0.1 * sRoute;

    scored.push({
      plant_id: plant.id,
      accepted_name: plant.accepted_name,
      names: {
        la: plant.accepted_name,
        fr: plant.french_name ?? '',
        ar: plant.arabic_name ?? '',
      },
      family: plant.family,
      score: Math.round(finalScore * 1000) / 1000,
      score_breakdown: {
        activity_match: Math.round(sActivity * 100) / 100,
        evidence: Math.round(sEvidence * 100) / 100,
        local_availability: 1.0,
        route_suitability: sRoute,
      },
      evidence_basis: best.basis,
      reported_strength: best.strength,
      evidence_excerpt: best.excerpt,
      source_study: plant.author,
      matched_activities: matched,
      part_used: plant.part_used,
      compounds: plant.compounds,
      safety_banners: banners,
      region: plant.region,
    });
  }

  scored.sort((a, b) => b.score - a.score);

  return {
    results: scored.slice(0, limit),
    excluded_for_safety: excluded,
    total_matches: scored.length,
    unknown_needs: unknown,
    message: null,
  };
}
