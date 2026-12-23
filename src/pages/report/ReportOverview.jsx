import { useState } from "react";
import { Card, Columns, Panel } from "../../components/look/Look.jsx";
import { formatCount } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";
import { CrawlBand } from "../../components/look/CrawlBand.jsx";
import { pagesPerSquare } from "../../lib/crawl-band.js";
import { TONES, crawlMapSections } from "../../lib/crawl-map.js";

const BAND_SQUARES = 48;
const PHONE_SECTIONS = 3;
const BAND_MIN_PAGES = 10;
const TONE_RANK = { critical: 0, warning: 1, notice: 2, fixed: 3, clean: 4 };

const SEVERITY_WORDS = [
  ["critical", "critical"],
  ["warning", "warnings"],
  ["notice", "notices"]
];

function bandCells(tones, per) {
  const sorted = [...tones].sort((a, b) => TONE_RANK[a] - TONE_RANK[b]);
  const cells = [];
  for (let start = 0; start < sorted.length; start += per) {
    const group = sorted.slice(start, start + per);
    cells.push({ state: group[0], pages: group.length });
  }
  return cells;
}

function SectionBands({ pages, section, onSection, onAll }) {
  const sections = crawlMapSections(pages).map((item) => {
    const tones = item.pages.map((page) => page.tone);
    const losing = tones.filter((tone) => tone === "critical" || tone === "warning").length;
    return { ...item, tones, losing };
  });
  if (!sections.length) return null;
  sections.sort((a, b) => b.losing - a.losing || b.pages.length - a.pages.length);
  const per = pagesPerSquare(Math.max(...sections.map((item) => item.pages.length)), BAND_SQUARES);
  const present = new Set(sections.flatMap((item) => item.tones));
  return (
    <div className="rnl-bands">
      <div className="rnl-bands-head">
        <h3 className="nl-card-title">Pages by section</h3>
        <p className="nl-band-key rnl-band-key">
          <span>{per === 1 ? "1 page a square" : `${per} pages a square`}</span>
          {TONES.filter(([tone]) => present.has(tone)).map(([tone, text]) => (
            <span key={tone}>
              <i aria-hidden="true" data-tone={tone} />
              {text}
            </span>
          ))}
        </p>
      </div>
      <ul className="rnl-band-list">
        {sections.map((item, index) => {
          const count = item.pages.length;
          const pressed = section === item.label;
          return (
            <li className={index >= PHONE_SECTIONS ? "rnl-band-extra" : undefined} key={item.label}>
              <button
                aria-label={`${item.label} ${formatCount(count)} ${count === 1 ? "page" : "pages"}, ${formatCount(item.losing)} losing ${item.losing === 1 ? "point" : "points"}`}
                aria-pressed={pressed}
                className="rnl-band-row"
                disabled={!onSection}
                onClick={() => onSection?.(pressed ? null : item.label)}
                type="button"
              >
                <span className="rnl-band-name">{item.label}</span>
                <CrawlBand cells={bandCells(item.tones, per)} />
                <span className="rnl-band-meta">
                  {formatCount(count)} {count === 1 ? "page" : "pages"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {sections.length > PHONE_SECTIONS && onAll && (
        <button
          className="text-button rnl-link rnl-band-all"
          onClick={onAll}
          type="button"
        >{`All ${sections.length} sections`}</button>
      )}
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
 *   keep?: import("react").ReactNode,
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
  keep = null,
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
  const [whyOpen, setWhyOpen] = useState(false);
  const why = hasScore && median !== null && median - score >= 15;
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
                  <button className="text-button rnl-link rnl-fixes-wide" onClick={() => onTab("fixed")} type="button">
                    {`${formatCount(fixed)} page ${fixed === 1 ? "fix" : "fixes"} since ${since}`}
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
              {why && (
                <button
                  aria-controls="rnl-why"
                  aria-expanded={whyOpen}
                  aria-label="Why the site score is below most page scores"
                  className="rnl-why-toggle"
                  onClick={() => setWhyOpen((value) => !value)}
                  type="button"
                >
                  ?
                </button>
              )}
            </p>
            <p className="rnl-hero-facts">
              {ready && change !== 0 && (
                <span className="rnl-change">
                  {change > 0 ? `+${change} since ${since}` : `−${Math.abs(change)} since ${since}`}
                </span>
              )}
              {fixed > 0 && (
                <button className="text-button rnl-link rnl-fixes-phone" onClick={() => onTab("fixed")} type="button">
                  {`${formatCount(fixed)} page ${fixed === 1 ? "fix" : "fixes"}`}
                </button>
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
                  <li className="rnl-step-now">{`${score} now`}</li>
                  {steps.map((step, index) => (
                    <li className={`rnl-step-${index + 1}`} key={step.label} title={step.label}>
                      <span>Fix {index + 1}</span> <strong>+{step.gain}</strong>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              problems > 0 && (
                <p className="rnl-path-empty">
                  None of the open problems moves the score on its own. Work down the list below.
                </p>
              )
            )}
            {why && (
              <p
                className="nl-caption rnl-why"
                data-open={whyOpen}
                id="rnl-why"
              >{`The site score counts every problem on every page, so it sits below most page scores (the middle page scores ${median}).`}</p>
            )}
            {pages.length >= BAND_MIN_PAGES && (
              <SectionBands onAll={() => onTab("pages")} onSection={onSection} pages={pages} section={section} />
            )}
          </Card>
        </Panel>
      }
      side={
        !areas.length && keep ? (
          keep
        ) : (
          <>
            <Card fill={!offer} title="Where the problems are">
              {areas.length ? (
                <>
                  <p className="nl-caption">
                    {`${formatCount(problems)} ${problems === 1 ? "problem" : "problems"} across ${areas.length} ${areas.length === 1 ? "area" : "areas"}.`}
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
        )
      }
      sideLabel="Where the problems are"
    />
  );
}
