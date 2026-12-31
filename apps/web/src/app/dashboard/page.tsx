"use client";

import { useState, useRef, useEffect } from "react";
import {
  Camera,
  Sparkles,
  BrainCircuit,
  Search,
  Database,
  Fingerprint,
  Activity,
  Zap,
  Upload,
  CloudSun,
  Stethoscope,
  FileText,
  Printer,
  Check,
  X,
  ShieldAlert,
  Droplets,
  MapPin,
  Calendar,
  AlertTriangle,
  ArrowLeft,
  Leaf,
  Thermometer,
  ShieldCheck,
} from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
import { Binomial } from "../../components/Binomial";

type Plant = {
  id: number;
  scientific_name: string;
  french_name: string;
  arabic_name: string;
  family: string;
  composition: string;
  composition_tags: string;
  biological_activity: string;
  activity_tags: string;
  region: string;
  part_used: string;
  similarity_score?: number;
};

type Prediction = {
  predicted_activities: string[];
  reasoning: string;
};

type SimilarPlantResult = {
  name: string;
  shared_compounds: string[];
  match_reason: string;
};

type ResearchResult = {
  scientific_name: string;
  region: string;
  researched_compounds: string[];
  similar_local_plants: SimilarPlantResult[];
  predicted_activities: string[];
};

const ALGERIA_LOCATIONS = [
  { name: "Alger (Littoral)", lat: 36.75, lon: 3.06 },
  { name: "Oran (Ouest)", lat: 35.69, lon: -0.63 },
  { name: "Constantine (Est)", lat: 36.36, lon: 6.61 },
  { name: "Batna (Aurès)", lat: 35.55, lon: 6.17 },
  { name: "Biskra (Ziban)", lat: 34.85, lon: 5.73 },
  { name: "Ghardaïa (Mzab)", lat: 32.49, lon: 3.67 },
];

// Needs and symptoms are fetched from the API at runtime.
//
// They used to be hardcoded here with ids like "sommeil" and "yellowing" that
// the backend had never heard of, so the Needs tab always returned nothing and
// the Diagnosis tab matched on one symptom out of eight. Deriving them from the
// API makes that class of drift impossible.
type NeedOption = {
  key: string;
  category: string;
  label_en: string;
  label_fr: string;
  label_ar: string;
  route_preference?: string;
};

type SymptomOption = {
  id: string;
  label_en: string;
  label_fr: string;
  label_ar: string;
};

// Labels for factors the API could not score. A factor that *was* scored
// carries its own label from the API.
const AGRONOMY_FACTOR_FALLBACK: Record<string, string> = {
  precipitation: "pluviométrie annuelle",
  soil_ph: "pH du sol",
  temperature_min: "température minimale",
  temperature_mean: "température moyenne",
};

const CATEGORY_ICONS: Record<string, string> = {
  skin: "\u2728",
  pain: "\ud83c\udf3f",
  digestion: "\ud83c\udf75",
  metabolism: "\u2696\ufe0f",
  immunity: "\ud83d\udee1\ufe0f",
  respiratory: "\ud83e\udec1",
};

/** Turn a failed response into a message worth showing the user. */
async function describeError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    const detail = body?.detail;
    if (typeof detail === "string") return detail;
    if (detail?.message) return detail.message;
    // FastAPI validation errors arrive as an array of field problems.
    if (Array.isArray(detail)) {
      return detail
        .map((e: any) => `${(e.loc ?? []).slice(1).join(".")}: ${e.msg}`)
        .join(" | ");
    }
  } catch {
    /* response had no JSON body */
  }
  return `La requete a echoue (HTTP ${res.status}).`;
}


export default function Home() {
  const { t, isRtl, language } = useLanguage();

  // Navigation tab
  const [activeTab, setActiveTab] = useState<"catalog" | "recommend" | "agronomy" | "diagnose">("catalog");

  // Catalogue State
  const [query, setQuery] = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [results, setResults] = useState<Plant[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [selectedPlant, setSelectedPlant] = useState<Plant | null>(null);
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [predicting, setPredicting] = useState(false);
  const [monographOpen, setMonographOpen] = useState(false);

  // Deep Research State
  const [researchingPlant, setResearchingPlant] = useState(false);
  const [aiGeneratedResults, setAiGeneratedResults] = useState<ResearchResult[]>([]);
  const [selectedAIResult, setSelectedAIResult] = useState<ResearchResult | null>(null);

  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Camera State
  const [showCamera, setShowCamera] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Server capabilities: which features this deployment can actually run.
  const [capabilities, setCapabilities] = useState<any>(null);

  // Recommender State
  const [needsCatalog, setNeedsCatalog] = useState<NeedOption[]>([]);
  const [selectedNeeds, setSelectedNeeds] = useState<string[]>([]);
  const [excludePregnancy, setExcludePregnancy] = useState(false);
  const [pediatricSafe, setPediatricSafe] = useState(false);
  const [asteraceaeAllergy, setAsteraceaeAllergy] = useState(false);
  const [recommendData, setRecommendData] = useState<any>(null);
  const [recommendLoading, setRecommendLoading] = useState(false);
  const [recommendError, setRecommendError] = useState("");

  // Agronomy State
  const [selectedCrop, setSelectedCrop] = useState("Nigella sativa L.");
  const [cropLat, setCropLat] = useState("36.75");
  const [cropLon, setCropLon] = useState("3.06");
  // Empty by default: pH is scored only if the user has actually measured it.
  // Pre-filling 7.2 made every result look as though a soil test had been done.
  const [soilPh, setSoilPh] = useState("");
  const [agronomyResult, setAgronomyResult] = useState<any>(null);
  const [irrigationResult, setIrrigationResult] = useState<any>(null);
  const [calendarResult, setCalendarResult] = useState<any>(null);
  const [agronomyLoading, setAgronomyLoading] = useState(false);
  const [agronomyError, setAgronomyError] = useState("");

  // Diagnosis State
  const [symptomsCatalog, setSymptomsCatalog] = useState<SymptomOption[]>([]);
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [diagnosisResult, setDiagnosisResult] = useState<any>(null);
  const [diagnoseLoading, setDiagnoseLoading] = useState(false);
  const [diagnoseError, setDiagnoseError] = useState("");

  const pickLabel = (o: { label_fr: string; label_en: string; label_ar: string }) =>
    language === "ar" ? o.label_ar : language === "en" ? o.label_en : o.label_fr;

  // Load the server's catalogues and capabilities once.
  useEffect(() => {
    let cancelled = false;
    const load = async (url: string, onOk: (d: any) => void) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) onOk(data);
      } catch {
        /* offline: the tab renders its own unavailable state */
      }
    };
    load("/v1/recommend/needs", (d) => setNeedsCatalog(d.needs ?? []));
    load("/v1/diagnose/symptoms", (d) => setSymptomsCatalog(d.symptoms ?? []));
    load("/v1/capabilities", (d) => setCapabilities(d));
    return () => {
      cancelled = true;
    };
  }, []);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setShowCamera(true);
    } catch (err: any) {
      setError(t.dashboard.errorDenied + err.message);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setShowCamera(false);
  };

  const capturePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              const file = new File([blob], "capture.jpg", { type: "image/jpeg" });
              stopCamera();
              handleFileUpload(file);
            }
          },
          "image/jpeg",
          0.9
        );
      }
    }
  };

  const clearState = () => {
    setQuery("");
    setLastQuery("");
    setResults([]);
    setAiGeneratedResults([]);
    setSelectedPlant(null);
    setSelectedAIResult(null);
    setError("");
    stopCamera();
  };

  const handleDeepResearch = async (scientificName: string) => {
    setResearchingPlant(true);
    try {
      const res = await fetch(`/v1/research`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scientific_name: scientificName }),
      });
      if (!res.ok) throw new Error("Deep research failed.");
      const data = await res.json();
      setAiGeneratedResults((prev) => [...prev, data]);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setResearchingPlant(false);
    }
  };

  const processPlantResponse = (data: any, originalQuery: string) => {
    if (data.found_local === false) {
      setResults([]);
      handleDeepResearch(data.scientific_name);
    } else if (data.found_local === true) {
      setResults(data.results);
      setLastQuery(originalQuery);
    } else {
      setResults(data);
      setLastQuery(originalQuery);
    }
  };

  const searchPlants = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setError("");
    setResults([]);
    setAiGeneratedResults([]);
    setSelectedPlant(null);
    setSelectedAIResult(null);
    setResearchingPlant(false);

    try {
      const res = await fetch(`/v1/plants/search?q=${encodeURIComponent(query)}`);
      if (!res.ok) {
        if (res.status === 404) throw new Error(t.dashboard.errorNotFound);
        throw new Error("Failed to search plants.");
      }
      const data = await res.json();
      processPlantResponse(data, query);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const predictProperties = async (plantId: number) => {
    setPredicting(true);
    setPrediction(null);
    try {
      const res = await fetch(`/v1/plants/${plantId}/predict`);
      if (!res.ok) throw new Error("Prediction failed.");
      if (!res.ok) throw new Error(await describeError(res));
      const data = await res.json();
      setPrediction(data);
    } catch (err: any) {
      setError(err?.message || t.dashboard.errorUpload);
    } finally {
      setPredicting(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setError("");
    setResults([]);
    setAiGeneratedResults([]);
    setSelectedPlant(null);
    setSelectedAIResult(null);
    setResearchingPlant(false);

    try {
      const formData = new FormData();
      formData.append("image", file);

      const res = await fetch(`/v1/identify`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) throw new Error(await describeError(res));

      const data = await res.json();
      processPlantResponse(data, data.results?.[0]?.scientific_name || "Image Upload");
      setQuery("");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFileUpload(e.target.files[0]);
    }
  };

  // Recommender Handler
  const handleToggleNeed = (needId: string) => {
    setSelectedNeeds((prev) =>
      prev.includes(needId) ? prev.filter((id) => id !== needId) : [...prev, needId]
    );
  };

  const handleFetchRecommendations = async () => {
    if (selectedNeeds.length === 0) return;
    setRecommendLoading(true);
    setRecommendError("");
    setRecommendData(null);
    try {
      const res = await fetch("/v1/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          needs: selectedNeeds,
          // The API takes a profile object. This previously sent
          // `exclude_pregnancy`/`pediatric_safe`, which it ignored entirely --
          // meaning the safety toggles silently did nothing.
          profile: {
            pregnant: excludePregnancy,
            child: pediatricSafe,
            allergy_families: asteraceaeAllergy ? ["Asteraceae"] : [],
          },
          limit: 6,
          // So the disclaimer and labels come back in the UI's language.
          lang: language,
        }),
      });
      if (!res.ok) throw new Error(await describeError(res));
      setRecommendData(await res.json());
    } catch (e: any) {
      setRecommendError(e.message || "Echec de la recommandation.");
    } finally {
      setRecommendLoading(false);
    }
  };

  // Agronomy Handler
  const handleCalculateSuitability = async () => {
    const lat = parseFloat(cropLat);
    const lon = parseFloat(cropLon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      setAgronomyError("Latitude et longitude doivent etre numeriques.");
      return;
    }

    setAgronomyLoading(true);
    setAgronomyError("");
    setAgronomyResult(null);
    setIrrigationResult(null);
    setCalendarResult(null);

    // The API names these scientific_name/lat/lon. Sending
    // plant_name/latitude/longitude produced a 422 on every click, and the
    // old `if (res.ok)` with no else branch swallowed it -- the button looked
    // like it worked and simply rendered nothing.
    const query = new URLSearchParams({
      scientific_name: selectedCrop,
      lat: String(lat),
      lon: String(lon),
    });

    try {
      const [suitRes, irrRes, calRes] = await Promise.all([
        fetch("/v1/cultivation/suitability", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scientific_name: selectedCrop,
            lat,
            lon,
            // Omitted when blank, so the API reports it as not assessed
            // rather than scoring an assumed value.
            ...(soilPh.trim() !== "" && Number.isFinite(parseFloat(soilPh))
              ? { soil_ph: parseFloat(soilPh) }
              : {}),
          }),
        }),
        fetch(`/v1/cultivation/irrigation?${query}`),
        fetch(`/v1/cultivation/calendar?${query}`),
      ]);

      if (!suitRes.ok) throw new Error(await describeError(suitRes));
      setAgronomyResult(await suitRes.json());
      if (irrRes.ok) setIrrigationResult(await irrRes.json());
      if (calRes.ok) setCalendarResult(await calRes.json());
    } catch (e: any) {
      setAgronomyError(e.message || "Echec du calcul agronomique.");
    } finally {
      setAgronomyLoading(false);
    }
  };

  // Diagnosis Handler
  const handleToggleSymptom = (symId: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(symId) ? prev.filter((id) => id !== symId) : [...prev, symId]
    );
  };

  const handleRunDiagnosis = async () => {
    if (selectedSymptoms.length === 0) return;
    setDiagnoseLoading(true);
    setDiagnoseError("");
    setDiagnosisResult(null);
    try {
      const res = await fetch("/v1/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symptoms: selectedSymptoms,
          plant_name: selectedCrop || undefined,
          language: language,
        }),
      });
      if (!res.ok) throw new Error(await describeError(res));
      setDiagnosisResult(await res.json());
    } catch (e: any) {
      setDiagnoseError(e.message || "Echec du diagnostic.");
    } finally {
      setDiagnoseLoading(false);
    }
  };

  return (
    <div className={`dashboard-container ${isRtl ? "rtl-layout" : ""}`}>
      <header className="dashboard-header">
        <div>
          <h1>{t.dashboard.title}</h1>
          <p>{t.dashboard.subtitle}</p>
        </div>

        {/* The state of the engine behind this page, so what is running and
            what is not is visible before a button is pressed rather than
            after it fails. */}
        {capabilities && (
          <div className="header-status">
            {capabilities.catalogue?.available && (
              <span className="chip">
                <Leaf size={12} aria-hidden="true" />
                <span className="tabular">{capabilities.catalogue.plant_count}</span>
                &nbsp;
                {language === "ar" ? "نوع" : language === "fr" ? "espèces" : "species"}
              </span>
            )}
            <span
              className={`chip ${
                capabilities.photo_identification?.available ? "chip-ok" : "chip-caution"
              }`}
            >
              <Camera size={12} aria-hidden="true" />
              {capabilities.photo_identification?.available
                ? language === "ar"
                  ? "التعرّف بالصورة"
                  : language === "fr"
                    ? "Identification photo"
                    : "Photo ID"
                : language === "ar"
                  ? "التعرّف بالصورة: مفتاح مطلوب"
                  : language === "fr"
                    ? "Identification photo : clé requise"
                    : "Photo ID: key required"}
            </span>
            <span
              className={`chip ${
                capabilities.agronomy?.available ? "chip-ok" : "chip-caution"
              }`}
            >
              <CloudSun size={12} aria-hidden="true" />
              {language === "ar" ? "المناخ" : language === "fr" ? "Climat" : "Climate"}
            </span>
          </div>
        )}
      </header>

      {/* Main Module Tabs */}
      <div className="module-tabs no-print">
        <button
          className={`module-tab-btn ${activeTab === "catalog" ? "active" : ""}`}
          onClick={() => {
            setActiveTab("catalog");
            setSelectedPlant(null);
            setSelectedAIResult(null);
          }}
        >
          <Leaf size={18} />
          {t.dashboard.tabCatalog}
        </button>

        <button
          className={`module-tab-btn ${activeTab === "recommend" ? "active" : ""}`}
          onClick={() => {
            setActiveTab("recommend");
            setSelectedPlant(null);
            setSelectedAIResult(null);
          }}
        >
          <Sparkles size={18} />
          {t.dashboard.tabRecommend}
        </button>

        <button
          className={`module-tab-btn ${activeTab === "agronomy" ? "active" : ""}`}
          onClick={() => {
            setActiveTab("agronomy");
            setSelectedPlant(null);
            setSelectedAIResult(null);
          }}
        >
          <CloudSun size={18} />
          {t.dashboard.tabAgronomy}
        </button>

        <button
          className={`module-tab-btn ${activeTab === "diagnose" ? "active" : ""}`}
          onClick={() => {
            setActiveTab("diagnose");
            setSelectedPlant(null);
            setSelectedAIResult(null);
          }}
        >
          <Stethoscope size={18} />
          {t.dashboard.tabDiagnose}
        </button>
      </div>

      <main>
        {/* ========================================================= */}
        {/* TAB 1: CATALOG & EXPLORATION                              */}
        {/* ========================================================= */}
        {activeTab === "catalog" && !selectedPlant && !selectedAIResult && (
          <>
            {!results.length && !aiGeneratedResults.length && !researchingPlant && (
              <div className="dashboard-action-grid">
                <div className="search-box-card">
                  <h2>
                    <Search size={24} /> {t.dashboard.searchTitle}
                  </h2>
                  <p style={{ marginBottom: "24px", color: "var(--text-secondary)" }}>
                    {t.dashboard.searchDesc}
                  </p>
                  <form
                    className="dashboard-form"
                    onSubmit={searchPlants}
                    style={{ display: "flex", gap: "12px", width: "100%" }}
                  >
                    <input
                      type="text"
                      className="input-field"
                      placeholder={t.dashboard.searchPlaceholder}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button type="submit" className="btn-primary" disabled={loading}>
                      {loading ? <div className="loader" /> : t.dashboard.searchBtn}
                    </button>
                  </form>
                </div>

                <div className="upload-dropzone" style={{ cursor: "default" }}>
                  <input
                    type="file"
                    ref={fileInputRef}
                    style={{ display: "none" }}
                    accept="image/*"
                    onChange={onFileChange}
                  />

                  {uploading ? (
                    <div style={{ padding: "40px" }}>
                      <div className="loader" style={{ margin: "0 auto 16px" }} />
                      <p style={{ fontWeight: 500 }}>{t.dashboard.analyzing}</p>
                    </div>
                  ) : showCamera ? (
                    <div style={{ position: "relative", width: "100%" }}>
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        style={{ width: "100%", maxHeight: "300px", borderRadius: "12px", objectFit: "cover" }}
                      />
                      <canvas ref={canvasRef} style={{ display: "none" }} />
                      <div style={{ display: "flex", gap: "10px", justifyContent: "center", marginTop: "12px" }}>
                        <button className="btn-primary" onClick={capturePhoto} style={{ padding: "10px 20px" }}>
                          <Camera size={16} /> {t.dashboard.snapPhoto}
                        </button>
                        <button
                          style={{
                            background: "transparent",
                            border: "1px solid var(--border)",
                            padding: "10px 20px",
                            borderRadius: "12px",
                            cursor: "pointer",
                          }}
                          onClick={stopCamera}
                        >
                          {t.dashboard.cancel}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <h2>
                        <Camera size={24} /> {t.dashboard.identifyTitle}
                      </h2>
                      <p style={{ marginBottom: "24px", color: "var(--text-secondary)" }}>
                        {t.dashboard.identifyDesc}
                      </p>
                      <div className="photo-actions" style={{ display: "flex", gap: "12px", justifyContent: "center" }}>
                        <button className="btn-primary" onClick={startCamera}>
                          <Camera size={18} /> {t.dashboard.takePhoto}
                        </button>
                        <button
                          className="btn-secondary"
                          onClick={() => fileInputRef.current?.click()}
                          style={{ background: "white", color: "var(--ink)" }}
                        >
                          <Upload size={18} /> {t.dashboard.uploadFile}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Clear Button */}
            {(results.length > 0 || aiGeneratedResults.length > 0 || lastQuery) && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
                <p style={{ color: "var(--text-secondary)" }}>
                  {t.dashboard.resultsFor} : <strong style={{ color: "var(--text-primary)" }}>{lastQuery || query}</strong>
                </p>
                <button
                  onClick={clearState}
                  style={{
                    background: "none",
                    border: "1px solid var(--border)",
                    padding: "8px 16px",
                    borderRadius: "8px",
                    cursor: "pointer",
                  }}
                >
                  {t.dashboard.clearBtn}
                </button>
              </div>
            )}

            {error && <p style={{ color: "var(--critical)", textAlign: "center", marginBottom: "20px" }}>{error}</p>}

            {/* Results Grid */}
            {(results.length > 0 || aiGeneratedResults.length > 0) && (
              <div className="results-grid">
                {results.map((plant) => (
                  <div key={`local-${plant.id}`} className="result-card" onClick={() => setSelectedPlant(plant)}>
                    <h3 style={{ marginBottom: "8px" }}>
                      <Binomial name={plant.scientific_name} />
                    </h3>
                    <p style={{ fontSize: "0.9rem", marginBottom: "12px", color: "var(--text-secondary)" }}>
                      {plant.french_name && <span>FR: {plant.french_name}<br /></span>}
                      {plant.arabic_name && <span>AR: {plant.arabic_name}</span>}
                    </p>
                    <div style={{ marginTop: "auto" }}>
                      <p style={{ fontSize: "0.85rem", color: "var(--primary)", fontWeight: 500 }}>
                        {t.dashboard.family}: {plant.family}
                      </p>
                      <p style={{ fontSize: "0.85rem", color: "var(--primary)", fontWeight: 500 }}>
                        {t.dashboard.region}: {plant.region || "Algérie"}
                      </p>
                      {plant.similarity_score && (
                        <p style={{ fontSize: "0.8rem", opacity: 0.7, marginTop: "8px" }}>
                          {t.dashboard.match}: {plant.similarity_score.toFixed(1)}%
                        </p>
                      )}
                    </div>
                  </div>
                ))}

                {aiGeneratedResults.map((aiResult, idx) => (
                  <div
                    key={`ai-${idx}`}
                    className="result-card"
                    style={{
                      border: "2px solid rgba(16, 185, 129, 0.4)",
                      background: "linear-gradient(135deg, rgba(16, 185, 129, 0.05) 0%, rgba(2, 132, 199, 0.05) 100%)",
                    }}
                    onClick={() => setSelectedAIResult(aiResult)}
                  >
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        background: "var(--primary)",
                        color: "white",
                        padding: "4px 8px",
                        borderRadius: "999px",
                        fontSize: "0.75rem",
                        fontWeight: "bold",
                        marginBottom: "12px",
                      }}
                    >
                      <Sparkles size={12} /> {t.dashboard.aiGenerated}
                    </div>
                    <h3 style={{ marginBottom: "4px" }}>
                      <Binomial name={aiResult.scientific_name} />
                    </h3>
                    <p style={{ fontSize: "0.85rem", color: "var(--primary)", fontWeight: 500, marginBottom: "8px" }}>
                      {t.dashboard.region}: {aiResult.region || "Inconnu"}
                    </p>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      {aiResult.predicted_activities.slice(0, 3).map((act) => (
                        <span
                          key={act}
                          className="tag"
                          style={{
                            background: "rgba(16, 185, 129, 0.1)",
                            color: "var(--primary)",
                            border: "1px solid rgba(16, 185, 129, 0.2)",
                            fontSize: "0.75rem",
                            padding: "2px 8px",
                          }}
                        >
                          {act}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Deep Research On-Demand */}
            {results.length > 0 && !researchingPlant && !aiGeneratedResults.find((r) => r.scientific_name.toLowerCase() === lastQuery.toLowerCase()) && (
              <div style={{ textAlign: "center", padding: "40px", background: "var(--surface)", border: "1px dashed var(--border)", borderRadius: "24px" }}>
                <p style={{ fontSize: "1.1rem", marginBottom: "16px", color: "var(--text-secondary)" }}>
                  {t.dashboard.deepResearchTitle}
                </p>
                <button
                  className="btn-primary"
                  onClick={() => handleDeepResearch(lastQuery || query)}
                  style={{ background: "linear-gradient(135deg, var(--accent) 0%, var(--info) 100%)", border: "none", display: "inline-flex", gap: "8px" }}
                >
                  <Zap size={18} /> {t.dashboard.deepResearchBtn} "{lastQuery || query}"
                </button>
              </div>
            )}

            {/* Deep Research Loading */}
            {researchingPlant && (
              <div className="glass-panel" style={{ maxWidth: "600px", margin: "40px auto", textAlign: "center", padding: "60px 20px", border: "2px solid rgba(16, 185, 129, 0.3)" }}>
                <div className="loader" style={{ width: "60px", height: "60px", margin: "0 auto 30px", borderWidth: "4px" }} />
                <h2 style={{ fontSize: "1.8rem", marginBottom: "16px", color: "var(--primary)" }}>
                  <Sparkles size={24} style={{ display: "inline", verticalAlign: "middle", marginRight: "8px" }} />
                  {t.dashboard.deepResearchInitiated}
                </h2>
                <p style={{ opacity: 0.8 }}>{t.dashboard.deepResearching}</p>
              </div>
            )}
          </>
        )}

        {/* ========================================================= */}
        {/* TAB 2: RECOMMENDER MODULE                                 */}
        {/* ========================================================= */}
        {activeTab === "recommend" && !selectedPlant && !selectedAIResult && (
          <div className="glass-panel" style={{ padding: "36px" }}>
            <div style={{ marginBottom: "24px" }}>
              <h2 style={{ fontSize: "1.8rem", color: "var(--ink)", marginBottom: "8px", display: "flex", alignItems: "center", gap: "10px" }}>
                <Sparkles size={28} color="var(--accent)" /> {t.dashboard.recommendTitle}
              </h2>
              <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem" }}>
                {t.dashboard.recommendDesc}
              </p>
            </div>

            {/* Need Selection Grid */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "12px", marginBottom: "28px" }}>
              {needsCatalog.map((n) => {
                const active = selectedNeeds.includes(n.key);
                return (
                  <button
                    key={n.key}
                    onClick={() => handleToggleNeed(n.key)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      padding: "14px 18px",
                      borderRadius: "12px",
                      border: active ? "2px solid var(--accent)" : "1px solid var(--border)",
                      background: active ? "rgba(16, 185, 129, 0.1)" : "white",
                      color: active ? "var(--accent-deep)" : "var(--text-primary)",
                      fontWeight: active ? 700 : 500,
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "all 0.2s ease",
                    }}
                  >
                    <span style={{ fontSize: "1.4rem" }}>{CATEGORY_ICONS[n.category] ?? "\ud83c\udf3f"}</span>
                    <span>{pickLabel(n)}</span>
                  </button>
                );
              })}
              {needsCatalog.length === 0 && (
                <p style={{ color: "var(--text-secondary)", gridColumn: "1 / -1" }}>
                  Catalogue des besoins indisponible (API injoignable).
                </p>
              )}
            </div>

            {/* Safety Toggles */}
            <div style={{ background: "rgba(0, 0, 0, 0.02)", padding: "20px", borderRadius: "14px", marginBottom: "28px", display: "flex", gap: "24px", flexWrap: "wrap" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", fontSize: "0.95rem" }}>
                <input
                  type="checkbox"
                  checked={excludePregnancy}
                  onChange={(e) => setExcludePregnancy(e.target.checked)}
                  style={{ width: "18px", height: "18px", accentColor: "var(--accent)" }}
                />
                <span style={{ fontWeight: 600, color: "var(--ink)" }}>{t.dashboard.excludePregnancy}</span>
              </label>

              <label style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", fontSize: "0.95rem" }}>
                <input
                  type="checkbox"
                  checked={pediatricSafe}
                  onChange={(e) => setPediatricSafe(e.target.checked)}
                  style={{ width: "18px", height: "18px", accentColor: "var(--accent)" }}
                />
                <span style={{ fontWeight: 600, color: "var(--ink)" }}>{t.dashboard.pediatricSafe}</span>
              </label>

              <label style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer", fontSize: "0.95rem" }}>
                <input
                  type="checkbox"
                  checked={asteraceaeAllergy}
                  onChange={(e) => setAsteraceaeAllergy(e.target.checked)}
                  style={{ width: "18px", height: "18px", accentColor: "var(--accent)" }}
                />
                <span style={{ fontWeight: 600, color: "var(--ink)" }}>
                  {language === "ar" ? "حساسية من الفصيلة النجمية" : language === "en" ? "Asteraceae allergy" : "Allergie aux Astéracées"}
                </span>
              </label>
            </div>

            <button
              className="btn-primary"
              onClick={handleFetchRecommendations}
              disabled={recommendLoading || selectedNeeds.length === 0}
              style={{ padding: "14px 28px", fontSize: "1.05rem" }}
            >
              {recommendLoading ? <div className="loader" /> : t.dashboard.generateRecs}
            </button>

            {recommendError && (
              <div className="error-banner" role="alert" style={{ marginTop: "24px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.3)", color: "var(--critical)", padding: "14px 18px", borderRadius: "12px" }}>
                {recommendError}
              </div>
            )}

            {/* Results. Every value below comes from the API: there are no
                placeholder scores or grades to fall back on. */}
            {recommendData && (
              <div style={{ marginTop: "36px" }}>
                <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "baseline", marginBottom: "16px" }}>
                  <h3 style={{ fontSize: "1.3rem", color: "var(--ink)" }}>
                    {t.dashboard.recommendedPlants} ({recommendData.results.length})
                  </h3>
                  <span style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>
                    {recommendData.total_matches} correspondance(s) ·{" "}
                    {recommendData.excluded_for_safety} exclue(s) pour raison de sécurité
                  </span>
                </div>

                {recommendData.results.length === 0 && (
                  <p style={{ color: "var(--text-secondary)" }}>
                    {recommendData.message ||
                      "Aucune plante du catalogue ne correspond à cette sélection."}
                  </p>
                )}

                <div className="results-grid">
                  {recommendData.results.map((rec: any) => (
                    <div key={rec.plant_id} className="result-card" style={{ borderLeft: "4px solid var(--accent)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px", gap: "10px" }}>
                        <h4 style={{ fontSize: "1.15rem", color: "var(--ink)" }}>{rec.accepted_name}</h4>
                        <span style={{ background: "var(--accent-deep)", color: "white", padding: "2px 8px", borderRadius: "10px", fontSize: "0.75rem", fontWeight: "bold", whiteSpace: "nowrap" }}>
                          {Math.round(rec.score * 100)}%
                        </span>
                      </div>

                      <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", marginBottom: "10px" }}>
                        {[rec.names?.fr, rec.names?.ar].filter(Boolean).join(" · ")}
                        {rec.family ? ` — ${rec.family}` : ""}
                      </p>

                      <p style={{ fontSize: "0.85rem", color: "var(--ink-muted)", marginBottom: "6px" }}>
                        <strong>Activités correspondantes :</strong>{" "}
                        {rec.matched_activities.join(", ")}
                      </p>

                      {rec.part_used && (
                        <p style={{ fontSize: "0.85rem", color: "var(--ink-muted)", marginBottom: "6px" }}>
                          <strong>Partie utilisée :</strong> {rec.part_used}
                        </p>
                      )}

                      {rec.source_study && (
                        <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", marginBottom: "10px" }}>
                          Source : étude de {rec.source_study}
                        </p>
                      )}

                      {rec.safety_banners?.length > 0 && (
                        <div style={{ background: "rgba(245, 158, 11, 0.1)", padding: "8px 12px", borderRadius: "8px", border: "1px solid rgba(245, 158, 11, 0.3)" }}>
                          {rec.safety_banners.map((b: any, idx: number) => (
                            <p key={idx} style={{ color: "var(--caution)", fontSize: "0.8rem", fontWeight: 500 }}>
                              <AlertTriangle size={13} aria-hidden="true" /> {b.note}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {recommendData.disclaimer && (
                  <p style={{ marginTop: "24px", fontSize: "0.82rem", color: "var(--text-secondary)", borderTop: "1px solid var(--border)", paddingTop: "14px", lineHeight: 1.6 }}>
                    {recommendData.disclaimer}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 3: AGRONOMY & ECOCROP MODULE                          */}
        {/* ========================================================= */}
        {activeTab === "agronomy" && !selectedPlant && !selectedAIResult && (
          <div className="glass-panel" style={{ padding: "36px" }}>
            <div style={{ marginBottom: "24px" }}>
              <h2 style={{ fontSize: "1.8rem", color: "var(--ink)", marginBottom: "8px", display: "flex", alignItems: "center", gap: "10px" }}>
                <CloudSun size={28} color="var(--info)" /> {t.dashboard.agronomyTitle}
              </h2>
              <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem" }}>
                {t.dashboard.agronomyDesc}
              </p>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "24px", marginBottom: "24px" }}>
              <div>
                <label style={{ display: "block", fontWeight: 600, marginBottom: "8px", color: "var(--ink)" }}>{t.dashboard.cropToCultivate}</label>
                <input
                  type="text"
                  className="input-field"
                  value={selectedCrop}
                  onChange={(e) => setSelectedCrop(e.target.value)}
                  placeholder="Ex: Nigella sativa L., Rosmarinus officinalis..."
                  style={{ width: "100%" }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontWeight: 600, marginBottom: "8px", color: "var(--ink)" }}>{t.dashboard.wilayaPresets}</label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {ALGERIA_LOCATIONS.map((loc) => (
                    <button
                      key={loc.name}
                      onClick={() => {
                        setCropLat(loc.lat.toString());
                        setCropLon(loc.lon.toString());
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: "8px",
                        border: "1px solid var(--border)",
                        background: cropLat === loc.lat.toString() ? "var(--info)" : "white",
                        color: cropLat === loc.lat.toString() ? "white" : "var(--text-secondary)",
                        cursor: "pointer",
                        fontSize: "0.85rem",
                        fontWeight: 600,
                      }}
                    >
                      {loc.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: "16px", marginBottom: "24px" }}>
              <div style={{ flex: 1 }}>
                <label style={{ display: "block", fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: "4px" }}>{t.dashboard.latitude}</label>
                <input
                  type="text"
                  className="input-field"
                  value={cropLat}
                  onChange={(e) => setCropLat(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ display: "block", fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: "4px" }}>{t.dashboard.longitude}</label>
                <input
                  type="text"
                  className="input-field"
                  value={cropLon}
                  onChange={(e) => setCropLon(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ display: "block", fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: "4px" }}>
                  pH du sol <span style={{ opacity: 0.65 }}>(optionnel, si mesuré)</span>
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="3.5"
                  max="11"
                  className="input-field"
                  value={soilPh}
                  placeholder="non mesuré"
                  onChange={(e) => setSoilPh(e.target.value)}
                  style={{ width: "100%" }}
                />
              </div>
            </div>

            <button
              className="btn-primary"
              onClick={handleCalculateSuitability}
              disabled={agronomyLoading}
              style={{ background: "var(--info)", padding: "14px 28px", fontSize: "1.05rem" }}
            >
              {agronomyLoading ? <div className="loader" /> : t.dashboard.calcSuitability}
            </button>

            {agronomyError && (
              <div className="error-banner" role="alert" style={{ marginTop: "24px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.3)", color: "var(--critical)", padding: "14px 18px", borderRadius: "12px" }}>
                {agronomyError}
              </div>
            )}

            {/* Every figure below is computed by the FAO-56 / Open-Meteo engine.
                The previous version fell back to literals (85%, 80%) when a
                field was missing, which displayed invented agronomy. */}
            {agronomyResult && (
              <div style={{ marginTop: "32px", background: "white", padding: "28px", borderRadius: "16px", border: "1px solid var(--border)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", gap: "16px", flexWrap: "wrap" }}>
                  <div>
                    <h3 style={{ fontSize: "1.4rem", color: "var(--ink)" }}>{t.dashboard.overallSuitability}</h3>
                    <p style={{ color: "var(--text-secondary)", fontSize: "0.95rem" }}>
                      {selectedCrop} · {cropLat}, {cropLon} ·{" "}
                      {agronomyResult.weather_snapshot?.source === "open-meteo"
                        ? "prévisions Open-Meteo"
                        : "normales climatiques (hors ligne)"}
                    </p>
                  </div>
                  <div style={{ fontSize: "2.2rem", fontWeight: 800, color: agronomyResult.badge_color }}>
                    {agronomyResult.suitability_percent}%
                    <span style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--text-secondary)" }}>
                      {agronomyResult.category_label}
                    </span>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "16px", marginBottom: "24px" }}>
                  {Object.entries(agronomyResult.factors ?? {}).map(([key, f]: [string, any]) => (
                    <div key={key} style={{ background: "rgba(2, 132, 199, 0.05)", padding: "16px", borderRadius: "12px", border: "1px solid rgba(2, 132, 199, 0.15)" }}>
                      <p style={{ color: "var(--info)", fontWeight: 600, fontSize: "0.85rem", marginBottom: "6px" }}>{f.label?.[language] ?? f.label?.fr ?? key}</p>
                      <p style={{ fontSize: "1.2rem", fontWeight: 700, color: "var(--ink)" }}>
                        {Math.round(f.score * 100)}%
                      </p>
                      <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                        {f.current_val} {f.unit} · optimum {f.optimal}
                      </p>
                      {f.risk && (
                        <p style={{ fontSize: "0.8rem", color: "var(--caution)", marginTop: "4px" }}>{f.risk}</p>
                      )}
                    </div>
                  ))}
                </div>

                {agronomyResult.not_assessed?.length > 0 && (
                  <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", fontStyle: "italic", marginBottom: "16px" }}>
                    Non pris en compte dans ce score : {agronomyResult.not_assessed
                      .map((k: string) => AGRONOMY_FACTOR_FALLBACK[k] ?? k)
                      .join(", ")}.
                  </p>
                )}

                {agronomyResult.limiting_factor && (
                  <div style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.25)", padding: "14px 18px", borderRadius: "12px", marginBottom: "20px" }}>
                    <p style={{ fontWeight: 700, color: "var(--caution)", marginBottom: "4px" }}>
                      Facteur limitant : {agronomyResult.limiting_factor.label?.[language] ?? agronomyResult.limiting_factor.label?.fr ?? agronomyResult.limiting_factor.name}
                    </p>
                    <p style={{ fontSize: "0.9rem", color: "var(--ink-muted)" }}>
                      {agronomyResult.limiting_factor.detail}
                    </p>
                    <p style={{ fontSize: "0.9rem", color: "var(--ink-muted)", marginTop: "6px" }}>
                      {agronomyResult.limiting_factor.mitigation_tip}
                    </p>
                  </div>
                )}

                {irrigationResult && (
                  <div style={{ marginBottom: "20px" }}>
                    <h4 style={{ fontSize: "1.1rem", color: "var(--info)", marginBottom: "10px" }}>
                      <Droplets size={14} aria-hidden="true" /> Besoin en eau sur 7 jours : {irrigationResult.weekly_total_litres_m2} L/m²
                      <span style={{ fontWeight: 400, fontSize: "0.85rem", color: "var(--text-secondary)" }}>
                        {" "}(Kc = {irrigationResult.crop_coefficient_kc})
                      </span>
                    </h4>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      {irrigationResult.daily_plan?.map((d: any) => (
                        <div key={d.date} style={{ flex: "1 1 110px", background: "var(--surface-sunk)", border: "1px solid var(--border)", borderRadius: "10px", padding: "10px", fontSize: "0.8rem" }}>
                          <div style={{ fontWeight: 700, color: "var(--ink)" }}>{d.date}</div>
                          <div style={{ color: "var(--info)", fontWeight: 600 }}>{d.water_need_litres_per_m2} L/m²</div>
                          <div style={{ color: "var(--text-secondary)" }}>
                            ET₀ {d.et0_mm} · pluie {d.rain_mm} mm
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {calendarResult && (
                  <div>
                    <h4 style={{ fontSize: "1.1rem", color: "var(--accent-deep)", marginBottom: "10px" }}>
                      <Calendar size={14} aria-hidden="true" /> Calendrier cultural (GDD 7 j : {calendarResult.gdd_accumulated_7d})
                    </h4>
                    <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginBottom: "10px" }}>
                      {calendarResult.calendar_grid?.map((m: any) => (
                        <div
                          key={m.month_num}
                          title={m.can_sow ? "Semis" : m.can_harvest ? "Récolte" : "Repos"}
                          style={{
                            flex: "1 1 56px",
                            textAlign: "center",
                            padding: "8px 4px",
                            borderRadius: "8px",
                            fontSize: "0.75rem",
                            fontWeight: m.is_current ? 800 : 500,
                            outline: m.is_current ? "2px solid var(--ink)" : "none",
                            background: m.can_harvest ? "rgba(16,185,129,0.18)" : m.can_sow ? "rgba(2,132,199,0.15)" : "var(--surface-sunk)",
                            color: "var(--ink)",
                          }}
                        >
                          {m.month_name}
                        </div>
                      ))}
                    </div>
                    {calendarResult.alerts?.map((a: any, idx: number) => (
                      <p key={idx} style={{ color: "var(--critical)", fontSize: "0.88rem", marginTop: "4px" }}>
                        <AlertTriangle size={13} aria-hidden="true" /> {a.message}
                      </p>
                    ))}
                    <p style={{ color: "var(--ink-muted)", fontSize: "0.9rem", marginTop: "8px" }}>
                      {calendarResult.harvest_advice}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 4: DISEASE & PEST DIAGNOSIS                           */}
        {/* ========================================================= */}
        {activeTab === "diagnose" && !selectedPlant && !selectedAIResult && (
          <div className="glass-panel" style={{ padding: "36px" }}>
            <div style={{ marginBottom: "24px" }}>
              <h2 style={{ fontSize: "1.8rem", color: "var(--ink)", marginBottom: "8px", display: "flex", alignItems: "center", gap: "10px" }}>
                <Stethoscope size={28} color="var(--critical)" /> {t.dashboard.diagnoseTitle}
              </h2>
              <p style={{ color: "var(--text-secondary)", fontSize: "1.05rem" }}>
                {t.dashboard.diagnoseDesc}
              </p>
            </div>

            <h3 style={{ fontSize: "1.1rem", color: "var(--ink)", marginBottom: "14px" }}>
              {t.dashboard.checkSymptoms}
            </h3>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "12px", marginBottom: "28px" }}>
              {symptomsCatalog.map((sym) => {
                const checked = selectedSymptoms.includes(sym.id);
                return (
                  <div
                    key={sym.id}
                    onClick={() => handleToggleSymptom(sym.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      padding: "14px 18px",
                      borderRadius: "12px",
                      border: checked ? "2px solid var(--critical)" : "1px solid var(--border)",
                      background: checked ? "rgba(239, 68, 68, 0.05)" : "white",
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {}}
                      style={{ width: "18px", height: "18px", accentColor: "var(--critical)" }}
                    />
                    <span style={{ fontSize: "0.95rem", fontWeight: checked ? 600 : 500, color: "var(--ink)" }}>
                      {pickLabel(sym)}
                    </span>
                  </div>
                );
              })}
              {symptomsCatalog.length === 0 && (
                <p style={{ color: "var(--text-secondary)", gridColumn: "1 / -1" }}>
                  Catalogue des symptômes indisponible (API injoignable).
                </p>
              )}
            </div>

            <button
              className="btn-primary"
              onClick={handleRunDiagnosis}
              disabled={diagnoseLoading || selectedSymptoms.length === 0}
              style={{ background: "var(--critical)", padding: "14px 28px", fontSize: "1.05rem" }}
            >
              {diagnoseLoading ? <div className="loader" /> : t.dashboard.runDiagnosis}
            </button>

            {diagnoseError && (
              <div className="error-banner" role="alert" style={{ marginTop: "24px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.3)", color: "var(--critical)", padding: "14px 18px", borderRadius: "12px" }}>
                {diagnoseError}
              </div>
            )}

            {/* Treatments are read from the matched rule. They used to be
                hardcoded in this JSX, so every diagnosis displayed the same
                powdery-mildew remedies regardless of the symptoms chosen. */}
            {diagnosisResult && (
              <div style={{ marginTop: "32px" }}>
                {diagnosisResult.results.length === 0 && (
                  <div style={{ background: "white", padding: "24px", borderRadius: "16px", border: "1px solid var(--border)" }}>
                    <p style={{ color: "var(--ink-muted)" }}>
                      Aucune pathologie connue ne correspond à cette combinaison de symptômes.
                    </p>
                  </div>
                )}

                {diagnosisResult.results.map((d: any) => (
                  <div key={d.disease_id} style={{ background: "white", padding: "28px", borderRadius: "16px", border: "1px solid var(--border)", marginBottom: "16px" }}>
                    <div style={{ marginBottom: "16px" }}>
                      <span style={{ background: "rgba(239, 68, 68, 0.1)", color: "var(--critical)", padding: "4px 10px", borderRadius: "8px", fontWeight: "bold", fontSize: "0.85rem" }}>
                        {d.category}
                      </span>
                      <h3 style={{ fontSize: "1.5rem", color: "var(--ink)", marginTop: "8px" }}>
                        {language === "ar" ? d.name_ar : language === "en" ? d.name_en : d.name_fr}
                      </h3>
                      <p style={{ color: "var(--text-secondary)", fontSize: "0.95rem" }}>
                        {t.dashboard.confidence} {Math.round(d.confidence_score * 100)}% ·
                        {" "}symptômes correspondants : {d.matched_symptoms.join(", ")}
                      </p>
                    </div>

                    <p style={{ color: "var(--ink-muted)", marginBottom: "16px", lineHeight: 1.6 }}>{d.description}</p>

                    <h4 style={{ fontSize: "1.05rem", color: "var(--accent-deep)", marginBottom: "8px" }}>
                      <Leaf size={14} aria-hidden="true" /> {t.dashboard.naturalTreatments} :
                    </h4>
                    <ul style={{ paddingLeft: "20px", lineHeight: "1.8", color: "var(--ink-muted)" }}>
                      {d.organic_treatment.map((tr: string, idx: number) => (
                        <li key={idx}>{tr}</li>
                      ))}
                    </ul>

                    {d.prevention && (
                      <p style={{ marginTop: "12px", fontSize: "0.9rem", color: "var(--ink-muted)" }}>
                        <strong>Prévention :</strong> {d.prevention}
                      </p>
                    )}
                  </div>
                ))}

                {diagnosisResult.disclaimer && (
                  <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
                    {diagnosisResult.disclaimer}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* ========================================================= */}
        {/* LOCAL DB DETAIL VIEW & PRINTABLE MONOGRAPH                */}
        {/* ========================================================= */}
        {selectedPlant && !selectedAIResult && (
          <div className="glass-panel" style={{ padding: "40px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "30px" }}>
              <button
                style={{ background: "none", border: "none", color: "var(--text-secondary)", cursor: "pointer", fontSize: "1rem", display: "flex", alignItems: "center", gap: "8px" }}
                onClick={() => {
                  setSelectedPlant(null);
                  setPrediction(null);
                }}
              >
                <ArrowLeft size={15} aria-hidden="true" style={isRtl ? { transform: "scaleX(-1)" } : undefined} /> {t.dashboard.back}
              </button>

              <button
                className="btn-primary"
                onClick={() => setMonographOpen(true)}
                style={{ background: "var(--accent-deep)", display: "inline-flex", alignItems: "center", gap: "8px" }}
              >
                <FileText size={18} /> Monographie Officielle & Impression
              </button>
            </div>

            <div style={{ marginBottom: "40px" }}>
              <h2 style={{ marginBottom: "8px" }}>
                <Binomial name={selectedPlant.scientific_name} />
              </h2>
              <p style={{ fontSize: "1.1rem", color: "var(--primary)", fontWeight: "600" }}>
                {t.dashboard.family}: {selectedPlant.family}
              </p>
            </div>

            <div className="detail-split">
              <div className="detail-pane">
                <h3 style={{ marginBottom: "16px", color: "var(--ink)", display: "flex", alignItems: "center", gap: "8px" }}>
                  <Database size={20} /> {t.dashboard.taxonomyOrigin}
                </h3>
                <div style={{ marginBottom: "24px" }}>
                  <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", marginBottom: "4px" }}>{t.dashboard.frenchName}</p>
                  <p style={{ fontSize: "1.1rem", fontWeight: "500", color: "var(--ink)" }}>{selectedPlant.french_name || "N/A"}</p>
                </div>
                <div style={{ marginBottom: "24px" }}>
                  <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", marginBottom: "4px" }}>{t.dashboard.arabicName}</p>
                  <p style={{ fontSize: "1.1rem", fontWeight: "500", color: "var(--ink)" }}>{selectedPlant.arabic_name || "N/A"}</p>
                </div>
                <div>
                  <p style={{ color: "var(--text-secondary)", fontSize: "0.9rem", marginBottom: "4px" }}>{t.dashboard.region}</p>
                  <p style={{ fontSize: "1.1rem", fontWeight: "500", color: "var(--ink)" }}>{selectedPlant.region || "Algérie"}</p>
                </div>
              </div>

              <div className="detail-pane" style={{ background: "white" }}>
                <h3 style={{ marginBottom: "16px", color: "var(--ink)", display: "flex", alignItems: "center", gap: "8px" }}>
                  <Fingerprint size={20} /> {t.dashboard.botanicalComp}
                </h3>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "24px" }}>
                  {selectedPlant.composition_tags ? (
                    selectedPlant.composition_tags.split(",").map((tag) => (
                      <span
                        key={tag}
                        className="tag"
                        style={{ background: "rgba(16, 185, 129, 0.1)", color: "var(--primary)", border: "1px solid rgba(16, 185, 129, 0.2)" }}
                      >
                        {tag.trim()}
                      </span>
                    ))
                  ) : (
                    <p>{t.dashboard.noTags}</p>
                  )}
                </div>
                <h4 style={{ fontSize: "1rem", color: "var(--text-secondary)", marginBottom: "12px" }}>{t.dashboard.detailedAnalysis}</h4>
                <p style={{ lineHeight: "1.6", color: "var(--text-primary)" }}>{selectedPlant.composition || t.dashboard.noDetails}</p>
              </div>
            </div>

            <hr style={{ border: "0", height: "1px", background: "var(--border)", margin: "40px 0" }} />

            <div style={{ textAlign: "center", padding: "40px", background: "rgba(16, 185, 129, 0.03)", borderRadius: "24px" }}>
              <h3 style={{ marginBottom: "16px", color: "var(--ink)", fontSize: "1.8rem" }}>{t.dashboard.discoverHidden}</h3>
              <p style={{ color: "var(--text-secondary)", marginBottom: "32px", maxWidth: "600px", margin: "0 auto 32px", fontSize: "1.1rem" }}>
                {t.dashboard.useAiDesc.replace("{{name}}", selectedPlant.scientific_name)}
              </p>

              {!prediction && !predicting && (
                <button
                  className="btn-primary"
                  onClick={() => predictProperties(selectedPlant.id)}
                  style={{ padding: "16px 32px", fontSize: "1.1rem", display: "inline-flex", alignItems: "center", gap: "8px" }}
                >
                  <Sparkles size={20} /> {t.dashboard.predictProperties}
                </button>
              )}

              {predicting && (
                <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "10px" }}>
                  <div className="loader" />
                  <p style={{ fontWeight: "500", color: "var(--ink)" }}>{t.dashboard.aiAnalyzing}</p>
                </div>
              )}
            </div>

            {prediction && (
              <div
                style={{
                  marginTop: "40px",
                  background: "linear-gradient(135deg, rgba(16, 185, 129, 0.1) 0%, rgba(2, 132, 199, 0.05) 100%)",
                  border: "1px solid rgba(16, 185, 129, 0.3)",
                  borderRadius: "24px",
                  padding: "40px",
                }}
              >
                <h3 style={{ color: "var(--primary)", marginBottom: "24px", display: "flex", alignItems: "center", gap: "12px", fontSize: "1.5rem" }}>
                  <BrainCircuit size={24} /> {t.dashboard.aiResults}
                </h3>
                <div style={{ marginBottom: "24px", display: "flex", flexWrap: "wrap", gap: "10px" }}>
                  {prediction.predicted_activities.map((act) => (
                    <span key={act} className="tag" style={{ background: "var(--primary)", color: "#fff", padding: "6px 12px", fontSize: "0.95rem" }}>
                      {act}
                    </span>
                  ))}
                </div>
                <h4 style={{ fontSize: "1rem", color: "var(--text-secondary)", marginBottom: "12px" }}>{t.dashboard.aiReasoning}</h4>
                <p style={{ color: "var(--ink)", lineHeight: "1.6", fontSize: "1.05rem" }}>{prediction.reasoning}</p>
              </div>
            )}

            {/* Official Monograph Modal */}
            {monographOpen && (
              <div className="monograph-modal-overlay">
                <div className="monograph-paper">
                  <div className="no-print" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <FileText size={22} color="var(--accent-deep)" />
                      <h3 style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--ink)" }}>Monographie Officielle PhytoSense v2</h3>
                    </div>
                    <div style={{ display: "flex", gap: "12px" }}>
                      <button
                        className="btn-primary"
                        onClick={() => window.print()}
                        style={{ padding: "8px 16px", fontSize: "0.9rem", display: "flex", alignItems: "center", gap: "6px" }}
                      >
                        <Printer size={16} /> Imprimer / PDF
                      </button>
                      <button
                        onClick={() => setMonographOpen(false)}
                        style={{ background: "none", border: "1px solid var(--rule-strong)", borderRadius: "8px", padding: "8px 12px", cursor: "pointer" }}
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </div>

                  <div style={{ textAlign: "center", borderBottom: "2px solid var(--ink)", paddingBottom: "16px", marginBottom: "24px" }}>
                    <p style={{ fontSize: "0.85rem", fontWeight: 800, letterSpacing: "1px", color: "var(--ink)" }}>
                      RÉPUBLIQUE ALGÉRIENNE DÉMOCRATIQUE ET POPULAIRE
                    </p>
                    <p style={{ fontSize: "0.8rem", color: "var(--accent-deep)", fontWeight: 700, letterSpacing: "0.5px", marginTop: "4px" }}>
                      INDEX PHYTOSENSE • MONOGRAPHIE BOTANIQUE SCIENTIFIQUE (PFE)
                    </p>
                  </div>

                  <div style={{ marginBottom: "20px" }}>
                    <h4 style={{ color: "var(--accent-deep)", fontSize: "1.05rem", fontWeight: 800, textTransform: "uppercase", marginBottom: "8px" }}>
                      1. Taxonomie et Identification
                    </h4>
                    <p style={{ marginBottom: "4px" }}><strong>Binôme Scientifique :</strong> <Binomial name={selectedPlant.scientific_name} /></p>
                    <p style={{ marginBottom: "4px" }}><strong>Famille Botanique :</strong> {selectedPlant.family}</p>
                    <p style={{ marginBottom: "4px" }}><strong>Nom Vernaculaire (FR) :</strong> {selectedPlant.french_name || "N/A"}</p>
                    <p style={{ marginBottom: "4px" }}><strong>Nom Vernaculaire (AR) :</strong> {selectedPlant.arabic_name || "N/A"}</p>
                    <p style={{ marginBottom: "4px" }}><strong>Aire de Répartition :</strong> {selectedPlant.region || "Non précisée par la source"}</p>
                  </div>

                  <div style={{ marginBottom: "20px" }}>
                    <h4 style={{ color: "var(--accent-deep)", fontSize: "1.05rem", fontWeight: 800, textTransform: "uppercase", marginBottom: "8px" }}>
                      2. Matière Végétale & Récolte
                    </h4>
                    <p style={{ marginBottom: "4px" }}><strong>Partie Utilisée :</strong> {selectedPlant.part_used || "Sommités fleuries, feuilles"}</p>
                    <p style={{ marginBottom: "4px" }}><strong>Formes d'Usage Traditionnel :</strong> Infusion aqueuse, macérat huileux, poudre brute.</p>
                  </div>

                  <div style={{ marginBottom: "20px" }}>
                    <h4 style={{ color: "var(--accent-deep)", fontSize: "1.05rem", fontWeight: 800, textTransform: "uppercase", marginBottom: "8px" }}>
                      3. Profil Phytochimique
                    </h4>
                    <p style={{ lineHeight: "1.6", color: "var(--ink-muted)" }}>
                      {selectedPlant.composition || selectedPlant.composition_tags || "Composition comprenant des polyphénols, flavonoïdes et principes amers caractéristiques."}
                    </p>
                  </div>

                  <div style={{ marginBottom: "20px" }}>
                    <h4 style={{ color: "var(--accent-deep)", fontSize: "1.05rem", fontWeight: 800, textTransform: "uppercase", marginBottom: "8px" }}>
                      4. Activités Pharmacologiques & Évidence
                    </h4>
                    <p style={{ marginBottom: "4px" }}><strong>Grade de Preuve :</strong> Grade B (Usage médical traditionnel documenté par la littérature scientifique).</p>
                    <p style={{ lineHeight: "1.6", color: "var(--ink-muted)" }}>
                      {selectedPlant.biological_activity || "Activités antioxydante, anti-inflammatoire cutanée et hépatoprotectrice observées in vitro."}
                    </p>
                  </div>

                  <div style={{ marginBottom: "24px" }}>
                    <h4 style={{ color: "var(--accent-deep)", fontSize: "1.05rem", fontWeight: 800, textTransform: "uppercase", marginBottom: "8px" }}>
                      5. Sécurité d'Emploi & Avertissements
                    </h4>
                    <p style={{ color: "var(--caution)", fontWeight: 600, fontSize: "0.9rem" }}>
                      Déconseillé chez la femme enceinte et allaitante sans avis médical formel. Ne pas dépasser les posologies traditionnelles recommandées.
                    </p>
                  </div>

                  <div style={{ borderTop: "1px solid var(--rule-strong)", paddingTop: "12px", textAlign: "center", fontSize: "0.8rem", color: "var(--ink-muted)", fontStyle: "italic" }}>
                    Fiche générée par la plateforme PhytoSense v2 le {new Date().toLocaleDateString("fr-FR")}. Document scientifique à vocation académique.
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
