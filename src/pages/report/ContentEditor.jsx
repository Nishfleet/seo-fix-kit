import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { COUNTRY_OPTIONS } from "../../lib/countries.js";
import { scoreDraft } from "../../../shared/content-score.js";
import { INCLUSIVE_CATEGORIES } from "../../../shared/inclusive-language.js";

const GRADE_LABELS = { strong: "On par or ahead", close: "Close", behind: "Behind" };
const TERM_LABELS = { missing: "Missing", thin: "Thin", covered: "Covered" };
const draftKey = (briefId) => `seofixkit:draft:${briefId}`;

function readDraft(briefId) {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(draftKey(briefId)) || "null") || { title: "", body: "" };
  } catch {
    return { title: "", body: "" };
  }
}

const factSource = (fact) =>
  [fact.overview && "AI Overview", fact.competitors > 0 && `${fact.competitors} pages`].filter(Boolean).join(" · ");

function FactCoverage({ coverage, overview }) {
  const missing = coverage.facts.filter((fact) => !fact.covered);
  return (
    <>
      <h4>Fact coverage</h4>
      <p className="field-note">
        You cover {coverage.covered} of {coverage.total} key facts{" "}
        {overview ? "from the AI Overview and the top pages" : "the top pages share"}.
      </p>
      <progress aria-label="Fact coverage" max={100} value={coverage.score} />
      {missing.length > 0 && (
        <ul className="content-editor-facts">
          {missing.slice(0, 8).map((fact) => (
            <li key={fact.text}>
              <span>{fact.text}</span>
              <small>{factSource(fact)}</small>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function InclusiveLanguage({ findings }) {
  return (
    <>
      <h4>Inclusive language</h4>
      {findings.length === 0 ? (
        <p className="field-note">No wording to review.</p>
      ) : (
        <ul className="content-editor-facts content-editor-wording">
          {findings.map((item) => (
            <li data-level={item.level} key={item.phrase}>
              <span>
                “{item.phrase}”{item.count > 1 ? <> ×{item.count}</> : ""}: try {item.instead}
              </span>
              <small>
                {INCLUSIVE_CATEGORIES[item.category]} · {item.level === "avoid" ? "Avoid" : "Consider"}
              </small>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function LiveScore({ score, benchmark }) {
  const placement = score.page.placement;
  const spots = [
    ["Title", placement.title],
    ["H1", placement.h1],
    ["First 100 words", placement.intro],
    ["A subheading", placement.headings]
  ];
  return (
    <aside aria-label="Live content score" className="content-editor-score">
      <div className="performance-grid">
        <Metric
          label="Content score"
          value={`${score.score}/100`}
          tone={score.grade === "strong" ? "good" : undefined}
        />
        <Metric label="Grade" value={GRADE_LABELS[score.grade]} />
        <Metric
          label="Words, yours vs typical"
          value={`${formatCount(score.page.wordCount)} / ${formatCount(benchmark.wordCount)}`}
        />
        <Metric label="Terms missing" value={formatCount(score.missingCount)} />
      </div>
      <progress aria-label="Content score" max={100} value={score.score} />
      <h4>Search term placement</h4>
      <ul className="content-editor-spots">
        {spots.map(([label, done]) => (
          <li data-done={done ? "true" : "false"} key={label}>
            {done ? "✓ " : "○ "}
            {label}
          </li>
        ))}
      </ul>
      {score.factCoverage && <FactCoverage coverage={score.factCoverage} overview={benchmark.overview} />}
      {score.actions.length > 0 && (
        <>
          <h4>Next</h4>
          <ol className="content-score-actions">
            {score.actions.slice(0, 5).map((action) => (
              <li key={action}>{action}</li>
            ))}
          </ol>
        </>
      )}
      <h4>Terms</h4>
      <ul className="content-editor-terms">
        {score.terms.map((term) => (
          <li data-status={term.status} key={term.term}>
            <span>{term.term}</span>
            <small>
              {term.yours}/{term.typical} · {TERM_LABELS[term.status]}
            </small>
          </li>
        ))}
      </ul>
      {score.headingGaps.length > 0 && (
        <>
          <h4>Sections to consider</h4>
          <ul>
            {score.headingGaps.slice(0, 6).map((gap) => (
              <li key={gap.heading}>
                {gap.heading} <small>{gap.competitors} pages</small>
              </li>
            ))}
          </ul>
        </>
      )}
      <InclusiveLanguage findings={score.inclusiveLanguage || []} />
    </aside>
  );
}

const ENGINE_NAMES = {
  openai: "ChatGPT",
  anthropic: "Claude",
  perplexity: "Perplexity",
  gemini: "Gemini",
  xai: "Grok",
  meta: "Meta AI",
  brave: "Brave top 10",
  google_aio: "Google AI Overview"
};

function AiVisibilityCard({ reportId, keyword }) {
  const [pageUrl, setPageUrl] = useState("");
  const [state, setState] = useState({ status: "idle", data: null, error: "" });

  async function check(event) {
    event.preventDefault();
    setState({ status: "loading", data: null, error: "" });
    const query = new URLSearchParams({ keyword, ...(pageUrl.trim() ? { url: pageUrl.trim() } : {}) });
    const { ok, payload } = await apiRequest(
      `/api/reports/${encodeURIComponent(reportId)}/content-ai-visibility?${query}`
    );
    if (!ok || !payload.ok) {
      setState({ status: "error", data: null, error: apiErrorMessage(payload, "That didn’t load. Try again.") });
      return;
    }
    setState({ status: "ready", data: payload, error: "" });
  }

  const data = state.data;
  return (
    <aside aria-label="AI visibility for this search term" className="content-editor-ai">
      <h4>AI answers for “{keyword}”</h4>
      <form className="content-score-form" onSubmit={check}>
        <label>
          Page address (optional)
          <input
            onChange={(event) => setPageUrl(event.target.value)}
            placeholder="https://"
            type="url"
            value={pageUrl}
          />
        </label>
        <button className="app-button-secondary" disabled={state.status === "loading"} type="submit">
          {state.status === "loading" ? "Checking…" : "Check AI answers"}
        </button>
      </form>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {data && (
        <div aria-live="polite">
          {data.overview && (
            <p>
              {data.overview.shown
                ? data.overview.cited
                  ? `Google’s AI Overview cites you${data.overview.citedUrl ? ` (${data.overview.citedUrl})` : ""}.`
                  : `Google’s AI Overview cites ${data.overview.sources.slice(0, 3).join(", ") || "other sites"}, not you.`
                : "Google showed no AI Overview for this term at the last check."}
              {data.overview.pageCited === false && " It cites a different page of yours."}
            </p>
          )}
          {!data.tracked ? (
            <p>Track this site on the AI visibility page to see how ChatGPT, Claude, Perplexity and Gemini answer.</p>
          ) : !data.questions.length ? (
            <p>None of your tracked AI questions match this term. Add one on the AI visibility page.</p>
          ) : (
            <ul>
              {data.questions.map((question) => (
                <li key={question.prompt}>
                  {question.prompt}{" "}
                  <small>
                    {question.engines
                      .map(
                        (cell) =>
                          `${ENGINE_NAMES[cell.provider] || cell.provider}: ${cell.cited ? "cites you" : cell.named ? "names you" : "skips you"}`
                      )
                      .join(" · ")}
                  </small>
                </li>
              ))}
            </ul>
          )}
          {data.page && (
            <p>
              {data.page.citations
                ? `This page was cited ${formatCount(data.page.citations)} times in those answers.`
                : "This page isn’t cited in those answers yet."}
            </p>
          )}
          {data.rivalPages.length > 0 && (
            <details>
              <summary>Pages AI cites instead</summary>
              <ul>
                {data.rivalPages.map((row) => (
                  <li key={row.url}>
                    <a href={row.url} rel="noopener noreferrer" target="_blank">
                      {row.title || row.url}
                    </a>{" "}
                    <small>{formatCount(row.count)}×</small>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {data.lost.length > 0 && (
            <details open>
              <summary>Citations lost on this topic</summary>
              <ul>
                {data.lost.map((row) => (
                  <li key={`${row.source}-${row.prompt}`}>
                    {row.prompt}{" "}
                    <small>
                      {`${ENGINE_NAMES[row.source] || row.source}${row.withinNoise ? " · within noise" : ""}${row.citesInstead.length ? ` · now cites ${row.citesInstead[0]}` : ""}`}
                    </small>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </aside>
  );
}

export default function ContentEditor({ reportId, serpAvailable }) {
  const [setup, setSetup] = useState({ keyword: "", competitorUrls: "", country: "" });
  const [brief, setBrief] = useState(null);
  const [state, setState] = useState({ status: "idle", error: "" });
  const [draft, setDraft] = useState({ title: "", body: "" });
  const deferred = useDeferredValue(draft);
  const score = useMemo(() => (brief ? scoreDraft(brief.benchmark, deferred) : null), [brief, deferred]);

  useEffect(() => {
    if (!brief) return undefined;
    const timer = setTimeout(() => {
      try {
        globalThis.localStorage?.setItem(draftKey(brief.id), JSON.stringify(draft));
      } catch {
        return;
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [brief, draft]);

  async function start(event) {
    event.preventDefault();
    setState({ status: "loading", error: "" });
    const { ok, payload } = await apiRequest(`/api/reports/${encodeURIComponent(reportId)}/content-brief`, {
      method: "POST",
      body: {
        keyword: setup.keyword,
        competitorUrls: setup.competitorUrls.split(/\s+/).filter(Boolean),
        ...(setup.country ? { country: setup.country } : {})
      }
    });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That didn’t work. Try again.") });
      return;
    }
    setBrief(payload.brief);
    setDraft(readDraft(payload.brief.id));
    setState({ status: "idle", error: "" });
  }

  const field = (name) => (event) => setDraft({ ...draft, [name]: event.target.value });

  return (
    <div className="content-editor">
      <h3>Write with a live score</h3>
      <p>
        Draft here, or paste an existing page. The score updates as you type against the pages that rank for your search
        term, and your draft stays in this browser.
      </p>
      <form className="content-score-form" onSubmit={start}>
        <label>
          Search term
          <input
            maxLength={120}
            onChange={(event) => setSetup({ ...setup, keyword: event.target.value })}
            required
            value={setup.keyword}
          />
        </label>
        <label>
          Country
          <select onChange={(event) => setSetup({ ...setup, country: event.target.value })} value={setup.country}>
            <option value="">The site’s country</option>
            {COUNTRY_OPTIONS.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {!serpAvailable && (
          <label>
            Competing pages, one per line
            <textarea
              onChange={(event) => setSetup({ ...setup, competitorUrls: event.target.value })}
              required
              rows={3}
              value={setup.competitorUrls}
            />
          </label>
        )}
        <button className="app-button-secondary" disabled={state.status === "loading"} type="submit">
          {state.status === "loading" ? "Reading the top pages…" : brief ? "Switch search term" : "Start writing"}
        </button>
      </form>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {brief && score?.status === "ready" && (
        <div className="content-editor-grid">
          <div className="content-editor-draft">
            <label>
              Title tag
              <input maxLength={300} onChange={field("title")} value={draft.title} />
            </label>
            <label>
              Draft (Markdown or HTML: # for the H1, ## for sections)
              <textarea onChange={field("body")} rows={22} spellCheck value={draft.body} />
            </label>
            <small>
              Compared with {brief.benchmark.competitors.length} pages
              {brief.source === "google-top-results" ? " from Google’s top results" : ""}, read{" "}
              {new Date(brief.checkedAt).toLocaleDateString()}.
            </small>
          </div>
          <LiveScore benchmark={brief.benchmark} score={score} />
        </div>
      )}
      {brief && <AiVisibilityCard keyword={brief.keyword || setup.keyword} reportId={reportId} />}
    </div>
  );
}
