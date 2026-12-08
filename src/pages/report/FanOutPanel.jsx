import { useEffect, useState } from "react";
import { Metric } from "../../components/Metric.jsx";
import { fetchFanOut, runFanOut } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { countryName } from "../../lib/countries.js";

const ENGINE_LABELS = { perplexity: "Perplexity", gemini: "Gemini", openai: "ChatGPT", anthropic: "Claude" };

const dateOnly = (value) => (value ? value.slice(0, 10) : "");

const fromCountry = (code) => (code ? ` from ${countryName(code)}` : "");

const ON_PAGE = {
  cited: "ChatGPT cited this page",
  read: "ChatGPT read this page but cited others",
  not_found: "ChatGPT didn't find this page"
};

export function FanOutPanel({ reportId }) {
  const [state, setState] = useState({ status: "loading", view: null, error: "" });

  useEffect(() => {
    let live = true;
    fetchFanOut(reportId).then(
      (view) => live && setState({ status: "idle", view, error: "" }),
      (error) => live && setState({ status: "error", view: null, error: error.message })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  async function run() {
    setState((current) => ({ ...current, status: "running", error: "" }));
    try {
      const view = await runFanOut(reportId);
      setState({ status: "idle", view, error: "" });
    } catch (error) {
      const view = error.payload?.ok ? error.payload : state.view;
      setState({ status: "idle", view, error: error.payload?.ok ? "" : error.message });
    }
  }

  const view = state.view;
  const result = view?.result;
  if (state.status === "loading") return null;

  return (
    <section className="fan-out-panel" aria-labelledby="fan-out-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">AI follow-up searches</p>
        <h2 id="fan-out-heading">What AI searches before it answers</h2>
        <p>
          AI search turns one question into several narrower searches (query fan-out) and quotes the pages that answer
          each. We ask ChatGPT each page&apos;s main question and record the searches it actually runs, or ask another
          AI engine to suggest them, then check whether each page answers them.
        </p>
        <p className="quiet-note">Uses each page&apos;s top Search Console search.</p>
      </div>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {view?.locked ? (
        <StatusMessage>{view.message}</StatusMessage>
      ) : !view?.enabled ? (
        <StatusMessage>This check isn&apos;t switched on yet.</StatusMessage>
      ) : (
        <div className="fan-out-actions">
          <button
            type="button"
            className="app-button"
            onClick={run}
            disabled={!view.canRun || state.status === "running"}
          >
            {state.status === "running"
              ? "Asking the AI engine…"
              : result
                ? "Check again"
                : "Find the follow-up searches"}
          </button>
          {result && !view.canRun && view.refreshAt ? (
            <small>Next check available {dateOnly(view.refreshAt)}.</small>
          ) : null}
        </div>
      )}
      {result && (
        <div className="fan-out-results" aria-live="polite">
          <div className="performance-grid">
            <Metric label="Pages asked" value={result.summary.pagesAsked} />
            <Metric label="Follow-up searches" value={result.summary.questions} />
            <Metric
              label="Not answered on the page"
              tone={result.summary.missing ? undefined : "good"}
              value={result.summary.missing}
            />
          </div>
          <p className="quiet-note">
            {result.method === "app"
              ? `Searches ChatGPT ran${fromCountry(result.askedFrom)} on ${dateOnly(result.generatedAt)}.`
              : `Suggested by ${ENGINE_LABELS[result.engine] || result.engine}${fromCountry(result.askedFrom)} on ${dateOnly(result.generatedAt)}.`}
          </p>
          <TableExport
            filename="ai-follow-up-searches"
            label="AI follow-up searches"
            rows={[
              ["Page", "Seed search", "Follow-up search", "Answered on the page", "ChatGPT and this page"],
              ...result.pages.flatMap((row) =>
                row.questions.map((question) => [
                  row.url,
                  row.seed,
                  question.query,
                  question.covered ? "Yes" : "No",
                  row.onPage ? ON_PAGE[row.onPage] : ""
                ])
              )
            ]}
          />
          {result.pages
            .filter((row) => row.questions.length)
            .map((row) => (
              <article key={row.url} className="fan-out-page" aria-label={`Follow-up searches for ${row.label}`}>
                <h3>
                  {row.label} <small>for &ldquo;{row.seed}&rdquo;</small>
                </h3>
                {row.onPage && <p className="quiet-note">{ON_PAGE[row.onPage]}</p>}
                <ul>
                  {row.questions.map((question) => (
                    <li key={question.query} className={question.covered ? "is-covered" : "is-missing"}>
                      <span>{question.covered ? "Answered" : "Missing"}</span> {question.query}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          {result.repair ? <p className="fan-out-fix">Fix: {result.repair.fix}</p> : null}
        </div>
      )}
    </section>
  );
}
