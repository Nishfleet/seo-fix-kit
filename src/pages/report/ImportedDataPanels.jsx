import { Metric } from "../../components/Metric.jsx";
import { formatCount, formatPercent, formatPosition, safeHostnameLabel } from "../../lib/format.js";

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
          {summary.scoreGapToBest > 0
            ? `${summary.bestCompetitorHost} scores ${summary.scoreGapToBest} points higher`
            : "You match or beat every competitor checked"}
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
                {site.strengths?.length
                  ? `Avoids: ${site.strengths.slice(0, 3).join(", ")}`
                  : `${site.issueCount || 0} problems found`}
              </small>
            </div>
            <b>{site.score || 0}/100</b>
          </article>
        ))}
      </div>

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

export function BacklinkAuditPanel({ audit }) {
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
          {summary.repairOpportunityCount
            ? `${summary.repairOpportunityCount} backlink ${summary.repairOpportunityCount === 1 ? "problem" : "problems"} to fix`
            : fromBing
              ? "No problems with your backlinks"
              : "No problems with your imported backlinks"}
        </h2>
        <p>
          {fromBing
            ? "We pulled the links Bing has found to your most-linked pages, loaded each linking page and checked the link is still there."
            : "We load each linking page you imported and check the link is still there. We don’t find new backlinks for you."}
        </p>
      </div>

      <div className="backlink-metrics" aria-label="Backlink audit summary">
        <Metric label={fromBing ? "From Bing" : "Imported"} value={summary.imported || rows.length} />
        <Metric label="Live" value={summary.live || 0} />
        <Metric label="Lost" value={summary.lost || 0} />
        <Metric label="Risky" value={summary.toxicRisk || 0} />
        <Metric label="Broken" value={summary.brokenTargets || 0} />
      </div>

      <PriorityRepair className="backlink-priority" repair={repairs[0]} workType="review" />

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
          {summary.repairOpportunityCount
            ? `${summary.repairOpportunityCount} local SEO ${summary.repairOpportunityCount === 1 ? "problem" : "problems"} to fix`
            : "Local SEO checks passed for the details you entered"}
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

      <div className="local-seo-grid">
        {citations.slice(0, 4).map((row) => (
          <article className={`local-seo-row ${row.ok ? "is-live" : "is-lost"}`} key={row.id || row.sourceUrl}>
            <div>
              <span>{row.ok ? "Consistent" : "Mismatch"}</span>
              <strong>{safeHostnameLabel(row.sourceUrl)}</strong>
              <small>
                {row.mismatches?.length ? `Missing ${row.mismatches.join(", ")}` : "Name, address and phone match"}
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

export function KeywordRankAuditPanel({ audit }) {
  const summary = audit.summary || {};
  const checks = audit.checks || {};
  const repairs = audit.repairOpportunities || [];
  const live = (audit.rows || []).some((row) => row.source === "search-console-api");

  return (
    <section className="keyword-rank-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">{live ? "Keywords from your Search Console" : "Keywords you imported"}</p>
        <h2>
          {summary.repairOpportunityCount
            ? `${summary.repairOpportunityCount} keyword ${summary.repairOpportunityCount === 1 ? "problem" : "problems"} to fix`
            : "No problems with your imported keywords"}
        </h2>
        <p>
          {live
            ? "Pulled from your connected Search Console for the last 28 days and checked against each landing page."
            : "Uses the Search Console or rank-tracker rows you pasted, checked against each landing page. This is not live search volume or ongoing rank tracking."}
        </p>
      </div>

      <div className="keyword-rank-metrics" aria-label="Keyword audit summary">
        <Metric label="Rows" value={summary.imported || 0} />
        <Metric label="Queries" value={summary.queries || 0} />
        <Metric label="Clicks" value={formatCount(summary.totalClicks || 0)} />
        <Metric label="Impressions" value={formatCount(summary.totalImpressions || 0)} />
        <Metric label="CTR" value={formatPercent(summary.averageCtr || 0)} />
        <Metric label="Avg position" value={formatPosition(summary.averagePosition || 0)} />
      </div>

      <PriorityRepair className="keyword-rank-priority" repair={repairs[0]} workType="content" />

      <div className="keyword-rank-grid">
        {(checks.lowCtrRows || []).slice(0, 3).map((row) => (
          <KeywordRankRow
            key={`ctr-${row.id}`}
            label="Low click rate"
            title={row.query}
            detail={`${row.pageLabel} · ${formatPercent(row.ctr)} click rate at position ${formatPosition(row.position)}`}
            proof={`${formatCount(row.impressions)} impressions and ${formatCount(row.clicks)} clicks.`}
          />
        ))}
        {(checks.pageTwoRows || []).slice(0, 3).map((row) => (
          <KeywordRankRow
            key={`page-two-${row.id}`}
            label="Page 2"
            title={row.query}
            detail={`${row.pageLabel} · position ${formatPosition(row.position)}`}
            proof={`${formatCount(row.impressions)} impressions on a query just off page 1.${row.searchVolume ? ` About ${formatCount(row.searchVolume)} Google searches a month.` : ""}`}
          />
        ))}
        {(checks.decliningRows || []).slice(0, 3).map((row) => (
          <KeywordRankRow
            key={`decline-${row.id}`}
            label="Declining"
            title={row.query}
            detail={`${formatCount(row.previousClicks)} to ${formatCount(row.clicks)} clicks`}
            proof={`${row.pageLabel} changed from position ${formatPosition(row.previousPosition)} to ${formatPosition(row.position)}.`}
          />
        ))}
        {(checks.cannibalizationGroups || []).slice(0, 3).map((group) => (
          <KeywordRankRow
            key={`cannibal-${group.normalizedKeyword || group.keyword}`}
            label="Cannibalization"
            title={group.keyword}
            detail={`${group.pages.length} landing pages`}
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

export function KeywordRankRow({ label, title, detail, proof, tone = "is-lost" }) {
  return (
    <article className={`keyword-rank-row ${tone}`}>
      <div>
        <span>{label}</span>
        <strong>{title}</strong>
        <small>{detail}</small>
      </div>
      <p>{proof}</p>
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
        <p>WordPress and online store checks: product schema, filter links, archive pages and plugin load.</p>
      </div>

      <div className="platform-seo-metrics" aria-label="Platform SEO audit summary">
        <Metric label="Platforms" value={summary.detectedPlatforms || 0} />
        <Metric label="Product pages" value={summary.productLikePages || 0} />
        <Metric label="Product schema" value={`${summary.productSchemaCoveragePercent || 0}%`} />
        <Metric label="Filter links" value={summary.facetedLinks || 0} />
        <Metric label="WordPress plugins" value={summary.wordpressPlugins || 0} />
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
              <small>{page.wordCount || 0} words</small>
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

export function SearchPerformancePanel({ performance }) {
  const totals = performance.totals || {};
  const pages = (performance.pages || []).slice(0, 8);
  const analytics = performance.sources?.analytics;
  const ai = analytics ? performance.aiReferrals : null;
  const money = (value) =>
    performance.currencyCode
      ? new Intl.NumberFormat("en-US", { style: "currency", currency: performance.currencyCode }).format(value || 0)
      : formatCount(value || 0);
  const change = totals.previousClicks ? (totals.clicks - totals.previousClicks) / totals.previousClicks : null;
  return (
    <section className="keyword-rank-panel" aria-labelledby="search-performance-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Search Console{analytics ? " and GA4" : ""}</p>
        <h2 id="search-performance-title">The fixes are ordered by the traffic and conversions behind them</h2>
        <p>
          Last {performance.windowDays} days
          {performance.range ? ` (${performance.range.startDate} to ${performance.range.endDate})` : ""}, from{" "}
          {[performance.sources?.searchConsole, analytics?.name].filter(Boolean).join(" and ")}. Within each severity, a
          fix on a page that converts comes before a fix on a page nobody visits.
        </p>
      </div>
      <div className="keyword-rank-metrics" aria-label="Search performance summary">
        <Metric label="Clicks" value={formatCount(totals.clicks)} />
        <Metric
          label="vs previous period"
          value={change === null ? "–" : `${change >= 0 ? "+" : ""}${Math.round(change * 100)}%`}
          tone={change === null ? undefined : change >= 0 ? "good" : "bad"}
        />
        <Metric label="Impressions" value={formatCount(totals.impressions)} />
        {analytics && <Metric label="Organic sessions" value={formatCount(totals.sessions)} />}
        {analytics && <Metric label="Key events" value={formatCount(totals.keyEvents)} />}
        {analytics && totals.revenue > 0 && <Metric label="Revenue" value={money(totals.revenue)} />}
        {ai && <Metric label="Visits from AI assistants" value={formatCount(ai.sessions)} />}
      </div>
      {ai?.sessions > 0 && (
        <p className="search-performance-ai">
          AI assistants sent {formatCount(ai.sessions)} visit{ai.sessions === 1 ? "" : "s"}
          {ai.previousSessions !== null ? ` (${formatCount(ai.previousSessions)} the period before)` : ""}:{" "}
          {ai.sources.map((item) => `${item.source} ${formatCount(item.sessions)}`).join(", ")}. Top landing pages:{" "}
          {ai.pages
            .slice(0, 3)
            .map((page) => page.path)
            .join(", ")}
          .
        </p>
      )}
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Page</th>
              <th scope="col">Clicks</th>
              <th scope="col">Position</th>
              {analytics && <th scope="col">Key events</th>}
            </tr>
          </thead>
          <tbody>
            {pages.map((page) => (
              <tr key={page.url}>
                <th scope="row">{safePath(page.url)}</th>
                <td>{formatCount(page.clicks)}</td>
                <td>{page.position ? formatPosition(page.position) : "–"}</td>
                {analytics && <td>{formatCount(page.keyEvents)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function safePath(url) {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
}

export function SearchOpportunitiesPanel({ opportunities: report }) {
  const index = report.index || { inspected: 0, notIndexed: [] };
  const missed = (report.ctrLeaks || []).reduce((sum, leak) => sum + (leak.missedClicks || 0), 0);
  return (
    <section className="keyword-rank-panel" aria-labelledby="search-opportunities-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Search Console opportunities</p>
        <h2 id="search-opportunities-title">Where your next clicks are hiding</h2>
        <p>
          From your own Search Console data
          {report.range ? ` (${report.range.startDate} to ${report.range.endDate})` : ""}. Searches containing your
          brand name are left out of click-rate and striking-distance checks.
        </p>
      </div>
      <div className="keyword-rank-metrics" aria-label="Search opportunity summary">
        <Metric label="Striking-distance pages" value={formatCount(report.strikingDistance?.length || 0)} />
        <Metric label="Clicks missed to low CTR" value={formatCount(missed)} tone={missed ? "bad" : undefined} />
        <Metric label="Split searches" value={formatCount(report.cannibalization?.length || 0)} />
        <Metric label="Breakout searches" value={formatCount(report.breakouts?.length || 0)} />
        <Metric label="Comparison searches" value={formatCount(report.comparisons?.length || 0)} />
        <Metric label="Unanswered questions" value={formatCount(report.questions?.length || 0)} />
        {index.inspected > 0 && (
          <Metric
            label="Pages with index problems"
            value={`${formatCount(index.notIndexed.length)} of ${formatCount(index.inspected)}`}
            tone={index.notIndexed.length ? "bad" : "good"}
          />
        )}
      </div>
      <div className="keyword-rank-grid">
        {index.notIndexed.slice(0, 4).map((entry) => (
          <KeywordRankRow
            key={`index-${entry.url}`}
            label="Not indexed"
            title={safePath(entry.url)}
            detail={entry.coverageState || entry.verdict}
            proof={entry.problems.join("; ") || "Google has not indexed this page."}
          />
        ))}
        {(report.vanishedPages || []).slice(0, 3).map((page) => (
          <KeywordRankRow
            key={`vanished-${page.url}`}
            label="Vanished"
            title={safePath(page.url)}
            detail={`${formatCount(page.previousImpressions)} impressions before, none now`}
            proof="This page stopped showing in Google search in the last 28 days."
          />
        ))}
        {(report.sitemaps || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`sitemap-${item.path}-${item.problem}`}
            label="Sitemap"
            title={item.path ? safePath(item.path) : "Sitemaps"}
            detail={item.problem}
            proof="Reported by Search Console."
          />
        ))}
        {(report.ctrLeaks || []).slice(0, 4).map((leak) => (
          <KeywordRankRow
            key={`leak-${leak.query}-${leak.url}`}
            label="CTR leak"
            title={leak.query}
            detail={`${safePath(leak.url)} · ${formatPercent(leak.ctr)} at position ${formatPosition(leak.position)}, expected ${formatPercent(leak.expectedCtr)}`}
            proof={`About ${formatCount(leak.missedClicks)} clicks missed from ${formatCount(leak.impressions)} impressions.`}
          />
        ))}
        {(report.strikingDistance || []).slice(0, 4).map((page) => (
          <KeywordRankRow
            key={`striking-${page.url}`}
            label="Striking distance"
            title={safePath(page.url)}
            detail={`${formatCount(page.impressions)} impressions at positions 5 to 20`}
            proof={page.queries.map((query) => `“${query.query}” #${formatPosition(query.position)}`).join(", ")}
            tone="is-live"
          />
        ))}
        {(report.cannibalization || []).slice(0, 3).map((group) => (
          <KeywordRankRow
            key={`split-${group.query}`}
            label="Split search"
            title={group.query}
            detail={`${group.pages.length} pages at average position ${formatPosition(group.position)}`}
            proof={group.pages.map((page) => `${safePath(page.url)} ${formatPercent(page.share)}`).join(", ")}
          />
        ))}
        {(report.breakouts || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`breakout-${item.query}`}
            label={item.kind === "new" ? "New search" : "Tripled"}
            title={item.query}
            detail={`${formatCount(item.previousImpressions)} to ${formatCount(item.impressions)} impressions`}
            proof={`Lands on ${safePath(item.url)}.`}
            tone="is-live"
          />
        ))}
        {(report.fanOut || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`fanout-${item.query}`}
            label="Long question"
            title={item.query}
            detail={`${formatCount(item.impressions)} impressions`}
            proof={`Lands on ${safePath(item.url)}.`}
            tone="is-live"
          />
        ))}
        {(report.comparisons || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`compare-${item.query}`}
            label={item.action === "create" ? "Needs a comparison page" : "Comparison"}
            title={item.query}
            detail={`${formatCount(item.impressions)} impressions at position ${formatPosition(item.position)}, ${formatPercent(item.ctr)} clicked`}
            proof={
              item.action === "create"
                ? `A general page ranks (${safePath(item.url)}). Publish ${item.suggestedPath} with a side-by-side table, pricing and pros and cons.`
                : `Lands on ${safePath(item.url)}. Add a side-by-side table, pricing and honest pros and cons.`
            }
            tone="is-live"
          />
        ))}
        {(report.questions || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`question-${item.query}`}
            label="Unanswered question"
            title={item.heading}
            detail={`${formatCount(item.impressions)} impressions, ${formatCount(item.clicks)} clicks`}
            proof={`Add it as a heading on ${safePath(item.url)} with a direct answer underneath.`}
            tone="is-live"
          />
        ))}
        {(report.unseenCrawledPages || []).slice(0, 3).map((url) => (
          <KeywordRankRow
            key={`unseen-${url}`}
            label="No impressions"
            title={safePath(url)}
            detail="Loaded in this audit, absent from Search Console"
            proof="Google showed this page in no search in 28 days. It may not be indexed."
          />
        ))}
      </div>
      <p className="app-card-subtle">
        Checks adapted from the MIT-licensed{" "}
        <a href="https://github.com/Illyism/seo-skills" rel="noreferrer" target="_blank">
          seo-skills
        </a>{" "}
        google-search-console skill by Ilias Ism.
      </p>
    </section>
  );
}
