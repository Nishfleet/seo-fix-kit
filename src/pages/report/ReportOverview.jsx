import { useEffect } from "react";
import "./report-squares.css";
import { Card, Columns, Panel } from "../../components/look/Look.jsx";
import { formatCount } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";
import { rememberReportShape, reportHeightsKey } from "../../lib/report-shape.js";
import { useRememberedHeight } from "../../lib/remembered-height.js";
import { CrawlBand } from "../../components/look/CrawlBand.jsx";
import { sitePagesPerSquare } from "../../lib/crawl-band.js";
import { countBy, crawlMapSections, sectionRows } from "../../lib/crawl-map.js";
import { PageMapKey } from "../../components/look/PageMapKey.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const PHONE_SECTIONS = 3;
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

function SectionBands({ pages, section, onSection, onAll, card = false, cardRef = null }) {
  const sections = crawlMapSections(pages).map((item) => {
    const tones = item.pages.map((page) => page.tone);
    const losing = tones.filter((tone) => tone === "critical" || tone === "warning").length;
    return { ...item, tones, losing };
  });
  if (!sections.length) return null;
  const per = sitePagesPerSquare(pages.length);
  const counts = countBy(sections);
  const bands = (
    <div className="rnl-bands">
      <div className="rnl-bands-head">
        <h3 className="nl-card-title">Pages by section</h3>
        <PageMapKey counts={counts} per={per} />
      </div>
      <ul className="rnl-band-list">
        {sections.map((item, index) => {
          const count = item.pages.length;
          const pressed = section === item.label;
          return (
            <li className={index >= PHONE_SECTIONS ? "rnl-band-extra" : undefined} key={item.label}>
              <BusyButton
                aria-pressed={pressed}
                className="rnl-band-row"
                disabled={!onSection}
                onClick={() => onSection?.(pressed ? null : item.label)}
                type="button"
              >
                <span className={item.label.startsWith("/") ? "rnl-band-name" : "rnl-band-name rr4-band-other"}>
                  {item.label}
                </span>
                <CrawlBand cells={bandCells(item.tones, per)} />
                <span className="rnl-band-meta">
                  {formatCount(count)} {count === 1 ? "page" : "pages"}
                  <span className="nl-visually-hidden">
                    , {formatCount(item.losing)} losing {item.losing === 1 ? "point" : "points"}
                  </span>
                </span>
              </BusyButton>
            </li>
          );
        })}
      </ul>
      {sections.length > PHONE_SECTIONS && onAll && (
        <button className="text-button rnl-link rnl-band-all" onClick={onAll} type="button">
          {forCount(sections.length, "All 1 section", `All ${sections.length} sections`)}
        </button>
      )}
    </div>
  );
  return card ? (
    <Card className="rnl-bands-card" ref={cardRef}>
      {bands}
    </Card>
  ) : (
    bands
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
 *   projected?: { from: number, to: number } | null,
 *   steps: { label: string, gain: number }[],
 *   areas: { label: string, count: number, severity?: string }[],
 *   delta: any,
 *   pages?: any[],
 *   section?: string | null,
 *   onSection?: (label: string | null) => void,
 *   offer?: import("react").ReactNode,
 *   keep?: import("react").ReactNode,
 *   onTab: (key: string) => void,
 *   onShare?: () => void,
 *   reportId?: string
 * }} props
 */
export function ReportOverview({
  score,
  problems,
  severityCounts,
  projected = null,
  steps,
  areas,
  delta,
  pages = [],
  section = null,
  onSection,
  offer = null,
  keep = null,
  onTab,
  onShare,
  reportId = ""
}) {
  const heroRef = useRememberedHeight(reportHeightsKey(reportId), "hero");
  const mapRef = useRememberedHeight(reportHeightsKey(reportId), "map");
  const areasRef = useRememberedHeight(reportHeightsKey(reportId), "areas");
  const offerRef = useRememberedHeight(reportHeightsKey(reportId), "offer");
  const areaCount = areas.length;
  const ready = delta?.status === "ready";
  const change = ready ? Number(delta.summary?.scoreDelta || 0) : 0;
  const since = ready ? shortDate(delta.previous?.scannedAt) : "";
  const fixed = ready ? Number(delta.summary?.fixedIssuesCount || 0) : 0;
  const hasScore = Number.isFinite(score);
  const gain = steps.reduce((sum, step) => sum + step.gain, 0);
  const combined = projected?.from === score ? projected.to : Math.min(100, score + gain);
  const target = hasScore ? combined : null;
  const share = hasScore && gain > 0 ? (combined - score) / gain : 0;
  const largest = Math.max(1, ...areas.map((area) => area.count));
  const median = medianScore(pages);
  const why = hasScore && median !== null && median - score >= 15;
  const breakdown = severityCounts
    .map((count, index) => (count > 0 ? `${formatCount(count)} ${SEVERITY_WORDS[index][count === 1 ? 0 : 1]}` : ""))
    .filter(Boolean)
    .join(" · ");
  const path = steps.length > 0 && hasScore;
  const title = path ? `Score after the first ${steps.length === 1 ? "fix" : `${steps.length} fixes`}` : "Score";
  const changeText =
    ready && change !== 0 ? (change > 0 ? `+${change} since ${since}` : `−${Math.abs(change)} since ${since}`) : "";
  const fixesText = fixed > 0 ? `${formatCount(fixed)} page ${fixed === 1 ? "fix" : "fixes"}` : "";
  const openText = `open ${problems === 1 ? "problem" : "problems"}${breakdown ? `: ${breakdown}` : ""}`;
  const whyText = why
    ? `The site score counts every problem on every page, so it sits below most page scores (the middle page scores ${median}).`
    : "";
  const words = JSON.stringify({
    title,
    share: Boolean(onShare) && change > 0,
    change: changeText,
    fixes: fixesText,
    problems: formatCount(problems),
    rest: openText,
    path,
    empty: !path && problems > 0,
    why: whyText
  });
  useEffect(() => {
    if (reportId) rememberReportShape(reportId, { hero: JSON.parse(words), areas: areaCount });
  }, [reportId, words, areaCount]);

  const bands = sectionRows(pages) > 0 && (
    <SectionBands
      card={!offer}
      cardRef={mapRef}
      onAll={() => onTab("pages")}
      onSection={onSection}
      pages={pages}
      section={section}
    />
  );

  return (
    <>
      <Columns
        main={
          <Panel className="rnl-focal" label="Score and what to fix first">
            <Card className="rnl-hero" ref={heroRef}>
              <div className="rnl-hero-head">
                <h2 className="nl-card-title">{title}</h2>
                <div className="rnl-hero-links">
                  {fixed > 0 && (
                    <button
                      className="text-button rnl-link rnl-fixes-wide"
                      onClick={() => onTab("fixed")}
                      type="button"
                    >
                      {`${formatCount(fixed)} page ${fixed === 1 ? "fix" : "fixes"} since ${since}`}
                    </button>
                  )}
                  <button className="text-button rnl-link" onClick={() => onTab("history")} type="button">
                    History
                  </button>
                  {onShare && change > 0 && (
                    <button className="text-button rnl-link" onClick={onShare} type="button">
                      Share this win
                    </button>
                  )}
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
                {changeText && <span className="rnl-change">{changeText}</span>}
                {fixed > 0 && (
                  <button className="text-button rnl-link rnl-fixes-phone" onClick={() => onTab("fixed")} type="button">
                    {fixesText}
                  </button>
                )}
                <span>
                  <strong>{formatCount(problems)}</strong> {openText}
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
                        style={{ width: `${Math.max(0, step.gain * share)}%` }}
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
              {why && <p className="nl-caption rnl-why">{whyText}</p>}
              {offer && bands}
            </Card>
          </Panel>
        }
        side={
          !areas.length && keep ? (
            keep
          ) : (
            <>
              <Card fill={!offer} ref={areasRef} title="Where the problems are">
                {areas.length ? (
                  <>
                    <p className="nl-caption">
                      {`${formatCount(problems)} ${problems === 1 ? "problem" : "problems"} across ${areas.length} ${areas.length === 1 ? "area" : "areas"}.`}
                    </p>
                    <ul className="rnl-areas">
                      {areas.map((area) => (
                        <li data-tone={area.severity} key={area.label}>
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
              {offer && (
                <Card fill ref={offerRef}>
                  {offer}
                </Card>
              )}
            </>
          )
        }
        sideLabel="Where the problems are"
      />
      {!offer && bands}
    </>
  );
}
