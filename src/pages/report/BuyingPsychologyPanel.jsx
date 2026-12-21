import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";

const pathOf = (url) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
};

const KINDS = { home: "Landing page", pricing: "Pricing page" };

export default function BuyingPsychologyPanel({ review }) {
  const pages = review?.pages || [];
  const checks = review?.checks || [];
  if (!pages.length) return null;
  const deadlines = pages.flatMap((page) => page.datedDeadlines || []);
  return (
    <section className="quality-audit-panel" aria-labelledby="buying-psychology-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Conversion</p>
        <h2 id="buying-psychology-title">Buying psychology</h2>
        <p>
          How your landing and pricing pages handle the moment of decision: a clear next step, proof, risk reversal,
          clear prices and answered objections. Fake urgency and other dark patterns count against you here.
        </p>
      </div>
      <div className="quality-audit-metrics" aria-label="Buying psychology summary">
        <Metric label="Pages reviewed" value={formatCount(pages.length)} />
        <Metric label="Issues found" value={formatCount(review.issues || 0)} tone={review.issues ? "bad" : "good"} />
        <Metric
          label="Dark patterns"
          value={formatCount(review.darkPatterns || 0)}
          tone={review.darkPatterns ? "bad" : "good"}
        />
      </div>
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Check</th>
              {pages.map((page) => (
                <th scope="col" key={page.url}>
                  {KINDS[page.kind]} <small>{pathOf(page.url)}</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {checks.map((check) => (
              <tr key={check.key}>
                <th scope="row">{check.label}</th>
                {pages.map((page) => (
                  <td key={page.url}>{page.checks[check.key] ? "Pass" : "Needs work"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {deadlines.length > 0 && (
        <p className="quiet-note">Dated deadlines found and left alone, since they name a real date: {deadlines[0]}</p>
      )}
    </section>
  );
}
