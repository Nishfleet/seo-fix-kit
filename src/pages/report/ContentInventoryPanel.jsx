import { useEffect, useState } from "react";
import { apiRequest } from "../../api.js";
import { Metric } from "../../components/Metric.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { formatCount } from "../../lib/format.js";
import { Link } from "../../lib/router.jsx";
import { sitePath } from "../../lib/site-paths.js";

const pathOf = (url) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
};

const GRADE_TEXT = { strong: "Strong", close: "Close", behind: "Behind", unknown: "Not graded" };

const monthLabel = (month) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

export default function ContentInventoryPanel({ reportId, host = "" }) {
  const [month, setMonth] = useState("");
  const [inventory, setInventory] = useState(null);

  useEffect(() => {
    let live = true;
    const query = month ? `?month=${encodeURIComponent(month)}` : "";
    apiRequest(`/api/reports/${encodeURIComponent(reportId)}/content-inventory${query}`).then(({ ok, payload }) => {
      if (live) setInventory(ok && payload.ok ? payload.inventory : null);
    });
    return () => {
      live = false;
    };
  }, [reportId, month]);

  if (!inventory?.available || !inventory.pagesPerMonth) return null;
  const { summary, rows } = inventory;
  return (
    <section className="keyword-rank-panel" aria-labelledby="content-inventory-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Content inventory · {monthLabel(inventory.month)}</p>
        <h2 id="content-inventory-title">
          {rows.length ? `How your ${rows.length} busiest pages grade` : "Monthly content grades"}
        </h2>
        <p>
          Each month your {inventory.pagesPerMonth} busiest pages in Search Console are matched to the search that
          brings them the most clicks and graded against the pages ranking for it. A page down 10 or more points emails
          you.
        </p>
      </div>
      {!rows.length && (
        <p className="field-note">
          Link this site’s Search Console property and the first grades arrive within a day.
          {host && (
            <>
              {" "}
              <Link className="rr6-connect-link" to={`${sitePath(host)}#connections`}>
                Connect Search Console →
              </Link>
            </>
          )}
        </p>
      )}
      {rows.length > 0 && (
        <>
          <div className="keyword-rank-metrics" aria-label="Content grades">
            <Metric label="Average grade" value={summary.average ?? "–"} />
            <Metric label="Strong (80+)" value={formatCount(summary.strong)} tone="good" />
            <Metric label="Close (60–79)" value={formatCount(summary.close)} />
            <Metric
              label="Behind (under 60)"
              value={formatCount(summary.behind)}
              tone={summary.behind ? "bad" : undefined}
            />
          </div>
          {(summary.pending > 0 || summary.previousAverage !== null) && (
            <p className="quiet-note">
              {summary.pending > 0 && `${summary.pending} still being graded. `}
              {summary.previousAverage !== null &&
                `Last month’s average was ${summary.previousAverage}${summary.dropped ? `; ${summary.dropped} fell 10 or more points` : ""}.`}
            </p>
          )}
          {inventory.months.length > 1 && (
            <div className="severity-filter" role="group" aria-label="Inventory month">
              {inventory.months.slice(0, 6).map((value) => (
                <button
                  aria-pressed={value === inventory.month}
                  data-tone="all"
                  key={value}
                  onClick={() => setMonth(value)}
                  type="button"
                >
                  {monthLabel(value)}
                </button>
              ))}
            </div>
          )}
          <TableExport
            filename={`${inventory.site}-content-inventory-${inventory.month}`}
            label="content inventory"
            rows={[
              ["Page", "Main search", "Clicks", "Impressions", "Grade", "Last month", "Change"],
              ...rows.map((row) => [
                row.url,
                row.query,
                row.clicks,
                row.impressions,
                row.score,
                row.previousScore,
                row.change
              ])
            ]}
          />
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <thead>
                <tr>
                  <th scope="col">Page</th>
                  <th scope="col">Main search</th>
                  <th scope="col">Clicks</th>
                  <th scope="col">Grade</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 25).map((row) => (
                  <tr key={row.url}>
                    <th scope="row">{pathOf(row.url)}</th>
                    <td>{row.query}</td>
                    <td>{formatCount(row.clicks)}</td>
                    <td>
                      {row.status === "pending"
                        ? "Grading…"
                        : row.score === null
                          ? "Couldn’t grade"
                          : `${row.score} · ${GRADE_TEXT[row.grade]}`}
                    </td>
                    <td>{row.change === null ? "–" : row.change > 0 ? `+${row.change}` : row.change}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
