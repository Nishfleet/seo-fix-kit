import { Suspense, useState } from "react";
import { lazyRetry } from "../../lib/lazy-retry.js";
import { AUDIT_TEMPLATES } from "../../../shared/agency-constants.js";
import { CRAWL_DEPTH_TIERS, SELF_SERVE_MAX_CRAWL_PAGES } from "../../../shared/crawl-depth.js";
import { RENDERED_CRAWL_TARGETS } from "../../../shared/rendered-crawl-scale.js";
import { GRID_SIZES, GRID_SPACINGS_KM, MAPS_COST_USD, gridCostUsd } from "../../../shared/local-rank-grid.js";
import { formatCount } from "../../lib/format.js";
import { auditAddressError } from "../../../shared/audit-basics.js";
import { BusyButton } from "../../components/BusyButton.jsx";

const CrawlSettingsFields = lazyRetry(() =>
  import("./CrawlSettingsFields.jsx").then((module) => ({ default: module.CrawlSettingsFields }))
);

const AUDIT_SCOPES = [
  ["", "Any site", ""],
  ...Object.entries(AUDIT_TEMPLATES).map(([key, item]) => [key, item.label, String(item.maxPages)])
];

function AuditMore({ newLook, children }) {
  if (newLook)
    return (
      <details className="audit-more">
        <summary>More options</summary>
        <div className="audit-more-body">{children}</div>
      </details>
    );
  return (
    <details className="advanced-inputs">
      <summary>More options</summary>
      {children}
    </details>
  );
}

export default function AuditForm({ busy, fields, formRef, newLook, onSubmit, status }) {
  const {
    targetUrl,
    maxPages,
    template,
    renderedCrawlTarget,
    competitorUrls,
    backlinkRows,
    keywordRows,
    extractionRules,
    crawlForm,
    localBusinessName,
    localPhone,
    localAddress,
    googleBusinessProfileUrl,
    localKeywords,
    gridSize,
    gridSpacingKm,
    localCitations,
    setTargetUrl,
    setMaxPages,
    setTemplate,
    setRenderedCrawlTarget,
    setCompetitorUrls,
    setBacklinkRows,
    setKeywordRows,
    setExtractionRules,
    setCrawlForm,
    setLocalBusinessName,
    setLocalPhone,
    setLocalAddress,
    setGoogleBusinessProfileUrl,
    setLocalKeywords,
    setGridSize,
    setGridSpacingKm,
    setLocalCitations
  } = fields;
  const [urlError, setUrlError] = useState("");
  const submit = (event) => {
    const error = !newLook
      ? ""
      : targetUrl.trim()
        ? auditAddressError(targetUrl)
        : "Enter a page or site URL, like example.com.";
    setUrlError(error);
    if (error) {
      event.preventDefault();
      document.getElementById("audit-url")?.focus();
      return;
    }
    onSubmit(event);
  };
  const fold = (title, children) =>
    newLook ? (
      <details className="audit-fold">
        <summary>{title}</summary>
        <div className="audit-fold-body">{children}</div>
      </details>
    ) : (
      children
    );
  const auditBasics = (
    <div className="audit-options">
      <div>
        <label htmlFor="crawl-depth">How many pages</label>
        <select id="crawl-depth" onChange={(event) => setMaxPages(event.target.value)} value={maxPages}>
          {CRAWL_DEPTH_TIERS.map((tier) => (
            <option
              key={tier.id}
              value={tier.pages}
            >{`${tier.label} (${formatCount(tier.pages)} ${tier.pages === 1 ? "page" : "pages"})`}</option>
          ))}
        </select>
        <p className="field-note">{`Up to ${formatCount(SELF_SERVE_MAX_CRAWL_PAGES)} pages per audit.`}</p>
      </div>
      <div>
        <label htmlFor="audit-template">Audit scope</label>
        <select
          id="audit-template"
          onChange={(event) => {
            const scope = AUDIT_SCOPES.find(([key]) => key === event.target.value);
            setTemplate(event.target.value);
            if (scope?.[2]) setMaxPages(scope[2]);
          }}
          value={template}
        >
          {AUDIT_SCOPES.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
  return (
    <form className="audit-form" hidden={busy} noValidate={newLook} onSubmit={submit} ref={formRef}>
      <label htmlFor="audit-url">Page or site URL</label>
      <div className="audit-row">
        <div className="audit-field">
          <input
            autoCapitalize="none"
            autoComplete="url"
            id="audit-url"
            inputMode="url"
            aria-describedby={urlError ? "audit-url-error" : undefined}
            aria-invalid={Boolean(urlError) || undefined}
            onChange={(event) => {
              setTargetUrl(event.target.value);
              if (urlError && event.target.value.trim() && !auditAddressError(event.target.value)) setUrlError("");
            }}
            placeholder="https://example.com"
            required
            spellCheck={false}
            type="text"
            value={targetUrl}
          />
          {urlError && (
            <p className="audit-url-error" id="audit-url-error" role="alert">
              {urlError}
            </p>
          )}
        </div>
        <BusyButton disabled={status === "loading" || status === "done"} type="submit">
          {status === "loading" ? "Running…" : newLook ? "Run an audit" : "Run audit"}
        </BusyButton>
      </div>
      {newLook && auditBasics}
      <AuditMore newLook={newLook}>
        {!newLook && auditBasics}
        {fold(
          "Very large sites",
          <>
            <label htmlFor="rendered-crawl-target">Very large sites (early access)</label>
            <select
              id="rendered-crawl-target"
              onChange={(event) => setRenderedCrawlTarget(event.target.value)}
              value={renderedCrawlTarget}
            >
              <option value="0">Off</option>
              {RENDERED_CRAWL_TARGETS.slice(1).map((tier) => (
                <option
                  key={tier.id}
                  value={tier.pages}
                >{`${tier.label} (${formatCount(tier.pages)} ${tier.pages === 1 ? "page" : "pages"})`}</option>
              ))}
            </select>
            <p className="field-note">
              Big crawls run in batches in the background and can take days to weeks. The report shows how many pages
              are done so far.
            </p>
          </>
        )}
        {fold(
          "Competitor URLs",
          <>
            <label htmlFor="competitor-urls">Competitor URLs (one per line)</label>
            <textarea
              id="competitor-urls"
              onChange={(event) => setCompetitorUrls(event.target.value)}
              placeholder="https://competitor.com"
              rows={3}
              value={competitorUrls}
            />
          </>
        )}
        {fold(
          "Custom extraction",
          <>
            <label htmlFor="extraction-rules">Custom extraction (one rule per line)</label>
            <textarea
              id="extraction-rules"
              onChange={(event) => setExtractionRules(event.target.value)}
              placeholder={"Price | .price\nSKU | [itemprop=sku] @content\nAnalytics ID | /G-[A-Z0-9]+/"}
              rows={3}
              value={extractionRules}
            />
            <p className="field-note">
              Pull anything from every page: a CSS selector for the text, add @attribute for an attribute, or a /regex/
              on the page HTML. Up to 10 rules. Results show in the report and download as extraction.csv.
            </p>
          </>
        )}
        {fold(
          "Crawl settings",
          <>
            <Suspense fallback={null}>
              <CrawlSettingsFields onChange={setCrawlForm} value={crawlForm} />
            </Suspense>
          </>
        )}
        {fold(
          "Backlinks",
          <>
            <label htmlFor="backlink-rows">Backlinks (CSV rows)</label>
            <textarea
              id="backlink-rows"
              onChange={(event) => setBacklinkRows(event.target.value)}
              placeholder="https://source.com/page,https://example.com/page,anchor text"
              rows={4}
              value={backlinkRows}
            />
          </>
        )}
        {fold(
          "Keywords",
          <>
            <label htmlFor="keyword-rows">Keywords (CSV rows)</label>
            <textarea
              id="keyword-rows"
              onChange={(event) => setKeywordRows(event.target.value)}
              placeholder="query,page,clicks,impressions,ctr,position,previous_clicks,previous_position&#10;Or just a target keyword and its page: blue widgets,https://example.com/widgets"
              rows={4}
              value={keywordRows}
            />
          </>
        )}
        {fold(
          "Local SEO",
          <>
            <div className="local-seo-fields">
              <label htmlFor="local-business-name">Business name</label>
              <input
                id="local-business-name"
                onChange={(event) => setLocalBusinessName(event.target.value)}
                placeholder="Bright Dental Austin"
                type="text"
                value={localBusinessName}
              />
              <label htmlFor="local-phone">Phone</label>
              <input
                id="local-phone"
                onChange={(event) => setLocalPhone(event.target.value)}
                placeholder="+1 512 555 0199"
                type="tel"
                value={localPhone}
              />
              <label htmlFor="local-address">Address</label>
              <textarea
                id="local-address"
                onChange={(event) => setLocalAddress(event.target.value)}
                placeholder="123 Main St, Austin, TX 78701"
                rows={2}
                value={localAddress}
              />
              <label htmlFor="google-business-profile-url">Google Business Profile</label>
              <input
                id="google-business-profile-url"
                inputMode="url"
                onChange={(event) => setGoogleBusinessProfileUrl(event.target.value)}
                placeholder="https://maps.google.com/?cid=..."
                type="url"
                value={googleBusinessProfileUrl}
              />
              <label htmlFor="local-keywords">Local keywords</label>
              <textarea
                id="local-keywords"
                onChange={(event) => setLocalKeywords(event.target.value)}
                placeholder="dentist Austin"
                rows={3}
                value={localKeywords}
              />
              <div className="local-grid-setting">
                <div>
                  <label htmlFor="local-grid-size">Maps grid</label>
                  <select id="local-grid-size" onChange={(event) => setGridSize(event.target.value)} value={gridSize}>
                    {GRID_SIZES.map((size) => (
                      <option key={size} value={size}>{`${size} × ${size} points`}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="local-grid-spacing">Distance between points</label>
                  <select
                    id="local-grid-spacing"
                    onChange={(event) => setGridSpacingKm(event.target.value)}
                    value={gridSpacingKm}
                  >
                    {GRID_SPACINGS_KM.map((km) => (
                      <option key={km} value={km}>{`${km} km`}</option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="field-note">{`${Number(gridSize) ** 2} Maps searches per keyword, about $${gridCostUsd(Number(gridSize), 1, MAPS_COST_USD).toFixed(2)} each from your plan’s monthly Google data allowance. Covers ${((Number(gridSize) - 1) * Number(gridSpacingKm)).toFixed(1)} km across.`}</p>
              <label htmlFor="local-citations">Directory listings (CSV rows)</label>
              <textarea
                id="local-citations"
                onChange={(event) => setLocalCitations(event.target.value)}
                placeholder="https://directory.com/profile,Bright Dental Austin,+1 512 555 0199,123 Main St Austin TX"
                rows={3}
                value={localCitations}
              />
            </div>
          </>
        )}
      </AuditMore>
    </form>
  );
}
