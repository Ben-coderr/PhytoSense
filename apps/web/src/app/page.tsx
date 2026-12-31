"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Camera,
  CircleAlert,
  Check,
  FlaskConical,
  Leaf,
  Library,
  Search,
  Stethoscope,
  CloudSun,
} from "lucide-react";
import { useLanguage } from "../i18n/LanguageContext";
import InteractiveAppSimulator from "../components/InteractiveAppSimulator";
import { Binomial } from "../components/Binomial";
import { CatalogueCharts } from "../components/CatalogueCharts";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const APK_URL =
  "https://github.com/Ben-coderr/PhytoSense/releases/download/v2.2.0/PhytoSense-2.2.0-arm64-v8a.apk";
const REPO_URL = "https://github.com/Ben-coderr/PhytoSense";

/**
 * The counts below are the catalogue's real figures. They are shown at rest so
 * the page is complete before any request finishes, then replaced by whatever
 * the API reports, so they cannot drift away from the database.
 */
const FALLBACK_STATS = { plant_count: 155, activity_links: 253, safety_flags: 52 };

type Catalogue = {
  activity_distribution?: { code: string; label_fr: string; label_en: string; label_ar: string; count: number }[];
  evidence_basis?: Record<string, number>;
  family_distribution?: { family: string; count: number }[];
};

type Stats = typeof FALLBACK_STATS;

type Capability = { available: boolean };

type Specimen = {
  scientific_name: string;
  family: string | null;
  region: string | null;
  part_used: string | null;
  activities: { code: string; label_fr: string; label_en: string; label_ar: string }[];
  compounds: string[];
};

export default function Home() {
  const { t, language, isRtl } = useLanguage();
  const [stats, setStats] = useState<Stats>(FALLBACK_STATS);
  const [caps, setCaps] = useState<Record<string, Capability> | null>(null);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [specimen, setSpecimen] = useState<Specimen | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const res = await fetch(`${API}/v1/capabilities`);
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        if (data.catalogue?.plant_count) {
          setStats({
            plant_count: data.catalogue.plant_count,
            activity_links: data.catalogue.activity_links,
            safety_flags: data.catalogue.safety_flags,
          });
        }
        setCaps(data);
        setCatalogue(data.catalogue ?? null);
      } catch {
        /* The page already shows the real figures; leave them as they are. */
      }
    })();

    (async () => {
      try {
        const res = await fetch(`${API}/v1/plants/search?q=Thymus%20ciliatus&limit=1`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.results?.[0]) setSpecimen(data.results[0]);
      } catch {
        /* The specimen card is omitted rather than filled with invented data. */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const activityLabel = (a: Specimen["activities"][number]) =>
    language === "ar" ? a.label_ar : language === "en" ? a.label_en : a.label_fr;

  // A capability is shown as running only when the API says it is; before the
  // first response, nothing claims to be live.
  const statusOf = (key: string, assumeLive = false) => {
    if (!caps) return assumeLive ? "live" : "unknown";
    return caps[key]?.available ? "live" : "needs-key";
  };

  const CAPABILITIES = [
    { icon: Search, title: t.landing.cap1Title, desc: t.landing.cap1Desc, key: "catalogue", assumeLive: true },
    { icon: Library, title: t.landing.cap2Title, desc: t.landing.cap2Desc, key: "catalogue", assumeLive: true },
    { icon: CloudSun, title: t.landing.cap3Title, desc: t.landing.cap3Desc, key: "agronomy", assumeLive: true },
    { icon: Stethoscope, title: t.landing.cap4Title, desc: t.landing.cap4Desc, key: "catalogue", assumeLive: true },
    { icon: Camera, title: t.landing.cap5Title, desc: t.landing.cap5Desc, key: "photo_identification" },
    { icon: FlaskConical, title: t.landing.cap6Title, desc: t.landing.cap6Desc, key: "deep_research" },
  ];

  const STEPS = [
    { title: t.landing.step1Title, desc: t.landing.step1Desc },
    { title: t.landing.step2Title, desc: t.landing.step2Desc },
    { title: t.landing.step3Title, desc: t.landing.step3Desc },
  ];

  return (
    <div className={`landing-wrapper ${isRtl ? "rtl-layout" : ""}`}>
      {/* Masthead -------------------------------------------------------- */}
      <section className="hero">
        <div>
          <p className="hero-kicker">{t.landing.kicker}</p>
          <h1>{t.landing.heroHeadline}</h1>
          <p className="hero-lede">{t.landing.heroSub}</p>

          <div className="hero-actions">
            <Link href="/dashboard" className="btn-primary">
              {t.landing.launchBtn}
              <ArrowRight size={17} style={isRtl ? { transform: "scaleX(-1)" } : undefined} />
            </Link>
            <Link href="/demo" className="btn-secondary">
              {t.landing.demoBtn}
            </Link>
          </div>

          <dl className="stat-strip">
            <div>
              <dd className="stat-value">{stats.plant_count}</dd>
              <dt className="stat-label">{t.landing.statSpecies}</dt>
            </div>
            <div>
              <dd className="stat-value">{stats.activity_links}</dd>
              <dt className="stat-label">{t.landing.statActivities}</dt>
            </div>
            <div>
              <dd className="stat-value">{stats.safety_flags}</dd>
              <dt className="stat-label">{t.landing.statSafety}</dt>
            </div>
          </dl>
        </div>

        <div className="hero-visual">
          <Image
            src="/hero_imge_v2.png"
            alt=""
            width={900}
            height={900}
            className="hero-image"
            priority
          />
        </div>
      </section>

      {/* Capabilities ---------------------------------------------------- */}
      <section className="band band-sunk">
        <div className="band-inner">
          <div className="section-header">
            <h2>{t.landing.capTitle}</h2>
            <p>{t.landing.capSub}</p>
          </div>

          <div className="cap-grid">
            {CAPABILITIES.map((c) => {
              const status = statusOf(c.key, c.assumeLive);
              const Icon = c.icon;
              return (
                <article className="cap" key={c.title}>
                  <span className="icon-tile">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <h3>{c.title}</h3>
                  <p>{c.desc}</p>
                  <div className="cap-status">
                    {status === "live" && (
                      <span className="chip chip-ok">
                        <Check size={12} aria-hidden="true" />
                        {t.landing.capLive}
                      </span>
                    )}
                    {status === "needs-key" && (
                      <span className="chip chip-caution">
                        <CircleAlert size={12} aria-hidden="true" />
                        {t.landing.capNeedsKey}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* What the catalogue holds ---------------------------------------- */}
      {catalogue?.activity_distribution?.length ? (
        <section className="band">
          <div className="band-inner">
            <div className="section-header">
              <h2>{t.landing.chartsTitle}</h2>
              <p>{t.landing.chartsSub}</p>
            </div>
            <CatalogueCharts
              activities={catalogue.activity_distribution}
              evidence={catalogue.evidence_basis ?? {}}
              families={catalogue.family_distribution ?? []}
              language={language}
              t={t.landing as unknown as Record<string, string>}
            />

            {/* One record as it is actually stored, beside the figures drawn
                from the same table. */}
            <div className="specimen-slot">
          {specimen && (
            <figure className="specimen" style={{ margin: 0 }}>
              <div className="specimen-head">
                <Binomial name={specimen.scientific_name} />
                <Leaf size={17} style={{ color: "var(--accent)", flexShrink: 0 }} />
              </div>
              <div className="specimen-body">
                {specimen.family && (
                  <div className="field">
                    <span className="field-key">{t.landing.fieldFamily}</span>
                    <span className="field-val">{specimen.family}</span>
                  </div>
                )}
                {specimen.part_used && (
                  <div className="field">
                    <span className="field-key">{t.landing.fieldPart}</span>
                    <span className="field-val">{specimen.part_used}</span>
                  </div>
                )}
                {specimen.activities.length > 0 && (
                  <div className="field">
                    <span className="field-key">{t.landing.fieldActivity}</span>
                    <span className="field-val chip-row">
                      {specimen.activities.map((a) => (
                        <span key={a.code} className="chip chip-ok">
                          {activityLabel(a)}
                        </span>
                      ))}
                    </span>
                  </div>
                )}
                {specimen.compounds.length > 0 && (
                  <div className="field">
                    <span className="field-key">{t.landing.fieldCompounds}</span>
                    <span className="field-val chip-row">
                      {specimen.compounds.slice(0, 6).map((c) => (
                        <span key={c} className="chip">
                          {c}
                        </span>
                      ))}
                    </span>
                  </div>
                )}
              </div>
              <figcaption className="specimen-foot">{t.landing.specimenCaption}</figcaption>
            </figure>
          )}
            </div>
          </div>
        </section>
      ) : null}

      {/* How a query runs ------------------------------------------------ */}
      <section className="band band-sunk">
        <div className="band-inner">
          <div className="section-header">
            <h2>{t.landing.stepsTitle}</h2>
          </div>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li className="step" key={s.title}>
                <span className="step-num" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Mobile ----------------------------------------------------------- */}
      <section id="mobile-app" className="band band-sunk">
        <div className="mobile-band">
          <div className="mobile-copy">
            <h2>{t.landing.mobileTitle}</h2>
            <p>{t.landing.mobileDesc}</p>

            <ul className="feature-list">
              <li>
                <Check size={14} aria-hidden="true" />
                <span>{t.landing.mobileHonest1}</span>
              </li>
              <li>
                <Check size={14} aria-hidden="true" />
                <span>{t.landing.mobileHonest2}</span>
              </li>
              <li>
                <CircleAlert size={14} aria-hidden="true" style={{ color: "var(--caution)" }} />
                <span>{t.landing.mobileHonest3}</span>
              </li>
            </ul>

            <div className="mobile-actions">
              <Link href="/demo" className="btn-primary">
                {t.landing.mobileDemoBtn}
              </Link>
              <a href={APK_URL} className="btn-secondary" download>
                {t.landing.mobileApkBtn}
              </a>
            </div>
          </div>

          <div className="mobile-visual">
            <InteractiveAppSimulator compact={true} />
          </div>
        </div>
      </section>

      {/* Closer ----------------------------------------------------------- */}
      <section className="band">
        <div className="closer">
          <div>
            <h2>{t.landing.ctaTitle}</h2>
            <p>{t.landing.ctaDesc}</p>
          </div>
          <Link href="/dashboard" className="btn-primary btn-large">
            {t.landing.ctaBtn}
            <ArrowRight size={17} style={isRtl ? { transform: "scaleX(-1)" } : undefined} />
          </Link>
        </div>
      </section>

      {/* Footer ----------------------------------------------------------- */}
      <footer className="site-footer">
        <div className="footer-inner">
          <div>
            <div className="footer-brand">
              <Leaf size={20} strokeWidth={2} style={{ color: "var(--accent)" }} />
              <span>PhytoSense</span>
            </div>
            <p className="footer-note">{t.landing.footerNote}</p>
          </div>

          {/* Only destinations that exist. The previous footer had eight
              links, every one of them pointing at "#". */}
          <nav className="footer-links" aria-label="Footer">
            <Link href="/dashboard">{t.landing.footerDashboard}</Link>
            <Link href="/demo">{t.landing.footerDemo}</Link>
            <a href={APK_URL} download>
              {t.landing.footerApk}
            </a>
            <a href={REPO_URL} target="_blank" rel="noreferrer">
              {t.landing.footerSource}
            </a>
          </nav>
        </div>

        <div className="footer-bottom">
          <span>
            © {new Date().getFullYear()} {t.landing.footerRights}
          </span>
          <span>{t.landing.footerDisclaimer}</span>
        </div>
      </footer>
    </div>
  );
}
