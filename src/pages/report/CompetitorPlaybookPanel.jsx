import { useEffect, useMemo, useState } from "react";
import { calendarIcs, calendarRows, decodeCsvBytes, scheduleCalendar } from "../../../shared/competitor-playbook.js";
import { Metric } from "../../components/Metric.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { formatCount } from "../../lib/format.js";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";

const fetchCompetitorPlaybook = async (reportId) =>
  apiFetch(`/api/reports/${encodeURIComponent(reportId)}/competitor-playbook`, {
    fallbackError: "The competitor playbook didn’t load. Try again."
  });

async function uploadTopPagesExport(reportId, file) {
  const text = decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/competitor-playbook`, {
    init: { method: "POST", credentials: "same-origin", headers: { "content-type": "text/plain" }, body: text },
    fallbackError: "The export didn’t upload. Try again."
  });
}

function downloadText(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const PER_WEEK = [1, 2, 3, 5];
const SOURCE_LABELS = { sitemap: "their sitemaps", csv: "your Top Pages export", semrush: "your Semrush export" };

function PatternTable({ entry }) {
  if (!entry.patterns.length) return null;
  const rows = [
    ["Group", "Pages", ...(entry.hasTraffic ? ["Share of traffic (%)"] : []), "No links (%)", "Added in 12 months"],
    ...entry.patterns.map((pattern) => [
      `${pattern.label}${pattern.programmatic ? " (at scale)" : ""}`,
      pattern.pages,
      ...(entry.hasTraffic ? [pattern.trafficShare ?? 0] : []),
      pattern.zeroLinkShare,
      pattern.publishedLast12Months
    ])
  ];
  return (
    <div className="scroll-x">
      <h3 className="table-caption" aria-hidden="true">
        Page groups on {entry.domain}
      </h3>
      <TableExport filename={`${entry.domain}-page-groups`} label={`page groups on ${entry.domain}`} rows={rows} />
      <table className="log-bots playbook-table">
        <caption className="visually-hidden">Page groups on {entry.domain}</caption>
        <thead>
          <tr>
            <th scope="col">Group</th>
            <th scope="col">Pages</th>
            {entry.hasTraffic && <th scope="col">Share of traffic</th>}
            <th scope="col">No links</th>
            <th scope="col">Added in 12 months</th>
          </tr>
        </thead>
        <tbody>
          {entry.patterns.map((pattern) => (
            <tr key={pattern.key}>
              <th scope="row">
                {pattern.label}
                {pattern.programmatic ? " · at scale" : ""}
              </th>
              <td>{formatCount(pattern.pages)}</td>
              {entry.hasTraffic && <td>{pattern.trafficShare ?? 0}%</td>}
              <td>{pattern.zeroLinkShare === null ? "–" : <>{pattern.zeroLinkShare}%</>}</td>
              <td>{formatCount(pattern.publishedLast12Months)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CompetitorPlaybookPanel({ reportId, fromAudit }) {
  const [uploaded, setUploaded] = useState(null);
  const [state, setState] = useState({ status: "idle", error: "" });
  const [perWeek, setPerWeek] = useState(3);
  const [today] = useState(() => Date.now());

  useEffect(() => {
    let live = true;
    fetchCompetitorPlaybook(reportId)
      .then((payload) => live && payload.playbook && setUploaded(payload.playbook))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [reportId]);

  const playbook = uploaded || fromAudit || null;
  const calendar = useMemo(
    () => (playbook ? scheduleCalendar(playbook.gaps, { perWeek, now: today }) : []),
    [playbook, perWeek, today]
  );

  async function onFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setState({ status: "loading", error: "" });
    try {
      const payload = await uploadTopPagesExport(reportId, file);
      setUploaded(payload.playbook);
      setState({ status: "idle", error: "" });
    } catch (error) {
      setState({ status: "error", error: error.message });
    }
    event.target.value = "";
  }

  return (
    <section className="log-analysis-panel playbook-panel" aria-labelledby="playbook-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Competitor playbook</p>
        <h2 id="playbook-heading">What brings your competitors their search traffic, and what to publish next</h2>
        <p>
          We group a competitor&apos;s pages by type (glossary, comparisons, integrations, templates, free tools and
          more), show which groups carry their traffic, compare every topic with your sitemap and turn the gaps into a
          weekly content calendar. Upload an Ahrefs or Semrush Top Pages export (CSV, any encoding) for real traffic
          numbers; without one we read the competitors you named from their sitemaps.
        </p>
      </div>
      <input
        id="top-pages-file"
        className="visually-hidden log-file-input"
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/plain"
        onChange={onFile}
        disabled={state.status === "loading"}
      />
      <label className="app-button-secondary log-upload" htmlFor="top-pages-file">
        {state.status === "loading" ? "Reading the export…" : "Upload a Top Pages export"}
      </label>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {!playbook && (
        <p className="quiet-note">
          Add competitor URLs when you start your next audit, or upload a Top Pages export for any competitor here.
        </p>
      )}
      {playbook && (
        <div className="log-analysis-results" aria-live="polite">
          <div className="performance-grid">
            <Metric
              label="Competitor pages read"
              value={formatCount(playbook.competitors.reduce((sum, entry) => sum + entry.pagesAnalysed, 0))}
            />
            <Metric label="Topics you don't cover" value={formatCount(playbook.summary.gaps)} />
            {playbook.ownPages > 0 && <Metric label="Your pages compared" value={formatCount(playbook.ownPages)} />}
          </div>
          {playbook.ownPages === 0 && (
            <p className="quiet-note">
              We couldn&apos;t read your sitemap, so every competitor topic counts as a gap. Add a sitemap.xml to
              compare against the pages you already have.
            </p>
          )}
          {playbook.upload && (
            <p className="quiet-note">
              From your export of {playbook.upload.domain}: {formatCount(playbook.upload.rows)} pages
              {playbook.upload.assetRows > 0 && (
                <>, {formatCount(playbook.upload.assetRows)} image, script and CDN URLs left out</>
              )}
              {playbook.upload.hasTraffic ? "" : ". The export had no traffic column, so priorities are estimated"}.
            </p>
          )}
          {playbook.competitors.map((entry) => (
            <div key={entry.domain} className="playbook-competitor">
              <h3>
                {entry.domain} <span className="quiet-note">from {SOURCE_LABELS[entry.source] || entry.source}</span>
              </h3>
              {entry.insights.length > 0 && (
                <ul className="log-findings">
                  {entry.insights.map((insight) => (
                    <li key={insight}>
                      <strong>{insight}</strong>
                    </li>
                  ))}
                </ul>
              )}
              <PatternTable entry={entry} />
            </div>
          ))}
          {calendar.length > 0 && (
            <>
              <div className="playbook-calendar-head">
                <h3>Content calendar</h3>
                <label>
                  Pages a week{" "}
                  <select value={perWeek} onChange={(event) => setPerWeek(Number(event.target.value))}>
                    {PER_WEEK.map((count) => (
                      <option key={count} value={count}>
                        {count}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="app-button-secondary"
                  type="button"
                  onClick={() =>
                    downloadText(
                      "content-calendar.ics",
                      calendarIcs(calendar, { domain: playbook.domain }),
                      "text/calendar"
                    )
                  }
                >
                  Add to calendar
                </button>
              </div>
              <TableExport filename="content-calendar" label="content calendar" rows={calendarRows(calendar)} />
              <div className="scroll-x">
                <table className="log-bots playbook-table">
                  <caption>Most valuable gaps first. Each row links to the competitor page to beat.</caption>
                  <thead>
                    <tr>
                      <th scope="col">Week of</th>
                      <th scope="col">Publish</th>
                      <th scope="col">Type</th>
                      <th scope="col">URL</th>
                      <th scope="col">Why</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calendar.map((item) => (
                      <tr key={`${item.rank}-${item.suggestedPath}`}>
                        <th scope="row">{item.weekOf}</th>
                        <td>
                          {item.workingTitle}
                          <br />
                          <a href={item.references[0]} target="_blank" rel="noreferrer">
                            Their page
                          </a>
                        </td>
                        <td>{item.typeLabel}</td>
                        <td>{item.suggestedPath}</td>
                        <td className="playbook-why">{item.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
