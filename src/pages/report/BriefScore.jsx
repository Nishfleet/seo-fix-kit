import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import { INCLUSIVE_CATEGORIES } from "../../../shared/inclusive-language.js";
import { forCount } from "../../../shared/for-count.js";

const GRADE_LABELS = { strong: "On par or ahead", close: "Close", behind: "Behind" };
const TERM_LABELS = { missing: "Missing", thin: "Thin", covered: "Covered" };
const factSource = (fact) =>
  [
    fact.overview && "AI Overview",
    fact.competitors > 0 && forCount(fact.competitors, "1 page", `${fact.competitors} pages`)
  ]
    .filter(Boolean)
    .join(" · ");

function FactCoverage({ coverage, overview }) {
  const missing = coverage.facts.filter((fact) => !fact.covered);
  return (
    <>
      <h4>Fact coverage</h4>
      <p className="field-note">
        You cover {coverage.covered} of {coverage.total} key {forCount(coverage.total, "fact", "facts")}{" "}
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

export function LiveScore({ score, benchmark, onExclude = null }) {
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
              {term.yours}/{term.typical} · {term.fromBrief ? "From the brief · " : ""}
              {TERM_LABELS[term.status]}
            </small>
            {onExclude && (
              <button
                aria-label={`Drop “${term.term}” from this brief`}
                className="text-button content-term-drop"
                onClick={() => onExclude(term.term)}
                type="button"
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      {score.headingGaps.length > 0 && (
        <>
          <h4>Sections to consider</h4>
          <ul>
            {score.headingGaps.slice(0, 6).map((gap) => (
              <li key={gap.heading}>
                {gap.heading}{" "}
                <small>
                  {gap.competitors ? forCount(gap.competitors, "1 page", `${gap.competitors} pages`) : "From the brief"}
                </small>
              </li>
            ))}
          </ul>
        </>
      )}
      <InclusiveLanguage findings={score.inclusiveLanguage || []} />
    </aside>
  );
}

export function BriefNotes({ notes }) {
  if (!notes) return null;
  return (
    <div className="content-brief-notes">
      <h4>Notes for the writer</h4>
      <p>{notes}</p>
    </div>
  );
}

export function BriefPlan({ plan, open = false, overrides = null }) {
  if (!plan) return null;
  const secondary = (plan.secondary || []).filter((row) => row.keyword);
  return (
    <details className="content-brief-plan" open={open}>
      <summary>The brief</summary>
      <BriefNotes notes={overrides?.notes} />
      <dl>
        {plan.targetWords ? (
          <>
            <dt>Length</dt>
            <dd>
              About {formatCount(plan.targetWords)} {forCount(plan.targetWords, "word", "words")}
              {overrides?.targetWords ? ", the target set for this brief" : ", the typical ranking page"}
            </dd>
          </>
        ) : null}
        {plan.title && (
          <>
            <dt>Title tag</dt>
            <dd>{plan.title}</dd>
          </>
        )}
        {plan.metaDescription && (
          <>
            <dt>Meta description</dt>
            <dd>{plan.metaDescription}</dd>
          </>
        )}
        {secondary.length > 0 && (
          <>
            <dt>Also work in</dt>
            <dd>
              {secondary
                .map((row) => (row.monthly ? `${row.keyword} (${formatCount(row.monthly)}/mo)` : row.keyword))
                .join(", ")}
            </dd>
          </>
        )}
      </dl>
      {plan.outline?.length > 0 && (
        <>
          <h4>Outline</h4>
          <ol className="content-brief-outline">
            {plan.outline.map((section) => (
              <li key={section.h2}>
                {section.h2}
                {section.competitors > 0 && (
                  <small>
                    {" "}
                    {section.competitors} {forCount(section.competitors, "page", "pages")}
                  </small>
                )}
                {section.yours && <small> From the brief</small>}
                {section.h3?.length > 0 && (
                  <ul>
                    {section.h3.map((heading) => (
                      <li key={heading}>{heading}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      {plan.internalLinks?.length > 0 && (
        <>
          <h4>Link to it from</h4>
          <ul className="content-brief-outline">
            {plan.internalLinks.map((page) => (
              <li key={page.url}>{page.title || page.url}</li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
