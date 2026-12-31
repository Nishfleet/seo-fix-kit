import { findingFixPrompt } from "../../../shared/ai-fix-prompt.js";
import { issueSlugFor } from "../../../shared/issue-match.js";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { SearchValue } from "./ScoreGain.jsx";
import { findingAnchor, formatCount, formatLoadMs } from "../../lib/format.js";
import { Suspense, lazy } from "react";
import { newLookOn } from "../../lib/new-look.js";
import { pagesOf } from "../../lib/crawl-map.js";
import { evidenceCopy } from "./evidence-copy.js";

const IgnoreIssueControl = lazy(() =>
  import("./IgnoreIssue.jsx").then((module) => ({ default: module.IgnoreIssueControl }))
);

const BusinessSizeQuestion = lazy(() => import("./BusinessSizeQuestion.jsx"));

const PlatformLimitTag = ({ finding }) => (
  <small
    className="finding-row-tag platform-limit"
    title={finding.platformLimit.reason}
  >{`Safe to ignore on ${finding.platformLimit.platform}`}</small>
);

const SHOWN_PAGES = 5;

const pathOfUrl = (url) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return String(url || "");
  }
};

function sharedSection(affected = []) {
  if (affected.length < 2) return "";
  const firsts = new Set(affected.map((url) => pathOfUrl(url).split("/").filter(Boolean)[0] || ""));
  const [only] = [...firsts];
  return firsts.size === 1 && only ? `/${only}` : "";
}

function sameProblemLine(affected, allPages) {
  const count = affected.length;
  if (count < 2) return "";
  const pages = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "page" : "pages"}`;
  const section = sharedSection(affected);
  if (section) {
    const total = allPages.filter(
      (page) => pathOfUrl(page.url) === section || pathOfUrl(page.url).startsWith(`${section}/`)
    ).length;
    if (total > count) return `Same problem on ${count.toLocaleString("en-US")} of ${pages(total)} under ${section}.`;
    return `Same problem on all ${pages(count)} under ${section}.`;
  }
  if (allPages.length > 0 && allPages.length <= count) return `Same problem on every page checked (${pages(count)}).`;
  return `Same problem on ${pages(count)}.`;
}

const onePath = (finding, affected) =>
  affected.length <= 1 && String(finding.pageLabel || "").startsWith("/") ? finding.pageLabel : "";

function Evidence({ finding, affected }) {
  const paths = affected.map(pathOfUrl);
  const where = onePath(finding, affected);
  const { note, lead } = evidenceCopy(finding.evidence, finding.pageUrl ? pathOfUrl(finding.pageUrl) : "", paths);
  return (
    <section className="rnl-evidence" aria-label="What we saw">
      <h4>What we saw</h4>
      {note && <p>{note}</p>}
      {where && !String(finding.evidence || "").includes(where) && <p>{`On ${where}.`}</p>}
      {paths.length > 1 && (
        <>
          <p>{lead}</p>
          <ul className="rnl-evidence-pages">
            {paths.slice(0, SHOWN_PAGES).map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
          {paths.length > SHOWN_PAGES && (
            <details className="rnl-evidence-more">
              <summary>
                {paths.length === SHOWN_PAGES + 1 ? "1 more page" : `${paths.length - SHOWN_PAGES} more pages`}
              </summary>
              <ul className="rnl-evidence-pages">
                {paths.slice(SHOWN_PAGES).map((path) => (
                  <li key={path}>{path}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

const ONE_PAGE_WORDS = { these: "this", These: "This", each: "the", Each: "The" };

const pageCopy = (text, affected) =>
  affected.length !== 1 || typeof text !== "string"
    ? text
    : text.replace(
        /\b(?:(these|These) pages|(each|Each) page)\b/g,
        (_, these, each) => `${ONE_PAGE_WORDS[these || each]} page`
      );

const FindingDetails = ({ finding, plan, compact, report, affected = [] }) => (
  <>
    {!compact && <p className="finding-why">{pageCopy(finding.why, affected)}</p>}
    <section className="finding-fix" aria-label="The fix">
      <h3>The fix</h3>
      <p>{pageCopy(finding.fix, affected)}</p>
      {finding.snippet && <CodeBlock code={finding.snippet} />}
    </section>
    {finding.question === "eaa-business-size" && report?.url && !report.teaser && (
      <Suspense fallback={null}>
        <BusinessSizeQuestion siteUrl={report.url} />
      </Suspense>
    )}
    {report && (
      <div className="finding-actions">
        <CopyButton
          className={newLookOn() ? "app-button-secondary" : "app-button"}
          label="Copy AI fix prompt"
          value={findingFixPrompt(finding, report, plan)}
        />
        <small>Paste into ChatGPT, Claude, Cursor or Lovable.</small>
      </div>
    )}
    {!compact && newLookOn() && <Evidence affected={affected} finding={finding} />}
    <details className="finding-more" open={compact || undefined}>
      <summary>
        {!compact && newLookOn()
          ? "More details"
          : `What we saw${affected.length > 1 ? `, ${affected.length} pages` : ""} and more`}
      </summary>
      <dl>
        {finding.pageLabel && (
          <div>
            <dt>Page</dt>
            <dd>{finding.pageLabel}</dd>
          </div>
        )}
        <div>
          <dt>Evidence</dt>
          <dd>{finding.evidence}</dd>
        </div>
        <div>
          <dt>Confidence</dt>
          <dd>{finding.confidence || "verified"}</dd>
        </div>
        {finding.platformLimit && (
          <div>
            <dt>Safe to ignore</dt>
            <dd>{finding.platformLimit.reason}</dd>
          </div>
        )}
        {plan?.estimatedEffort && (
          <div>
            <dt>Time to fix</dt>
            <dd>{plan.estimatedEffort}</dd>
          </div>
        )}
        {plan?.searchValue && (plan.searchValue.clicks > 0 || plan.searchValue.keyEvents > 0) && (
          <div>
            <dt>Last 28 days</dt>
            <dd>
              <SearchValue fix={plan} />
            </dd>
          </div>
        )}
        {plan?.acceptance && (
          <div>
            <dt>Done when</dt>
            <dd>{plan.acceptance}</dd>
          </div>
        )}
      </dl>
      {(issueSlugFor(finding.title) || finding.source) && (
        <p className="finding-links">
          {issueSlugFor(finding.title) && (
            <a className="source-link" href={`/issues/${issueSlugFor(finding.title)}`} target="_blank" rel="noreferrer">
              What this means and how to fix it
            </a>
          )}
          {finding.source && (
            <a className="source-link" href={finding.source} target="_blank" rel="noreferrer">
              Google’s guidance
            </a>
          )}
        </p>
      )}
      {report && (affected.length > 1 || !report.teaser) && (
        <div className="finding-more-actions">
          {affected.length > 1 && (
            <CopyButton
              className="app-button-secondary"
              label={`Copy all ${affected.length} affected URLs`}
              value={affected.join("\n")}
            />
          )}
          {!report.teaser && (
            <Suspense fallback={null}>
              <IgnoreIssueControl finding={finding} reportId={report.id} />
            </Suspense>
          )}
        </div>
      )}
    </details>
  </>
);

const severityLabel = (severity) =>
  severity ? `${String(severity).charAt(0).toUpperCase()}${String(severity).slice(1)}` : "";

const whereLabel = (finding, affected) => (affected.length > 1 ? `${affected.length} pages` : finding.pageLabel);

/** @param {number} points */
const pointsOnceFixed = (points) => (points === 1 ? "About +1 point once fixed" : `About +${points} points once fixed`);

/** @param {{ finding: any, affected: string[], area: string, title: string }} props */
function RowMeta({ finding, affected, area, title }) {
  const where = whereLabel(finding, affected);
  const path = affected.length <= 1 && String(where || "").startsWith("/");
  const shown = path && title.includes(where) ? "" : where;
  const lead = [severityLabel(finding.severity), area].filter(Boolean).join(" · ");
  return (
    <span className="rnl-row-meta">
      {lead}
      {lead && shown ? " · " : ""}
      {shown && path ? (
        <span className="rnl-row-path" title={shown}>
          {shown}
        </span>
      ) : (
        shown
      )}
    </span>
  );
}

/** @param {{
 *   finding: any,
 *   plan?: any,
 *   points?: number,
 *   affected?: string[],
 *   title?: string,
 *   area?: string,
 *   number?: number,
 *   selected?: boolean,
 *   columns?: boolean,
 *   onOpen: () => void
 * }} props
 */
export function ProblemRow({
  finding,
  points = 0,
  affected = [],
  title = "",
  area = "",
  number = 0,
  selected = false,
  columns = false,
  onOpen
}) {
  if (columns)
    return (
      <li
        aria-current={selected || undefined}
        className={`finding-row rnl-row ${finding.severity}`}
        data-shortcut-row=""
        id={findingAnchor(finding)}
      >
        <button aria-haspopup="dialog" className="finding-row-button" onClick={onOpen} type="button">
          <span className="rnl-row-num">{number > 0 ? number : ""}</span>
          <span className="rnl-row-title">
            {title || finding.title}
            {finding.platformLimit && <PlatformLimitTag finding={finding} />}
          </span>
          <span className="rnl-row-sev">
            <i aria-hidden="true" />
            {severityLabel(finding.severity)}
          </span>
          <span className="rnl-row-area">{area || "—"}</span>
          <span className="rnl-row-pages">{affected.length > 1 ? affected.length : 1}</span>
          <span className="rnl-row-gain" title={points > 0 ? pointsOnceFixed(points) : ""}>
            {points > 0 ? `+${points}` : "—"}
          </span>
          <RowMeta affected={affected} area={area} finding={finding} title={String(title || finding.title || "")} />
        </button>
      </li>
    );
  return (
    <li className={`finding-row ${finding.severity}`} data-shortcut-row="" id={findingAnchor(finding)}>
      <button
        aria-current={selected || undefined}
        aria-haspopup="dialog"
        className="finding-row-button"
        onClick={onOpen}
        type="button"
      >
        {number > 0 ? (
          <i className="finding-row-num">{number}</i>
        ) : (
          <i aria-hidden="true" className="finding-row-sev" />
        )}
        <span className="finding-row-title">{title || finding.title}</span>
        <small className="finding-row-meta">
          {[severityLabel(finding.severity), area, whereLabel(finding, affected)].filter(Boolean).join(" · ")}
        </small>
        {finding.platformLimit && <PlatformLimitTag finding={finding} />}
        {points > 0 && (
          <strong className="finding-row-gain" title={pointsOnceFixed(points)}>
            +{points}
          </strong>
        )}
      </button>
    </li>
  );
}

/** @param {{
 *   finding: any,
 *   plan?: any,
 *   points?: number,
 *   report: any,
 *   affected?: string[],
 *   area?: string,
 *   number?: number
 * }} props
 */
export function ProblemBody({ finding, plan, points = 0, report, affected = [], area = "", number = 0 }) {
  return (
    <>
      <p className="problem-panel-meta">
        {[
          number > 0 ? `Fix ${number}` : "",
          severityLabel(finding.severity),
          area,
          newLookOn() && onePath(finding, affected) ? "" : whereLabel(finding, affected)
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {newLookOn() && affected.length > 1 && <p className="rnl-same">{sameProblemLine(affected, pagesOf(report))}</p>}
      {points > 0 && (
        <p className="problem-panel-gain">
          About <strong>{`+${points} ${points === 1 ? "point" : "points"}`}</strong> once fixed
          {affected.length > 1 ? ` on all ${affected.length} pages` : ""}.
        </p>
      )}
      <FindingDetails affected={affected} compact={false} finding={finding} plan={plan} report={report} />
    </>
  );
}

/** @param {{
 *   finding: any,
 *   plan?: any,
 *   report?: any,
 *   affected?: string[],
 *   compact?: boolean
 * }} props
 */
export function FindingItem({ finding, plan, report, affected = [], compact = false }) {
  return (
    <article className={`finding-item ${finding.severity} ${compact ? "compact" : ""}`}>
      <div>
        <span>{finding.severity}</span>
        <h3>{finding.title}</h3>
        {finding.platformLimit && <PlatformLimitTag finding={finding} />}
      </div>
      <FindingDetails affected={affected} finding={finding} plan={plan} compact={compact} report={report} />
    </article>
  );
}

export function PageProof({ page }) {
  const facts = page.rendered || {};
  const staticFacts = page.static || {};
  return (
    <article className="page-proof">
      <p className="beta-eyebrow">Raw HTML vs loaded page</p>
      <h3>{page.url}</h3>
      <dl>
        <div>
          <dt>Status</dt>
          <dd>
            {page.status || "unknown"} {page.redirected ? <>· redirects to {facts.finalUrl || page.finalUrl}</> : ""}
          </dd>
        </div>
        <div>
          <dt>Title</dt>
          <dd>{facts.title || "missing"}</dd>
        </div>
        <div>
          <dt>H1</dt>
          <dd>{facts.h1s?.join(" | ") || "missing"}</dd>
        </div>
        <div>
          <dt>Words</dt>
          <dd>
            {`${Number.isFinite(staticFacts.wordCount) ? formatCount(staticFacts.wordCount) : "unknown"} in HTML → ${Number.isFinite(facts.wordCount) ? formatCount(facts.wordCount) : "unknown"} after load`}
          </dd>
        </div>
        <div>
          <dt>Internal links</dt>
          <dd>
            {staticFacts.internalLinks?.length ?? 0} in HTML → {facts.internalLinks?.length ?? 0} after load
          </dd>
        </div>
        <div>
          <dt>Broken links</dt>
          <dd>{page.linkChecks?.filter((check) => !check.ok || !check.status || check.status >= 400).length ?? 0}</dd>
        </div>
        <div>
          <dt>Broken images</dt>
          <dd>{page.imageChecks?.filter((check) => !check.ok || !check.status || check.status >= 400).length ?? 0}</dd>
        </div>
        <div>
          <dt>Load time</dt>
          <dd>
            {formatLoadMs(facts.loadDurationMs)}
            {facts.loadSettled === false ? " · still loading when measured" : ""}
          </dd>
        </div>
        <div>
          <dt>Schema</dt>
          <dd>{facts.schemaTypes?.join(", ") || "none"}</dd>
        </div>
      </dl>
    </article>
  );
}
