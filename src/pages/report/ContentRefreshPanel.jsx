import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import { TableExport } from "../../components/TableExport.jsx";

const pathOf = (url) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
};

const changeLabel = (now, before) =>
  before ? `${now >= before ? "+" : ""}${Math.round(((now - before) / before) * 100)}%` : "–";

export default function ContentRefreshPanel({ refresh, brandSplit }) {
  const queue = refresh?.refreshQueue || [];
  const types = refresh?.pageTypes || [];
  return (
    <section className="keyword-rank-panel" aria-labelledby="content-refresh-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Traffic by page type{brandSplit ? " and brand" : ""}</p>
        <h2 id="content-refresh-title">
          {queue.length ? (
            <>
              {refresh.refreshCount} page{refresh.refreshCount === 1 ? "" : "s"} to refresh first
            </>
          ) : (
            "Where your search traffic lands"
          )}
        </h2>
        <p>
          Pages are grouped by type from their URL and schema. The refresh list ranks pages that lost clicks against the
          previous 28 days, or still earn clicks but were last dated over a year ago.
        </p>
      </div>
      {brandSplit && (
        <div className="keyword-rank-metrics" aria-label="Branded and non-branded searches">
          <Metric label="Branded clicks" value={formatCount(brandSplit.branded.clicks)} />
          <Metric
            label="Branded vs before"
            value={changeLabel(brandSplit.branded.clicks, brandSplit.branded.previousClicks)}
          />
          <Metric label="Non-branded clicks" value={formatCount(brandSplit.nonBranded.clicks)} />
          <Metric
            label="Non-branded vs before"
            value={changeLabel(brandSplit.nonBranded.clicks, brandSplit.nonBranded.previousClicks)}
            tone={brandSplit.nonBranded.clicks >= brandSplit.nonBranded.previousClicks ? "good" : "bad"}
          />
        </div>
      )}
      {brandSplit && (
        <p className="quiet-note">
          {brandSplit.source === "search-console-branded-filter"
            ? "Split by Google’s own branded-query filter in Search Console."
            : "Split by whether the search contains your site name. Google’s branded filter isn’t available for this property yet."}{" "}
          Non-branded clicks are the ones SEO work wins.
        </p>
      )}
      <TableExport
        filename="refresh-queue"
        label="pages to refresh"
        rows={[
          ["Page", "Clicks", "Clicks before", "Change (%)", "Reason", "Last updated"],
          ...queue.map((item) => [
            item.url,
            item.clicks,
            item.previousClicks,
            item.reason === "losing-clicks" ? item.changePercent : "",
            item.reason,
            item.lastUpdated
          ])
        ]}
      />
      {queue.length > 0 && (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Page to refresh</th>
                <th scope="col">Clicks</th>
                <th scope="col">Change</th>
                <th scope="col">Last updated</th>
              </tr>
            </thead>
            <tbody>
              {queue.slice(0, 10).map((item) => (
                <tr key={item.url}>
                  <th scope="row">{pathOf(item.url)}</th>
                  <td>
                    {formatCount(item.clicks)}
                    {item.reason === "losing-clicks" ? <> (was {formatCount(item.previousClicks)})</> : ""}
                  </td>
                  <td>{item.reason === "losing-clicks" ? <>{item.changePercent}%</> : "steady"}</td>
                  <td>{item.lastUpdated || "no date"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <TableExport
        filename="traffic-by-page-type"
        label="traffic by page type"
        rows={[
          ["Page type", "Pages", ...(refresh?.hasSearchData ? ["Clicks", "Clicks before"] : []), "Problems"],
          ...types.map((type) => [
            type.label,
            type.pages,
            ...(refresh.hasSearchData ? [type.clicks, type.previousClicks] : []),
            type.problems
          ])
        ]}
      />
      {types.length > 0 && (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Page type</th>
                <th scope="col">Pages</th>
                {refresh.hasSearchData && <th scope="col">Clicks</th>}
                {refresh.hasSearchData && <th scope="col">Change</th>}
                <th scope="col">Problems</th>
              </tr>
            </thead>
            <tbody>
              {types.map((type) => (
                <tr key={type.type}>
                  <th scope="row">{type.label}</th>
                  <td>{formatCount(type.pages)}</td>
                  {refresh.hasSearchData && <td>{formatCount(type.clicks)}</td>}
                  {refresh.hasSearchData && <td>{changeLabel(type.clicks, type.previousClicks)}</td>}
                  <td>{formatCount(type.problems)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
