import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import ContentEditor from "./ContentEditor.jsx";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { contentScoreQuery } from "./report-view-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const GRADE_LABELS = { strong: "On par or ahead", close: "Close", behind: "Behind" };
const TERM_LABELS = { missing: "Missing", thin: "Thin", covered: "Covered" };

function ScoreCard({ score }) {
  return (
    <article className="content-score-card">
      <header>
        <h3>
          {score.keyword} <small>{score.page.url}</small>
        </h3>
        <div className="performance-grid">
          <Metric label="Content score" value={`${score.score}/100`} />
          <Metric label="Grade" value={GRADE_LABELS[score.grade] || score.grade} />
          <Metric
            label="Words, yours vs typical"
            value={`${formatCount(score.page.wordCount)} / ${formatCount(score.benchmark.wordCount)}`}
          />
          <Metric label="Terms missing" value={formatCount(score.missingCount)} />
        </div>
      </header>
      {score.actions.length > 0 && (
        <ol className="content-score-actions">
          {score.actions.map((action) => (
            <li key={action}>{action}</li>
          ))}
        </ol>
      )}
      <details>
        <summary>Terms the competing pages use</summary>
        <TableExport
          filename="content-score-terms"
          label="content terms"
          rows={[
            ["Term", "Competing pages", "Typical uses", "Your uses", "Status"],
            ...score.terms.map((term) => [
              term.term,
              term.competitors,
              term.typical,
              term.yours,
              TERM_LABELS[term.status]
            ])
          ]}
        />
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Term</th>
                <th scope="col">Competing pages</th>
                <th scope="col">Typical uses</th>
                <th scope="col">Your uses</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {score.terms.map((term) => (
                <tr key={term.term}>
                  <th scope="row">{term.term}</th>
                  <td>{term.competitors}</td>
                  <td>{term.typical}</td>
                  <td>{term.yours}</td>
                  <td>{TERM_LABELS[term.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {score.headingGaps.length > 0 && (
        <details>
          <summary>Sections they have that you don’t</summary>
          <ul>
            {score.headingGaps.map((gap) => (
              <li key={gap.heading}>
                {gap.heading}{" "}
                <small>
                  {gap.competitors} {forCount(gap.competitors, "page", "pages")}
                </small>
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary>Pages compared</summary>
        <ul>
          {score.benchmark.competitors.map((rival) => (
            <li key={rival.url}>
              {rival.url}{" "}
              <small>
                {formatCount(rival.wordCount)} {forCount(rival.wordCount, "word", "words")}
              </small>
            </li>
          ))}
          {score.unreadable.map((rival) => (
            <li key={rival.url}>
              {rival.url} <small>couldn’t be read ({rival.reason})</small>
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}

export default function ContentScorePanel({ reportId, siteUrl }) {
  const checks = useFieldErrors();
  const id = useId();
  const queryClient = useQueryClient();
  const path = `/api/reports/${encodeURIComponent(reportId)}/content-score`;
  const savedScores = contentScoreQuery(reportId);
  const key = savedScores.queryKey;
  const saved = useQuery(savedScores);
  const [form, setForm] = useState({ keyword: "", pageUrl: siteUrl || "", competitorUrls: "" });
  const [state, setState] = useState({ status: "idle", error: "" });
  async function submit(event) {
    event.preventDefault();
    setState({ status: "loading", error: "" });
    const { ok, payload } = await apiRequest(path, {
      method: "POST",
      body: { ...form, competitorUrls: form.competitorUrls.split(/\s+/).filter(Boolean) }
    });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That didn’t work. Try again.") });
      return;
    }
    setState({ status: "idle", error: "" });
    await queryClient.invalidateQueries({ queryKey: key });
  }
  const update = (field) => (event) => setForm({ ...form, [field]: event.target.value });
  const scores = saved.data?.scores || [];
  return (
    <section className="log-analysis-panel" aria-labelledby="content-score-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Content score</p>
        <h2 id="content-score-heading">Compare a page with the pages that outrank it</h2>
        <p>
          Pick a search term and your page. We read the competing pages and show the terms, sections and length they
          share that your page lacks.
          {saved.data?.serpAvailable
            ? " Leave the competitor box empty and we’ll take Google’s top results for you."
            : " Paste the URLs of up to 5 pages that rank above you."}
        </p>
      </div>
      <form {...checks.formProps} className="content-score-form" onSubmit={(event) => checks.guard(submit)(event)}>
        <label>
          Search term
          <input
            {...checks.fieldProps(`${id}-term`, "Search term")}
            maxLength={120}
            onChange={update("keyword")}
            required
            value={form.keyword}
          />
        </label>
        {checks.errorFor(`${id}-term`)}
        <label>
          Your page
          <input
            {...checks.fieldProps(`${id}-page`, "Your page")}
            onChange={update("pageUrl")}
            required
            type="url"
            value={form.pageUrl}
          />
        </label>
        {checks.errorFor(`${id}-page`)}
        <label>
          Competing pages, one per line{saved.data?.serpAvailable ? " (optional)" : ""}
          <textarea onChange={update("competitorUrls")} rows={4} value={form.competitorUrls} />
        </label>
        <BusyButton className="app-button-secondary" disabled={state.status === "loading"} type="submit">
          {state.status === "loading" ? "Reading the pages…" : "Score my page"}
        </BusyButton>
      </form>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      <ContentEditor reportId={reportId} serpAvailable={Boolean(saved.data?.serpAvailable)} />
      <div aria-live="polite">
        {scores.map((score) => (
          <ScoreCard key={`${score.keyword}|${score.page.url}`} score={score} />
        ))}
      </div>
    </section>
  );
}
