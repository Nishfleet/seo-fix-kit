import { Card, Columns, Panel } from "../../components/look/Look.jsx";
import { formatCount } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";
import { CrawlBand, CrawlBandKey } from "../../components/look/CrawlBand.jsx";
import { bandFromPages, pagesPerSquare } from "../../lib/crawl-band.js";
import { crawlMapSections } from "../../lib/crawl-map.js";

const BAND_SQUARES = 48;
const BAND_STATE = { critical: "critical", warning: "warning", fixed: "fixed" };
const BAND_RANK = { critical: 0, warning: 1, fixed: 2, fine: 3 };

const SEVERITY_WORDS = [
  ["critical", "critical"],
  ["warning", "warnings"],
  ["notice", "notices"]
];

function SectionBands({ pages, section, onSection }) {
  const sections = crawlMapSections(pages);
  if (!sections.length) return null;
  const per = pagesPerSquare(Math.max(...sections.map((item) => item.pages.length)), BAND_SQUARES);
  return (
    <div className="rnl-bands">
      <div className="rnl-bands-head">
        <h3 className="nl-card-title">Pages by section</h3>
        <CrawlBandKey per={per} />
      </div>
      <ul className="rnl-band-list">
        {sections.map((item) => {
          const states = item.pages
            .map((page) => BAND_STATE[page.tone] || "fine")
            .sort((a, b) => BAND_RANK[a] - BAND_RANK[b]);
          const losing = states.filter((state) => state === "critical" || state === "warning").length;
          const count = item.pages.length;
          const pressed = section === item.label;
          return (
            <li key={item.label}>
              <button
                aria-label={`Show only ${item.label}: ${formatCount(count)} ${count === 1 ? "page" : "pages"}, ${formatCount(losing)} losing points`}
                aria-pressed={pressed}
                className="rnl-band-row"
                disabled={!onSection}
                onClick={() => onSection?.(pressed ? null : item.label)}
                type="button"
              >
                <span className="rnl-band-name">{item.label}</span>
                <CrawlBand cells={bandFromPages(states, per)} />
                <span className="rnl-band-meta">
                  {formatCount(count)} {count === 1 ? "page" : "pages"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function medianScore(pages) {
  const scores = pages
    .map((page) => Number(page.score))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  return scores.length ? scores[Math.floor(scores.length / 2)] : null;
}

/** @param {{
 *   score: number,
 *   problems: number,
 *   severityCounts: number[],
 *   steps: { label: string, gain: number }[],
 *   areas: { label: string, count: number }[],
 *   delta: any,
 *   pages?: any[],
 *   section?: string | null,
 *   onSection?: (label: string | null) => void,
 *   offer?: import("react").ReactNode,
 *   onTab: (key: string) => void
 * }} props
 */
export function ReportOverview({
  score,
  problems,
  severityCounts,
  steps,
  areas,
  delta,
  pages = [],
  section = null,
  onSection,
  offer = null,
  onTab
}) {
  const ready = delta?.status === "ready";
  const change = ready ? Number(delta.summary?.scoreDelta || 0) : 0;
  const since = ready ? shortDate(delta.previous?.scannedAt) : "";
  const fixed = ready ? Number(delta.summary?.fixedIssuesCount || 0) : 0;
  const hasScore = Number.isFinite(score);
  const gain = steps.reduce((sum, step) => sum + step.gain, 0);
  const target = hasScore ? Math.min(100, score + gain) : null;
  const largest = Math.max(1, ...areas.map((area) => area.count));
  const median = medianScore(pages);
  const breakdown = severityCounts
    .map((count, index) => (count > 0 ? `${formatCount(count)} ${SEVERITY_WORDS[index][count === 1 ? 0 : 1]}` : ""))
    .filter(Boolean)
    .join(" · ");
  const path = steps.length > 0 && hasScore;

  return (
    <Columns
      main={
        <Panel className="rnl-focal" label="Score and what to fix first">
          <Card className="rnl-hero">
            <div className="rnl-hero-head">
              <h2 className="nl-card-title">
                {path ? `Score after the first ${steps.length === 1 ? "fix" : `${steps.length} fixes`}` : "Score"}
              </h2>
              <div className="rnl-hero-links">
                {fixed > 0 && (
                  <button className="text-button rnl-link" onClick={() => onTab("fixed")} type="button">
                    Fixed {formatCount(fixed)}
                  </button>
                )}
                <button className="text-button rnl-link" onClick={() => onTab("history")} type="button">
                  History
                </button>
              </div>
            </div>
            <p
              aria-label={
                path
                  ? `Score ${score} now, about ${target} after these fixes`
                  : `Score ${hasScore ? score : "unknown"} out of 100`
              }
              className="rnl-path-figure"
            >
              <span>{hasScore ? score : "—"}</span>
              {path ? (
                <>
                  <span aria-hidden="true" className="rnl-arrow">
                    →
                  </span>
                  <strong>{target}</strong>
                </>
              ) : (
                <span className="rnl-out-of">/100</span>
              )}
            </p>
            <p className="rnl-hero-facts">
              {ready && change !== 0 && (
                <span className="rnl-change">
                  {change > 0 ? "+" : "−"}
                  {Math.abs(change)} since {since}
                </span>
              )}
              <span>
                <strong>{formatCount(problems)}</strong> open {problems === 1 ? "problem" : "problems"}
                {breakdown ? `: ${breakdown}` : ""}
              </span>
            </p>
            {path ? (
              <>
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
                    <li className={`rnl-step-${index + 1}`} key={step.label} title={step.label}>
                      <span>Fix {index + 1}</span> <strong>+{step.gain}</strong>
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
            {hasScore && median !== null && median - score >= 15 && (
              <p className="nl-caption rnl-why">
                The site score counts every problem on every page, so it sits below most page scores (the middle page
                scores {median}).
              </p>
            )}
            {pages.length > 1 && <SectionBands onSection={onSection} pages={pages} section={section} />}
          </Card>
        </Panel>
      }
      side={
        <>
          <Card fill={!offer} title="Where the problems are">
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
          {offer && <Card fill>{offer}</Card>}
        </>
      }
      sideLabel="Where the problems are"
    />
  );
}
