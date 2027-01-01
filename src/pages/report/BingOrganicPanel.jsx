import { forCount } from "../../../shared/for-count.js";
import { Metric } from "../../components/Metric.jsx";
import { formatCount, formatPercent, formatPosition } from "../../lib/format.js";

function pathOf(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
}

function change(current, previous) {
  if (!previous) return null;
  return (current - previous) / previous;
}

function KeyTable({ caption, heading, rows, label }) {
  if (!rows?.length) return null;
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{heading}</th>
            <th scope="col">Clicks</th>
            <th scope="col">Impressions</th>
            <th scope="col">CTR</th>
            <th scope="col">Position</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={label(row)}>
              <th scope="row">{label(row)}</th>
              <td>{formatCount(row.clicks)}</td>
              <td>{formatCount(row.impressions)}</td>
              <td>{formatPercent(row.ctr)}</td>
              <td>{formatPosition(row.position)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function BingOrganicPanel({ bing, engineSwitch = null }) {
  const totals = bing.totals || {};
  const clicksChange = change(totals.clicks, totals.previousClicks);
  const crawl = bing.crawl;
  const issues = bing.issues;
  const history = bing.history;
  return (
    <section className="keyword-rank-panel" aria-labelledby="bing-organic-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Bing Webmaster Tools</p>
        <h2 id="bing-organic-title">How your site does in Bing search</h2>
        <p>
          {bing.range ? (
            <>
              Last {bing.windowDays} {forCount(bing.windowDays, "day", "days")} ({bing.range.startDate} to{" "}
              {bing.range.endDate}), from {bing.siteUrl}.
            </>
          ) : (
            <>From {bing.siteUrl}.</>
          )}{" "}
          Bing results also feed Copilot, DuckDuckGo and Yahoo.
        </p>
      </div>
      {engineSwitch}
      <div className="keyword-rank-metrics" aria-label="Bing search summary">
        <Metric label="Clicks" value={formatCount(totals.clicks)} />
        <Metric
          label="vs previous period"
          value={clicksChange === null ? "–" : `${clicksChange >= 0 ? "+" : ""}${Math.round(clicksChange * 100)}%`}
          tone={clicksChange === null ? undefined : clicksChange >= 0 ? "good" : "bad"}
        />
        <Metric label="Impressions" value={formatCount(totals.impressions)} />
        <Metric label="CTR" value={formatPercent(totals.ctr)} />
        <Metric label="Average position" value={formatPosition(totals.position)} />
      </div>
      {history?.days > (bing.windowDays || 0) && (
        <p className="quiet-note">
          {formatCount(history.clicks)} {forCount(history.clicks, "click", "clicks")} and{" "}
          {formatCount(history.impressions)} {forCount(history.impressions, "impression", "impressions")} since{" "}
          {history.firstDay}. We save each day, so this keeps growing past what Bing keeps.
        </p>
      )}
      <KeyTable caption="Top searches" heading="Search" rows={bing.queries} label={(row) => row.query} />
      <KeyTable caption="Top pages" heading="Page" rows={bing.pages} label={(row) => pathOf(row.url)} />
      {crawl && (
        <div className="keyword-rank-metrics" aria-label="Bing crawl summary">
          <Metric label="Pages in Bing's index" value={formatCount(crawl.inIndex)} />
          <Metric label="Pages crawled, last 7 days" value={formatCount(crawl.lastWeek.crawledPages)} />
          <Metric
            label="Crawl errors, last 7 days"
            value={formatCount(crawl.lastWeek.crawlErrors)}
            tone={crawl.lastWeek.crawlErrors ? "bad" : "good"}
          />
          <Metric label="Blocked by robots.txt" value={formatCount(crawl.lastWeek.blockedByRobotsTxt)} />
        </div>
      )}
      {issues?.total > 0 ? (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <caption>
              Bing found crawl problems on {formatCount(issues.total)} {issues.total === 1 ? "page" : "pages"}:{" "}
              {issues.byType.map((item) => `${item.label} ${formatCount(item.count)}`).join(", ")}
            </caption>
            <thead>
              <tr>
                <th scope="col">Page</th>
                <th scope="col">Problem</th>
                <th scope="col">Status</th>
                <th scope="col">Links in</th>
              </tr>
            </thead>
            <tbody>
              {issues.urls.map((row) => (
                <tr key={row.url}>
                  <th scope="row">{pathOf(row.url)}</th>
                  <td>{row.issues.join(", ")}</td>
                  <td>{row.httpCode || "–"}</td>
                  <td>{formatCount(row.inLinks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        issues && <p className="quiet-note">Bing reports no crawl problems.</p>
      )}
    </section>
  );
}
