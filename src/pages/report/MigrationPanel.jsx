import "./migration.css";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { redirectExport } from "../../../shared/redirect-export.js";
import { onSite } from "../../../shared/url.js";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Metric } from "../../components/Metric.jsx";
import { formatCount, formatDate } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";
import { useNewLook } from "../../lib/new-look.js";
import StatusMessage from "../../StatusMessage.jsx";
import { reportsPageQuery } from "./report-view-queries.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const CONFIDENCE = { high: "Sure", medium: "Likely", low: "Check", none: "No match" };
const SOURCE_LABELS = {
  crawl: ["crawled page", "crawled pages"],
  search: ["Search Console page", "Search Console pages"],
  links: ["page with backlinks", "pages with backlinks"],
  sitemap: ["sitemap entry", "sitemap entries"],
  archive: ["Wayback Machine capture", "Wayback Machine captures"],
  list: ["pasted address", "pasted addresses"]
};
const EXPORTS = [
  ["csv", "Spreadsheet (CSV)", "redirect-map.csv", "text/csv"],
  ["nginx", "nginx", "redirects.nginx.conf", "text/plain"],
  ["apache", "Apache .htaccess", "redirects.htaccess", "text/plain"],
  ["shopify", "Shopify import (CSV)", "shopify-redirects.csv", "text/csv"],
  ["cloudflare", "Cloudflare bulk redirects (CSV, skips URLs with ?)", "cloudflare-bulk-redirects.csv", "text/csv"],
  ["netlify", "Netlify _redirects", "_redirects", "text/plain"],
  ["vercel", "Vercel vercel.json", "vercel.json", "application/json"],
  ["next", "Next.js next.config.js", "next.config.redirects.js", "text/javascript"]
];

function ExportPicker({ redirects }) {
  const [format, setFormat] = useState(EXPORTS[0][0]);
  const [, label, filename, type] = EXPORTS.find((item) => item[0] === format) || EXPORTS[0];
  return (
    <div className="migration-exports">
      <label>
        <span className="visually-hidden">Format</span>
        <select onChange={(event) => setFormat(event.target.value)} value={format}>
          {EXPORTS.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <BusyButton
        className="app-button-secondary"
        disabled={!redirects.rows.length}
        onClick={() => downloadText(filename, redirectExport(redirects, format), type)}
        type="button"
      >
        Download {label.replace(/ \(CSV\)$/, "")}
      </BusyButton>
    </div>
  );
}

function ShopifyPush({ reportId, store, redirects }) {
  const rows = redirects.rows.filter((row) => row.to && (row.confidence === "high" || row.confidence === "medium"));
  const [state, setState] = useState({ status: "idle", message: "" });
  if (!rows.length) return null;
  async function push() {
    setState({ status: "loading", message: "" });
    const { ok, payload } = await apiRequest(`/api/reports/${encodeURIComponent(reportId)}/migration/shopify`, {
      method: "POST",
      body: {
        connectionId: store.id,
        redirects: rows.slice(0, 500).map((row) => ({ from: row.from, to: redirects.sameSite ? row.to : row.toUrl }))
      }
    });
    if (!ok || !payload.ok) {
      setState({
        status: "error",
        message: apiErrorMessage(payload, "The redirects didn’t reach Shopify. Try again.")
      });
      return;
    }
    setState({
      status: payload.failedCount ? "error" : "done",
      message: payload.failedCount
        ? `${formatCount(payload.created)} added to Shopify. ${formatCount(payload.failedCount)} failed: ${payload.failed[0]?.error || ""}`
        : forCount(
            payload.created,
            `1 redirect added to ${store.label}.`,
            `${formatCount(payload.created)} redirects added to ${store.label}.`
          )
    });
  }
  return (
    <div className="migration-push">
      <BusyButton className="app-button" disabled={state.status === "loading"} onClick={push} type="button">
        {state.status === "loading" ? (
          "Sending to Shopify…"
        ) : (
          <>
            Add {formatCount(Math.min(rows.length, 500))} sure and likely redirects to {store.label}
          </>
        )}
      </BusyButton>
      {state.message && (
        <StatusMessage tone={state.status === "error" ? "error" : "success"}>{state.message}</StatusMessage>
      )}
    </div>
  );
}
const ROWS_SHOWN = 100;

function downloadText(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const hostOf = (value) => {
  try {
    return new URL(value).hostname;
  } catch {
    return value || "";
  }
};

function RedirectTable({ redirects }) {
  const [all, setAll] = useState(false);
  const rows = all ? redirects.rows : redirects.rows.slice(0, ROWS_SHOWN);
  if (!redirects.rows.length)
    return <p className="quiet-note">Every old address is still in place. No redirects needed.</p>;
  return (
    <>
      <div className="search-performance-scroll">
        <table className="search-performance-table migration-table">
          <caption className="visually-hidden">Old addresses and where they should redirect</caption>
          <thead>
            <tr>
              <th scope="col">Old address</th>
              <th scope="col">Redirect to</th>
              <th scope="col">Match</th>
              <th scope="col">Clicks</th>
              <th scope="col">Backlinks</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.from}>
                <th scope="row" translate="no">
                  {row.from}
                </th>
                <td translate="no">{row.to || "–"}</td>
                <td>
                  <span className={`migration-match is-${row.confidence}`}>{CONFIDENCE[row.confidence]}</span>
                  <small className="migration-reason">{row.reason}</small>
                </td>
                <td>{formatCount(row.clicks)}</td>
                <td>{formatCount(row.backlinks)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {redirects.rows.length > ROWS_SHOWN && (
        <button className="app-button-secondary" onClick={() => setAll(!all)} type="button">
          {all ? "Show fewer" : <>Show all {formatCount(redirects.rows.length)}</>}
        </button>
      )}
    </>
  );
}

function DiffList({ diff }) {
  if (!diff.pages.length && !diff.missing.length)
    return <p className="quiet-note">Every matched page kept its title, description, heading, text and markup.</p>;
  return (
    <div className="migration-diff">
      {diff.missing.length > 0 && (
        <details open>
          <summary>
            {formatCount(diff.missing.length)} live {diff.missing.length === 1 ? "page is" : "pages are"} missing on the
            new site
          </summary>
          <ul className="migration-paths" translate="no">
            {diff.missing.slice(0, ROWS_SHOWN).map((item) => (
              <li key={item.path}>
                {item.path} {item.title && <small>{item.title}</small>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {diff.pages.length > 0 && (
        <details open>
          <summary>
            {formatCount(diff.pages.length)} {diff.pages.length === 1 ? "page changed" : "pages changed"}
          </summary>
          <ul className="migration-changes">
            {diff.pages.slice(0, ROWS_SHOWN).map((page) => (
              <li key={page.path}>
                <strong translate="no">
                  {page.from ? (
                    <>
                      {page.from} → {page.path}
                    </>
                  ) : (
                    page.path
                  )}
                </strong>
                <ul>
                  {page.changes.map((change) => (
                    <li className={`is-${change.severity}`} key={change.field}>
                      <span>{change.label}</span>
                      <small>
                        {String(change.before ?? "") || "–"} → {String(change.after ?? "") || "–"}
                      </small>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}
      {diff.added.length > 0 && (
        <details>
          <summary>
            {formatCount(diff.added.length)} new {diff.added.length === 1 ? "page" : "pages"} only on the new site
          </summary>
          <ul className="migration-paths" translate="no">
            {diff.added.slice(0, ROWS_SHOWN).map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Result({ result }) {
  const { redirects, diff } = result;
  const sources = Object.entries(result.sources)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${formatCount(count)} ${forCount(count, SOURCE_LABELS[key][0], SOURCE_LABELS[key][1])}`)
    .join(", ");
  return (
    <div aria-live="polite" className="migration-result">
      <div className="performance-grid">
        <Metric label="Old addresses found" value={formatCount(result.legacyCount)} />
        <Metric label="Matched with confidence" value={formatCount(redirects.counts.high + redirects.counts.medium)} />
        <Metric label="Need a check" value={formatCount(redirects.counts.low)} />
        <Metric
          label="No match, with traffic or links"
          tone={redirects.atRisk ? "warning" : undefined}
          value={formatCount(redirects.atRisk)}
        />
      </div>
      <p className="quiet-note">From {sources}.</p>

      <h3>Redirect map</h3>
      <p className="quiet-note">
        {redirects.sameSite ? (
          "Addresses that moved within the site, with the page each should point to."
        ) : (
          <>
            Every old address and file on {hostOf(result.oldSite.url)}, with the page on {hostOf(result.newSite.url)} it
            should point to.
          </>
        )}{" "}
        Images and files are mapped one to one, as Google’s site-move guide asks. Pages with no match get no rule:
        rebuild them, or let them return 410. Sending them to the homepage counts as a soft 404 in Google.
      </p>
      <ExportPicker redirects={redirects} />
      {result.shopify?.[0] && (
        <ShopifyPush redirects={redirects} reportId={result.oldSite.id} store={result.shopify[0]} />
      )}
      <RedirectTable redirects={redirects} />

      <h3>Before and after, page by page</h3>
      <p className="quiet-note">
        {formatCount(diff.matched)} of {formatCount(diff.livePages)} indexable{" "}
        {forCount(diff.livePages, "page", "pages")} found on the new site
        {diff.moved ? <>, {formatCount(diff.moved)} of them at a new address through the redirect map.</> : "."}
      </p>
      {diff.stagingBlocked && (
        <p className="migration-blocked" role="status">
          The new site blocks search engines on {formatCount(diff.blockedPages)}{" "}
          {forCount(diff.blockedPages, "page", "pages")}. That’s right for staging; remove the noindex or robots block
          on launch day.
        </p>
      )}
      <DiffList diff={diff} />
    </div>
  );
}

export default function MigrationPanel({ reportId, siteUrl }) {
  const checks = useFieldErrors();
  const id = useId();
  const reports = useQuery(reportsPageQuery());
  const choices = (reports.data?.reports || []).filter(
    (item) => item.id !== reportId && item.url && siteUrl && onSite(item.url, siteUrl)
  );
  const [picked, setCompareId] = useState(/** @type {string | null} */ (null));
  const compareId = picked ?? choices.find((item) => hostOf(item.url) !== hostOf(siteUrl))?.id ?? "";
  const [extraUrls, setExtraUrls] = useState("");
  const [state, setState] = useState({ status: "idle", error: "", result: null });
  const newLook = useNewLook();

  async function submit(event) {
    event.preventDefault();
    setState({ status: "loading", error: "", result: null });
    const { ok, payload } = await apiRequest(`/api/reports/${encodeURIComponent(reportId)}/migration`, {
      method: "POST",
      body: { compareReportId: compareId, extraUrls }
    });
    if (!ok || !payload.ok) {
      setState({
        status: "error",
        error: apiErrorMessage(payload, "The comparison didn’t run. Try again."),
        result: null
      });
      return;
    }
    setState({ status: "idle", error: "", result: payload });
  }

  return (
    <section className="log-analysis-panel" aria-labelledby="migration-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Site migration</p>
        <h2 id="migration-heading">Move to a new site without losing traffic</h2>
        <p>
          Audit the new or staging site, then pick its report here. We gather every address of {hostOf(siteUrl)} worth
          keeping, from this crawl, Search Console, backlinks, the sitemaps and the Wayback Machine, match each one to
          its new page, and show what changed on every page before you launch.
        </p>
      </div>
      <form {...checks.formProps} className="content-score-form" onSubmit={(event) => checks.guard(submit)(event)}>
        <label>
          New or staging site
          <select
            {...checks.fieldProps(`${id}-compare`, "New or staging site")}
            disabled={!choices.length}
            onChange={(event) => setCompareId(event.target.value)}
            required
            value={compareId}
          >
            <option disabled value="">
              {choices.length ? "Choose its report" : "No other report of this site yet"}
            </option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {`${hostOf(item.url)}, ${newLook ? shortDate(item.createdAt) : formatDate(item.createdAt)}`}
              </option>
            ))}
          </select>
        </label>
        {checks.errorFor(`${id}-compare`)}
        <label>
          More old addresses, one per line (optional)
          <textarea
            onChange={(event) => setExtraUrls(event.target.value)}
            placeholder="/old-page or a full address"
            rows={3}
            translate="no"
            value={extraUrls}
          />
        </label>
        <BusyButton className="app-button" disabled={state.status === "loading" || !compareId} type="submit">
          {state.status === "loading" ? "Matching the pages…" : "Build the redirect map"}
        </BusyButton>
      </form>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.result && <Result result={state.result} />}
    </section>
  );
}
