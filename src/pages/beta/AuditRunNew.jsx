import { Link } from "../../lib/router.jsx";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { normalizeUrl } from "../../../shared/audit-basics.js";
import { auditJobDetail } from "../../lib/labels.js";
import { TONES, crawlMapSections, pagesOf } from "../../lib/crawl-map.js";
import "./audit-run-new.css";

const MOST_SQUARES = 500;

const plural = (count, word) => `${count.toLocaleString()} ${word}${count === 1 ? "" : "s"}`;

/** @param {string} target the address as typed, with or without https:// @returns {string} its host, or "" */
function typedHost(target) {
  try {
    return new URL(normalizeUrl(target)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const TONE_ORDER = TONES.map(([key]) => key);

function finishedTones(report) {
  const tones = crawlMapSections(pagesOf(report)).flatMap((section) => section.pages.map((page) => page.tone));
  return tones.sort((a, b) => TONE_ORDER.indexOf(a) - TONE_ORDER.indexOf(b));
}

function Squares({ done, total, tones = null }) {
  if (total > MOST_SQUARES) {
    return (
      <span className="ar-bar" aria-hidden="true">
        <span className="ar-bar-fill" style={{ width: `${Math.min(100, (done / total) * 100)}%` }} />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="ar-squares">
      {tones
        ? tones.map((tone, index) => <span className={`ar-square ar-tone-${tone}`} key={index} />)
        : Array.from({ length: total }, (_, index) => (
            <span
              className={index < done ? "ar-square ar-done" : index === done ? "ar-square ar-now" : "ar-square"}
              key={index}
            />
          ))}
    </span>
  );
}

function Progress({ job, message, host, titleRef = undefined }) {
  const total = Math.max(1, Number(job?.maxPages || 10));
  const done = Math.min(total, Number(job?.pagesDone || 0));
  const critical = Number(job?.criticalSoFar || 0);
  const warnings = Number(job?.warningsSoFar || 0);
  const started = job?.status === "running" && done > 0;
  const line = started
    ? `${done.toLocaleString()} of up to ${plural(total, "page")} checked`
    : job
      ? auditJobDetail(job)
      : message || "Starting…";
  return (
    <div className="ar-run">
      <div className="ar-head">
        <h3 className="ar-title" ref={titleRef} tabIndex={titleRef ? -1 : undefined}>
          {`Checking ${host}`}
        </h3>
        <p className="ar-line">{line}</p>
      </div>
      <div
        aria-label={`Pages checked on ${host}`}
        aria-valuemax={total}
        aria-valuemin={0}
        aria-valuenow={done}
        aria-valuetext={line}
        className="ar-map"
        role="progressbar"
      >
        <Squares done={started ? done : 0} total={total} />
      </div>
      <p className="ar-found">
        {critical || warnings ? (
          <>
            So far: {critical > 0 && <span className="ar-bad">{plural(critical, "critical problem")}</span>}
            {critical > 0 && warnings > 0 && " · "}
            {warnings > 0 && plural(warnings, "warning")}
          </>
        ) : (
          "Problems show here as they’re found."
        )}
      </p>
      <p className="ar-leave">
        You can leave this page. The report will be in <Link to="/beta/reports">Reports</Link> when it’s done.
      </p>
    </div>
  );
}

function Failed({ host, message, refusal, onRetry, onEdit, titleRef }) {
  const title =
    refusal === "unstarted"
      ? "This audit didn’t start"
      : refusal
        ? "We couldn’t check on this audit"
        : `The audit of ${host} didn’t finish`;
  return (
    <div className="ar-failed" role="alert">
      <h3 className="ar-title" ref={titleRef} tabIndex={-1}>
        <span aria-hidden="true" className="ar-warn">
          !
        </span>
        {title}
      </h3>
      <p className="ar-reason">{message || "Something went wrong while checking the site."}</p>
      {!refusal && (
        <ul className="ar-tips">
          <li>Open the address in a browser to check it loads.</li>
          <li>If the site blocks automated browsers, allow SEO Fix Kit or try one page.</li>
        </ul>
      )}
      <div className="ar-actions">
        <button className="app-button app-button-secondary" onClick={onRetry} type="button">
          Try again
        </button>
        <button className="app-button app-button-secondary" onClick={onEdit} type="button">
          Change the address
        </button>
      </div>
    </div>
  );
}

function Finished({ job, host, titleRef }) {
  const tones = job?.report ? finishedTones(job.report) : [];
  const total = Math.max(1, tones.length || Number(job?.pagesDone || job?.maxPages || 1));
  const path = job?.reportPath || (job?.reportId ? `/beta/reports/${encodeURIComponent(job.reportId)}` : "");
  return (
    <div className="ar-run" role="status">
      <div className="ar-head">
        <h3 className="ar-title" ref={titleRef} tabIndex={-1}>
          <span aria-hidden="true" className="ar-tick">
            ✓
          </span>
          {`${host} is checked`}
        </h3>
        <p className="ar-line">
          {plural(total, "page")} checked. Opening the report…
          {path && (
            <>
              {" "}
              <Link to={path}>Open it now</Link>
            </>
          )}
        </p>
      </div>
      <div className="ar-map">
        <Squares done={total} tones={tones.length && tones.length <= MOST_SQUARES ? tones : null} total={total} />
      </div>
    </div>
  );
}

/** @param {{ status: string, job: any, message: string, refusal: string, target: string, onRetry: () => void, onEdit: () => void,
 *   origin: { current: HTMLElement | null } }} props the form that started the audit is the origin: while focus was
 *   in it or was lost, each new state's heading takes focus */
export default function AuditRunNew({ status, job, message, refusal, target, onRetry, onEdit, origin }) {
  const host = job?.targetHost || typedHost(target) || "your site";
  const title = useFocusResult(status, origin);
  return (
    <div aria-live="polite" className="ar">
      {status === "loading" && <Progress host={host} job={job} message={message} titleRef={title} />}
      {status === "error" && (
        <Failed host={host} message={message} onEdit={onEdit} onRetry={onRetry} refusal={refusal} titleRef={title} />
      )}
      {status === "done" && (
        <div className="ar-swap">
          <Finished host={host} job={job} titleRef={title} />
          <div aria-hidden="true" className="ar-held" inert>
            <Progress host={host} job={job} message={message} />
          </div>
        </div>
      )}
    </div>
  );
}
