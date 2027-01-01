import { useState } from "react";
import { Metric } from "../../components/Metric.jsx";
import { BotPurposeFunnel } from "./BotPurposeFunnel.jsx";
import { formatCount } from "../../lib/format.js";
import { analyzeLogFile } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { forCount } from "../../../shared/for-count.js";

const dateOnly = (value) => (value ? value.slice(0, 10) : "unknown");

export function LogAnalysisPanel({ reportId }) {
  const [state, setState] = useState({ status: "idle", analysis: null, error: "" });

  async function onFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setState({ status: "loading", analysis: null, error: "" });
    try {
      const payload = await analyzeLogFile(reportId, file);
      setState({ status: "ready", analysis: payload.analysis, error: "" });
    } catch (error) {
      setState({ status: "error", analysis: null, error: error.message });
    }
    event.target.value = "";
  }

  const { analysis } = state;
  const summary = analysis?.summary || {};
  return (
    <section className="log-analysis-panel" aria-labelledby="log-analysis-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Server logs</p>
        <h2 id="log-analysis-heading">See what Googlebot and AI crawlers actually request</h2>
        <p>
          Upload an access log (Apache or Nginx combined format, Cloudflare, Vercel or Fastly JSON, CloudFront or IIS
          logs, or a .gz of any of them, up to 25 MB). Crawlers are checked against Google, Bing, OpenAI and
          Perplexity&apos;s published IP ranges, so fake bots don&apos;t count. The log itself is not stored; only the
          counts are kept, to rank your link opportunities.
        </p>
      </div>
      <input
        id="log-file"
        className="visually-hidden log-file-input"
        type="file"
        accept=".log,.txt,.json,.jsonl,.tsv,.gz,text/plain"
        onChange={onFile}
        {...busyControl(state.status === "loading")}
      />
      <label className="app-button log-upload" htmlFor="log-file">
        {state.status === "loading" ? "Reading the log…" : "Upload an access log"}
      </label>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {analysis && (
        <div className="log-analysis-results" aria-live="polite">
          <div className="performance-grid">
            <Metric label="Googlebot requests" value={formatCount(summary.googlebotHits)} />
            <Metric label="URLs Googlebot crawled" value={formatCount(summary.googlebotUrls)} />
            <Metric
              label="Audited pages not crawled"
              value={`${formatCount(summary.auditedPagesNotCrawled)} of ${formatCount(summary.auditedPages)}`}
            />
            <Metric label="Fake Googlebot requests" value={formatCount(summary.spoofedGooglebotHits)} />
          </div>
          <p className="quiet-note">
            {formatCount(summary.linesParsed)} of {formatCount(summary.linesRead)}{" "}
            {forCount(summary.linesRead, "line", "lines")} read, {dateOnly(summary.from)} to {dateOnly(summary.to)}
            {summary.truncated ? ". Only the first 500,000 lines were read." : "."}
          </p>
          <TableExport
            filename="log-findings"
            label="log findings"
            rows={[
              ["Problem", "Evidence", "Fix"],
              ...analysis.findings.map((finding) => [finding.title, finding.evidence, finding.fix])
            ]}
          />
          {analysis.findings.length > 0 && (
            <ul className="log-findings">
              {analysis.findings.map((finding) => (
                <li key={finding.title}>
                  <strong>{finding.title}</strong>
                  <p>{finding.evidence}</p>
                  <p>Fix: {finding.fix}</p>
                </li>
              ))}
            </ul>
          )}
          <BotPurposeFunnel purposes={analysis.purposes} />
          {analysis.agentBrowsers?.length > 0 && (
            <div className="scroll-x">
              <table className="log-bots">
                <caption>AI agents browsing like Chrome</caption>
                <thead>
                  <tr>
                    <th scope="col">Agent</th>
                    <th scope="col">Requests</th>
                    <th scope="col">Product</th>
                    <th scope="col">Cart</th>
                    <th scope="col">Checkout</th>
                    <th scope="col">Refused</th>
                    <th scope="col">Top paths</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.agentBrowsers.map((row) => (
                    <tr key={row.agent}>
                      <th scope="row">{row.agent}</th>
                      <td>{formatCount(row.hits)}</td>
                      <td>{formatCount(row.steps.product)}</td>
                      <td>{formatCount(row.steps.cart)}</td>
                      <td>{formatCount(row.steps.checkout)}</td>
                      <td>{formatCount(row.blocked)}</td>
                      <td>
                        {row.topPaths
                          .slice(0, 3)
                          .map((item) => item.path)
                          .join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="scroll-x">
            <h3 className="table-caption" aria-hidden="true">
              Crawlers in this log
            </h3>
            <TableExport
              filename="log-crawlers"
              label="crawlers in this log"
              rows={[
                ["Crawler", "Requests", "URLs", "2xx", "3xx", "4xx", "5xx", "Fake"],
                ...analysis.bots.map((bot) => [
                  bot.name,
                  bot.hits,
                  bot.uniqueUrls,
                  bot.statuses["2xx"],
                  bot.statuses["3xx"],
                  bot.statuses["4xx"],
                  bot.statuses["5xx"],
                  bot.spoofed
                ])
              ]}
            />
            <table className="log-bots">
              <caption className="visually-hidden">Crawlers in this log</caption>
              <thead>
                <tr>
                  <th scope="col">Crawler</th>
                  <th scope="col">Requests</th>
                  <th scope="col">URLs</th>
                  <th scope="col">2xx</th>
                  <th scope="col">3xx</th>
                  <th scope="col">4xx</th>
                  <th scope="col">5xx</th>
                  <th scope="col">Fake</th>
                </tr>
              </thead>
              <tbody>
                {analysis.bots.map((bot) => (
                  <tr key={bot.name}>
                    <th scope="row">{bot.name}</th>
                    <td>{formatCount(bot.hits)}</td>
                    <td>{formatCount(bot.uniqueUrls)}</td>
                    <td>{formatCount(bot.statuses["2xx"])}</td>
                    <td>{formatCount(bot.statuses["3xx"])}</td>
                    <td>{formatCount(bot.statuses["4xx"])}</td>
                    <td>{formatCount(bot.statuses["5xx"])}</td>
                    <td>{formatCount(bot.spoofed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
