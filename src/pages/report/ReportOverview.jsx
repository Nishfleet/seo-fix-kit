import { Card, Columns, Panel } from "../../components/look/Look.jsx";
import { formatCount } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";

const SEVERITY_WORDS = [
  ["critical", "critical"],
  ["warning", "warnings"],
  ["notice", "notices"]
];

/** @param {{
 *   score: number,
 *   problems: number,
 *   severityCounts: number[],
 *   steps: { label: string, gain: number }[],
 *   areas: { label: string, count: number }[],
 *   delta: any,
 *   onTab: (key: string) => void
 * }} props
 */
export function ReportOverview({ score, problems, severityCounts, steps, areas, delta, onTab }) {
  const ready = delta?.status === "ready";
  const change = ready ? Number(delta.summary?.scoreDelta || 0) : 0;
  const since = ready ? shortDate(delta.previous?.scannedAt) : "";
  const fixed = ready ? Number(delta.summary?.fixedIssuesCount || 0) : 0;
  const hasScore = Number.isFinite(score);
  const gain = steps.reduce((sum, step) => sum + step.gain, 0);
  const target = hasScore ? Math.min(100, score + gain) : null;
  const largest = Math.max(1, ...areas.map((area) => area.count));
  const breakdown = severityCounts
    .map((count, index) => (count > 0 ? `${formatCount(count)} ${SEVERITY_WORDS[index][count === 1 ? 0 : 1]}` : ""))
    .filter(Boolean)
    .join(" · ");

  return (
    <Columns
      main={
        <Panel className="rnl-focal" label="Score and what to fix first">
          <div className="rnl-figures">
            <Card
              action={
                <button className="text-button rnl-link" onClick={() => onTab("history")} type="button">
                  History
                </button>
              }
              title="Score"
            >
              <p className="rnl-figure">
                <strong>{hasScore ? score : "—"}</strong>
                <span>/100</span>
                {ready && change !== 0 && (
                  <span className="rnl-change">
                    {change > 0 ? "+" : "−"}
                    {Math.abs(change)} since {since}
                  </span>
                )}
              </p>
            </Card>
            <Card
              action={
                fixed > 0 ? (
                  <button className="text-button rnl-link" onClick={() => onTab("fixed")} type="button">
                    Fixed {formatCount(fixed)}
                  </button>
                ) : null
              }
              title="Open problems"
            >
              <p className="rnl-figure">
                <strong>{formatCount(problems)}</strong>
                {breakdown && <span>{breakdown}</span>}
              </p>
            </Card>
          </div>
          <Card className="rnl-path">
            {steps.length > 0 && hasScore ? (
              <>
                <div className="rnl-path-head">
                  <h3 className="nl-card-title">
                    After the first {steps.length === 1 ? "fix" : `${steps.length} fixes`}
                  </h3>
                  <p className="nl-caption">Each step is a fix below, biggest gain first</p>
                </div>
                <p className="rnl-path-figure" aria-label={`Score ${score} now, about ${target} after these fixes`}>
                  <span>{score}</span>
                  <span aria-hidden="true" className="rnl-arrow">
                    →
                  </span>
                  <strong>{target}</strong>
                </p>
                <div aria-hidden="true" className="rnl-bar">
                  <span className="rnl-bar-now" style={{ width: `${score}%` }} />
                  {steps.map((step, index) => (
                    <span
                      className={`rnl-bar-step rnl-bar-step-${index + 1}`}
                      key={step.label}
                      style={{ width: `${Math.max(0, Math.min(step.gain, 100 - score))}%` }}
                    />
                  ))}
                </div>
                <ol className="rnl-steps">
                  <li className="rnl-step-now">{score} now</li>
                  {steps.map((step, index) => (
                    <li className={`rnl-step-${index + 1}`} key={step.label}>
                      <strong>+{step.gain}</strong> <span>{step.label}</span>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="rnl-path-empty">
                {problems
                  ? "None of the open problems moves the score on its own. Work down the list below."
                  : "Nothing to fix on the pages checked. Check again after your next change."}
              </p>
            )}
          </Card>
        </Panel>
      }
      side={
        <Card fill title="Where the problems are">
          {areas.length ? (
            <>
              <p className="nl-caption">
                {formatCount(problems)} {problems === 1 ? "problem" : "problems"} across {areas.length}{" "}
                {areas.length === 1 ? "area" : "areas"}.
              </p>
              <ul className="rnl-areas">
                {areas.map((area) => (
                  <li key={area.label}>
                    <span className="rnl-area-name">{area.label}</span>
                    <span aria-hidden="true" className="rnl-area-bar">
                      <span style={{ width: `${(area.count * 100) / largest}%` }} />
                    </span>
                    <span className="rnl-area-count">{formatCount(area.count)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="nl-caption">No open problems on the pages checked.</p>
          )}
        </Card>
      }
      sideLabel="Where the problems are"
    />
  );
}
