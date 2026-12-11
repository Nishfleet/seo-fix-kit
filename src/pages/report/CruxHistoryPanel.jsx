import DataAge from "../../components/DataAge.jsx";
import { CRUX_METRICS, LCP_PARTS, slowestLcpPart } from "../../../shared/crux-history.js";
import { Metric } from "../../components/Metric.jsx";
import { TableExport } from "../../components/TableExport.jsx";

const shown = (metric, value) =>
  value === null || value === undefined ? "–" : metric === "cls" ? value.toFixed(2) : `${(value / 1000).toFixed(2)} s`;

const TONE = { good: "is-live", "needs-improvement": "", poor: "is-lost" };

function arrow(metric, change) {
  if (change === null) return "";
  const step = metric === "cls" ? 0.01 : 50;
  if (Math.abs(change) < step) return " →";
  return change < 0 ? " ↓ better" : " ↑ worse";
}

export default function CruxHistoryPanel({ history }) {
  const metrics = Object.values(CRUX_METRICS);
  const own = history.sites.find((site) => site.own);
  const parts = Object.values(LCP_PARTS).filter((part) => Number.isFinite(own?.lcpParts?.[part.key]));
  const slowest = slowestLcpPart(own?.lcpParts);
  return (
    <section className="keyword-rank-panel" aria-labelledby="crux-history-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Real-visitor speed · phones</p>
        <h2 id="crux-history-title">How fast real visitors find your site, week by week</h2>
        <p>
          From Chrome's field data: the 75th percentile of real visits on phones, now and 12 weeks ago, for you and
          competitors with enough visitors.
        </p>
      </div>
      <DataAge
        sources={[
          { label: "Chrome field data through", at: history.updatedThrough },
          { label: "Read", at: history.checkedAt }
        ]}
      />
      <TableExport
        filename="field-speed-by-site"
        label="field speed by site"
        rows={[
          [
            "Site",
            "You",
            ...metrics.flatMap((spec) => [`${spec.label} now`, `${spec.label} 12 weeks ago`, `${spec.label} rating`])
          ],
          ...history.sites.map((site) => [
            site.domain,
            site.own ? "yes" : "",
            ...metrics.flatMap((spec) => {
              const row = site.trend[spec.key] || {};
              return [row.latest, row.before, row.rating];
            })
          ])
        ]}
      />
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <caption className="visually-hidden">Field speed by site</caption>
          <thead>
            <tr>
              <th scope="col">Site</th>
              {metrics.map((spec) => (
                <th key={spec.key} scope="col">
                  {spec.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {history.sites.map((site) => (
              <tr key={site.origin}>
                <th scope="row" translate="no">
                  {site.own ? <>{site.domain} (you)</> : site.domain}
                </th>
                {metrics.map((spec) => {
                  const row = site.trend[spec.key] || {};
                  return (
                    <td key={spec.key} className={TONE[row.rating] || ""}>
                      {shown(spec.key, row.latest)}
                      {arrow(spec.key, row.change ?? null)}
                      <span className="quiet-note"> (was {shown(spec.key, row.before)})</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {parts.length > 0 && (
        <div className="section-heading">
          <h3>Where your Largest Contentful Paint time goes</h3>
          <p className="quiet-note">
            On pages whose main element is an image, 75th percentile on phones for each part. These cover only those
            pages and each part is its own 75th percentile, so they don't add up to the figure above.
          </p>
          <div className="performance-grid">
            {parts.map((part) => (
              <Metric key={part.key} label={part.label} value={shown("lcp", own.lcpParts[part.key])} />
            ))}
          </div>
          {slowest && <p>{`${slowest.label} takes the most time. ${slowest.fix}`}</p>}
        </div>
      )}
    </section>
  );
}
