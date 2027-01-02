import DataAge from "../../components/DataAge.jsx";
import { formatCount } from "../../lib/format.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { LINK_SOURCES } from "../../../shared/backlinks.js";
import { forCount } from "../../../shared/for-count.js";

const foundBy = (link) => (link.sources || []).map((source) => LINK_SOURCES[source] || source).join(", ");

const SiteRow = ({ row, label }) => (
  <KeywordRankRow
    label={label}
    title={
      <>
        {row.domain}: authority {row.authority}/100
      </>
    }
    detail={
      <>
        {formatCount(row.referringDomains)} referring {forCount(row.referringDomains, "domain", "domains")}
        {row.rank ? <> · #{formatCount(row.rank)} on the web</> : ""}
      </>
    }
    proof={
      row.topReferringDomains.length ? (
        <>
          Strongest links:{" "}
          {row.topReferringDomains
            .slice(0, 5)
            .map((ref) => `${ref.domain} (${ref.authority})`)
            .join(", ")}
          .
        </>
      ) : (
        "No referring domains found in this month's crawl."
      )
    }
    tone="is-live"
  />
);

const day = (value) =>
  value ? new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(new Date(value)) : "";

const LOST_LABEL = {
  removed: "Link removed",
  "page-gone": "Linking page deleted",
  "link-removed": "Link removed",
  redirected: "Linking page redirects",
  noindex: "Linking page noindexed",
  "now-nofollow": "Link made nofollow"
};

const LOST_REASONS = {
  "page-gone": "The page answers 404 or 410.",
  redirected: "The page now redirects somewhere without your link.",
  noindex: "The page is up but noindexed, so Google drops it.",
  "link-removed": "The page is up, but your link was taken out.",
  "now-nofollow": "The link is still there but passes no ranking credit."
};

const LOST_FIX = {
  "page-gone":
    "Find where the content moved, or offer the site your page as a replacement for the dead one it linked to.",
  redirected: "Ask the site to add your link to the page it now redirects to.",
  noindex: "Nothing to fix on your side; ask for a link from an indexed page on the same site instead.",
  "link-removed": "Ask the site to put the link back, or point it at the page that replaced the old one.",
  "now-nofollow": "If the link was earned, not paid, ask them to remove nofollow; sponsored links must keep it."
};

export default function LinkProfilePanel({ profile }) {
  const month = profile.builtAt
    ? new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(profile.builtAt))
    : "";
  return (
    <section className="keyword-rank-panel" aria-labelledby="link-profile-title">
      <div className="section-heading">
        <p className="beta-eyebrow">{month ? `Links · ${month}` : "Links"}</p>
        <h2 id="link-profile-title">Who links to {profile.target.domain}</h2>
        <p>
          {profile.source
            ? `Authority runs 0 to 100 from the site's place in the web's link graph. From ${profile.source}; refreshed monthly.`
            : "Authority runs 0 to 100 from the site's place in the web's link graph, refreshed monthly."}
        </p>
      </div>
      <DataAge
        sources={[
          { label: "Link graph", at: profile.builtAt },
          { label: "Backlinks crawl", at: profile.backlinks?.builtAt },
          { label: "Links re-checked", at: profile.backlinks?.checkedAt },
          { label: "News links", at: profile.backlinks?.newsUpdatedAt },
          { label: "DataForSEO links", at: profile.backlinks?.vendor?.checkedAt }
        ]}
      />
      <div className="table-export-stack">
        <TableExport
          filename={`${profile.target.domain}-link-authority`}
          label="link authority"
          title="Authority"
          rows={[
            ["Domain", "Role", "Authority", "Referring domains", "Web rank", "Strongest links"],
            ...[profile.target, ...profile.competitors].map((row, index) => [
              row.domain,
              index === 0 ? "You" : "Competitor",
              row.authority,
              row.referringDomains,
              row.rank,
              row.topReferringDomains.map((ref) => `${ref.domain} (${ref.authority})`).join("; ")
            ])
          ]}
        />
        <TableExport
          filename={`${profile.target.domain}-backlinks`}
          label="backlinks"
          title="Backlinks"
          rows={[
            [
              "Linking page",
              "Target page",
              "Anchor text",
              "Authority",
              "DataForSEO rank",
              "Nofollow",
              "New",
              "In the news",
              "Verified",
              "Verified on",
              "Found by"
            ],
            ...(profile.backlinks?.links || []).map((link) => [
              link.source,
              link.target,
              link.anchor,
              link.authority,
              link.vendorRank,
              link.nofollow ? "Yes" : "No",
              link.isNew ? "Yes" : "No",
              link.news ? (link.seenAt || "Yes").slice(0, 10) : "",
              link.verified,
              (link.verifiedAt || "").slice(0, 10),
              foundBy(link)
            ])
          ]}
        />
        <TableExport
          filename={`${profile.target.domain}-link-gap`}
          label="link gap"
          title="Link gap"
          rows={[
            ["Domain", "Authority", "Links to"],
            ...profile.linkGap.map((row) => [row.domain, row.authority, row.linksTo.join("; ")])
          ]}
        />
        <TableExport
          filename={`${profile.target.domain}-lost-links`}
          label="lost links"
          title="Lost links"
          rows={[
            ["Linking page", "Target page", "What changed", "Checked", "Fix"],
            ...[...(profile.backlinks?.lostLinks || []), ...(profile.backlinks?.nofollowedLinks || [])].map((link) => [
              link.source,
              link.target,
              LOST_LABEL[link.reason] || LOST_LABEL[link.status] || link.reason,
              (link.checkedAt || "").slice(0, 10),
              LOST_FIX[link.reason] || LOST_FIX["link-removed"]
            ])
          ]}
        />
        <TableExport
          filename={`${profile.target.domain}-broken-backlinked-pages`}
          label="broken backlinked pages"
          title="Broken pages"
          rows={[
            ["Page", "HTTP status", "Linking sites", "Linked from", "Archived copy"],
            ...(profile.backlinks?.brokenTargets || []).map((target) => [
              target.url,
              target.status,
              target.sourceDomains.length,
              target.sourceDomains.join("; "),
              target.archiveUrl
            ])
          ]}
        />
        <TableExport
          filename="competitor-new-pages"
          label="new pages by site"
          title="New pages"
          rows={[
            ["Site", "Page", "Title", "First seen"],
            ...(profile.siteActivity || []).flatMap((site) =>
              site.pages.map((page) => [site.domain, page.url, page.title, page.firstSeen])
            )
          ]}
        />
      </div>
      <div className="keyword-rank-grid">
        <SiteRow row={profile.target} label="Your site" />
        {profile.competitors.map((row) => (
          <SiteRow key={row.domain} row={row} label="Competitor" />
        ))}
        {profile.siteActivity?.map((site) => (
          <KeywordRankRow
            key={`activity-${site.domain}`}
            label={
              <>
                New pages · {formatCount(site.newLast7)} this week, {formatCount(site.newLast30)} in 30 days
              </>
            }
            title={site.domain === profile.target.domain ? <>{site.domain} (you)</> : site.domain}
            detail={
              site.pages.length
                ? site.pages
                    .slice(0, 3)
                    .map((page) => `${page.title || page.url} (${page.firstSeen})`)
                    .join(" · ")
                : "No new pages seen lately."
            }
            proof={
              <>
                Read daily from its sitemaps and feed, {formatCount(site.urlCount)}{" "}
                {forCount(site.urlCount, "page", "pages")} known, last checked {site.checkedAt}.
              </>
            }
            tone={site.newLast30 > 0 && site.domain !== profile.target.domain ? "is-lost" : ""}
          />
        ))}
        {profile.linkGap.slice(0, 10).map((row) => (
          <KeywordRankRow
            key={`gap-${row.domain}`}
            label={<>Link gap · authority {row.authority}</>}
            title={row.domain}
            detail={<>Links to {row.linksTo.join(", ")}, not to you</>}
            proof="Pitch them the page of yours that covers the same topic."
            tone="is-lost"
          />
        ))}
        {profile.backlinks?.links.slice(0, 20).map((link) => (
          <KeywordRankRow
            key={`backlink-${link.source} ${link.target}`}
            label={
              <>
                Backlink
                {link.authority != null ? (
                  <> · authority {link.authority}</>
                ) : link.vendorRank != null ? (
                  <> · DataForSEO rank {link.vendorRank}</>
                ) : (
                  ""
                )}
                {link.news ? <> · in the news {day(link.seenAt)}</> : link.isNew ? " · new" : ""}
                {link.nofollow ? " · nofollow" : ""}
                {link.verified === "live" ? <> · live {day(link.verifiedAt)}</> : ""}
                {link.sources?.length ? <> · found by {foundBy(link)}</> : ""}
              </>
            }
            title={link.source}
            detail={<>→ {link.target}</>}
            proof={link.anchor ? <>Anchor text: "{link.anchor}"</> : "No anchor text (image or empty link)."}
            tone={link.isNew ? "is-live" : ""}
          />
        ))}
        {profile.backlinks?.brokenTargets?.map((target) => (
          <KeywordRankRow
            key={`broken-${target.url}`}
            label={
              <>
                Backlinked page answers {target.status} · {formatCount(target.sourceDomains.length)} linking site
                {target.sourceDomains.length === 1 ? "" : "s"}
              </>
            }
            title={target.url}
            detail={
              target.archivedAt ? (
                <>
                  Last archived {target.archivedAt}
                  {target.archivedTitle ? <>: "{target.archivedTitle}"</> : ""}
                </>
              ) : (
                <>Linked from {target.sourceDomains.slice(0, 3).join(", ")}</>
              )
            }
            proof={
              <>
                Add a 301 redirect from this URL to the live page that covers the same topic
                {target.archiveUrl ? <> (old copy: {target.archiveUrl})</> : ""}, so the links count again.
              </>
            }
            tone="is-lost"
          />
        ))}
        {[...(profile.backlinks?.lostLinks || []), ...(profile.backlinks?.nofollowedLinks || [])]
          .slice(0, 12)
          .map((link) => (
            <KeywordRankRow
              key={`lost-${link.source} ${link.target}`}
              label={
                <>
                  {LOST_LABEL[link.reason] || LOST_LABEL[link.status]} · checked {day(link.checkedAt)}
                </>
              }
              title={link.source}
              detail={
                <>
                  {LOST_REASONS[link.reason] || ""} → {link.target}
                </>
              }
              proof={LOST_FIX[link.reason] || LOST_FIX["link-removed"]}
              tone="is-lost"
            />
          ))}
      </div>
      {profile.backlinks && (
        <p>
          {profile.backlinks.crawl && (
            <>
              {formatCount(profile.backlinks.total)} {forCount(profile.backlinks.total, "backlink", "backlinks")} from{" "}
              {formatCount(profile.backlinks.sourceDomains)}{" "}
              {forCount(profile.backlinks.sourceDomains, "domain", "domains")} in Common Crawl's{" "}
              {profile.backlinks.crawl} sample
              {profile.backlinks.lostSourceDomains.length ? (
                <>; no longer seen from {profile.backlinks.lostSourceDomains.slice(0, 5).join(", ")}</>
              ) : (
                ""
              )}
              .
            </>
          )}
          {profile.backlinks.vendor && (
            <>
              {" "}
              DataForSEO counts {formatCount(profile.backlinks.vendor.total)} live{" "}
              {forCount(profile.backlinks.vendor.total, "backlink", "backlinks")} (checked{" "}
              {day(profile.backlinks.vendor.checkedAt)}); the strongest link from each of{" "}
              {formatCount(profile.backlinks.vendor.referringDomains)}{" "}
              {forCount(profile.backlinks.vendor.referringDomains, "site", "sites")} is checked here,{" "}
              {formatCount(profile.backlinks.vendor.newLast30)} of them first seen in the last 30 days.
            </>
          )}
          {profile.backlinks.liveCounts && (
            <>
              {" "}
              Our crawler re-checked them on {day(profile.backlinks.checkedAt)}:{" "}
              {formatCount(profile.backlinks.liveCounts.live)} still link,{" "}
              {formatCount(profile.backlinks.liveCounts.removed + profile.backlinks.liveCounts["page-gone"])} were
              removed.
            </>
          )}
          {profile.backlinks.bing?.added > 0 && (
            <>
              {" "}
              Your Bing Webmaster Tools account added {formatCount(profile.backlinks.bing.added)}{" "}
              {forCount(profile.backlinks.bing.added, "link", "links")} no other source had.
            </>
          )}
          {profile.backlinks.sourceCounts && Object.keys(profile.backlinks.sourceCounts).length > 1 && (
            <>
              {" "}
              Links shown, by where we found them:{" "}
              {Object.entries(profile.backlinks.sourceCounts)
                .map(([source, total]) => `${LINK_SOURCES[source] || source} ${formatCount(total)}`)
                .join(", ")}
              .
            </>
          )}
          {profile.backlinks.assetLinksFiltered > 0 && (
            <>
              {" "}
              {formatCount(profile.backlinks.assetLinksFiltered)}{" "}
              {forCount(profile.backlinks.assetLinksFiltered, "link", "links")} to images, scripts and CDN hosts{" "}
              {forCount(
                profile.backlinks.assetLinksFiltered,
                "is left out because it is an embedded file, not a backlink.",
                "are left out because they are embedded files, not backlinks."
              )}
            </>
          )}
        </p>
      )}
    </section>
  );
}
