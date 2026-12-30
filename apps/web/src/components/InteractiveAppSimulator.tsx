"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import {
  Leaf,
  Camera,
  Search,
  Sparkles,
  Sprout,
  ArrowRight,
  ShieldCheck,
  Layers,
  Zap,
  Globe,
  User,
  X,
  Droplets,
  HeartPulse,
  AlertTriangle,
  Compass,
  BookOpen,
  CheckCircle2,
  Upload,
  RefreshCw,
  ChevronRight,
  Sliders,
  Check,
  Smartphone,
  Monitor,
  Maximize2,
  Minimize2,
} from "lucide-react";
import styles from "./InteractiveAppSimulator.module.css";
import { useLanguage } from "../i18n/LanguageContext";

// Curated Endemic Flora Data matching mobile Expo database

// This demo drives the real API. There is no bundled sample data: the catalogue,
// the recommendations and the agronomy figures below are the same ones the
// product serves.
//
// It used to ship FLORA_DATABASE -- four plants with written-out dosages,
// preparations and contraindications that are not in the thesis data -- plus
// REGIONS_DATA with per-city ET0 and irrigation figures, and its own irrigation
// arithmetic. Uploading a photo ran a 1.4 second timer and then announced
// "Thymus vulgaris" whatever the photo showed.

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

// Coordinates only. Everything climatic is fetched for these points.
const REGIONS = [
  { name: "Alger", title: "Alger (Littoral Tellien)", lat: 36.75, lon: 3.06 },
  { name: "Oran", title: "Oran (Façade Ouest)", lat: 35.7, lon: -0.63 },
  { name: "Constantine", title: "Constantine (Hautes Plaines)", lat: 36.37, lon: 6.61 },
  { name: "Batna", title: "Batna (Massif Aurès)", lat: 35.56, lon: 6.17 },
  { name: "Biskra", title: "Biskra (Porte du Sahara)", lat: 34.85, lon: 5.73 },
];

// Names for factors the API could not score, and so returned without a label.
const FACTOR_FALLBACK: Record<string, Record<string, string>> = {
  fr: { precipitation: "pluviométrie annuelle", soil_ph: "pH du sol" },
  en: { precipitation: "annual rainfall", soil_ph: "soil pH" },
  ar: { precipitation: "التساقط السنوي", soil_ph: "حموضة التربة" },
};

const QUICK_FILTERS = [
  { label: "Thyme (Zaatar)", query: "Thymus" },
  { label: "Lavender", query: "Lavandula" },
  { label: "Chih", query: "Artemisia" },
  { label: "Rosemary", query: "Rosmarinus" },
  { label: "Black Seed", query: "Nigella" },
];

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) throw await describeError(res);
  return res.json();
}

async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await describeError(res);
  return res.json();
}

/** Keeps the API's structured detail intact instead of "[object Object]". */
async function describeError(res: Response): Promise<Error & { status: number; requiresApiKey?: boolean }> {
  let message = `HTTP ${res.status}`;
  let requiresApiKey = false;
  try {
    const body = await res.json();
    const detail = body?.detail;
    if (typeof detail === "string") message = detail;
    else if (Array.isArray(detail)) message = detail.map((d: any) => d.msg || String(d)).join("; ");
    else if (detail && typeof detail === "object") {
      message = detail.message || message;
      requiresApiKey = Boolean(detail.requires_api_key);
    }
  } catch {
    /* response was not JSON */
  }
  return Object.assign(new Error(message), { status: res.status, requiresApiKey });
}

interface InteractiveAppSimulatorProps {
  compact?: boolean;
  initialMode?: "mobile" | "web";
}

export default function InteractiveAppSimulator({
  compact = false,
  initialMode = "mobile",
}: InteractiveAppSimulatorProps = {}) {
  const [activeTab, setActiveTab] = useState<"home" | "scan" | "search" | "recommend" | "garden">("home");
  const { t } = useLanguage();
  const [viewMode, setViewMode] = useState<"mobile" | "web">(initialMode);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [simLang, setSimLang] = useState<"en" | "fr" | "ar">("fr");
  const [currentTime, setCurrentTime] = useState("--:--");

  // Catalogue search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  // Identification
  const [selectedOrgan, setSelectedOrgan] = useState("auto");
  const [customPhoto, setCustomPhoto] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanResult, setScanResult] = useState<any>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const filePickerRef = useRef<HTMLInputElement>(null);

  // Needs
  const [needs, setNeeds] = useState<any[]>([]);
  const [selectedNeed, setSelectedNeed] = useState<string | null>(null);
  const [needResults, setNeedResults] = useState<any[]>([]);
  const [needLoading, setNeedLoading] = useState(false);
  const [needError, setNeedError] = useState<string | null>(null);
  const [needExcluded, setNeedExcluded] = useState(0);
  const [disclaimer, setDisclaimer] = useState<string | null>(null);

  // Monograph
  const [selectedPlant, setSelectedPlant] = useState<any>(null);

  // Agronomy
  const [regionIdx, setRegionIdx] = useState(0);
  const [cropQuery, setCropQuery] = useState("Thymus vulgaris");
  const [crops, setCrops] = useState<any[]>([]);
  const [agro, setAgro] = useState<{ suitability: any; irrigation: any } | null>(null);
  const [agroLoading, setAgroLoading] = useState(false);
  const [agroError, setAgroError] = useState<string | null>(null);

  // Capabilities: what this deployment can actually do.
  const [capabilities, setCapabilities] = useState<any>(null);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    const handleFsChange = () => {
      if (!document.fullscreenElement) setIsFullscreen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("fullscreenchange", handleFsChange);
    };
  }, []);

  // Load the option lists from the API so the demo cannot drift from it.
  useEffect(() => {
    apiGet<any>("/v1/capabilities").then(setCapabilities).catch(() => setCapabilities(null));
    apiGet<any>("/v1/recommend/needs")
      .then((data) => {
        const list = data.needs || data || [];
        setNeeds(list);
        if (list.length) setSelectedNeed(list[0].key);
      })
      .catch(() => setNeeds([]));
    apiGet<any>("/v1/cultivation/crops").then(setCrops).catch(() => setCrops([]));
  }, []);

  const runSearch = async (query?: string) => {
    const q = (query ?? searchQuery).trim();
    if (!q) return;
    setSearchQuery(q);
    setSearchLoading(true);
    setSearchError(null);
    setSearched(true);
    try {
      const data = await apiGet<any>(`/v1/plants/search?q=${encodeURIComponent(q)}&limit=12`);
      setSearchResults(data.results || []);
    } catch (e: any) {
      setSearchResults([]);
      setSearchError(e.message || "Search failed.");
    } finally {
      setSearchLoading(false);
    }
  };

  const runIdentify = async (base64: string) => {
    setIsScanning(true);
    setScanResult(null);
    setScanNotice(null);
    try {
      const payload: Record<string, unknown> = { image_base64: base64.split(",").pop() };
      if (selectedOrgan !== "auto") payload.organ = selectedOrgan;
      const data = await apiPost<any>("/v1/identify", payload);
      const match = data.found_local && data.results?.length ? data.results[0] : null;
      setScanResult({
        scientific_name: match?.scientific_name ?? data.scientific_name,
        french_name: match?.french_name ?? null,
        arabic_name: match?.arabic_name ?? null,
        family: match?.family ?? null,
        match_score: match?.similarity_score ?? null,
        found_local: Boolean(data.found_local),
        plant: match,
        provider: data.meta?.provider ?? null,
        message: data.message ?? null,
      });
    } catch (e: any) {
      // Honest about which of the three things went wrong. There is no
      // offline substitute for a vision model.
      setScanNotice(
        e.requiresApiKey || e.status === 503
          ? e.message
          : e.status === 404
          ? "No species could be recognised in this photo. Try a closer, well-lit shot of a single leaf, flower or fruit."
          : e.message || "Identification failed."
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      setCustomPhoto(dataUrl);
      runIdentify(dataUrl);
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (!selectedNeed) return;
    let cancelled = false;
    setNeedLoading(true);
    setNeedError(null);
    apiPost<any>("/v1/recommend", { needs: [selectedNeed], limit: 6 })
      .then((data) => {
        if (cancelled) return;
        setNeedResults(data.results || []);
        setNeedExcluded(data.excluded_for_safety || 0);
        setDisclaimer(data.disclaimer || null);
      })
      .catch((e) => {
        if (cancelled) return;
        setNeedResults([]);
        setNeedError(e.message || "Recommendation failed.");
      })
      .finally(() => {
        if (!cancelled) setNeedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedNeed]);

  useEffect(() => {
    const region = REGIONS[regionIdx];
    let cancelled = false;
    setAgroLoading(true);
    setAgroError(null);
    Promise.all([
      apiPost<any>("/v1/cultivation/suitability", {
        lat: region.lat,
        lon: region.lon,
        scientific_name: cropQuery,
      }),
      apiGet<any>(
        `/v1/cultivation/irrigation?lat=${region.lat}&lon=${region.lon}&scientific_name=${encodeURIComponent(cropQuery)}`
      ),
    ])
      .then(([suitability, irrigation]) => {
        if (!cancelled) setAgro({ suitability, irrigation });
      })
      .catch((e) => {
        if (cancelled) return;
        setAgro(null);
        setAgroError(e.message || "Agronomy data unavailable.");
      })
      .finally(() => {
        if (!cancelled) setAgroLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [regionIdx, cropQuery]);

  const toggleFullScreen = () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      setViewMode("web");
      if (typeof document !== "undefined" && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else {
      setIsFullscreen(false);
      if (typeof document !== "undefined" && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  };

  const isRtl = simLang === "ar";
  const region = REGIONS[regionIdx];

  const plantLabel = (p: any) =>
    simLang === "ar" ? p.arabic_name || p.scientific_name : p.french_name || p.scientific_name;

  // ==========================================================================
  // 1. HOME
  // ==========================================================================
  const renderHomeContent = (isWeb: boolean) => (
    <div className={styles.homeContainer}>
      <div className={`${styles.heroCard} ${isWeb ? styles.webHeroCard : ""}`}>
        <div className={styles.heroGradient} />
        <div className={styles.heroContent}>
          <div className={styles.heroBadgesRow}>
            <span className={styles.liveBadge}>
              <span className={styles.liveDot} /> Live API
            </span>
          </div>
          <div className={styles.heroHeadlineBlock}>
            <h2 className={styles.heroMainTitle}>
              {simLang === "ar"
                ? "النباتات الطبية الجزائرية"
                : simLang === "fr"
                ? "Flore médicinale algérienne"
                : "Algerian medicinal flora"}
            </h2>
            <p className={styles.heroSubtitle}>
              {simLang === "ar"
                ? "كل الأرقام هنا تأتي من واجهة البرمجة الحقيقية."
                : simLang === "fr"
                ? "Toutes les données affichées ici proviennent de l'API réelle."
                : "Every figure shown here comes from the real API."}
            </p>
          </div>
          <div className={styles.heroSearchBar}>
            <Search size={16} />
            <input
              className={styles.heroSearchInput}
              value={searchQuery}
              placeholder={simLang === "fr" ? "Rechercher une plante…" : "Search a plant…"}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setActiveTab("search");
                  runSearch();
                }
              }}
            />
            <button
              className={styles.heroSearchBtn}
              onClick={() => {
                setActiveTab("search");
                runSearch();
              }}
            >
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* Real catalogue counts from /v1/capabilities */}
      <div className={`${styles.statsGrid} ${isWeb ? styles.webStatsGrid : ""}`}>
        {[
          { icon: <Leaf size={15} />, label: "Plantes", value: capabilities?.catalogue?.plant_count },
          { icon: <Layers size={15} />, label: "Activités", value: capabilities?.catalogue?.activity_links },
          { icon: <ShieldCheck size={15} />, label: "Alertes sécurité", value: capabilities?.catalogue?.safety_flags },
        ].map((s) => (
          <div key={s.label} className={styles.statCard}>
            <div className={styles.statIconBox}>{s.icon}</div>
            <div className={styles.statValue}>{s.value ?? "—"}</div>
            <div className={styles.statLabel}>{s.label}</div>
          </div>
        ))}
      </div>

      <div className={`${styles.actionGrid} ${isWeb ? styles.webActionGrid : ""}`}>
        {[
          { tab: "scan" as const, icon: <Camera size={17} />, title: "Identifier", desc: "Photo → espèce", badge: capabilities?.photo_identification?.available ? null : "clé requise" },
          { tab: "search" as const, icon: <Search size={17} />, title: "Catalogue", desc: "Recherche plein texte", badge: null },
          { tab: "recommend" as const, icon: <HeartPulse size={17} />, title: "Besoins", desc: "Plantes par usage", badge: null },
          { tab: "garden" as const, icon: <Sprout size={17} />, title: "Agronomie", desc: "Météo réelle", badge: null },
        ].map((a) => (
          <button key={a.tab} className={styles.actionCard} onClick={() => setActiveTab(a.tab)}>
            <div className={styles.actionCardHeader}>
              <div className={styles.actionIconBox}>{a.icon}</div>
              {a.badge && <span className={styles.actionBadge}>{a.badge}</span>}
            </div>
            <div className={styles.actionTitle}>{a.title}</div>
            <div className={styles.actionDesc}>{a.desc}</div>
            <div className={styles.actionFooter}>
              <ChevronRight size={13} />
            </div>
          </button>
        ))}
      </div>
    </div>
  );

  // ==========================================================================
  // 2. SCAN
  // ==========================================================================
  const identifyAvailable = capabilities?.photo_identification?.available !== false;

  const renderScanContent = (isWeb: boolean) => (
    <div className={styles.scannerContainer}>
      <div className={styles.viewfinderCard}>
        {customPhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={customPhoto} alt="Specimen" className={styles.viewfinderImg} />
        ) : (
          <div className={styles.reticleOverlay}>
            <span className={`${styles.reticleCorner} ${styles.cornerTL}`} />
            <span className={`${styles.reticleCorner} ${styles.cornerTR}`} />
            <span className={`${styles.reticleCorner} ${styles.cornerBL}`} />
            <span className={`${styles.reticleCorner} ${styles.cornerBR}`} />
            <Upload size={26} />
            <p className={styles.sectionSubtitle}>
              {simLang === "fr" ? "Choisissez une photo de plante" : "Choose a plant photo"}
            </p>
          </div>
        )}
        {isScanning && <div className={styles.laserSweep} />}
      </div>

      <div className={styles.organSelectorRow}>
        {["auto", "leaf", "flower", "fruit", "bark"].map((organ) => (
          <button
            key={organ}
            className={`${styles.organBtn} ${selectedOrgan === organ ? styles.organBtnActive : ""}`}
            onClick={() => setSelectedOrgan(organ)}
          >
            {organ}
          </button>
        ))}
      </div>

      <input
        ref={filePickerRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handlePhotoUpload}
      />
      <button
        className={styles.scanActionBtn}
        onClick={() => filePickerRef.current?.click()}
        disabled={isScanning}
      >
        {isScanning ? <RefreshCw size={16} /> : <Camera size={16} />}
        {isScanning
          ? simLang === "fr"
            ? "Analyse en cours…"
            : "Analysing…"
          : simLang === "fr"
          ? "Téléverser une photo"
          : "Upload a photo"}
      </button>

      {!identifyAvailable && !scanNotice && (
        <div className={styles.diagnosticTraceBox}>
          <div className={styles.traceRow}>
            <AlertTriangle size={14} />
            <span>
              {simLang === "fr"
                ? "L'identification photo nécessite une clé Pl@ntNet. Les autres fonctions marchent sans."
                : "Photo identification needs a Pl@ntNet key. Everything else works without one."}
            </span>
          </div>
        </div>
      )}

      {scanNotice && (
        <div className={styles.diagnosticTraceBox}>
          <div className={styles.traceRow}>
            <AlertTriangle size={14} />
            <span>{scanNotice}</span>
          </div>
        </div>
      )}

      {scanResult && (
        <div className={styles.scanResultCard}>
          <div className={styles.scanResultHeader}>
            <div>
              <div className={styles.spotlightName}>{scanResult.scientific_name}</div>
              {(scanResult.french_name || scanResult.arabic_name) && (
                <div className={styles.spotlightVernacular}>
                  {[scanResult.arabic_name, scanResult.french_name].filter(Boolean).join(" • ")}
                </div>
              )}
            </div>
            {scanResult.provider && (
              <span className={styles.confidenceBadge}>{scanResult.provider}</span>
            )}
          </div>

          {/* Only a real score. There is no default here. */}
          {typeof scanResult.match_score === "number" && (
            <div className={styles.traceRow}>
              <span className={styles.traceDot} />
              <span>
                {simLang === "fr" ? "Correspondance catalogue" : "Catalogue match"}:{" "}
                {Math.round(scanResult.match_score)}%
              </span>
            </div>
          )}

          <div className={styles.traceRow}>
            <span className={styles.traceDot} />
            <span>
              {scanResult.found_local
                ? simLang === "fr"
                  ? "Fiche disponible dans le catalogue."
                  : "Monograph available in the catalogue."
                : scanResult.message ||
                  (simLang === "fr"
                    ? "Espèce reconnue mais absente du catalogue algérien."
                    : "Recognised, but not in the Algerian catalogue.")}
            </span>
          </div>

          {scanResult.plant && (
            <button className={styles.openMonographBtn} onClick={() => setSelectedPlant(scanResult.plant)}>
              <BookOpen size={14} />
              {simLang === "fr" ? "Ouvrir la fiche" : "Open monograph"}
            </button>
          )}
        </div>
      )}
    </div>
  );

  // ==========================================================================
  // 3. SEARCH
  // ==========================================================================
  const renderSearchContent = (isWeb: boolean) => (
    <div className={styles.searchContainer}>
      <div className={styles.catalogSearchBar}>
        <Search size={15} />
        <input
          className={styles.catalogSearchInput}
          value={searchQuery}
          placeholder={simLang === "fr" ? "Nom latin, français ou arabe…" : "Latin, French or Arabic name…"}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && runSearch()}
        />
      </div>

      <div className={styles.popularRow}>
        <span className={styles.popularLabel}>{simLang === "fr" ? "Essayez" : "Try"}</span>
        {QUICK_FILTERS.map((f) => (
          <button key={f.query} className={styles.popularChip} onClick={() => runSearch(f.query)}>
            {f.label}
          </button>
        ))}
      </div>

      {searchLoading && <p className={styles.sectionSubtitle}>…</p>}
      {searchError && (
        <div className={styles.diagnosticTraceBox}>
          <div className={styles.traceRow}>
            <AlertTriangle size={14} />
            <span>{searchError}</span>
          </div>
        </div>
      )}

      {/* A real empty result, not a nearest guess. */}
      {searched && !searchLoading && !searchError && searchResults.length === 0 && (
        <div className={styles.diagnosticTraceBox}>
          <div className={styles.traceRow}>
            <span className={styles.traceDot} />
            <span>
              {simLang === "fr"
                ? `Aucune plante ne correspond à « ${searchQuery} » dans le catalogue.`
                : `No plant in the catalogue matches “${searchQuery}”.`}
            </span>
          </div>
        </div>
      )}

      <div className={`${styles.webSpotlightGrid} ${isWeb ? styles.webCatalogGrid : ""}`}>
        {searchResults.map((p: any) => (
          <button key={p.id} className={styles.spotlightCard} onClick={() => setSelectedPlant(p)}>
            <div className={styles.spotlightInfo}>
              <div className={styles.spotlightName}>{p.scientific_name}</div>
              <div className={styles.spotlightVernacular}>{plantLabel(p)}</div>
              {p.family && <div className={styles.spotlightFamily}>{p.family}</div>}
              {p.match_type && (
                <span className={styles.spotlightMoleculePill}>{p.match_type}</span>
              )}
            </div>
            <ChevronRight size={14} />
          </button>
        ))}
      </div>
    </div>
  );

  // ==========================================================================
  // 4. NEEDS
  // ==========================================================================
  const renderNeedsContent = (isWeb: boolean) => (
    <div className={styles.remediesContainer}>
      <div className={styles.sectionTitleRow}>
        <HeartPulse size={15} />
        <h3 className={styles.sectionTitle}>
          {simLang === "fr" ? "Plantes par besoin" : "Plants by need"}
        </h3>
      </div>

      <div className={styles.regionChips}>
        {needs.map((n: any) => (
          <button
            key={n.key}
            className={`${styles.regionChip} ${selectedNeed === n.key ? styles.regionChipActive : ""}`}
            onClick={() => setSelectedNeed(n.key)}
          >
            {simLang === "ar" ? n.label_ar : simLang === "fr" ? n.label_fr : n.label_en}
          </button>
        ))}
      </div>

      {needLoading && <p className={styles.sectionSubtitle}>…</p>}
      {needError && (
        <div className={styles.diagnosticTraceBox}>
          <div className={styles.traceRow}>
            <AlertTriangle size={14} />
            <span>{needError}</span>
          </div>
        </div>
      )}

      <div className={`${styles.webNeedsGrid} ${isWeb ? styles.webNeedsGrid : ""}`}>
        {needResults.map((r: any) => (
          <div key={r.plant_id} className={styles.ailmentCard}>
            <div className={styles.ailmentCardHeader}>
              <div className={styles.ailmentCardTitle}>{r.accepted_name}</div>
              <span className={styles.confidenceBadge}>{Math.round(r.score * 100)}%</span>
            </div>
            <div className={styles.ailmentPlantMatch}>
              {[r.names?.ar, r.names?.fr].filter(Boolean).join(" • ") || r.family}
            </div>

            {/* What the ranking is based on: real activities and the study
                behind them, not a written-out protocol. */}
            {r.matched_activities?.length > 0 && (
              <div className={styles.ailmentProtocolBox}>
                <strong>{r.matched_activities.join(" · ")}</strong>
                <div>
                  {r.evidence_basis === "in_vivo"
                    ? simLang === "fr" ? "Étude in vivo" : "In vivo study"
                    : r.evidence_basis === "in_vitro"
                    ? simLang === "fr" ? "Étude in vitro" : "In vitro study"
                    : simLang === "fr" ? "Type d'étude non précisé" : "Study type unspecified"}
                  {r.source_study ? ` — ${r.source_study}` : ""}
                </div>
              </div>
            )}

            {r.safety_banners?.length > 0 && (
              <div className={styles.diagnosticTraceBox}>
                <div className={styles.traceRow}>
                  <AlertTriangle size={13} />
                  <span>{r.safety_banners[0].note}</span>
                </div>
              </div>
            )}

            <button className={styles.openMonographBtn} onClick={() => setSelectedPlant({ id: r.plant_id, scientific_name: r.accepted_name, french_name: r.names?.fr, arabic_name: r.names?.ar, family: r.family, composition: r.composition_raw, part_used: r.part_used, safety_flags: r.safety_banners, activities: [] })}>
              <BookOpen size={13} />
              {simLang === "fr" ? "Détails" : "Details"}
            </button>
          </div>
        ))}
      </div>

      {needExcluded > 0 && (
        <p className={styles.sectionSubtitle}>
          {simLang === "fr"
            ? `${needExcluded} plante(s) écartée(s) par les filtres de sécurité.`
            : `${needExcluded} plant(s) excluded by safety filters.`}
        </p>
      )}

      {disclaimer && <p className={styles.monographText}>{disclaimer}</p>}
    </div>
  );

  // ==========================================================================
  // 5. GARDEN / AGRONOMY
  // ==========================================================================
  const renderGardenContent = (isWeb: boolean) => (
    <div className={styles.gardenContainer}>
      <div className={styles.sectionTitleRow}>
        <Sprout size={15} />
        <h3 className={styles.sectionTitle}>
          {simLang === "fr" ? "Agronomie de précision" : "Precision agronomy"}
        </h3>
      </div>

      <div className={styles.regionChips}>
        {REGIONS.map((r, i) => (
          <button
            key={r.name}
            className={`${styles.regionChip} ${regionIdx === i ? styles.regionChipActive : ""}`}
            onClick={() => setRegionIdx(i)}
          >
            {r.name}
          </button>
        ))}
      </div>

      <div className={styles.agriCard}>
        <label className={styles.agriLabel}>{simLang === "fr" ? "Espèce" : "Species"}</label>
        <select
          className={styles.agriSelect}
          value={cropQuery}
          onChange={(e) => setCropQuery(e.target.value)}
        >
          {crops.map((c: any) => (
            <option key={c.key} value={c.names?.[0] || c.key}>
              {c.names?.[0] || c.key}
            </option>
          ))}
        </select>
      </div>

      {agroLoading && <p className={styles.sectionSubtitle}>…</p>}

      {agroError && (
        <div className={styles.diagnosticTraceBox}>
          <div className={styles.traceRow}>
            <AlertTriangle size={14} />
            <span>{agroError}</span>
          </div>
        </div>
      )}

      {agro?.suitability && (
        <div className={styles.regionCard}>
          <div className={styles.sectionTitle}>
            {region.title} — {agro.suitability.suitability_percent}%
          </div>
          <div className={styles.sectionSubtitle}>{agro.suitability.category_label}</div>

          <div className={styles.regionMetrics}>
            {Object.entries(agro.suitability.factors || {}).map(([key, f]: [string, any]) => (
              <div key={key} className={styles.regionMetricBox}>
                <span className={styles.agriLabel}>
                  {f.label?.[simLang] ?? f.label?.fr ?? key}
                </span>
                <strong>
                  {f.current_val} {f.unit}
                </strong>
                <span className={styles.sectionSubtitle}>
                  {simLang === "fr" ? "Optimum" : "Optimal"}: {f.optimal}
                </span>
              </div>
            ))}
          </div>

          {agro.suitability.not_assessed?.length > 0 && (
            <p className={styles.sectionSubtitle}>
              {simLang === "fr" ? "Non évalué" : "Not assessed"}:{" "}
              {agro.suitability.not_assessed
                .map((k: string) => FACTOR_FALLBACK[simLang]?.[k] ?? k)
                .join(", ")}
            </p>
          )}
        </div>
      )}

      {agro?.irrigation && (
        <div className={styles.waterResultCard}>
          <Droplets size={16} />
          <div className={styles.waterValueBig}>
            {agro.irrigation.weekly_total_litres_m2} L/m²
          </div>
          <div className={styles.sectionSubtitle}>
            {simLang === "fr" ? "Besoin sur 7 jours" : "Need over 7 days"} — Kc{" "}
            {agro.irrigation.crop_coefficient_kc}
          </div>
          {agro.irrigation.daily_plan?.map((d: any) => (
            <div key={d.date} className={styles.traceRow}>
              <span className={styles.traceDot} />
              <span>
                {d.date} — ET₀ {d.et0_mm} mm · {simLang === "fr" ? "pluie" : "rain"} {d.rain_mm} mm
                · {d.water_need_litres_per_m2} L/m²
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  // ==========================================================================
  // 6. MONOGRAPH MODAL
  // ==========================================================================
  const renderMonographModal = (isWeb: boolean) => {
    if (!selectedPlant) return null;
    const p = selectedPlant;
    return (
      <div
        className={isWeb ? styles.webModalOverlay : styles.modalOverlay}
        onClick={() => setSelectedPlant(null)}
      >
        <div
          className={isWeb ? styles.webModalSheet : styles.modalSheet}
          onClick={(e) => e.stopPropagation()}
        >
          <button className={styles.modalCloseBtn} onClick={() => setSelectedPlant(null)}>
            <X size={16} />
          </button>

          <div className={styles.modalScroll}>
            <h3 className={styles.monographHeading}>{p.scientific_name}</h3>
            <p className={styles.monographText}>
              {[p.arabic_name, p.french_name, p.family].filter(Boolean).join(" • ")}
            </p>

            {p.part_used && (
              <div className={styles.monographCard}>
                <div className={styles.monographHeading}>
                  {simLang === "fr" ? "Partie utilisée" : "Part used"}
                </div>
                <p className={styles.monographText}>{p.part_used}</p>
              </div>
            )}

            {p.composition && (
              <div className={styles.monographCard}>
                <div className={styles.monographHeading}>
                  {simLang === "fr" ? "Composition rapportée" : "Reported composition"}
                </div>
                <p className={styles.monographText}>{p.composition}</p>
              </div>
            )}

            {p.activities?.length > 0 && (
              <div className={styles.monographCard}>
                <div className={styles.monographHeading}>
                  {simLang === "fr" ? "Activités documentées" : "Documented activities"}
                </div>
                {p.activities.map((a: any, i: number) => (
                  <p key={i} className={styles.monographText}>
                    • {a.label_fr || a.code}
                    {a.evidence_basis ? ` (${a.evidence_basis})` : ""}
                  </p>
                ))}
              </div>
            )}

            {p.safety_flags?.length > 0 && (
              <div className={styles.monographCard}>
                <div className={styles.monographHeading}>
                  {simLang === "fr" ? "Sécurité" : "Safety"}
                </div>
                {p.safety_flags.map((f: any, i: number) => (
                  <p key={i} className={styles.monographText}>
                    • {f.note}
                    {f.basis ? ` — ${f.basis}` : ""}
                  </p>
                ))}
              </div>
            )}

            {/* No preparation or dosage is shown, because the catalogue does
                not record any. The previous version printed invented
                preparations, doses and contraindications per plant. */}
            <p className={styles.monographText}>
              {simLang === "fr"
                ? "Ces informations proviennent d'études académiques et ne constituent pas un avis médical."
                : "This information comes from academic studies and is not medical advice."}
            </p>
          </div>
        </div>
      </div>
    );
  };

  // RENDER MAIN COMPONENT
  // ==========================================================================
  return (
    <div className={`${styles.wrapper} ${viewMode === "web" ? styles.wrapperWeb : ""}`}>
      {/* Simulator Top Controls (Visible in Both Modes) */}
      <div className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          <div className={styles.viewModeSwitcher}>
            <button
              className={`${styles.viewModeBtn} ${viewMode === "mobile" ? styles.viewModeBtnActive : ""}`}
              onClick={() => setViewMode("mobile")}
              title={t.demo.viewMobile}
            >
              <Smartphone size={14} />
              <span>{t.demo.viewMobile}</span>
            </button>
            <button
              className={`${styles.viewModeBtn} ${viewMode === "web" ? styles.viewModeBtnActive : ""}`}
              onClick={() => setViewMode("web")}
              title={t.demo.viewWeb}
            >
              <Monitor size={14} />
              <span>{t.demo.viewWeb}</span>
            </button>
          </div>

          <span className={styles.liveBadge}>
            <span className={styles.liveDot}></span>
            Live API
          </span>
        </div>

        <div className={styles.toolbarRight}>
          <div className={styles.langPicker}>
            <Globe size={13} color="#64748B" />
            <button
              className={`${styles.langBtn} ${simLang === "en" ? styles.langBtnActive : ""}`}
              onClick={() => setSimLang("en")}
            >
              EN
            </button>
            <button
              className={`${styles.langBtn} ${simLang === "fr" ? styles.langBtnActive : ""}`}
              onClick={() => setSimLang("fr")}
            >
              FR
            </button>
            <button
              className={`${styles.langBtn} ${simLang === "ar" ? styles.langBtnActive : ""}`}
              onClick={() => setSimLang("ar")}
            >
              عربي
            </button>
          </div>

          <button
            className={styles.fullscreenBtn}
            onClick={toggleFullScreen}
            title={isFullscreen ? "Quitter le plein écran" : "Plein écran complet"}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{isFullscreen ? t.demo.exitFullscreen : t.demo.fullscreen}</span>
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* MODE 1: MOBILE VIEW (Authentic iPhone 16 Pro Mockup) */}
      {/* ==================================================================== */}
      {viewMode === "mobile" ? (
        <div className={styles.chassis}>
          {/* Physical Hardware Buttons */}
          <div className={styles.sideBtnAction} title="Action Button"></div>
          <div className={styles.sideBtnVolUp} title="Volume Up"></div>
          <div className={styles.sideBtnVolDown} title="Volume Down"></div>
          <div className={styles.sideBtnPower} title="Side Power Button"></div>

          <div className={styles.innerFrame}>
            {/* iOS Top Status Bar */}
            <div className={styles.statusBar}>
              <span className={styles.statusTime}>{currentTime}</span>
              <div className={styles.dynamicIsland}>
                <span className={styles.islandDot}></span>
                <span>{isScanning ? "Scanning..." : "PhytoSense"}</span>
              </div>
              <div className={styles.statusIcons}>
                <span>5G</span>
                <div className={styles.batteryPill}>
                  <div className={styles.batteryLevel}></div>
                </div>
              </div>
            </div>

            {/* Native Expo Top Brand Header */}
            <div className={styles.appHeader}>
              <div className={styles.brandBlock}>
                <div className={styles.brandIconSquare}>
                  <Leaf size={20} strokeWidth={2.5} />
                </div>
                <div>
                  <h1 className={styles.brandTitle}>PhytoSense</h1>
                  <p className={styles.brandTagline}>Flore médicinale algérienne</p>
                </div>
              </div>

              <div className={styles.headerRight}>
                <button
                  className={styles.headerWebToggleBtn}
                  onClick={() => setViewMode("web")}
                  title="Basculer vers la vue Web Plein Écran"
                >
                  <Monitor size={12} />
                  <span>Vue Web</span>
                </button>

                <div
                  className={styles.headerPill}
                  onClick={() => setSimLang(simLang === "en" ? "fr" : simLang === "fr" ? "ar" : "en")}
                >
                  <Globe size={13} color="#059669" />
                  <span>{simLang.toUpperCase()}</span>
                </div>
                <div className={styles.profileBtn}>
                  <User size={16} />
                </div>
              </div>
            </div>

            {/* Screen Content Body */}
            <div className={`${styles.screenBody} ${isRtl ? styles.rtlLayout : ""}`}>
              {activeTab === "home" && renderHomeContent(false)}
              {activeTab === "scan" && renderScanContent(false)}
              {activeTab === "search" && renderSearchContent(false)}
              {activeTab === "recommend" && renderNeedsContent(false)}
              {activeTab === "garden" && renderGardenContent(false)}
            </div>

            {/* Slide-up Clinical Monograph Modal */}
            {selectedPlant && renderMonographModal(false)}

            {/* Floating Bottom Tab Bar */}
            <div className={styles.floatingTabBar}>
              {/* Tab 1: Home */}
              <button
                className={`${styles.tabItem} ${activeTab === "home" ? styles.tabItemActive : ""}`}
                onClick={() => setActiveTab("home")}
              >
                <Leaf size={22} color={activeTab === "home" ? "#059669" : "#64748B"} />
                <span className={styles.tabLabel}>{simLang === "ar" ? "الرئيسية" : "Home"}</span>
                {activeTab === "home" && <div className={styles.tabDotActive}></div>}
              </button>

              {/* Tab 2: Identify */}
              <button
                className={`${styles.tabItem} ${activeTab === "scan" ? styles.tabItemActive : ""}`}
                onClick={() => setActiveTab("scan")}
              >
                <Camera size={22} color={activeTab === "scan" ? "#059669" : "#64748B"} />
                <span className={styles.tabLabel}>{simLang === "ar" ? "التعرف" : "Identify"}</span>
                {activeTab === "scan" && <div className={styles.tabDotActive}></div>}
              </button>

              {/* Tab 3: Search */}
              <button
                className={`${styles.tabItem} ${activeTab === "search" ? styles.tabItemActive : ""}`}
                onClick={() => setActiveTab("search")}
              >
                <Search size={22} color={activeTab === "search" ? "#059669" : "#64748B"} />
                <span className={styles.tabLabel}>{simLang === "ar" ? "البحث" : "Search"}</span>
                {activeTab === "search" && <div className={styles.tabDotActive}></div>}
              </button>

              {/* Tab 4: Needs */}
              <button
                className={`${styles.tabItem} ${activeTab === "recommend" ? styles.tabItemActive : ""}`}
                onClick={() => setActiveTab("recommend")}
              >
                <Sparkles size={22} color={activeTab === "recommend" ? "#059669" : "#64748B"} />
                <span className={styles.tabLabel}>{simLang === "ar" ? "العلاج" : "Needs"}</span>
                {activeTab === "recommend" && <div className={styles.tabDotActive}></div>}
              </button>

              {/* Tab 5: Garden */}
              <button
                className={`${styles.tabItem} ${activeTab === "garden" ? styles.tabItemActive : ""}`}
                onClick={() => setActiveTab("garden")}
              >
                <Sprout size={22} color={activeTab === "garden" ? "#059669" : "#64748B"} />
                <span className={styles.tabLabel}>{simLang === "ar" ? "الحديقة" : "Garden"}</span>
                {activeTab === "garden" && <div className={styles.tabDotActive}></div>}
              </button>
            </div>

            {/* iOS Bottom Home Indicator */}
            <div className={styles.homeIndicator}></div>
          </div>
        </div>
      ) : (
        /* ==================================================================== */
        /* MODE 2: WEB APPLICATION VIEW (Responsive Desktop & Fullscreen) */
        /* ==================================================================== */
        <div className={`${styles.webChassis} ${isFullscreen ? styles.webChassisFullscreen : ""}`}>
          {/* Desktop Web App Top Navigation Bar */}
          <header className={styles.webTopNav}>
            <div className={styles.webBrandBlock}>
              <div className={styles.brandIconSquare}>
                <Leaf size={22} strokeWidth={2.5} color="#10B981" />
              </div>
              <div>
                <h2 className={styles.brandTitle} style={{ fontSize: "1.25rem", margin: 0 }}>PhytoSense</h2>
                <p className={styles.brandTagline} style={{ fontSize: "0.75rem", margin: 0 }}>AI Botanical Intelligence • Web View</p>
              </div>
            </div>

            {/* Desktop Tabs */}
            <nav className={styles.webNavTabs}>
              <button
                className={`${styles.webTabBtn} ${activeTab === "home" ? styles.webTabBtnActive : ""}`}
                onClick={() => setActiveTab("home")}
              >
                <Leaf size={15} />
                <span>{simLang === "ar" ? "الرئيسية" : "Accueil"}</span>
              </button>
              <button
                className={`${styles.webTabBtn} ${activeTab === "scan" ? styles.webTabBtnActive : ""}`}
                onClick={() => setActiveTab("scan")}
              >
                <Camera size={15} />
                <span>{simLang === "ar" ? "التعرف" : "Scanner IA"}</span>
              </button>
              <button
                className={`${styles.webTabBtn} ${activeTab === "search" ? styles.webTabBtnActive : ""}`}
                onClick={() => setActiveTab("search")}
              >
                <Search size={15} />
                <span>{simLang === "ar" ? "الفهرس" : "Herbier SQLite"}</span>
              </button>
              <button
                className={`${styles.webTabBtn} ${activeTab === "recommend" ? styles.webTabBtnActive : ""}`}
                onClick={() => setActiveTab("recommend")}
              >
                <Sparkles size={15} />
                <span>{simLang === "ar" ? "العلاج" : "Remèdes"}</span>
              </button>
              <button
                className={`${styles.webTabBtn} ${activeTab === "garden" ? styles.webTabBtnActive : ""}`}
                onClick={() => setActiveTab("garden")}
              >
                <Sprout size={15} />
                <span>{simLang === "ar" ? "الحديقة" : "Jardin FAO-56"}</span>
              </button>
            </nav>

            {/* Desktop Controls */}
            <div className={styles.webNavControls}>
              <button
                className={styles.switchToMobileBtn}
                onClick={() => setViewMode("mobile")}
                title="Basculer vers la vue iPhone Mobile"
              >
                <Smartphone size={14} />
                <span>Vue Mobile (iPhone)</span>
              </button>

              <button
                className={styles.fullscreenBtn}
                onClick={toggleFullScreen}
                title={isFullscreen ? "Quitter le plein écran" : "Plein écran"}
              >
                {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                <span>{isFullscreen ? t.demo.exitFullscreen : t.demo.fullscreen}</span>
              </button>

              <div
                className={styles.headerPill}
                onClick={() => setSimLang(simLang === "en" ? "fr" : simLang === "fr" ? "ar" : "en")}
              >
                <Globe size={13} color="#059669" />
                <span>{simLang.toUpperCase()}</span>
              </div>

              <div className={styles.profileBtn}>
                <User size={16} />
              </div>
            </div>
          </header>

          {/* Web Screen Body */}
          <div className={`${styles.webScreenBody} ${isRtl ? styles.rtlLayout : ""}`}>
            {activeTab === "home" && renderHomeContent(true)}
            {activeTab === "scan" && renderScanContent(true)}
            {activeTab === "search" && renderSearchContent(true)}
            {activeTab === "recommend" && renderNeedsContent(true)}
            {activeTab === "garden" && renderGardenContent(true)}
          </div>

          {/* Centered Desktop Modal for Monograph */}
          {selectedPlant && renderMonographModal(true)}
        </div>
      )}
    </div>
  );
}
