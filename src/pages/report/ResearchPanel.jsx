import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";

const dash = (value) => (value === null || value === undefined ? "—" : value);
const count = (value) => (value === null || value === undefined ? "—" : formatCount(value));
const signed = (value) =>
  value === null || value === undefined ? "—" : `${value > 0 ? "+" : ""}${formatCount(value)}`;

function KeywordTable({ rows, ranked = false, gap = false }) {
  if (!rows.length) return <p className="field-note">No keywords came back for that.</p>;
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table">
        <thead>
          <tr>
            <th scope="col">Keyword</th>
            <th scope="col">Searches a month</th>
            <th scope="col">Difficulty</th>
            <th scope="col">CPC</th>
            <th scope="col">Intent</th>
            {ranked && <th scope="col">Position</th>}
            {gap && <th scope="col">Yours</th>}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 50).map((row) => (
            <tr key={row.keyword}>
              <th scope="row">{row.keyword}</th>
              <td>{count(row.monthly)}</td>
              <td>{dash(row.difficulty)}</td>
              <td>{row.cpc === null ? "—" : <>${row.cpc.toFixed(2)}</>}</td>
              <td>{dash(row.intent)}</td>
              {ranked && <td>{row.position ? <>#{row.position}</> : "—"}</td>}
              {gap && <td>{row.yourPosition ? <>#{row.yourPosition}</> : "Not ranking"}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function useAction(path) {
  const [state, setState] = useState({ status: "idle", error: "", data: null });
  async function run(body) {
    setState({ status: "loading", error: "", data: null });
    const { ok, payload } = await apiRequest(path, { method: "POST", body });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That didn’t work. Try again."), data: null });
      return;
    }
    setState({ status: "idle", error: "", data: payload });
  }
  return { ...state, run };
}

export default function ResearchPanel({ reportId }) {
  const base = `/api/reports/${encodeURIComponent(reportId)}`;
  const status = useQuery({
    queryKey: ["research", reportId],
    queryFn: async () => {
      const { ok, payload } = await apiRequest(`${base}/research`);
      return ok && payload.ok ? payload : { available: false };
    }
  });
  const [keywordForm, setKeywordForm] = useState({ mode: "ranked", seed: "", target: "" });
  const [linkTarget, setLinkTarget] = useState("");
  const keywords = useAction(`${base}/keyword-research`);
  const links = useAction(`${base}/backlink-depth`);
  if (!status.data?.available) return null;
  const research = keywords.data?.research;
  const backlinks = links.data?.backlinks;
  return (
    <section className="research-panel" aria-labelledby="research-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Keyword and link research</p>
        <h2 id="research-heading">Find keywords and check any site’s links</h2>
        <p>
          Each new keyword or domain uses one paid lookup from your plan’s monthly data allowance. Answers are kept for
          up to a month, so asking again is free.
        </p>
      </div>
      <form
        className="content-score-form"
        onSubmit={(event) => {
          event.preventDefault();
          keywords.run(keywordForm);
        }}
      >
        <label>
          Look up
          <select
            onChange={(event) => setKeywordForm({ ...keywordForm, mode: event.target.value })}
            value={keywordForm.mode}
          >
            <option value="ranked">Keywords a site ranks for</option>
            <option value="related">Keywords related to a seed</option>
          </select>
        </label>
        {keywordForm.mode === "related" ? (
          <label>
            Seed keyword
            <input
              maxLength={80}
              onChange={(event) => setKeywordForm({ ...keywordForm, seed: event.target.value })}
              required
              value={keywordForm.seed}
            />
          </label>
        ) : (
          <label>
            Domain (leave empty for your site)
            <input
              onChange={(event) => setKeywordForm({ ...keywordForm, target: event.target.value })}
              placeholder="rival.com"
              value={keywordForm.target}
            />
          </label>
        )}
        <button className="app-button-secondary" disabled={keywords.status === "loading"} type="submit">
          {keywords.status === "loading" ? "Looking up…" : "Find keywords"}
        </button>
      </form>
      {keywords.status === "error" && <StatusMessage tone="error">{keywords.error}</StatusMessage>}
      {research && (
        <div aria-live="polite">
          {research.gap && (
            <>
              <h3>Keywords {research.target} ranks for where you’re behind</h3>
              <KeywordTable gap ranked rows={research.gap} />
            </>
          )}
          <h3>
            {research.mode === "related" ? <>Related to “{research.seed}”</> : <>What {research.target} ranks for</>}
          </h3>
          <KeywordTable ranked={research.mode === "ranked"} rows={research.keywords} />
        </div>
      )}
      <form
        className="content-score-form research-links-form"
        onSubmit={(event) => {
          event.preventDefault();
          links.run(linkTarget ? { target: linkTarget } : {});
        }}
      >
        <label>
          Backlinks for (leave empty for your site)
          <input onChange={(event) => setLinkTarget(event.target.value)} placeholder="rival.com" value={linkTarget} />
        </label>
        <button className="app-button-secondary" disabled={links.status === "loading"} type="submit">
          {links.status === "loading" ? "Looking up…" : "Check backlinks"}
        </button>
      </form>
      {links.status === "error" && <StatusMessage tone="error">{links.error}</StatusMessage>}
      {backlinks?.summary && (
        <div aria-live="polite">
          <h3>{backlinks.target}</h3>
          <div className="research-metrics">
            <Metric label="Referring domains" value={count(backlinks.summary.referringDomains)} />
            <Metric label="Backlinks" value={count(backlinks.summary.backlinks)} />
            <Metric label="Domain rank" value={dash(backlinks.summary.rank)} />
            <Metric label="Spam score" value={dash(backlinks.summary.spamScore)} />
            {backlinks.trend && (
              <Metric
                label={<>Referring domains since {backlinks.trend.from}</>}
                value={signed(backlinks.trend.referringDomains)}
              />
            )}
          </div>
          {backlinks.history.length > 0 && (
            <div className="search-performance-scroll">
              <table className="search-performance-table">
                <thead>
                  <tr>
                    <th scope="col">Month</th>
                    <th scope="col">Referring domains</th>
                    <th scope="col">New</th>
                    <th scope="col">Lost</th>
                    <th scope="col">Backlinks</th>
                  </tr>
                </thead>
                <tbody>
                  {[...backlinks.history].reverse().map((row) => (
                    <tr key={row.month}>
                      <th scope="row">{row.month}</th>
                      <td>{count(row.referringDomains)}</td>
                      <td>{row.newReferringDomains === null ? "—" : <>+{formatCount(row.newReferringDomains)}</>}</td>
                      <td>{row.lostReferringDomains === null ? "—" : <>−{formatCount(row.lostReferringDomains)}</>}</td>
                      <td>{count(row.backlinks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
