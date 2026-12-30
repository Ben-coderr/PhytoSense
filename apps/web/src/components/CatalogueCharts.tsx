"use client";

/**
 * The catalogue's own shape, drawn from the figures the API reports.
 *
 * This section exists because the page was otherwise all prose. The honest
 * way to give it something to look at is to show the data it is actually
 * about, rather than decorate it with photographs of plants that are not in
 * the catalogue.
 *
 * The evidence chart is deliberately unflattering: 129 of the 253 recorded
 * activity links have no stated basis and only 26 are in vivo. That is the
 * truth about this data, and the ranking weights reflect it.
 */

type Activity = {
  code: string;
  label_fr: string;
  label_en: string;
  label_ar: string;
  count: number;
};

type Family = { family: string; count: number };

type EvidenceBasis = Record<string, number>;

export function CatalogueCharts({
  activities,
  evidence,
  families,
  language,
  t,
}: {
  activities: Activity[];
  evidence: EvidenceBasis;
  families: Family[];
  language: string;
  t: Record<string, string>;
}) {
  if (!activities.length) return null;

  const label = (a: Activity) =>
    language === "ar" ? a.label_ar : language === "en" ? a.label_en : a.label_fr;

  const topActivities = activities;
  const activityMax = Math.max(...topActivities.map((a) => a.count));

  const inVivo = evidence.in_vivo ?? 0;
  const inVitro = evidence.in_vitro ?? 0;
  const unspecified = evidence.unspecified ?? 0;
  const evidenceTotal = inVivo + inVitro + unspecified;

  const pct = (n: number) => (evidenceTotal ? (n / evidenceTotal) * 100 : 0);

  const familyMax = families.length ? Math.max(...families.map((f) => f.count)) : 0;

  return (
    <div className="charts-grid">
      {/* Recorded activities ------------------------------------------- */}
      <section className="chart-card">
        <header className="chart-head">
          <h3>{t.activityTitle}</h3>
          <p>{t.activitySub}</p>
        </header>

        <ul className="bar-list">
          {topActivities.map((a) => (
            <li key={a.code} className="bar-row">
              <span className="bar-label">{label(a)}</span>
              <span className="bar-track">
                <span
                  className="bar-fill"
                  style={{ width: `${(a.count / activityMax) * 100}%` }}
                />
              </span>
              <span className="bar-value tabular">{a.count}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* What the evidence rests on ------------------------------------ */}
      <section className="chart-card">
        <header className="chart-head">
          <h3>{t.evidenceTitle}</h3>
          <p>{t.evidenceSub}</p>
        </header>

        <div
          className="stack-bar"
          role="img"
          aria-label={`${t.inVivo} ${inVivo}, ${t.inVitro} ${inVitro}, ${t.unspecified} ${unspecified}`}
        >
          <span className="stack-seg seg-vivo" style={{ width: `${pct(inVivo)}%` }} />
          <span className="stack-seg seg-vitro" style={{ width: `${pct(inVitro)}%` }} />
          <span className="stack-seg seg-unspec" style={{ width: `${pct(unspecified)}%` }} />
        </div>

        <ul className="legend">
          {[
            { key: "vivo", name: t.inVivo, value: inVivo },
            { key: "vitro", name: t.inVitro, value: inVitro },
            { key: "unspec", name: t.unspecified, value: unspecified },
          ].map((row) => (
            <li key={row.key}>
              <span className={`swatch swatch-${row.key}`} aria-hidden="true" />
              <span className="legend-name">{row.name}</span>
              <span className="legend-value tabular">
                {row.value}
                <span className="legend-unit"> {t.links}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Largest families ---------------------------------------------- */}
      {families.length > 0 && (
        <section className="chart-card">
          <header className="chart-head">
            <h3>{t.familyTitle}</h3>
          </header>

          <ul className="bar-list">
            {families.slice(0, 6).map((f) => (
              <li key={f.family} className="bar-row">
                <span className="bar-label">{f.family}</span>
                <span className="bar-track">
                  <span
                    className="bar-fill bar-fill-quiet"
                    style={{ width: `${(f.count / familyMax) * 100}%` }}
                  />
                </span>
                <span className="bar-value tabular">{f.count}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
