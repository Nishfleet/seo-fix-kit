import { findingFixPrompt } from "../../../shared/ai-fix-prompt.js";
import { issueSlugFor } from "../../../shared/issue-match.js";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { SearchValue } from "./ScoreGain.jsx";
import { findingAnchor, formatLoadMs } from "../../lib/format.js";
import { Suspense, lazy } from "react";
import { TableExport } from "../../components/TableExport.jsx";

const IgnoreIssueControl = lazy(() =>
  import("./IgnoreIssue.jsx").then((module) => ({ default: module.IgnoreIssueControl }))
);

const BusinessSizeQuestion = lazy(() => import("./BusinessSizeQuestion.jsx"));

const PlatformLimitTag = ({ finding }) => (
  <small className="finding-row-tag platform-limit" title={finding.platformLimit.reason}>
    Safe to ignore on {finding.platformLimit.platform}
  </small>
);

const FindingDetails = ({ finding, plan, compact, report, affected = [] }) => (
  <>
    {!compact && <p className="finding-why">{finding.why}</p>}
    <section className="finding-fix" aria-label="The fix">
      <h4>The fix</h4>
      <p>{finding.fix}</p>
      {finding.snippet && <CodeBlock code={finding.snippet} />}
    </section>
    {finding.question === "eaa-business-size" && report?.url && !report.teaser && (
      <Suspense fallback={null}>
        <BusinessSizeQuestion siteUrl={report.url} />
      </Suspense>
    )}
    {report && (
      <div className="finding-actions">
        <CopyButton className="app-button" label="Copy AI fix prompt" value={findingFixPrompt(finding, report, plan)} />
        <small>Paste into ChatGPT, Claude, Cursor or Lovable.</small>
      </div>
    )}
    <details className="finding-more" open={compact || undefined}>
      <summary>What we saw{affected.length > 1 ? `, ${affected.length} pages` : ""} and more</summary>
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

/** @param {{
 *   finding: any,
 *   plan?: any,
 *   affected?: string[],
 *   title?: string,
 *   area?: string,
 *   number?: number,
 *   selected?: boolean,
 *   onOpen: () => void
 * }} props
 */
export function ProblemRow({
  finding,
  plan,
  affected = [],
  title = "",
  area = "",
  number = 0,
  selected = false,
  onOpen
}) {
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
        {plan?.scoreGain > 0 && (
          <strong className="finding-row-gain" title={`About +${plan.scoreGain} points once fixed`}>
            +{plan.scoreGain}
          </strong>
        )}
      </button>
    </li>
  );
}

/** @param {{
 *   finding: any,
 *   plan?: any,
 *   report: any,
 *   affected?: string[],
 *   area?: string,
 *   number?: number
 * }} props
 */
export function ProblemBody({ finding, plan, report, affected = [], area = "", number = 0 }) {
  return (
    <>
      <p className="problem-panel-meta">
        {[number > 0 ? `Fix ${number}` : "", severityLabel(finding.severity), area, whereLabel(finding, affected)]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {plan?.scoreGain > 0 && (
        <p className="problem-panel-gain">
          About <strong>+{plan.scoreGain} points</strong> once fixed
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
            {staticFacts.wordCount ?? "unknown"} in HTML → {facts.wordCount ?? "unknown"} after load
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

function inlinksLabel(page) {
  if (page.inlinks == null) return "–";
  return page.contentInlinks == null ? `${page.inlinks}` : `${page.inlinks} · ${page.contentInlinks} in text`;
}

function inlinksTitle(page) {
  if (page.inlinks == null) return "";
  return page.contentInlinks == null
    ? `${page.inlinks} pages link here`
    : `${page.inlinks} pages link here, ${page.contentInlinks} from their main text rather than menus or footers`;
}

function indexableLabel(page) {
  if (page.indexable === true) return "Yes";
  if (page.indexable === false) return `No: ${page.indexabilityReasons?.[0] || "blocked"}`;
  return "–";
}

function pageLoadLabel(page) {
  if (page.rendered === false)
    return `HTML only${page.responseTimeMs ? ` · ${formatLoadMs(page.responseTimeMs)}` : ""}`;
  return `${formatLoadMs(page.loadDurationMs)}${page.loadSettled === false ? " · timed out" : ""}`;
}

export function PageSummaryTable({ pages }) {
  if (!pages?.length) return <p className="quiet-note">No page details were saved for this audit.</p>;
  return (
    <>
      <TableExport
        filename="crawled-pages"
        label="crawled pages"
        rows={[
          [
            "Page",
            "Score",
            "Indexable",
            "Link score",
            "Inlinks",
            "Inlinks from page text",
            "Critical",
            "Warnings",
            "Notices",
            "H1",
            "Words",
            "Internal links",
            "Broken links",
            "Broken images",
            "Load (ms)",
            "Rendered",
            "Schema"
          ],
          ...pages.map((page) => [
            page.url,
            page.score,
            indexableLabel(page),
            page.linkScore,
            page.inlinks ?? "",
            page.contentInlinks ?? "",
            page.critical,
            page.warnings,
            page.notices,
            page.h1,
            page.wordCount,
            page.internalLinks,
            page.brokenLinks || 0,
            page.brokenImages || 0,
            page.rendered === false ? page.responseTimeMs : page.loadDurationMs,
            page.rendered === false ? "No" : "Yes",
            (page.schemaTypes || []).join("; ")
          ])
        ]}
      />
      <div className="page-table" role="table" aria-label="Crawled pages">
        <div className="page-table-row page-table-head" role="row">
          <span>Page</span>
          <span>Score</span>
          <span>Indexable</span>
          <span>Link score</span>
          <span>Inlinks</span>
          <span>Issues</span>
          <span>H1</span>
          <span>Words</span>
          <span>Links</span>
          <span>Broken</span>
          <span>Load</span>
          <span>Schema</span>
        </div>
        {pages.map((page) => (
          <div className="page-table-row" role="row" key={page.url}>
            <span title={page.url}>{page.path || new URL(page.url).pathname || "/"}</span>
            <strong>{page.score}</strong>
            <span className="page-indexable">{indexableLabel(page)}</span>
            <span>{page.linkScore ?? "–"}</span>
            <span title={inlinksTitle(page)}>{inlinksLabel(page)}</span>
            <span>{page.critical + page.warnings + page.notices}</span>
            <span>{page.h1 || "missing"}</span>
            <span>{page.wordCount}</span>
            <span>{page.internalLinks}</span>
            <span>{(page.brokenLinks || 0) + (page.brokenImages || 0)}</span>
            <span>{pageLoadLabel(page)}</span>
            <span>{page.schemaTypes?.join(", ") || "none"}</span>
          </div>
        ))}
      </div>
      <div className="page-card-list" aria-label="Crawled pages mobile summary">
        {pages.map((page) => (
          <article className="page-summary-card" key={`card-${page.url}`}>
            <div>
              <span>{page.path || new URL(page.url).pathname || "/"}</span>
              <strong>{page.score}/100</strong>
            </div>
            <dl>
              <div>
                <dt>Indexable</dt>
                <dd>{indexableLabel(page)}</dd>
              </div>
              <div>
                <dt>Link score</dt>
                <dd>{page.linkScore ?? "–"}</dd>
              </div>
              <div>
                <dt>Inlinks</dt>
                <dd>{inlinksLabel(page)}</dd>
              </div>
              <div>
                <dt>Issues</dt>
                <dd>{page.critical + page.warnings + page.notices}</dd>
              </div>
              <div>
                <dt>H1</dt>
                <dd>{page.h1 || "missing"}</dd>
              </div>
              <div>
                <dt>Words</dt>
                <dd>{page.wordCount}</dd>
              </div>
              <div>
                <dt>Links</dt>
                <dd>{page.internalLinks}</dd>
              </div>
              <div>
                <dt>Broken</dt>
                <dd>{(page.brokenLinks || 0) + (page.brokenImages || 0)}</dd>
              </div>
              <div>
                <dt>Load</dt>
                <dd>{pageLoadLabel(page)}</dd>
              </div>
              <div>
                <dt>Schema</dt>
                <dd>{page.schemaTypes?.join(", ") || "none"}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>
    </>
  );
}
