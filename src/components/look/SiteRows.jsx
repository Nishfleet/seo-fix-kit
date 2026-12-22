import { useState } from "react";
import { CrawlBandRows } from "./CrawlBand.jsx";
import { TrendLine } from "./TrendLine.jsx";
import { toFixOf } from "../../lib/home-summary.js";
import { bandFromCounts, pagesPerSquare } from "../../lib/crawl-band.js";

const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0");
const changeClass = (value) => (value == null ? "nl-zero" : value < 0 ? "nl-bad" : value === 0 ? "nl-zero" : "");
const ONE_PAGE_SQUARES = 160;
const count = (value, word) => `${value.toLocaleString("en-GB")} ${word}${value === 1 ? "" : "s"}`;

function hasPageCounts(site) {
  return Number(site.pagesNow) > 0 && site.pageStates != null;
}

function lastChange(site) {
  const points = site.points || [];
  const prev = site.scorePrev ?? points.at(-2)?.score;
  if (prev == null) return null;
  return Math.round(Number(site.scoreNow ?? points.at(-1)?.score) - Number(prev));
}

/** @param {any[]} sites */
function worstFirst(sites) {
  const drops = sites.map((site) => ({ site, change: lastChange(site) ?? 0 }));
  const worst = drops.filter((entry) => entry.change < 0).sort((a, b) => a.change - b.change)[0];
  const rest = sites
    .filter((site) => site !== worst?.site)
    .sort((a, b) => Number(a.scoreNow) - Number(b.scoreNow) || String(a.host).localeCompare(String(b.host)));
  return worst ? [worst.site, ...rest] : rest;
}

/** @param {{ sites: any[], hrefFor?: (host: string) => string, changeLabel?: string, detailFor?: (site: any) => string }} props */
export function SiteRows({
  sites: unsorted,
  hrefFor = (host) => `/beta/sites/${encodeURIComponent(host)}`,
  changeLabel: wanted,
  detailFor
}) {
  const [now] = useState(() => Date.now());
  const latest = unsorted.map((site) => new Date(site.latestAt || 0).getTime()).filter(Boolean);
  const changeLabel =
    wanted || (latest.length && now - Math.max(...latest) < 7 * 86400000 ? "This week" : "Last check");
  const sites = worstFirst(unsorted);
  const banded = sites.some(hasPageCounts);
  const per = banded
    ? pagesPerSquare(Math.max(...sites.map((site) => Number(site.pagesNow) || 0)), ONE_PAGE_SQUARES)
    : 1;
  const small = (site) => hasPageCounts(site) && Number(site.pagesNow) <= ONE_PAGE_SQUARES;
  const keyNote =
    per > 1 && sites.some(small)
      ? `Each square is ${per} pages, or one page on sites under ${ONE_PAGE_SQUARES} pages`
      : undefined;
  const rows = sites.map((site) => {
    const change = lastChange(site);
    const toFix = toFixOf(site);
    const pages = Number(site.pagesNow) || 0;
    return {
      key: site.host,
      label: site.host,
      sub: detailFor ? detailFor(site) : "",
      href: hrefFor(site.host),
      pages,
      losing: Number(site.pageStates?.critical) || 0,
      name: `${site.host}: score ${site.scoreNow}${change == null ? "" : `, ${signed(change)} ${changeLabel === "This week" ? "this week" : "at the last check"}`}, ${count(toFix, "problem")} to fix${pages ? `, ${count(pages, "page")}` : ""}`,
      ...(hasPageCounts(site)
        ? { cells: bandFromCounts({ pages, ...site.pageStates }, small(site) ? 1 : per) }
        : { visual: <TrendLine values={(site.points || []).map((point) => Number(point.score))} /> }),
      meta: (
        <span className="nl-home-rowmeta">
          <span className="nl-home-score">
            <small className="nl-home-rowlabel">Score </small>
            {site.scoreNow}
          </span>
          <span className={changeClass(change)}>
            <small className="nl-home-rowlabel">{changeLabel} </small>
            {change == null ? "New" : signed(change)}
          </span>
          <span>
            <small className="nl-home-rowlabel">To fix </small>
            {toFix.toLocaleString("en-GB")}
          </span>
        </span>
      )
    };
  });
  return (
    <CrawlBandRows
      head={
        <p aria-hidden="true" className="nl-home-rowhead">
          <span>Site</span>
          <span>{banded ? "Every page" : "Score by week"}</span>
          <span className="nl-home-rowmeta">
            <span>Score</span>
            <span>{changeLabel}</span>
            <span>To fix</span>
          </span>
        </p>
      }
      keyNote={keyNote}
      per={per}
      rows={rows}
      showKey={banded}
    />
  );
}
