import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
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

export default function ContentEditor({ reportId, serpAvailable }) {
  const [setup, setSetup] = useState({ keyword: "", competitorUrls: "" });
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
      body: { keyword: setup.keyword, competitorUrls: setup.competitorUrls.split(/\s+/).filter(Boolean) }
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
    </div>
  );
}
