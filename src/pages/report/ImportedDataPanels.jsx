import { lazy, Suspense } from "react";
import { Metric } from "../../components/Metric.jsx";
import { formatCount, formatPercent, formatPosition, safeHostnameLabel } from "../../lib/format.js";
import { TableExport } from "../../components/TableExport.jsx";
import { newLookOn } from "../../lib/new-look.js";
import { shortDate } from "../../lib/look-date.js";
import { forCount } from "../../../shared/for-count.js";
import { useViewFilter } from "../../lib/use-view-filter.js";

/** @param {{ startDate: string, endDate: string }} range */
const rangeLabel = (range) =>
  newLookOn()
    ? `${shortDate(range.startDate)} – ${shortDate(range.endDate)}`
    : `${range.startDate} to ${range.endDate}`;

export function CompetitorBenchmarkPanel({ benchmark }) {
  const summary = benchmark.summary || {};
  const target = benchmark.target || {};
  const competitors = benchmark.competitors || [];
  const repairs = benchmark.repairOpportunities || [];

  return (
    <section className="competitor-benchmark-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">Competitor benchmark</p>
        <h2>
          {summary.scoreGapToBest > 0 ? (
            <>
              {summary.bestCompetitorHost} scores {summary.scoreGapToBest}{" "}
              {forCount(summary.scoreGapToBest, "point", "points")} higher
            </>
          ) : (
            "You match or beat every competitor checked"
          )}
        </h2>
        <p>Compares homepages, checked once. This is not backlink, search volume or rank-tracking data.</p>
      </div>

      <div className="benchmark-metrics" aria-label="Competitor benchmark summary">
        <Metric
          label="Your rank"
          value={`${summary.targetRank || 1}/${summary.totalSitesRanked || competitors.length + 1}`}
        />
        <Metric label="Your score" value={target.score || 0} />
        <Metric label="Best competitor" value={summary.bestCompetitorScore || 0} />
        <Metric label="Competitor average" value={summary.competitorAverageScore || 0} />
        <Metric label="Gaps to fix" value={repairs.length} />
      </div>

      <TableExport
        filename="competitor-benchmark"
        label="competitor benchmark"
        rows={[
          ["Site", "Role", "Score", "Problems found", "Avoids"],
          [target.host || safeHostnameLabel(target.url), "You", target.score || 0, target.issueCount, ""],
          ...competitors.map((site) => [
            site.host || safeHostnameLabel(site.url),
            "Competitor",
            site.score || 0,
            site.issueCount || 0,
            (site.strengths || []).join("; ")
          ])
        ]}
      />
      <div className="benchmark-grid">
        <article className="benchmark-site benchmark-target">
          <div>
            <span>Your site</span>
            <strong>{target.host || safeHostnameLabel(target.url)}</strong>
          </div>
          <b>{target.score || 0}/100</b>
        </article>
        {competitors.map((site) => (
          <article className="benchmark-site" key={site.url}>
            <div>
              <span>Competitor</span>
              <strong>{site.host || safeHostnameLabel(site.url)}</strong>
              <small>
                {site.strengths?.length ? (
                  <>Avoids: {site.strengths.slice(0, 3).join(", ")}</>
                ) : (
                  <>
                    {site.issueCount || 0} {forCount(site.issueCount, "problem", "problems")} found
                  </>
                )}
              </small>
            </div>
            <b>{site.score || 0}/100</b>
          </article>
        ))}
      </div>

      <TableExport
        filename="competitor-gaps"
        label="gaps to fix"
        rows={[
          ["Priority", "Severity", "Gap", "Proof", "Effort", "Work type"],
          ...repairs.map((repair) => [
            repair.priority,
            repair.severity,
            repair.title,
            repair.proof,
            repair.estimatedEffort,
            repair.workType
          ])
        ]}
      />
      <div className="benchmark-repairs">
        {repairs.slice(0, 5).map((repair) => (
          <article className="benchmark-repair" key={`${repair.priority}-${repair.title}`}>
            <span>{repair.severity}</span>
            <strong>{repair.title}</strong>
            <p>{repair.proof}</p>
            <small>
              {repair.estimatedEffort || "15-30 min"} · {repair.workType || "review"}
            </small>
          </article>
        ))}
        {!repairs.length && <p className="quiet-note">No gaps found against these competitors.</p>}
      </div>
    </section>
  );
}

const importDay = (iso) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const names = (items, more) =>
  items.length ? `${items.join(", ")}${more > items.length ? ` and ${more - items.length} more` : ""}` : "";

function BacklinkImportChange({ history }) {
  if (!history) return null;
  return (
    <div className="import-change" aria-label="Change since your last import">
      <h3>Since your import on {importDay(history.previousImportedAt)}</h3>
      <p>
        {history.newCount || history.lostCount ? (
          <>
            {history.newCount} new linking {history.newCount === 1 ? "site" : "sites"}, {history.lostCount} no longer in
            your export ({history.previousDomains} to {history.domains} {forCount(history.domains, "site", "sites")}).
          </>
        ) : (
          <>
            The same {history.domains} linking {forCount(history.domains, "site", "sites")} as last time.
          </>
        )}
      </p>
      {history.newCount > 0 && <p className="field-note">New: {names(history.newDomains, history.newCount)}.</p>}
      {history.lostCount > 0 && <p className="field-note">Gone: {names(history.lostDomains, history.lostCount)}.</p>}
    </div>
  );
}

function KeywordImportChange({ history }) {
  if (!history) return null;
  const move = (row) => `${row.query} (${row.from} → ${row.to})`;
  return (
    <div className="import-change" aria-label="Change since your last import">
      <h3>Since your import on {importDay(history.previousImportedAt)}</h3>
      <p>
        Clicks {formatCount(history.previousClicks)} → {formatCount(history.clicks)}. {history.newCount} new{" "}
        {history.newCount === 1 ? "keyword" : "keywords"}, {history.lostCount} gone, {history.improved.length} up and{" "}
        {history.declined.length} down 3 or more places.
      </p>
      {history.improved.length > 0 && <p className="field-note">Up: {history.improved.map(move).join(", ")}.</p>}
      {history.declined.length > 0 && <p className="field-note">Down: {history.declined.map(move).join(", ")}.</p>}
      {history.newCount > 0 && <p className="field-note">New: {names(history.newQueries, history.newCount)}.</p>}
      {history.lostCount > 0 && <p className="field-note">Gone: {names(history.lostQueries, history.lostCount)}.</p>}
    </div>
  );
}

export function BacklinkAuditPanel({ audit, history = null }) {
  const summary = audit.summary || {};
  const rows = audit.rows || [];
  const repairs = audit.repairOpportunities || [];
  const fromBing = audit.source === "bing-webmaster";

  return (
    <section className="backlink-audit-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">
          {fromBing ? "Backlinks from your Bing Webmaster Tools" : "Backlinks you imported"}
        </p>
        <h2>
          {summary.repairOpportunityCount ? (
            <>
              {summary.repairOpportunityCount} backlink {summary.repairOpportunityCount === 1 ? "problem" : "problems"}{" "}
              to fix
            </>
          ) : fromBing ? (
            "No problems with your backlinks"
          ) : (
            "No problems with your imported backlinks"
          )}
        </h2>
        <p>
          {fromBing
            ? "We pulled the links Bing has found to your most-linked pages, loaded each linking page and checked the link is still there."
            : "We load each linking page you imported and check the link is still there. We don’t find new backlinks for you."}
        </p>
      </div>
      <BacklinkImportChange history={history} />

      <div className="backlink-metrics" aria-label="Backlink audit summary">
        <Metric label={fromBing ? "From Bing" : "Imported"} value={summary.imported || rows.length} />
        <Metric label="Live" value={summary.live || 0} />
        <Metric label="Lost" value={summary.lost || 0} />
        <Metric label="Risky" value={summary.toxicRisk || 0} />
        <Metric label="Broken" value={summary.brokenTargets || 0} />
      </div>
      {audit.anchorMix?.total > 0 && (
        <p className="quiet-note backlink-anchor-mix">
          Link text on live links: brand {audit.anchorMix.shares.brand}%, URL {audit.anchorMix.shares.url}%,{" "}
          {audit.anchorMix.keywordsKnown ? `target keyword ${audit.anchorMix.shares.exact}%, ` : ""}other{" "}
          {audit.anchorMix.shares.other}%.
        </p>
      )}
      {summary.assetLinksFiltered > 0 && (
        <p className="quiet-note">
          {summary.assetLinksFiltered} {forCount(summary.assetLinksFiltered, "link", "links")} to images, scripts or CDN
          hosts {forCount(summary.assetLinksFiltered, "was left out. It is a file", "were left out. They are files")}{" "}
          your pages embed, not backlinks, and tools that count {forCount(summary.assetLinksFiltered, "it", "them")}{" "}
          inflate the total.
        </p>
      )}

      <PriorityRepair className="backlink-priority" repair={repairs[0]} workType="review" />

      <TableExport
        filename="backlinks"
        label="backlinks"
        rows={[
          [
            "Linking page",
            "Target page",
            "Status",
            "Anchor text",
            "Rel",
            "Linking page HTTP",
            "Target HTTP",
            "Risk signals",
            "Proof"
          ],
          ...rows.map((row) => [
            row.sourceUrl,
            row.targetUrl,
            row.live ? "Live" : row.lostReason ? `Lost (${row.lostReason})` : "Lost",
            row.discoveredAnchorText || row.anchorText,
            row.rel,
            row.sourceStatus,
            row.targetStatus,
            (row.riskySignals || []).join("; "),
            row.proof
          ])
        ]}
      />
      <div className="backlink-grid">
        {rows.slice(0, 6).map((row) => (
          <article
            className={`backlink-row ${row.live ? "is-live" : "is-lost"}`}
            key={row.id || `${row.sourceUrl}-${row.targetUrl}`}
          >
            <div>
              <span>{row.live ? "Live" : "Lost"}</span>
              <strong>{safeHostnameLabel(row.sourceUrl)}</strong>
              <small>{row.discoveredAnchorText || row.anchorText || "No anchor text"}</small>
            </div>
            <p>{row.proof}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function LocalSeoAuditPanel({ audit }) {
  const summary = audit.summary || {};
  const repairs = audit.repairOpportunities || [];
  const citations = audit.citationRows || [];
  const keywords = audit.keywordChecks || [];

  return (
    <section className="local-seo-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">Local SEO</p>
        <h2>
          {summary.repairOpportunityCount ? (
            <>
              {summary.repairOpportunityCount} local SEO {summary.repairOpportunityCount === 1 ? "problem" : "problems"}{" "}
              to fix
            </>
          ) : (
            "Local SEO checks passed for the details you entered"
          )}
        </h2>
        <p>
          Checks your business name, address and phone (NAP) on your site and listings, plus local schema, your Google
          Business Profile link and local keywords.
        </p>
      </div>

      <div className="local-seo-metrics" aria-label="Local SEO audit summary">
        <Metric label="NAP found" value={`${summary.napFieldsFoundOnSite || 0}/${summary.napFieldsSupplied || 0}`} />
        <Metric label="Local schema" value={summary.localSchemaFound ? "Yes" : "No"} />
        <Metric label="Google profile link" value={summary.googleBusinessProfileLinked ? "Yes" : "No"} />
        <Metric label="Listings" value={`${summary.citationRowsPassed || 0}/${summary.citationRowsChecked || 0}`} />
        <Metric label="Keywords" value={`${summary.localKeywordsCovered || 0}/${summary.localKeywordsChecked || 0}`} />
      </div>

      <PriorityRepair className="local-seo-priority" repair={repairs[0]} workType="review" />

      <TableExport
        filename="local-seo-checks"
        label="local SEO checks"
        rows={[
          ["Check", "Item", "Result", "Detail", "Proof"],
          ...citations.map((row) => [
            "Listing",
            row.sourceUrl,
            row.ok ? "Consistent" : "Mismatch",
            row.mismatches?.length ? `Missing ${row.mismatches.join(", ")}` : "",
            row.proof
          ]),
          ...keywords.map((item) => [
            "Keyword",
            item.keyword,
            item.found ? "Covered" : "Missing",
            (item.pages || []).map((page) => page.label).join("; "),
            ""
          ])
        ]}
      />
      <div className="local-seo-grid">
        {citations.slice(0, 4).map((row) => (
          <article className={`local-seo-row ${row.ok ? "is-live" : "is-lost"}`} key={row.id || row.sourceUrl}>
            <div>
              <span>{row.ok ? "Consistent" : "Mismatch"}</span>
              <strong>{safeHostnameLabel(row.sourceUrl)}</strong>
              <small>
                {row.mismatches?.length ? <>Missing {row.mismatches.join(", ")}</> : "Name, address and phone match"}
              </small>
            </div>
            <p>{row.proof}</p>
          </article>
        ))}
        {keywords.slice(0, 4).map((item) => (
          <article className={`local-seo-row ${item.found ? "is-live" : "is-lost"}`} key={item.keyword}>
            <div>
              <span>{item.found ? "Covered" : "Missing"}</span>
              <strong>{item.keyword}</strong>
              <small>
                {item.pages?.length ? item.pages.map((page) => page.label).join(", ") : "Not on any page checked"}
              </small>
            </div>
            <p>{item.found ? "Found in the page text." : "Not found on the pages checked."}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function KeywordRankAuditPanel({ audit, history = null }) {
  const summary = audit.summary || {};
  const checks = audit.checks || {};
  const repairs = audit.repairOpportunities || [];
  const live = (audit.rows || []).some((row) => row.source === "search-console-api");

  return (
    <section className="keyword-rank-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">{live ? "Keywords from your Search Console" : "Keywords you imported"}</p>
        <h2>
          {summary.repairOpportunityCount ? (
            <>
              {summary.repairOpportunityCount} keyword {summary.repairOpportunityCount === 1 ? "problem" : "problems"}{" "}
              to fix
            </>
          ) : (
            "No problems with your imported keywords"
          )}
        </h2>
        <p>
          {live
            ? "Pulled from your connected Search Console for the last 28 days and checked against each landing page."
            : "Uses the Search Console or rank-tracker rows you pasted, checked against each landing page. This is not live search volume or ongoing rank tracking."}
        </p>
      </div>
      <KeywordImportChange history={history} />

      <div className="keyword-rank-metrics" aria-label="Keyword audit summary">
        <Metric label="Rows" value={summary.imported || 0} />
        <Metric label="Queries" value={summary.queries || 0} />
        <Metric label="Clicks" value={formatCount(summary.totalClicks || 0)} />
        <Metric label="Impressions" value={formatCount(summary.totalImpressions || 0)} />
        <Metric label="CTR" value={formatPercent(summary.averageCtr || 0)} />
        <Metric label="Avg position" value={formatPosition(summary.averagePosition || 0)} />
      </div>

      <PriorityRepair className="keyword-rank-priority" repair={repairs[0]} workType="content" />
      <TableExport
        filename="keywords"
        label="keywords"
        rows={[
          ["Query", "Page", "Clicks", "Impressions", "CTR", "Position", "Monthly searches"],
          ...(audit.rows || []).map((row) => [
            row.query,
            row.pageUrl,
            row.clicks,
            row.impressions,
            row.ctr,
            row.position,
            row.searchVolume
          ])
        ]}
      />

      <div className="keyword-rank-grid">
        {(checks.lowCtrRows || []).slice(0, 3).map((row) => (
          <KeywordRankRow
            key={`ctr-${row.id}`}
            label="Low click rate"
            title={row.query}
            detail={
              <>
                {row.pageLabel} · {formatPercent(row.ctr)} click rate at position {formatPosition(row.position)}
              </>
            }
            proof={
              <>
                {formatCount(row.impressions)} {forCount(row.impressions, "impression", "impressions")} and{" "}
                {formatCount(row.clicks)} {forCount(row.clicks, "click", "clicks")}.
              </>
            }
          />
        ))}
        {(checks.pageTwoRows || []).slice(0, 3).map((row) => (
          <KeywordRankRow
            key={`page-two-${row.id}`}
            label="Page 2"
            title={row.query}
            detail={
              <>
                {row.pageLabel} · position {formatPosition(row.position)}
              </>
            }
            proof={
              <>
                {formatCount(row.impressions)} {forCount(row.impressions, "impression", "impressions")} on a query just
                off page 1.
                {row.searchVolume ? (
                  <>
                    {" "}
                    About {formatCount(row.searchVolume)} Google {forCount(row.searchVolume, "search", "searches")} a
                    month.
                  </>
                ) : (
                  ""
                )}
              </>
            }
          />
        ))}
        {(checks.decliningRows || []).slice(0, 3).map((row) => (
          <KeywordRankRow
            key={`decline-${row.id}`}
            label="Declining"
            title={row.query}
            detail={
              <>
                {formatCount(row.previousClicks)} to {formatCount(row.clicks)} {forCount(row.clicks, "click", "clicks")}
              </>
            }
            proof={
              <>
                {row.pageLabel} changed from position {formatPosition(row.previousPosition)} to{" "}
                {formatPosition(row.position)}.
              </>
            }
          />
        ))}
        {(checks.cannibalizationGroups || []).slice(0, 3).map((group) => (
          <KeywordRankRow
            key={`cannibal-${group.normalizedKeyword || group.keyword}`}
            label="Cannibalization"
            title={group.keyword}
            detail={
              <>
                {group.pages.length} landing {forCount(group.pages.length, "page", "pages")}
              </>
            }
            proof={group.pages.map((page) => page.pageLabel || page.pageUrl).join(", ")}
          />
        ))}
        {(checks.landingMismatchRows || []).slice(0, 3).map((row) => (
          <KeywordRankRow
            key={`mismatch-${row.id}`}
            label="Page doesn’t match query"
            title={row.query}
            detail={row.pageLabel}
            proof="The page title, H1 and description don’t clearly cover this query."
          />
        ))}
        {(checks.missingLandingPageRows || []).slice(0, 3).map((row) => (
          <KeywordRankRow
            key={`missing-${row.id}`}
            label="Page not checked"
            title={row.query}
            detail={row.pageLabel}
            proof="This landing page wasn’t one of the pages this audit checked."
          />
        ))}
      </div>
    </section>
  );
}

function PriorityRepair({ className, repair, workType }) {
  if (!repair) return null;
  return (
    <article className={className}>
      <span>{repair.severity}</span>
      <strong>{repair.title}</strong>
      <p>{repair.proof}</p>
      <small>
        {repair.estimatedEffort || "30-90 min"} · {repair.workType || workType}
      </small>
    </article>
  );
}

export function KeywordRankRow({ label, title, detail, proof, tone = "is-lost", action = null }) {
  return (
    <article className={`keyword-rank-row ${tone}`}>
      <div>
        {label ? <span>{label}</span> : null}
        <strong>{title}</strong>
        <small>{detail}</small>
      </div>
      {proof ? <p>{proof}</p> : null}
      {action}
    </article>
  );
}

export function PlatformSeoAuditPanel({ audit }) {
  const summary = audit.summary || {};
  const repairs = audit.repairOpportunities || [];
  const checks = audit.checks || {};
  const platformNames = summary.detectedPlatformNames?.length ? summary.detectedPlatformNames.join(", ") : "Platform";

  return (
    <section className="platform-seo-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">Platform checks</p>
        <h2>{platformNames} checks</h2>
        <p>WordPress and online store checks: product schema, filter links, archive pages and plugin and app load.</p>
      </div>

      <div className="platform-seo-metrics" aria-label="Platform SEO audit summary">
        <Metric label="Platforms" value={summary.detectedPlatforms || 0} />
        <Metric label="Product pages" value={summary.productLikePages || 0} />
        <Metric label="Product schema" value={`${summary.productSchemaCoveragePercent || 0}%`} />
        <Metric label="Filter links" value={summary.facetedLinks || 0} />
        {summary.shopifyApps ? (
          <Metric label="Shopify apps" value={summary.shopifyApps} />
        ) : (
          <Metric label="WordPress plugins" value={summary.wordpressPlugins || 0} />
        )}
        <Metric label="Fixes" value={summary.repairOpportunityCount || repairs.length} />
      </div>

      <PriorityRepair className="platform-seo-priority" repair={repairs[0]} workType="technical" />

      <div className="platform-seo-grid">
        {(audit.detectedPlatforms || []).slice(0, 4).map((platform) => (
          <article className="platform-seo-row is-live" key={platform.id}>
            <div>
              <span>{platform.category}</span>
              <strong>{platform.name}</strong>
              <small>{platform.confidence || "medium"} confidence</small>
            </div>
            <p>{platform.signals?.[0] || "Detected on the loaded page."}</p>
          </article>
        ))}
        {(checks.productSchema?.missingPages || []).slice(0, 3).map((page) => (
          <article className="platform-seo-row is-lost" key={`product-${page.url}`}>
            <div>
              <span>Product schema</span>
              <strong>{page.label || page.url}</strong>
              <small>
                {page.wordCount || 0} {forCount(page.wordCount, "word", "words")}
              </small>
            </div>
            <p>Looks like a product page but has no Product schema.</p>
          </article>
        ))}
        {(checks.facetedNavigation?.links || []).slice(0, 3).map((link) => (
          <article className="platform-seo-row is-lost" key={`facet-${link.href}`}>
            <div>
              <span>Filter URL</span>
              <strong>{link.pageLabel || "page"}</strong>
              <small>{link.text || "Link"}</small>
            </div>
            <p>{link.href}</p>
          </article>
        ))}
        {(checks.wordpressArchives?.links || []).slice(0, 3).map((link) => (
          <article className="platform-seo-row is-lost" key={`archive-${link.href}`}>
            <div>
              <span>WordPress archive</span>
              <strong>{link.pageLabel || "page"}</strong>
              <small>{link.text || "Archive link"}</small>
            </div>
            <p>{link.href}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

const RANGE_LABEL = {
  day: ["24 hours", "the 24 hours before"],
  week: ["7 days", "the 7 days before"],
  month: ["30 days", "the 30 days before"],
  year: ["12 months", "the 12 months before"],
  all: ["All history", ""]
};

const perDay = (period, field) => period[field] / Math.max(1, period.days);

const percentChange = (now, before) =>
  before ? `${now >= before ? "+" : ""}${Math.round(((now - before) / before) * 100)}%` : "–";

const movedRows = (rows) => [
  ["Page", "Direction", "Clicks", "Clicks before"],
  ...rows.map((row) => [row.page, row.tone === "is-live" ? "gained" : "lost", row.clicks, row.previousClicks])
];

function MovedPages({ pages }) {
  const rows = [
    ...(pages?.rising || []).map((row) => ({ ...row, tone: "is-live" })),
    ...(pages?.falling || []).map((row) => ({ ...row, tone: "is-lost" }))
  ];
  if (!rows.length) return null;
  return (
    <details>
      <summary>Pages that gained or lost the most clicks</summary>
      <TableExport filename="pages-moved" label="pages that moved" rows={movedRows(rows)} />
      <ul>
        {rows.map((row) => (
          <li key={row.page} className={row.tone}>
            <span translate="no">{safePath(row.page)}</span>{" "}
            <small>
              {formatCount(row.clicks)} {forCount(row.clicks, "click", "clicks")} (was {formatCount(row.previousClicks)}
              )
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}

const SearchTrendChart = lazy(() => import("./SearchTrendChart.jsx"));

function SearchRanges({ ranges, pulse, site }) {
  const [key, setKey] = useViewFilter("period", ranges.ranges[0]?.key || "day");
  const range = ranges.ranges.find((row) => row.key === key) || ranges.ranges[0];
  if (!range?.current) return null;
  const [label, before] = RANGE_LABEL[range.key];
  const previous = range.previous;
  const longView = range.key === "year" || range.key === "all";
  const shownMonths = range.key === "year" ? ranges.months.slice(-12) : ranges.months;
  return (
    <div className="search-pulse">
      <div className="severity-filter" role="group" aria-label="Search Console period">
        {ranges.ranges.map((row) => (
          <button
            aria-pressed={row.key === range.key}
            data-tone="all"
            key={row.key}
            onClick={() => setKey(row.key)}
            type="button"
          >
            {RANGE_LABEL[row.key][0]}
          </button>
        ))}
      </div>
      <p className="quiet-note">
        {range.key === "day" && pulse ? (
          <>
            Through {pulse.updatedThrough.replace("T", " ").slice(0, 16)} Pacific time; the newest hours are still
            filling in.
          </>
        ) : range.key === "all" ? (
          <>
            Every day since {ranges.firstDay}, through {ranges.endDay}. Google keeps 16 months; we save each day, so
            this keeps growing past that.
          </>
        ) : (
          <>Through {ranges.endDay} (Pacific).</>
        )}
        {range.current.partial ? (
          <>
            {" "}
            Only {formatCount(range.current.days)} {forCount(range.current.days, "day", "days")} of data so far.
          </>
        ) : (
          ""
        )}
        {previous?.partial ? (
          <>
            {" "}
            The period before is only {formatCount(previous.days)} {forCount(previous.days, "day", "days")}, so the
            change compares clicks per day.
          </>
        ) : (
          ""
        )}
      </p>
      <div className="keyword-rank-metrics">
        <Metric label={<>Clicks, {label.toLowerCase()}</>} value={formatCount(range.current.clicks)} />
        {previous && (
          <Metric
            label={previous.partial ? <>vs daily average of {before}</> : <>vs {before}</>}
            value={percentChange(perDay(range.current, "clicks"), perDay(previous, "clicks"))}
            tone={perDay(range.current, "clicks") >= perDay(previous, "clicks") ? "good" : "bad"}
          />
        )}
        <Metric label={<>Impressions, {label.toLowerCase()}</>} value={formatCount(range.current.impressions)} />
        {previous && (
          <Metric
            label="Impressions change"
            value={percentChange(perDay(range.current, "impressions"), perDay(previous, "impressions"))}
            tone={perDay(range.current, "impressions") >= perDay(previous, "impressions") ? "good" : "bad"}
          />
        )}
        {range.key === "day" && pulse?.weekAgo24 && (
          <Metric
            label="vs same hours last week"
            value={percentChange(pulse.last24.clicks, pulse.weekAgo24.clicks)}
            tone={pulse.last24.clicks >= pulse.weekAgo24.clicks ? "good" : "bad"}
          />
        )}
      </div>
      {longView && shownMonths.length > 1 && (
        <Suspense fallback={null}>
          <SearchTrendChart months={shownMonths} site={site} />
        </Suspense>
      )}
      <MovedPages pages={range.pages} />
    </div>
  );
}

function SearchPulse({ pulse }) {
  const change = (now, before) =>
    before ? `${now >= before ? "+" : ""}${Math.round(((now - before) / before) * 100)}%` : "–";
  const pages = [
    ...pulse.pages.rising.map((row) => ({ ...row, tone: "is-live" })),
    ...pulse.pages.falling.map((row) => ({ ...row, tone: "is-lost" }))
  ];
  return (
    <div className="search-pulse" aria-label="Last 24 hours">
      <p className="quiet-note">
        Last 24 hours of Search Console data, through {pulse.updatedThrough.replace("T", " ").slice(0, 16)} Pacific
        time. The newest hours are still filling in.
      </p>
      <div className="keyword-rank-metrics">
        <Metric label="Clicks, last 24 hours" value={formatCount(pulse.last24.clicks)} />
        {pulse.weekAgo24 && (
          <Metric
            label="vs same hours last week"
            value={change(pulse.last24.clicks, pulse.weekAgo24.clicks)}
            tone={pulse.last24.clicks >= pulse.weekAgo24.clicks ? "good" : "bad"}
          />
        )}
        <Metric label="Impressions, last 24 hours" value={formatCount(pulse.last24.impressions)} />
      </div>
      {pages.length > 0 && (
        <details>
          <summary>
            Pages that moved on {pulse.day} vs {pulse.weekBeforeDay}
          </summary>
          <TableExport filename={`pages-moved-${pulse.day}`} label="pages that moved" rows={movedRows(pages)} />
          <ul>
            {pages.map((row) => (
              <li key={row.page} className={row.tone}>
                <span translate="no">{safePath(row.page)}</span>{" "}
                <small>
                  {formatCount(row.clicks)} {forCount(row.clicks, "click", "clicks")} (was{" "}
                  {formatCount(row.previousClicks)})
                </small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function TrafficAlertNote({ alert }) {
  const range = alert.startDay === alert.day ? alert.day : `${alert.startDay} to ${alert.day}`;
  const notes = [...alert.causes, ...alert.losses];
  return (
    <div className="traffic-alert" data-tone={alert.active ? "critical" : "good"} role="note">
      <p>
        <strong>Traffic drop alert:</strong> clicks fell {Math.round(alert.drop * 100)}% on {range} (
        {formatCount(alert.clicks)} against about {formatCount(alert.baselineClicks)} on the same weekdays).
        {alert.active ? (
          " Still below normal."
        ) : alert.recoveredDay ? (
          <> Back to normal by {alert.recoveredDay}.</>
        ) : (
          ""
        )}
      </p>
      {notes.length > 0 && (
        <ul>
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const BingOrganicPanel = lazy(() => import("./BingOrganicPanel.jsx"));

export function SearchEngineSwitch({ engine, onChange }) {
  return (
    <div className="severity-filter" role="group" aria-label="Search engine">
      {[
        ["google", "Google"],
        ["bing", "Bing"]
      ].map(([key, label]) => (
        <button aria-pressed={engine === key} data-tone="all" key={key} onClick={() => onChange(key)} type="button">
          {label}
        </button>
      ))}
    </div>
  );
}

export function SearchPerformancePanel({ performance, site = "", bing = null }) {
  const [engine, setEngine] = useViewFilter("engine", "google", ["google", "bing"]);
  if (bing && engine === "bing") {
    return (
      <Suspense fallback={null}>
        <BingOrganicPanel bing={bing} engineSwitch={<SearchEngineSwitch engine={engine} onChange={setEngine} />} />
      </Suspense>
    );
  }
  return <GoogleSearchPerformance performance={performance} site={site} bing={bing} onEngine={setEngine} />;
}

function GoogleSearchPerformance({ performance, site, bing, onEngine }) {
  const totals = performance.totals || {};
  const pages = (performance.pages || []).slice(0, 8);
  const analytics = performance.sources?.analytics;
  const gsc = performance.sources?.searchConsole;
  const conversions = analytics && analytics.keyEvents !== false;
  const sourceLabel = analytics?.label || "GA4";
  const ai = analytics ? performance.aiReferrals || null : null;
  const money = (value) =>
    performance.currencyCode
      ? new Intl.NumberFormat("en-US", { style: "currency", currency: performance.currencyCode }).format(value || 0)
      : formatCount(value || 0);
  const change = totals.previousClicks ? (totals.clicks - totals.previousClicks) / totals.previousClicks : null;
  return (
    <section className="keyword-rank-panel" aria-labelledby="search-performance-title">
      <div className="section-heading">
        <p className="beta-eyebrow">
          {[gsc && "Search Console", analytics && sourceLabel].filter(Boolean).join(" and ")}
        </p>
        <h2 id="search-performance-title">The fixes are ordered by the traffic and conversions behind them</h2>
        <p>
          {`Last ${performance.windowDays} ${forCount(performance.windowDays, "day", "days")}${performance.range ? ` (${rangeLabel(performance.range)})` : ""}, from ${[gsc, analytics?.name].filter(Boolean).join(" and ")}. Within each severity, a fix on a page that converts comes before a fix on a page nobody visits.`}{" "}
          <a href="/docs/search-console-numbers" target="_blank" rel="noopener">
            Why these can differ from Search Console or GA4
          </a>
        </p>
        {analytics && !conversions && <p>Traffic from {sourceLabel}: visits that arrived from a search engine.</p>}
      </div>
      {bing && <SearchEngineSwitch engine="google" onChange={onEngine} />}
      <div className="keyword-rank-metrics" aria-label="Search performance summary">
        {gsc && <Metric label="Clicks" value={formatCount(totals.clicks)} />}
        {gsc && (
          <Metric
            label="vs previous period"
            value={change === null ? "–" : `${change >= 0 ? "+" : ""}${Math.round(change * 100)}%`}
            tone={change === null ? undefined : change >= 0 ? "good" : "bad"}
          />
        )}
        {gsc && <Metric label="Impressions" value={formatCount(totals.impressions)} />}
        {conversions && <Metric label="Organic sessions" value={formatCount(totals.sessions)} />}
        {analytics && !conversions && <Metric label="Visits from search" value={formatCount(totals.sessions)} />}
        {conversions && <Metric label="Key events" value={formatCount(totals.keyEvents)} />}
        {conversions && totals.revenue > 0 && <Metric label="Revenue" value={money(totals.revenue)} />}
        {ai && <Metric label="Visits from AI assistants" value={formatCount(ai.sessions)} />}
      </div>
      {performance.trafficAlert && <TrafficAlertNote alert={performance.trafficAlert} />}
      {performance.ranges?.ranges?.length ? (
        <SearchRanges ranges={performance.ranges} pulse={performance.pulse} site={site} />
      ) : (
        performance.pulse && <SearchPulse pulse={performance.pulse} />
      )}
      {ai?.sessions > 0 && (
        <p className="search-performance-ai">
          AI assistants sent {formatCount(ai.sessions)} visit{ai.sessions === 1 ? "" : "s"}
          {ai.previousSessions !== null ? <> ({formatCount(ai.previousSessions)} the period before)</> : ""}:{" "}
          {ai.sources.map((item) => `${item.source} ${formatCount(item.sessions)}`).join(", ")}. Top landing pages:{" "}
          {ai.pages
            .slice(0, 3)
            .map((page) => page.path)
            .join(", ")}
          .
        </p>
      )}
      <TableExport
        filename="search-performance-pages"
        label="search performance by page"
        rows={[
          [
            "Page",
            ...(gsc ? ["Clicks", "Position"] : []),
            ...(analytics && !conversions ? ["Visits from search"] : []),
            ...(conversions ? ["Key events"] : [])
          ],
          ...pages.map((page) => [
            page.url,
            ...(gsc ? [page.clicks, page.position] : []),
            ...(analytics && !conversions ? [page.sessions] : []),
            ...(conversions ? [page.keyEvents] : [])
          ])
        ]}
      />
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Page</th>
              {gsc && <th scope="col">Clicks</th>}
              {gsc && <th scope="col">Position</th>}
              {analytics && !conversions && <th scope="col">Visits from search</th>}
              {conversions && <th scope="col">Key events</th>}
            </tr>
          </thead>
          <tbody>
            {pages.map((page) => (
              <tr key={page.url}>
                <th scope="row">{safePath(page.url)}</th>
                {gsc && <td>{formatCount(page.clicks)}</td>}
                {gsc && <td>{page.position ? formatPosition(page.position) : "–"}</td>}
                {analytics && !conversions && <td>{formatCount(page.sessions)}</td>}
                {conversions && <td>{formatCount(page.keyEvents)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {performance.aiPages?.totals && <AiSearchPages ai={performance.aiPages} />}
    </section>
  );
}

const AI_PAGE_ROWS = 10;

/** @param {{ ai: { totals: { clicks: number, impressions: number, clickShare: number | null },
 *   pages?: { url: string, clicks: number, impressions: number, previousClicks: number | null,
 *   clickShare: number | null }[], pageCount?: number, range?: { startDate: string, endDate: string } } }} props */
function AiSearchPages({ ai }) {
  const { totals } = ai;
  const pages = (ai.pages || []).slice(0, AI_PAGE_ROWS);
  const count = ai.pageCount || pages.length;
  const lead =
    totals.clickShare === null || totals.clickShare === undefined
      ? `${formatCount(totals.clicks)} Google ${totals.clicks === 1 ? "click" : "clicks"} came from AI Overviews and AI Mode`
      : `${formatPercent(totals.clickShare)} of Google clicks came from AI Overviews and AI Mode`;
  return (
    <div className="search-ai-pages">
      <h3 id="search-ai-pages-title">AI Overviews and AI Mode</h3>
      <p>
        {`${lead}: ${formatCount(totals.clicks)} ${totals.clicks === 1 ? "click" : "clicks"} and ${formatCount(totals.impressions)} ${totals.impressions === 1 ? "impression" : "impressions"} on ${formatCount(count)} ${count === 1 ? "page" : "pages"}${ai.range ? `, ${rangeLabel(ai.range)}` : ""}.`}
      </p>
      {pages.length > 0 && (
        <div className="search-performance-scroll">
          <table aria-labelledby="search-ai-pages-title" className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Page</th>
                <th scope="col">AI clicks</th>
                <th scope="col">Period before</th>
                <th scope="col">Share of the page's clicks</th>
              </tr>
            </thead>
            <tbody>
              {pages.map((page) => (
                <tr key={page.url}>
                  <th scope="row">{safePath(page.url)}</th>
                  <td>{formatCount(page.clicks)}</td>
                  <td>{page.previousClicks === null ? "–" : formatCount(page.previousClicks)}</td>
                  <td>{page.clickShare === null ? "–" : formatPercent(page.clickShare)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function safePath(url) {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
}
