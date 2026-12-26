import { CrawlBandRows } from "./CrawlBand.jsx";
import { TrendLine } from "./TrendLine.jsx";
import { lastCheckChange, toFixText, TREND_CHECKS } from "../../lib/home-summary.js";
import { SITE_SQUARES, bandFromCounts, sitePagesPerSquare } from "../../lib/crawl-band.js";

const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0");
const changeClass = (value) => (value == null ? "nl-zero" : value < 0 ? "nl-bad" : value === 0 ? "nl-zero" : "");
const BAND_MIN_PAGES = 10;
const count = (value, word) => `${value.toLocaleString("en-GB")} ${word}${value === 1 ? "" : "s"}`;

function hasPageCounts(site) {
  return Number(site.pagesNow) > 0 && site.pageStates != null;
}

/** @param {any[]} sites
 * @returns {boolean} whether the page squares say more than the To fix column: at least one site has enough pages
 * to draw a band, the same floor the report uses for its section bands */
function bandsInform(sites) {
  return sites.some((site) => hasPageCounts(site) && Number(site.pagesNow) >= BAND_MIN_PAGES);
}

/** @param {any[]} sites
 * @returns {any[]} lowest score first, then by name: the same order as the Sites list */
function worstFirst(sites) {
  return [...sites].sort(
    (a, b) => Number(a.scoreNow) - Number(b.scoreNow) || String(a.host).localeCompare(String(b.host))
  );
}

/** @param {{ points: Array<{ score: number | string }>, others: boolean }} props */
function SiteTrend({ points, others }) {
  if (points.length < TREND_CHECKS)
    return (
      <span aria-hidden="true" className="nl-zero nl-home-notrend">
        {others ? "–" : ""}
      </span>
    );
  return <TrendLine values={points.map((point) => Number(point.score))} />;
}

/** @param {{ sites: any[], hrefFor?: (host: string) => string, changeLabel?: string, detailFor?: (site: any) => string }} props */
export function SiteRows({
  sites: unsorted,
  hrefFor = (host) => `/beta/sites/${encodeURIComponent(host)}`,
  changeLabel: wanted,
  detailFor
}) {
  const changeLabel = wanted || "Change";
  const sites = worstFirst(unsorted);
  const banded = bandsInform(sites);
  const trends = sites.some((site) => (site.points || []).length >= TREND_CHECKS);
  const scales = [...new Set(sites.filter(hasPageCounts).map((site) => sitePagesPerSquare(Number(site.pagesNow))))];
  const per = scales.length ? Math.max(...scales) : 1;
  const keyNote =
    scales.length > 1 ? `Up to ${per} pages a square, so each site fits in ${SITE_SQUARES} squares` : undefined;
  const rows = sites.map((site) => {
    const change = lastCheckChange(site);
    const toFix = toFixText(site);
    const pages = Number(site.pagesNow) || 0;
    return {
      key: site.host,
      label: site.host,
      sub: detailFor ? detailFor(site) : "",
      href: hrefFor(site.host),
      pages,
      losing: Number(site.pageStates?.critical) || 0,
      name: `${site.host}: score ${site.scoreNow}${change == null ? "" : `, ${signed(change)} since the last check`}, ${site.toFixPending ? "problems not counted yet" : `${toFix} to fix`}${pages ? `, ${count(pages, "page")}` : ""}`,
      ...(banded && hasPageCounts(site)
        ? { cells: bandFromCounts({ pages, ...site.pageStates }, sitePagesPerSquare(pages)) }
        : { visual: <SiteTrend others={trends} points={site.points || []} /> }),
      meta: (
        <span className="nl-home-rowmeta">
          <span className="nl-home-score">
            <small className="nl-home-rowlabel">Score </small>
            {site.scoreNow}
          </span>
          <span className={changeClass(change)}>
            <small className="nl-home-rowlabel">{changeLabel} </small>
            {change == null ? "–" : signed(change)}
          </span>
          <span>
            <small className="nl-home-rowlabel">To fix </small>
            {toFix}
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
          <span>{banded ? "Every page" : trends ? "Score by week" : ""}</span>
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
