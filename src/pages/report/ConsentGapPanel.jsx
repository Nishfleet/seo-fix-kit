import { formatCount } from "../../lib/format.js";
import { Metric } from "../../components/Metric.jsx";

export default function ConsentGapPanel({ gap }) {
  if (gap.status === "needs-google") {
    return (
      <section className="keyword-rank-panel" aria-labelledby="consent-gap-title">
        <div className="section-heading">
          <p className="beta-eyebrow">GA4 and consent</p>
          <h2 id="consent-gap-title">How many search visits does GA4 miss?</h2>
          <p>{gap.message}</p>
        </div>
      </section>
    );
  }
  const modelling = gap.modelling || {};
  return (
    <section className="keyword-rank-panel" aria-labelledby="consent-gap-title">
      <div className="section-heading">
        <p className="beta-eyebrow">GA4 and consent</p>
        <h2 id="consent-gap-title">
          {gap.findings.length ? "GA4 is missing some of your search visits" : "GA4 sees your search visits"}
        </h2>
        <p>
          Google clicks from Search Console against GA4 organic sessions from google
          {gap.range ? (
            <>
              , {gap.range.startDate} to {gap.range.endDate}
            </>
          ) : (
            ""
          )}
          . Some gap is normal: ad blockers and refused cookies keep visitors out of GA4.
        </p>
      </div>
      <div className="keyword-rank-metrics" aria-label="Consent gap summary">
        <Metric label="Search Console clicks" value={formatCount(gap.gscClicks)} />
        <Metric label="GA4 organic sessions" value={formatCount(gap.ga4Sessions)} />
        <Metric
          label="Seen by GA4"
          value={gap.gscClicks ? `${Math.round(gap.ratio * 100)}%` : "–"}
          tone={gap.gscClicks ? (gap.ratio >= 0.6 ? "good" : "bad") : undefined}
        />
        {modelling.days > 0 && (
          <Metric label="Days with 1,000+ users" value={`${modelling.daysOver} of ${modelling.days}`} />
        )}
      </div>
      {gap.findings.map((finding) => (
        <article key={finding.id}>
          <h3>{finding.title}</h3>
          <ul>
            {finding.evidence.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p>
            <strong>How to fix it</strong>
          </p>
          <ol>
            {finding.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </article>
      ))}
      <details>
        <summary>What the GA4 API can’t tell us</summary>
        <ul>
          {gap.notMeasurable.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p>
          Sources:{" "}
          {gap.sources.map((source, index) => (
            <span key={source.url}>
              {index > 0 && ", "}
              <a href={source.url} rel="noreferrer" target="_blank">
                {source.label}
              </a>
            </span>
          ))}
        </p>
      </details>
    </section>
  );
}
