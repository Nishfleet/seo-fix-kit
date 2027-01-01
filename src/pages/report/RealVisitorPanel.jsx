import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CORE_METRICS, RUM_METRICS } from "../../../shared/real-visitors.js";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import DataAge from "../../components/DataAge.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { forCount } from "../../../shared/for-count.js";

const base = (reportId) => `/api/reports/${encodeURIComponent(reportId)}`;
const DEVICE_LABEL = { phone: "Phones", desktop: "Desktops" };
const TONE = { good: "is-live", "needs-improvement": "", poor: "is-lost" };
const SHOWN = [...CORE_METRICS, "ttfb"];

async function readJson(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again."));
  return payload;
}

const shown = (metric, value) =>
  value === null || value === undefined
    ? "–"
    : metric === "cls"
      ? value.toFixed(2)
      : value >= 1000
        ? `${(value / 1000).toFixed(2)} s`
        : `${Math.round(value)} ms`;

function change(metric, entry) {
  if (entry.last7 === null || entry.before === null) return "";
  const step = metric === "cls" ? 0.01 : 50;
  const delta = entry.last7 - entry.before;
  if (Math.abs(delta) < step) return "steady this week";
  return delta < 0 ? "better this week" : "worse this week";
}

function DeviceTable({ summary }) {
  const devices = Object.entries(summary.devices);
  return (
    <div className="search-performance-scroll">
      <TableExport
        filename="real-visitor-speed"
        label="real-visitor speed"
        rows={[
          [
            "Device",
            "Visits",
            ...SHOWN.flatMap((metric) => [`${RUM_METRICS[metric].label} p75`, `${RUM_METRICS[metric].label} rating`])
          ],
          ...devices.map(([device, data]) => [
            DEVICE_LABEL[device] || device,
            data.views,
            ...SHOWN.flatMap((metric) => [data.metrics[metric]?.p75, data.metrics[metric]?.rating])
          ])
        ]}
      />
      <table className="search-performance-table">
        <caption className="visually-hidden">Real-visitor speed by device</caption>
        <thead>
          <tr>
            <th scope="col">Device</th>
            {SHOWN.map((metric) => (
              <th key={metric} scope="col">
                {RUM_METRICS[metric].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {devices.map(([device, data]) => (
            <tr key={device}>
              <th scope="row">
                {DEVICE_LABEL[device]}{" "}
                <small>
                  {formatCount(data.views)} {forCount(data.views, "visit", "visits")}
                </small>
              </th>
              {SHOWN.map((metric) => {
                const entry = data.metrics[metric];
                if (!entry) return <td key={metric}>–</td>;
                const trend = change(metric, entry);
                return (
                  <td key={metric} className={TONE[entry.rating] || ""}>
                    {shown(metric, entry.p75)}
                    {trend && <span className="quiet-note"> ({trend})</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SlowPages({ pages }) {
  if (!pages.length) return null;
  return (
    <details open>
      <summary>Pages where many visitors wait</summary>
      <TableExport
        filename="slow-pages"
        label="slow pages"
        rows={[
          [
            "Page",
            "Device",
            "Visits",
            "Slow to show (%)",
            "Slow to respond (%)",
            "Layout jumps (%)",
            "Largest element"
          ],
          ...pages.map((page) => [
            page.path,
            DEVICE_LABEL[page.device] || page.device,
            page.views,
            page.lcpPoor,
            page.inpPoor,
            page.clsPoor,
            page.lcpElement
          ])
        ]}
      />
      <ul>
        {pages.map((page) => {
          const parts = [
            page.lcpPoor >= 25 && `${page.lcpPoor}% slow to show`,
            page.inpPoor >= 25 && `${page.inpPoor}% slow to respond`,
            page.clsPoor >= 25 && `${page.clsPoor}% layout jumps`
          ].filter(Boolean);
          return (
            <li key={`${page.path}-${page.device}`}>
              <span translate="no">{page.path}</span>{" "}
              <small>
                {DEVICE_LABEL[page.device]}, {formatCount(page.views)} {forCount(page.views, "visit", "visits")}:{" "}
                {parts.join(", ")}
                {page.lcpElement && (
                  <>
                    {" · largest element "}
                    <code translate="no">{page.lcpElement}</code>
                  </>
                )}
              </small>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function AiVisits({ visits }) {
  if (!visits?.total) return null;
  return (
    <details open>
      <summary>
        {formatCount(visits.total)} {forCount(visits.total, "visit", "visits")} from AI answers in {visits.windowDays}{" "}
        {forCount(visits.windowDays, "day", "days")}:{" "}
        {visits.engines.map((row) => `${row.engine} ${formatCount(row.views)}`).join(", ")}
      </summary>
      <TableExport
        filename="ai-answer-visits"
        label="visits from AI answers"
        rows={[
          ["Page", "Engine", "Visits"],
          ...visits.pages.flatMap((page) => page.engines.map((row) => [page.path, row.engine, row.views]))
        ]}
      />
      <ul>
        {visits.pages.map((page) => (
          <li key={page.path}>
            <span translate="no">{page.path}</span>{" "}
            <small>{page.engines.map((row) => `${row.engine} ${formatCount(row.views)}`).join(", ")}</small>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ClarityAiNote({ clarity }) {
  if (!clarity?.sessions) return null;
  return (
    <p className="quiet-note">
      Microsoft Clarity also counted {formatCount(clarity.sessions)} {forCount(clarity.sessions, "session", "sessions")}{" "}
      from AI answers in the same days:{" "}
      {clarity.engines.map((row) => `${row.engine} ${formatCount(row.sessions)}`).join(", ")}. That is Clarity’s own
      count, shown apart so no visit is counted twice.
    </p>
  );
}

const SOURCE_LABEL = {
  site: (from) => `from ${from}`,
  page: (from) => `from your page ${from}`,
  direct: () => "typed or bookmarked"
};

function MissingPages({ pages }) {
  if (!pages?.length) return null;
  return (
    <details open>
      <summary>Visitors who landed on a missing page (404)</summary>
      <TableExport
        filename="missing-pages"
        label="missing pages"
        rows={[
          ["Missing page", "Visits", "Came from"],
          ...pages.map((page) => [
            page.path,
            page.views,
            page.sources
              .map((source) => `${(SOURCE_LABEL[source.kind] || SOURCE_LABEL.direct)(source.from)} (${source.views})`)
              .join("; ")
          ])
        ]}
      />
      <ul>
        {pages.map((page) => (
          <li key={page.path} className="is-lost">
            <span translate="no">{page.path}</span>{" "}
            <small>
              {formatCount(page.views)} {forCount(page.views, "visit", "visits")}:{" "}
              {page.sources
                .map(
                  (source) =>
                    `${(SOURCE_LABEL[source.kind] || SOURCE_LABEL.direct)(source.from)} (${formatCount(source.views)})`
                )
                .join(", ")}
              . Redirect it to the closest live page, and fix the link on any page of yours that points here.
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function RealVisitorPanel({ reportId }) {
  const queryClient = useQueryClient();
  const key = ["real-visitors", reportId];
  const data = useQuery({ queryKey: key, queryFn: () => readJson(`${base(reportId)}/real-visitors`) });
  const [setup, setSetup] = useState(null);
  const [error, setError] = useState("");
  async function connect() {
    setError("");
    try {
      setSetup(await readJson(`${base(reportId)}/rum-key`, { method: "POST", body: {} }));
      await queryClient.invalidateQueries({ queryKey: key });
    } catch (failure) {
      setError(failure.message);
    }
  }
  const summary = data.data?.summary;
  const ready = data.data?.connected && summary?.status === "ready";
  return (
    <section className="log-analysis-panel" aria-labelledby="real-visitors-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Your visitors’ speed</p>
        <h2 id="real-visitors-heading">How fast your pages are for your own visitors, updated with every visit</h2>
        <p>
          One script tag measures Core Web Vitals in your visitors’ browsers and sends the numbers here. It works on
          sites too small for Chrome’s public data, shows changes the same day, names the element that loads last, and
          counts visits that arrive from ChatGPT, Perplexity, Copilot, Gemini and other AI answers. No cookies and
          nothing personal is collected.
        </p>
      </div>
      {ready && (
        <div aria-live="polite">
          <DataAge sources={[{ label: "Latest visit", at: summary.lastDay }]} />
          <p className="quiet-note">
            75th percentile of {formatCount(summary.views)} {forCount(summary.views, "visit", "visits")} in the last{" "}
            {summary.windowDays} {forCount(summary.windowDays, "day", "days")}.
            {summary.devices.phone && (summary.devices.phone.passes ? " Phones pass" : " Phones fail")}
            {summary.devices.phone && " Core Web Vitals."}
          </p>
          <DeviceTable summary={summary} />
          <SlowPages pages={summary.slowPages} />
        </div>
      )}
      {data.data?.connected && <AiVisits visits={data.data.aiVisits} />}
      <ClarityAiNote clarity={data.data?.clarityAi} />
      {data.data?.connected && <MissingPages pages={data.data.missingPages} />}
      {data.data?.connected && !ready && !setup && (
        <p className="quiet-note">
          Connected. Waiting for at least 20 visits{summary?.views ? <> ({formatCount(summary.views)} so far)</> : ""}.
        </p>
      )}
      {!setup && (
        <button className="app-button-secondary" onClick={connect} type="button">
          {data.data?.connected ? "Get a new snippet (old one stops working)" : "Get my speed snippet"}
        </button>
      )}
      {setup && (
        <div className="ai-crawler-setup">
          <p>Paste this before the closing &lt;/head&gt; tag on every page:</p>
          <CodeBlock code={setup.snippet} />
          <small>
            Add <code>data-sample="0.25"</code> to measure one visit in four on a busy site. Up to 2,000 visits a day
            are counted.
          </small>
        </div>
      )}
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </section>
  );
}
