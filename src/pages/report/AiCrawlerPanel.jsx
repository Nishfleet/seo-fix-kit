import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { Metric } from "../../components/Metric.jsx";
import { BotPurposeFunnel, SilentCrawlers } from "./BotPurposeFunnel.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { forCount } from "../../../shared/for-count.js";

const PLATFORMS = [
  ["cloudflare", "Cloudflare"],
  ["nextjs", "Vercel / Next.js"],
  ["netlify", "Netlify"],
  ["wordpress", "WordPress"]
];

const base = (reportId) => `/api/reports/${encodeURIComponent(reportId)}`;

async function readJson(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again."));
  return payload;
}

function TopicPortfolio({ portfolio }) {
  return (
    <div className="ai-crawler-portfolio">
      <h4>Bing AI queries where others are cited and you aren’t: {formatCount(portfolio.queryCount)}</h4>
      <TableExport
        filename="bing-topic-gaps"
        label="Bing topic gaps"
        rows={[
          ["Topic", "Query", "Cited instead"],
          ...portfolio.gaps.map((row) => [row.topic, row.query, row.rivals.join(" ")])
        ]}
      />
      <ul>
        {portfolio.topics
          .filter((topic) => topic.gapQueries > 0)
          .slice(0, 8)
          .map((topic) => (
            <li key={topic.topic}>
              <strong>{topic.topic}</strong>{" "}
              <small>
                {topic.gapQueries} missed · {topic.citedQueries} cited
                {topic.rivals.length ? <> · cited instead: {topic.rivals.join(", ")}</> : ""}
              </small>
              <ul>
                {portfolio.gaps
                  .filter((row) => row.topic === topic.topic)
                  .slice(0, 5)
                  .map((row) => (
                    <li key={row.query}>{row.query}</li>
                  ))}
              </ul>
            </li>
          ))}
      </ul>
    </div>
  );
}

const DIRECTION_NOTES = { better: "more visits per crawl lately", worse: "fewer visits per crawl lately", flat: "" };

function CrawlToVisit({ data }) {
  const engines = data?.engines || [];
  if (!engines.length) return null;
  return (
    <details open>
      <summary>
        Crawls per visit, by AI engine ({data.windowDays} {forCount(data.windowDays, "day", "days")})
      </summary>
      <p className="quiet-note">
        How many times each engine’s crawlers fetched your pages for every visitor it sent back. Visits come from the
        real-visitor script, so add it in Real visitors if this shows no visits.
      </p>
      <TableExport
        filename="ai-crawls-per-visit"
        label="Crawls per visit"
        rows={[
          [
            "Engine",
            "Crawls",
            "Visits",
            "Crawls per visit",
            ...data.engines[0].trend.map((_, index) => `Week ${index + 1}`)
          ],
          ...engines.map((row) => [
            row.engine,
            row.crawls,
            row.visits,
            row.ratio ?? "",
            ...row.trend.map((week) => week.ratio ?? "")
          ])
        ]}
      />
      <ul>
        {engines.map((row) => (
          <li key={row.engine}>
            <strong>{row.engine}</strong>{" "}
            <small>
              {row.ratio === null ? (
                <>
                  {formatCount(row.crawls)} {forCount(row.crawls, "crawl", "crawls")}, no visits sent back yet
                </>
              ) : (
                <>
                  {formatCount(row.ratio)} {forCount(row.ratio, "crawl", "crawls")} per visit ({formatCount(row.crawls)}{" "}
                  {forCount(row.crawls, "crawl", "crawls")}, {formatCount(row.visits)}{" "}
                  {forCount(row.visits, "visit", "visits")})
                </>
              )}
              {DIRECTION_NOTES[row.direction] ? <> · {DIRECTION_NOTES[row.direction]}</> : ""}
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}

function AccessPolicy({ policy }) {
  if (!policy?.seen) return null;
  const rows = policy.rows.filter((row) => row.crawls > 0 || row.blockedNow);
  return (
    <details open>
      <summary>
        {policy.changes.length ? (
          <>
            Access policy: {policy.changes.length} AI bot{policy.changes.length === 1 ? "" : "s"} to change
          </>
        ) : (
          "Access policy: your robots.txt already matches what each AI bot is worth"
        )}
      </summary>
      <p className="quiet-note">
        Each AI bot’s crawls weighed against the visits its engine sends back. Assistants fetching a page for a person
        and AI search bots stay allowed; training bots that take far more than they send back are worth charging or
        blocking.
      </p>
      <TableExport
        filename="ai-access-policy"
        label="AI access policy"
        rows={[
          ["Bot", "Used for", "Crawls", "Visits back", "Crawls per visit", "Now", "Recommended", "Why"],
          ...rows.map((row) => [
            row.agent,
            row.product,
            row.crawls,
            row.visits,
            row.ratio ?? "",
            row.blockedNow ? "Blocked" : "Allowed",
            row.label,
            row.reason
          ])
        ]}
      />
      <ul>
        {rows.map((row) => (
          <li key={row.agent}>
            <strong>{row.agent}</strong>{" "}
            <small>
              {row.blockedNow ? "Blocked" : "Allowed"} now · {row.label}
            </small>
            <br />
            <small>{row.reason}</small>
          </li>
        ))}
      </ul>
      {policy.robotsTxt && (
        <>
          <h4>robots.txt lines</h4>
          <CodeBlock code={policy.robotsTxt} />
        </>
      )}
      <h4>Content signal for robots.txt</h4>
      <CodeBlock code={policy.contentSignal} />
      {policy.payPerCrawl.length > 0 && (
        <p className="quiet-note">
          You’re on Cloudflare: in AI Crawl Control, set Charge for {policy.payPerCrawl.join(", ")} instead of blocking
          them, so they pay per crawl or stay out.
        </p>
      )}
    </details>
  );
}

function BingAiUpload({ reportId }) {
  const [state, setState] = useState({ status: "idle", analysis: null, error: "" });
  async function onFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setState({ status: "loading", analysis: null, error: "" });
    try {
      const response = await fetch(`${base(reportId)}/bing-ai-performance`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "text/csv" },
        body: await file.text()
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That file couldn’t be read."));
      setState({ status: "ready", analysis: payload.analysis, error: "" });
    } catch (error) {
      setState({ status: "error", analysis: null, error: error.message });
    }
    event.target.value = "";
  }
  const { analysis } = state;
  return (
    <div className="ai-crawler-bing">
      <h3>Bing AI citations</h3>
      <p>
        Bing Webmaster Tools shows how often Copilot and Bing’s AI answers cite your pages, but has no API for it yet.
        Open AI Performance there, export the grounding queries, pages or Topics Portfolio as CSV, and drop the file
        here. Daily citations are kept in AI search history on your sites page.
      </p>
      <input
        accept=".csv,.tsv,.txt,text/csv"
        className="visually-hidden"
        {...busyControl(state.status === "loading")}
        id="bing-ai-file"
        onChange={onFile}
        type="file"
      />
      <label className="app-button-secondary" htmlFor="bing-ai-file">
        {state.status === "loading" ? "Reading…" : "Upload a Bing AI Performance export"}
      </label>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {analysis && (
        <div aria-live="polite">
          {analysis.portfolio?.queryCount > 0 && <TopicPortfolio portfolio={analysis.portfolio} />}
          <div className="performance-grid">
            <Metric label="AI citations" value={formatCount(analysis.totalCitations)} />
            {analysis.queryCount > 0 && <Metric label="Grounding queries" value={formatCount(analysis.queryCount)} />}
            {analysis.pageCount > 0 && <Metric label="Pages cited" value={formatCount(analysis.pageCount)} />}
          </div>
          {[
            ["Top grounding queries", analysis.queries],
            ["Most cited pages", analysis.pages],
            ["Intents", analysis.intents],
            ["Topics", analysis.topics]
          ]
            .filter(([, rows]) => rows?.length)
            .map(([title, rows]) => (
              <details key={title}>
                <summary>{title}</summary>
                <ul>
                  {rows.slice(0, 15).map((row) => (
                    <li key={row.key}>
                      {row.key} <small>{formatCount(row.citations)}</small>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
        </div>
      )}
    </div>
  );
}

export default function AiCrawlerPanel({ reportId }) {
  const queryClient = useQueryClient();
  const key = ["crawler-hits", reportId];
  const hits = useQuery({ queryKey: key, queryFn: () => readJson(`${base(reportId)}/crawler-hits`) });
  const [setup, setSetup] = useState(null);
  const [platform, setPlatform] = useState("cloudflare");
  const [error, setError] = useState("");
  async function connect() {
    setError("");
    try {
      setSetup(await readJson(`${base(reportId)}/crawler-beacon`, { method: "POST", body: {} }));
      await queryClient.invalidateQueries({ queryKey: key });
    } catch (failure) {
      setError(failure.message);
    }
  }
  const summary = hits.data?.summary;
  return (
    <section className="log-analysis-panel" aria-labelledby="ai-crawlers-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">AI crawlers</p>
        <h2 id="ai-crawlers-heading">See every visit from ChatGPT, Claude, Perplexity and Google, as it happens</h2>
        <p>
          Add a few lines at your edge or in WordPress and each crawler visit is counted here, with the page and the
          status it got. AI crawlers don’t run JavaScript, so analytics tags never see them.
        </p>
      </div>
      {hits.data?.connected && summary?.status === "ready" && (
        <div aria-live="polite">
          <SilentCrawlers silent={summary.silent} />
          <div className="performance-grid">
            <Metric
              label={
                <>
                  AI crawler visits, {summary.windowDays} {forCount(summary.windowDays, "day", "days")}
                </>
              }
              value={formatCount(summary.totals.ai)}
            />
            <Metric label="Search crawler visits" value={formatCount(summary.totals.search)} />
            <Metric label="Pages AI never fetched" value={formatCount(summary.neverCrawledByAiCount)} />
            <Metric
              label="AI visits that hit an error"
              value={formatCount(summary.aiErrors.reduce((s, e) => s + e.hits, 0))}
            />
          </div>
          <TableExport
            filename="ai-crawler-visits"
            label="AI crawler visits"
            rows={[
              ["Crawler", "Purpose", "Visits", "Pages", "Last seen"],
              ...summary.crawlers.map((crawler) => [
                crawler.crawler,
                crawler.answers ? "answers" : crawler.ai ? "training" : "search",
                crawler.hits,
                crawler.pages,
                crawler.lastDay
              ])
            ]}
          />
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <thead>
                <tr>
                  <th scope="col">Crawler</th>
                  <th scope="col">Visits</th>
                  <th scope="col">Pages</th>
                  <th scope="col">Last seen</th>
                </tr>
              </thead>
              <tbody>
                {summary.crawlers.map((crawler) => (
                  <tr key={crawler.crawler}>
                    <th scope="row">
                      {crawler.crawler}
                      {crawler.answers ? " (answers)" : crawler.ai ? " (training)" : ""}
                    </th>
                    <td>{formatCount(crawler.hits)}</td>
                    <td>{formatCount(crawler.pages)}</td>
                    <td>{crawler.lastDay}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <CrawlToVisit data={summary.crawlToVisit} />
          <AccessPolicy policy={summary.policy} />
          <BotPurposeFunnel purposes={summary.purposes} />
          {summary.aiErrors.length > 0 && (
            <details open>
              <summary>AI crawlers got errors on these pages</summary>
              <TableExport
                filename="ai-crawler-errors"
                label="AI crawler errors"
                rows={[
                  ["Page", "Crawler", "HTTP status", "Visits"],
                  ...summary.aiErrors.map((item) => [item.path, item.crawler, item.status, item.hits])
                ]}
              />
              <ul>
                {summary.aiErrors.map((item) => (
                  <li key={`${item.crawler}-${item.status}-${item.path}`}>
                    {item.path}{" "}
                    <small>
                      {item.crawler} got HTTP {item.status} {item.hits}×
                    </small>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {summary.crawledNeverCited?.count > 0 && (
            <details>
              <summary>
                Pages AI crawlers read but no AI answer cites ({formatCount(summary.crawledNeverCited.count)} of{" "}
                {formatCount(summary.crawledNeverCited.readPages)})
              </summary>
              <p className="quiet-note">
                Read by AI crawlers in the last {summary.windowDays} {forCount(summary.windowDays, "day", "days")} and
                never cited in your tracked AI answers in 90 days. Answer-time fetches come first: those pages were read
                for a live question and still lost.
              </p>
              <TableExport
                filename="pages-crawled-never-cited"
                label="pages AI read but never cited"
                rows={[
                  ["Page", "AI visits", "Crawlers", "Read for a live answer"],
                  ...summary.crawledNeverCited.pages.map((page) => [
                    page.path,
                    page.hits,
                    page.crawlers.join(" "),
                    page.answers ? "yes" : "no"
                  ])
                ]}
              />
              <ul>
                {summary.crawledNeverCited.pages.map((page) => (
                  <li key={page.path}>
                    {page.path}{" "}
                    <span className="quiet-note">
                      {formatCount(page.hits)} {forCount(page.hits, "visit", "visits")} · {page.crawlers.join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {summary.neverCrawledByAi.length > 0 && (
            <details>
              <summary>
                Audited pages no AI crawler fetched in {summary.windowDays}{" "}
                {forCount(summary.windowDays, "day", "days")}
              </summary>
              <TableExport
                filename="pages-ai-never-fetched"
                label="pages no AI crawler fetched"
                rows={[["Page"], ...summary.neverCrawledByAi.map((path) => [path])]}
              />
              <ul>
                {summary.neverCrawledByAi.map((path) => (
                  <li key={path}>{path}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {hits.data?.connected && summary?.status !== "ready" && !setup && (
        <p className="quiet-note">
          Connected{hits.data.lastSeenAt ? <>, last visit {hits.data.lastSeenAt.slice(0, 10)}</> : ""}. Waiting for the
          first crawler visit.
        </p>
      )}
      {!setup && (
        <button className="app-button-secondary" onClick={connect} type="button">
          {hits.data?.connected ? "Get a new snippet (old one stops working)" : "Get my tracking snippet"}
        </button>
      )}
      {setup && (
        <div className="ai-crawler-setup">
          <div className="severity-filter" role="group" aria-label="Where your site runs">
            {PLATFORMS.map(([id, label]) => (
              <button aria-pressed={platform === id} key={id} onClick={() => setPlatform(id)} type="button">
                {label}
              </button>
            ))}
          </div>
          <CodeBlock code={setup.snippets[platform]} />
          <small>The snippet carries a key for this site only. Keep it out of public repositories.</small>
        </div>
      )}
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      <BingAiUpload reportId={reportId} />
    </section>
  );
}
