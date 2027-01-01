import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Badge } from "../../components/AppStates.jsx";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import DataAllowanceMeter from "../../components/DataAllowanceMeter.jsx";
import {
  defaultDirection,
  filterKeywordRows,
  markTrackedRows,
  planTrackSelection,
  sortKeywordRows,
  trackSelectionMessage,
  trackedKeywordSet
} from "../../../shared/keyword-table.js";
import { COUNTRY_OPTIONS } from "../../lib/countries.js";
import { useRankKeywords } from "./useRankKeywords.js";
import { PlanBriefButton } from "./PlanBriefButton.jsx";
import { APP_MODES, ENGINE_LABELS } from "../../../shared/engine-keywords.js";
import { trafficEstimateLines } from "../../../shared/traffic-estimate.js";
import { researchQuery } from "./report-view-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const dash = (value) => (value === null || value === undefined ? "—" : value);
const count = (value) => (value === null || value === undefined ? "—" : formatCount(value));
const signed = (value) =>
  value === null || value === undefined ? "—" : `${value > 0 ? "+" : ""}${formatCount(value)}`;

const INTENT_OPTIONS = ["commercial", "transactional", "informational", "navigational"];
const PAGE_ROWS = 50;

function SortHeader({ id, label, sort, onSort }) {
  const active = sort.key === id;
  return (
    <th aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"} scope="col">
      <button className="keyword-sort" onClick={() => onSort(id)} type="button">
        {label}
        <span aria-hidden="true">{active ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</span>
      </button>
    </th>
  );
}

function KeywordTable({
  rows,
  ranked = false,
  gap = false,
  pooled = false,
  rivals = false,
  tracking = null,
  reportId = ""
}) {
  const [filters, setFilters] = useState({
    include: "",
    exclude: "",
    minVolume: "",
    maxDifficulty: "",
    intent: "",
    hideTracked: false
  });
  const [sort, setSort] = useState({ key: "", direction: "desc" });
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const [trackState, setTrackState] = useState({ busy: false, tone: "", message: "" });
  if (!rows.length) return <p className="field-note">No keywords came back for that.</p>;
  const list = tracking?.list;
  const canTrack = Boolean(list?.cap);
  const marked = canTrack ? markTrackedRows(rows, trackedKeywordSet(list.keywords)) : rows;
  const shown = sortKeywordRows(filterKeywordRows(marked, filters), sort.key, sort.direction);
  const visible = showAll ? shown : shown.slice(0, PAGE_ROWS);
  const pickable = shown.filter((row) => !row.tracked).map((row) => row.keyword);
  const pickedShown = pickable.filter((keyword) => picked.has(keyword));
  const allPicked = pickable.length > 0 && pickedShown.length === pickable.length;
  const set = (name) => (event) => setFilters((current) => ({ ...current, [name]: event.target.value }));
  const toggle = (keyword) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(keyword)) next.delete(keyword);
      else next.add(keyword);
      return next;
    });
  const toggleAll = () =>
    setPicked((current) => {
      const next = new Set(current);
      for (const keyword of pickable) {
        if (allPicked) next.delete(keyword);
        else next.add(keyword);
      }
      return next;
    });
  async function trackPicked() {
    const plan = planTrackSelection(pickedShown, list.keywords, list.cap);
    const counts = { skipped: plan.skipped.length, already: plan.already, cap: list.cap };
    if (!plan.add.length) {
      setTrackState({ busy: false, tone: "error", message: trackSelectionMessage(counts) });
      return;
    }
    setTrackState({ busy: true, tone: "", message: "" });
    const { ok, payload } = await tracking.save({ add: plan.add });
    if (!ok) {
      setTrackState({ busy: false, tone: "error", message: apiErrorMessage(payload, "That didn’t save. Try again.") });
      return;
    }
    setPicked(new Set());
    setTrackState({
      busy: false,
      tone: "success",
      message: trackSelectionMessage({ ...counts, added: plan.add.length })
    });
  }
  const onSort = (key) =>
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: defaultDirection(key) }
    );
  async function copyKeywords() {
    try {
      await navigator.clipboard.writeText(shown.map((row) => row.keyword).join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <>
      <div className="keyword-filters" role="group" aria-label="Filter keywords">
        <label>
          Include words
          <input onChange={set("include")} placeholder="price, best" type="text" value={filters.include} />
        </label>
        <label>
          Exclude words
          <input onChange={set("exclude")} placeholder="free, jobs" type="text" value={filters.exclude} />
        </label>
        <label>
          Min searches
          <input inputMode="numeric" min="0" onChange={set("minVolume")} type="number" value={filters.minVolume} />
        </label>
        <label>
          Max difficulty
          <input
            inputMode="numeric"
            max="100"
            min="0"
            onChange={set("maxDifficulty")}
            type="number"
            value={filters.maxDifficulty}
          />
        </label>
        <label>
          Intent
          <select onChange={set("intent")} value={filters.intent}>
            <option value="">Any</option>
            {INTENT_OPTIONS.map((intent) => (
              <option key={intent} value={intent}>
                {intent[0].toUpperCase() + intent.slice(1)}
              </option>
            ))}
          </select>
        </label>
        {canTrack && (
          <label className="keyword-hide-tracked">
            <input
              checked={filters.hideTracked}
              onChange={(event) => setFilters((current) => ({ ...current, hideTracked: event.target.checked }))}
              type="checkbox"
            />
            Hide tracked
          </label>
        )}
      </div>
      <p className="field-note keyword-filter-count">
        {shown.length === rows.length
          ? forCount(rows.length, "1 keyword", `${formatCount(rows.length)} keywords`)
          : forCount(
              rows.length,
              `${formatCount(shown.length)} of 1 keyword matches`,
              `${formatCount(shown.length)} of ${formatCount(rows.length)} keywords match`
            )}
        {shown.length > 0 && (
          <>
            {" · "}
            <button className="text-button" onClick={copyKeywords} type="button">
              {copied ? "Copied" : "Copy keywords"}
            </button>
          </>
        )}
        {canTrack && (
          <>
            {" · "}
            <BusyButton
              className="text-button"
              disabled={!pickedShown.length || trackState.busy}
              onClick={trackPicked}
              type="button"
            >
              {trackState.busy
                ? "Saving…"
                : pickedShown.length
                  ? `Track ${formatCount(pickedShown.length)} selected`
                  : "Track selected"}
            </BusyButton>
            {" · "}
            {formatCount(list.keywords.length)} of {formatCount(list.cap)} tracked
          </>
        )}
      </p>
      {trackState.message && <StatusMessage tone={trackState.tone}>{trackState.message}</StatusMessage>}
      {shown.length ? (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                {canTrack && (
                  <th className="keyword-pick" scope="col">
                    <input
                      aria-label={allPicked ? "Clear the selection" : "Select every matching keyword not yet tracked"}
                      checked={allPicked}
                      disabled={!pickable.length}
                      onChange={toggleAll}
                      ref={(input) => {
                        if (input) input.indeterminate = pickedShown.length > 0 && !allPicked;
                      }}
                      type="checkbox"
                    />
                  </th>
                )}
                <SortHeader id="keyword" label="Keyword" onSort={onSort} sort={sort} />
                <SortHeader id="monthly" label="Searches a month" onSort={onSort} sort={sort} />
                <SortHeader id="difficulty" label="Difficulty" onSort={onSort} sort={sort} />
                <SortHeader id="cpc" label="CPC" onSort={onSort} sort={sort} />
                <th scope="col">Intent</th>
                {ranked && <SortHeader id="position" label="Position" onSort={onSort} sort={sort} />}
                {gap && <SortHeader id="yourPosition" label="Yours" onSort={onSort} sort={sort} />}
                {pooled && (
                  <SortHeader id="impressions" label="Search Console impressions" onSort={onSort} sort={sort} />
                )}
                {rivals && <th scope="col">Rivals ranking</th>}
                {reportId && (
                  <th scope="col">
                    <span className="visually-hidden">Brief</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.keyword}>
                  {canTrack && (
                    <td className="keyword-pick">
                      <input
                        aria-label={row.tracked ? `${row.keyword} is tracked` : `Select ${row.keyword}`}
                        checked={!row.tracked && picked.has(row.keyword)}
                        disabled={row.tracked}
                        onChange={() => toggle(row.keyword)}
                        type="checkbox"
                      />
                    </td>
                  )}
                  <th scope="row">
                    {row.keyword}
                    {row.tracked && (
                      <>
                        {" "}
                        <Badge>Tracked</Badge>
                      </>
                    )}
                  </th>
                  <td>{count(row.monthly)}</td>
                  <td>{dash(row.difficulty)}</td>
                  <td>{row.cpc === null ? "—" : <>${row.cpc.toFixed(2)}</>}</td>
                  <td>{dash(row.intent)}</td>
                  {ranked && <td>{row.position ? <>#{row.position}</> : "—"}</td>}
                  {gap && <td>{row.yourPosition ? <>#{row.yourPosition}</> : "Not ranking"}</td>}
                  {pooled && <td>{count(row.searchConsole?.impressions)}</td>}
                  {rivals && (
                    <td>
                      {(row.competitors || [])
                        .map((rival) => `${rival.domain}${rival.position ? ` #${rival.position}` : ""}`)
                        .join(", ") || "—"}
                    </td>
                  )}
                  {reportId && (
                    <td>
                      <PlanBriefButton
                        from={gap ? "keyword-gap" : "keyword-research"}
                        keyword={row.keyword}
                        reportId={reportId}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="field-note">No keywords match these filters.</p>
      )}
      {shown.length > PAGE_ROWS && (
        <button className="app-button-secondary" onClick={() => setShowAll((value) => !value)} type="button">
          {showAll ? `Show the first ${PAGE_ROWS}` : `Show all ${formatCount(shown.length)}`}
        </button>
      )}
    </>
  );
}

const LINK_REPORTS = [
  { id: "summary", label: "Overview and trend" },
  { id: "backlinks", label: "Best backlinks" },
  { id: "referring_domains", label: "Referring domains" },
  { id: "anchors", label: "Anchor text" },
  { id: "new_lost", label: "New and lost, last 30 days" },
  { id: "intersect", label: "Sites that link to rivals, not you" },
  { id: "broken", label: "A rival's dead pages that still get links" },
  { id: "bulk", label: "Compare up to 200 domains" }
];

const LINK_TARGET_LABELS = {
  intersect: "Rivals, up to 3, separated by commas",
  broken: "Rival domain",
  bulk: "Domains, one per line or separated by commas"
};

function LinkRows({ links }) {
  if (!links.rows.length) return <p className="field-note">Nothing came back for that.</p>;
  const { report } = links;
  return (
    <div className="search-performance-scroll">
      {report === "broken" && (
        <p className="field-note">
          These pages are gone, and each site still links to them. They now show in Who to ask for a link next, with a
          draft that offers your page instead.
        </p>
      )}
      <table className="search-performance-table">
        <thead>
          {report === "referring_domains" && (
            <tr>
              <th scope="col">Domain</th>
              <th scope="col">Rank</th>
              <th scope="col">Backlinks</th>
              <th scope="col">First seen</th>
            </tr>
          )}
          {report === "anchors" && (
            <tr>
              <th scope="col">Anchor text</th>
              <th scope="col">Referring domains</th>
              <th scope="col">Backlinks</th>
            </tr>
          )}
          {report === "bulk" && (
            <tr>
              <th scope="col">Domain</th>
              <th scope="col">Rank</th>
              <th scope="col">Referring domains</th>
              <th scope="col">Organic visits a month</th>
              <th scope="col">Keywords</th>
            </tr>
          )}
          {report === "intersect" && (
            <tr>
              <th scope="col">Linking site</th>
              <th scope="col">Rank</th>
              {links.rivals.map((rival) => (
                <th key={rival} scope="col">
                  {rival}
                </th>
              ))}
            </tr>
          )}
          {report === "broken" && (
            <tr>
              <th scope="col">Linking page</th>
              <th scope="col">Dead page</th>
              <th scope="col">Rank</th>
            </tr>
          )}
          {(report === "backlinks" || report === "new_lost") && (
            <tr>
              <th scope="col">Linking page</th>
              <th scope="col">Points to</th>
              <th scope="col">Anchor</th>
              <th scope="col">Rank</th>
              <th scope="col">{report === "new_lost" ? "Status" : "Follow"}</th>
            </tr>
          )}
        </thead>
        <tbody>
          {links.rows.map((row, index) => {
            if (report === "referring_domains")
              return (
                <tr key={row.domain}>
                  <th scope="row">{row.domain}</th>
                  <td>{dash(row.rank)}</td>
                  <td>{count(row.backlinks)}</td>
                  <td>{dash(row.firstSeen)}</td>
                </tr>
              );
            if (report === "anchors")
              return (
                <tr key={`${row.anchor}-${index}`}>
                  <th scope="row">{row.anchor || "(no text)"}</th>
                  <td>{count(row.referringDomains)}</td>
                  <td>{count(row.backlinks)}</td>
                </tr>
              );
            if (report === "bulk")
              return (
                <tr key={row.domain}>
                  <th scope="row">{row.domain}</th>
                  <td>{dash(row.rank)}</td>
                  <td>{count(row.referringDomains)}</td>
                  <td>{count(row.organicTraffic)}</td>
                  <td>{count(row.organicKeywords)}</td>
                </tr>
              );
            if (report === "intersect")
              return (
                <tr key={row.domain}>
                  <th scope="row">{row.domain}</th>
                  <td>{dash(row.rank)}</td>
                  {links.rivals.map((rival) => (
                    <td key={rival}>{count(row.linksTo[rival])}</td>
                  ))}
                </tr>
              );
            if (report === "broken")
              return (
                <tr key={`${row.from}-${index}`}>
                  <th scope="row">
                    <a href={row.from} rel="noreferrer nofollow" target="_blank">
                      {row.fromDomain || row.from}
                    </a>
                  </th>
                  <td>
                    {row.deadTitle ? <>{row.deadTitle} · </> : null}
                    <a href={`https://web.archive.org/web/2024/${row.to}`} rel="noreferrer nofollow" target="_blank">
                      {row.to}
                    </a>
                  </td>
                  <td>{dash(row.rank)}</td>
                </tr>
              );
            return (
              <tr key={`${row.from}-${index}`}>
                <th scope="row">
                  <a href={row.from} rel="noreferrer nofollow" target="_blank">
                    {row.fromDomain || row.from}
                  </a>
                </th>
                <td>{row.to}</td>
                <td>{row.anchor || "—"}</td>
                <td>{dash(row.rank)}</td>
                <td>
                  {report === "new_lost" ? (
                    row.lost ? (
                      <>Lost {row.lostOn}</>
                    ) : (
                      <>New {row.firstSeen}</>
                    )
                  ) : row.dofollow ? (
                    "Follow"
                  ) : (
                    "Nofollow"
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const SEED_MODES = ["related", "suggestions", "questions", "ideas", "library", "content"];
const KEYWORD_LOOKUPS = [
  ["ranked", "Keywords a site ranks for"],
  ["paid", "Keywords a site buys ads on"],
  ["top_pages", "A site’s top pages"],
  ["overview", "A site’s traffic overview"],
  ["traffic", "A site’s traffic estimate (all sources)"],
  ["suggestions", "Phrases that contain a seed"],
  ["questions", "Questions people ask"],
  ["related", "Keywords related to a seed"],
  ["ideas", "Keyword ideas on a topic"],
  ["library", "Our keyword library (free)"],
  ["content", "Pages on a topic (content explorer)"],
  ["amazon", "Amazon searches for a seed"],
  ["youtube", "YouTube suggestions for a seed"],
  ["app_store", "Keywords an App Store app ranks for"],
  ["google_play", "Keywords a Google Play app ranks for"],
  ["gap", "Keyword gap against up to 5 rivals"],
  ["metrics", "Searches and difficulty for my list"],
  ["global", "Worldwide searches by country for my list"],
  ["serp", "Page one for a search term"]
];
const splitList = (text) =>
  String(text || "")
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

function SerpTable({ serp }) {
  if (!serp.organic.length) return <p className="field-note">No results came back for that search.</p>;
  return (
    <>
      <p className="field-note">
        {serp.yourPosition ? <>Your site is #{serp.yourPosition}.</> : "Your site isn’t on page one."}
        {serp.aiOverview && (
          <> AI Overview cites {serp.aiOverview.length ? serp.aiOverview.join(", ") : "no sites"}.</>
        )}{" "}
        {serp.cached ? "From a recent check, at no cost." : "One paid lookup."}
      </p>
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Position</th>
              <th scope="col">Page</th>
              <th scope="col">Site</th>
            </tr>
          </thead>
          <tbody>
            {serp.organic.map((row) => (
              <tr key={`${row.position}-${row.url}`}>
                <td>#{row.position}</td>
                <th scope="row">
                  <a href={row.url} rel="noopener noreferrer" target="_blank">
                    {row.title || row.url}
                  </a>
                </th>
                <td>{row.domain}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
const ENGINE_SEED_MODES = ["amazon", "youtube"];

function EngineTable({ research }) {
  const app = APP_MODES.includes(research.mode);
  if (!research.keywords.length) return <p className="field-note">Nothing came back for that.</p>;
  return (
    <>
      <p className="field-note">
        {research.mode === "youtube"
          ? "YouTube’s own suggestions, in the order it shows them. YouTube publishes no search counts."
          : `Monthly searches on ${ENGINE_LABELS[research.mode]}, estimated by DataForSEO.`}{" "}
        {research.cached ? "From a recent lookup, at no cost." : "One paid lookup."}
      </p>
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Keyword</th>
              {research.mode === "youtube" ? <th scope="col">Order</th> : <th scope="col">Searches a month</th>}
              {app && <th scope="col">App’s position</th>}
            </tr>
          </thead>
          <tbody>
            {research.keywords.map((row) => (
              <tr key={row.keyword}>
                <th scope="row">{row.keyword}</th>
                <td>{research.mode === "youtube" ? row.order : count(row.monthly)}</td>
                {app && <td>{row.position ? `#${row.position}` : "—"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function GlobalTable({ result }) {
  return (
    <>
      <p className="field-note">
        Estimated monthly searches across every country, from clickstream panels, with the biggest countries.{" "}
        {result.cached
          ? "From recent lookups, at no cost."
          : "One paid lookup for the new keywords, about $0.18 from your allowance."}
        {result.skipped?.length > 0 && <> Left out (under 3 letters): {result.skipped.join(", ")}.</>}
      </p>
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Keyword</th>
              <th scope="col">Worldwide a month</th>
              <th scope="col">Top countries</th>
            </tr>
          </thead>
          <tbody>
            {result.keywords.map((row) => (
              <tr key={row.keyword}>
                <th scope="row">{row.keyword}</th>
                <td>{count(row.global)}</td>
                <td>
                  {row.countries.length
                    ? row.countries
                        .slice(0, 5)
                        .map((country) => `${country.country} ${formatCount(country.monthly)}`)
                        .join(", ")
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const SEED_HEADINGS = {
  related: "Related to",
  suggestions: "Phrases with",
  questions: "Questions about",
  ideas: "Ideas around",
  library: "In our library:"
};

function ContentTable({ rows }) {
  if (!rows.length) return <p className="field-note">No pages came back for that.</p>;
  const outreach = rows.filter((row) => !row.linksToYou).length;
  return (
    <>
      <p className="field-note">
        {formatCount(outreach)} of {formatCount(rows.length)} {forCount(rows.length, "page", "pages")} are on sites that
        don’t link to you yet. Strongest sites first.
      </p>
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Page</th>
              <th scope="col">Site rank</th>
              <th scope="col">Published</th>
              <th scope="col">Links to you</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.url}>
                <th scope="row">
                  <a href={row.url} rel="noreferrer nofollow" target="_blank">
                    {row.title || row.url.replace(/^https?:\/\//, "")}
                  </a>
                  <small>{row.domain}</small>
                </th>
                <td>{dash(row.domainRank)}</td>
                <td>{dash(row.published)}</td>
                <td>{row.linksToYou ? "Yes" : "Not yet"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PaidTable({ rows }) {
  if (!rows.length) return <p className="field-note">No Google ads found for that site in this country.</p>;
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table">
        <thead>
          <tr>
            <th scope="col">Search term</th>
            <th scope="col">Searches a month</th>
            <th scope="col">CPC</th>
            <th scope="col">Ad position</th>
            <th scope="col">Ad</th>
            <th scope="col">Spend a month (est.)</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 100).map((row) => (
            <tr key={row.keyword}>
              <th scope="row">{row.keyword}</th>
              <td>{count(row.monthly)}</td>
              <td>{row.cpc === null ? "—" : <>${row.cpc.toFixed(2)}</>}</td>
              <td>{count(row.position)}</td>
              <td>
                <strong>{row.title || "—"}</strong>
                {row.description ? <small className="research-ad-text">{row.description}</small> : null}
                {row.url ? (
                  <small className="research-ad-text">
                    <a href={row.url} rel="noreferrer noopener" target="_blank">
                      {row.url.replace(/^https?:\/\//, "")}
                    </a>
                  </small>
                ) : null}
              </td>
              <td>{row.spend === null ? "—" : <>${formatCount(Math.round(row.spend))}</>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PageTable({ rows }) {
  if (!rows.length) return <p className="field-note">No pages came back for that.</p>;
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table">
        <thead>
          <tr>
            <th scope="col">Page</th>
            <th scope="col">Visits a month</th>
            <th scope="col">Keywords</th>
            <th scope="col">Top 3</th>
            <th scope="col">Top 10</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 50).map((row) => (
            <tr key={row.url}>
              <th scope="row">
                <a href={row.url} rel="noreferrer noopener" target="_blank">
                  {row.url.replace(/^https?:\/\//, "")}
                </a>
              </th>
              <td>{count(row.traffic === null ? null : Math.round(row.traffic))}</td>
              <td>{count(row.keywords)}</td>
              <td>{count(row.top3)}</td>
              <td>{count(row.top10)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Overview({ overview }) {
  const organic = overview.organic;
  const first = overview.history[0];
  return (
    <div className="research-metrics">
      <Metric label="Visits a month" value={count(organic.traffic === null ? null : Math.round(organic.traffic))} />
      <Metric label="Ranking keywords" value={count(organic.keywords)} />
      <Metric label="In the top 3" value={count(organic.top3)} />
      <Metric label="In the top 10" value={count(organic.top10)} />
      <Metric label="New this month" value={count(organic.newKeywords)} />
      <Metric label="Lost this month" value={count(organic.lostKeywords)} />
      {first && first.keywords !== null && organic.keywords !== null && (
        <Metric label={<>Keywords since {first.month}</>} value={signed(organic.keywords - first.keywords)} />
      )}
    </div>
  );
}

const SOURCE_STATUS = {
  used: "used",
  none: "no figures",
  off: "not switched on",
  capped: "monthly allowance used",
  failed: "didn’t answer"
};

function TrafficEstimate({ estimate }) {
  const organic = estimate.organic;
  return (
    <>
      <p className="field-note">
        <Badge>Estimate</Badge> Third-party models and popularity ranks, not measured visits. Only your own Search
        Console and analytics figures are measured.
      </p>
      <div className="research-metrics">
        <Metric label="Est. Google visits a month" value={count(organic?.monthly ?? null)} />
        <Metric
          label="Likely range"
          value={organic ? `${formatCount(organic.low)}–${formatCount(organic.high)}` : "—"}
        />
        <Metric label="Confidence" value={dash(organic?.confidence)} />
        <Metric
          label="Tranco rank"
          value={estimate.ranks.tranco ? `#${formatCount(estimate.ranks.tranco.rank)}` : "—"}
        />
        <Metric
          label="Cloudflare Radar"
          value={
            estimate.ranks.radar
              ? estimate.ranks.radar.rank
                ? `#${formatCount(estimate.ranks.radar.rank)}`
                : `Top ${formatCount(estimate.ranks.radar.bucket)}`
              : "—"
          }
        />
        {estimate.measured && (
          <Metric label="AI assistant visits a month" value={count(estimate.measured.aiSessions)} />
        )}
      </div>
      <ul className="field-note">
        {trafficEstimateLines(estimate).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="field-note">
        Sources:{" "}
        {estimate.sources
          .map((source) => `${source.label} (${SOURCE_STATUS[source.status] || source.status})`)
          .join(", ")}
        .
      </p>
    </>
  );
}

function useAction(path) {
  const [state, setState] = useState({ status: "idle", error: "", data: null });
  async function run(body) {
    setState({ status: "loading", error: "", data: null });
    const { ok, payload } = await apiRequest(path, { method: "POST", body });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That didn’t work. Try again."), data: null });
      return;
    }
    setState({ status: "idle", error: "", data: payload });
  }
  return { ...state, run };
}

export default function ResearchPanel({ reportId }) {
  const checks = useFieldErrors();
  const linkChecks = useFieldErrors();
  const base = `/api/reports/${encodeURIComponent(reportId)}`;
  const status = useQuery(researchQuery(reportId));
  const [keywordForm, setKeywordForm] = useState({
    mode: "ranked",
    seed: "",
    target: "",
    rivals: "",
    keywords: "",
    keyword: "",
    compare: "",
    country: ""
  });
  const [shown, setShown] = useState("");
  const [linkTarget, setLinkTarget] = useState("");
  const [linkReport, setLinkReport] = useState("summary");
  const keywords = useAction(`${base}/keyword-research`);
  const links = useAction(`${base}/backlink-depth`);
  const gapAction = useAction(`${base}/keyword-gap`);
  const metricsAction = useAction(`${base}/keyword-metrics`);
  const serpAction = useAction(`${base}/serp-results`);
  const tracking = useRankKeywords(reportId);
  if (!status.data?.available) return null;
  const country = keywordForm.country || status.data.country || "US";
  const mode = keywordForm.mode;
  const action =
    mode === "gap"
      ? gapAction
      : mode === "metrics" || mode === "global"
        ? metricsAction
        : mode === "serp"
          ? serpAction
          : keywords;
  const shownAction =
    shown === "gap" ? gapAction : shown === "metrics" ? metricsAction : shown === "serp" ? serpAction : keywords;
  function submitKeywords() {
    setShown(
      mode === "gap" || mode === "metrics" || mode === "serp" ? mode : mode === "global" ? "metrics" : "keywords"
    );
    if (mode === "gap") gapAction.run({ competitors: splitList(keywordForm.rivals), country });
    else if (mode === "metrics") metricsAction.run({ keywords: splitList(keywordForm.keywords), country });
    else if (mode === "global") metricsAction.run({ keywords: splitList(keywordForm.keywords), global: true });
    else if (mode === "serp") serpAction.run({ keyword: keywordForm.keyword, country });
    else
      keywords.run({
        mode,
        country,
        ...(SEED_MODES.includes(mode) || ENGINE_SEED_MODES.includes(mode)
          ? { seed: keywordForm.seed }
          : keywordForm.target
            ? { target: keywordForm.target }
            : {}),
        ...(mode === "traffic" && keywordForm.compare ? { compare: splitList(keywordForm.compare) } : {})
      });
  }
  const research = shown === "keywords" ? keywords.data?.research : null;
  const gapResult = shown === "gap" ? gapAction.data?.gap : null;
  const metricsResult = shown === "metrics" ? metricsAction.data?.metrics : null;
  const serpResult = shown === "serp" ? serpAction.data?.serp : null;
  const backlinks = links.data?.backlinks;
  const linkRows = links.data?.links;
  return (
    <section className="research-panel" aria-labelledby="research-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Keyword and link research</p>
        <h2 id="research-heading">Find keywords and check any site’s links</h2>
        <p>
          Each new keyword or domain uses one paid lookup from your plan’s monthly data allowance, usually $0.01 to
          $0.03; worldwide searches by country cost about $0.18 a lookup. Answers are kept for up to a month, so asking
          again is free.
        </p>
        <DataAllowanceMeter />
      </div>
      <form
        {...checks.formProps}
        className="content-score-form"
        onSubmit={checks.guard((event) => {
          event.preventDefault();
          submitKeywords();
        })}
      >
        <label>
          Look up
          <select
            onChange={(event) => setKeywordForm({ ...keywordForm, mode: event.target.value })}
            value={keywordForm.mode}
          >
            {KEYWORD_LOOKUPS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {mode === "gap" && (
          <>
            <label>
              Rivals, up to {status.data.limits?.gapCompetitors || 5}, separated by commas
              <input
                {...checks.fieldProps("research-rivals", "Rivals")}
                onChange={(event) => setKeywordForm({ ...keywordForm, rivals: event.target.value })}
                placeholder="rival.com, other.com"
                required
                value={keywordForm.rivals}
              />
            </label>
            {checks.errorFor("research-rivals")}
          </>
        )}
        {(mode === "metrics" || mode === "global") && (
          <>
            <label>
              Keywords, one per line (up to {status.data.limits?.metricsKeywords || 100})
              <textarea
                {...checks.fieldProps("research-keywords", "Keywords")}
                onChange={(event) => setKeywordForm({ ...keywordForm, keywords: event.target.value })}
                placeholder={"standing desk\nergonomic chair"}
                required
                rows={4}
                value={keywordForm.keywords}
              />
              {mode === "global" && (
                <span className="field-note">
                  Covers every country. About $0.18 from your allowance per lookup, whatever the number of keywords, and
                  free when every keyword was looked up in the last 30 days.
                </span>
              )}
            </label>
            {checks.errorFor("research-keywords")}
          </>
        )}
        {mode === "traffic" && (
          <label>
            Compare with (optional, up to 20 domains)
            <textarea
              onChange={(event) => setKeywordForm({ ...keywordForm, compare: event.target.value })}
              placeholder={"rival.com\nother.com"}
              rows={3}
              value={keywordForm.compare}
            />
          </label>
        )}
        {mode === "serp" && (
          <>
            <label>
              Search term
              <input
                {...checks.fieldProps("research-term", "Search term")}
                maxLength={80}
                onChange={(event) => setKeywordForm({ ...keywordForm, keyword: event.target.value })}
                required
                value={keywordForm.keyword}
              />
            </label>
            {checks.errorFor("research-term")}
          </>
        )}
        {mode !== "gap" &&
          mode !== "metrics" &&
          mode !== "serp" &&
          (SEED_MODES.includes(keywordForm.mode) || ENGINE_SEED_MODES.includes(keywordForm.mode) ? (
            <>
              <label>
                {keywordForm.mode === "content" ? "Topic" : "Seed keyword"}
                <input
                  {...checks.fieldProps("research-seed", keywordForm.mode === "content" ? "Topic" : "Seed keyword")}
                  maxLength={80}
                  onChange={(event) => setKeywordForm({ ...keywordForm, seed: event.target.value })}
                  required
                  value={keywordForm.seed}
                />
              </label>
              {checks.errorFor("research-seed")}
            </>
          ) : (
            <>
              <label>
                {mode === "app_store"
                  ? "App Store link or app number"
                  : mode === "google_play"
                    ? "Google Play link or app id"
                    : "Domain (leave empty for your site)"}
                <input
                  {...checks.fieldProps(
                    "research-target",
                    mode === "google_play" ? "Google Play app" : "App Store app"
                  )}
                  onChange={(event) => setKeywordForm({ ...keywordForm, target: event.target.value })}
                  placeholder={
                    mode === "app_store"
                      ? "https://apps.apple.com/us/app/id835599320"
                      : mode === "google_play"
                        ? "com.example.app"
                        : "rival.com"
                  }
                  required={APP_MODES.includes(mode)}
                  value={keywordForm.target}
                />
              </label>
              {checks.errorFor("research-target")}
            </>
          ))}
        {mode !== "content" && mode !== "global" && (
          <label>
            Country
            <select
              onChange={(event) => setKeywordForm({ ...keywordForm, country: event.target.value })}
              value={country}
            >
              {COUNTRY_OPTIONS.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        <BusyButton className="app-button-secondary" disabled={action.status === "loading"} type="submit">
          {action.status === "loading" ? "Looking up…" : "Look up"}
        </BusyButton>
      </form>
      {shownAction.status === "error" && <StatusMessage tone="error">{shownAction.error}</StatusMessage>}
      {gapResult && (
        <div aria-live="polite">
          <h3>Keywords {gapResult.competitors.map((rival) => rival.domain).join(", ")} rank for where you’re behind</h3>
          {gapResult.brandedRemoved > 0 && (
            <p className="field-note">
              {formatCount(gapResult.brandedRemoved)} brand {forCount(gapResult.brandedRemoved, "search", "searches")}{" "}
              left out.
            </p>
          )}
          <KeywordTable reportId={reportId} gap rivals rows={gapResult.keywords} tracking={tracking} />
        </div>
      )}
      {metricsResult?.mode === "global" && (
        <div aria-live="polite">
          <h3>Worldwide searches</h3>
          <GlobalTable result={metricsResult} />
        </div>
      )}
      {metricsResult && metricsResult.mode !== "global" && (
        <div aria-live="polite">
          <h3>Your keywords</h3>
          <KeywordTable reportId={reportId} rows={metricsResult.keywords} tracking={tracking} />
        </div>
      )}
      {serpResult && (
        <div aria-live="polite">
          <h3>Page one for “{serpResult.keyword}”</h3>
          <SerpTable serp={serpResult} />
        </div>
      )}
      {research && (
        <div aria-live="polite">
          {research.gap && (
            <>
              <h3>Keywords {research.target} ranks for where you’re behind</h3>
              <KeywordTable reportId={reportId} gap ranked rows={research.gap} tracking={tracking} />
            </>
          )}
          {research.mode === "content" && (
            <>
              <h3>Pages about “{research.seed}”</h3>
              <ContentTable rows={research.pages} />
            </>
          )}
          {SEED_MODES.includes(research.mode) && research.mode !== "content" && (
            <>
              <h3>
                {SEED_HEADINGS[research.mode]} “{research.seed}”
              </h3>
              <KeywordTable
                reportId={reportId}
                pooled={research.mode === "library"}
                rows={research.keywords}
                tracking={tracking}
              />
            </>
          )}
          {ENGINE_SEED_MODES.includes(research.mode) && (
            <>
              <h3>
                {ENGINE_LABELS[research.mode]}: “{research.seed}”
              </h3>
              <EngineTable research={research} />
            </>
          )}
          {APP_MODES.includes(research.mode) && (
            <>
              <h3>
                What app {research.app} ranks for on {ENGINE_LABELS[research.mode]}
              </h3>
              <EngineTable research={research} />
            </>
          )}
          {research.mode === "ranked" && (
            <>
              <h3>What {research.target} ranks for</h3>
              <KeywordTable reportId={reportId} ranked rows={research.keywords} tracking={tracking} />
            </>
          )}
          {research.mode === "paid" && (
            <>
              <h3>Google ads {research.target} runs</h3>
              <PaidTable rows={research.keywords} />
            </>
          )}
          {research.mode === "top_pages" && (
            <>
              <h3>Top pages on {research.target}</h3>
              <PageTable rows={research.pages} />
            </>
          )}
          {research.mode === "overview" && (
            <>
              <h3>{research.target} in Google</h3>
              <Overview overview={research.overview} />
            </>
          )}
          {research.mode === "traffic" && (
            <>
              <h3>Traffic estimate for {research.target}</h3>
              <TrafficEstimate estimate={research} />
            </>
          )}
        </div>
      )}
      <form
        {...linkChecks.formProps}
        className="content-score-form research-links-form"
        onSubmit={linkChecks.guard((event) => {
          event.preventDefault();
          if (linkReport === "intersect") links.run({ report: linkReport, rivals: linkTarget });
          else if (linkReport === "bulk") links.run({ report: linkReport, targets: linkTarget });
          else links.run({ report: linkReport, ...(linkTarget ? { target: linkTarget } : {}) });
        })}
      >
        <label>
          Report
          <select onChange={(event) => setLinkReport(event.target.value)} value={linkReport}>
            {LINK_REPORTS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {LINK_TARGET_LABELS[linkReport] || "Backlinks for (leave empty for your site)"}
          {linkReport === "bulk" ? (
            <textarea
              {...linkChecks.fieldProps("research-link-targets", "Domains")}
              onChange={(event) => setLinkTarget(event.target.value)}
              placeholder={"rival.com\nnews.com"}
              required
              rows={4}
              value={linkTarget}
            />
          ) : (
            <input
              onChange={(event) => setLinkTarget(event.target.value)}
              placeholder={linkReport === "intersect" ? "rival.com, other.com" : "rival.com"}
              value={linkTarget}
            />
          )}
        </label>
        {linkChecks.errorFor("research-link-targets")}
        <BusyButton className="app-button-secondary" disabled={links.status === "loading"} type="submit">
          {links.status === "loading" ? "Looking up…" : "Check backlinks"}
        </BusyButton>
      </form>
      {links.status === "error" && <StatusMessage tone="error">{links.error}</StatusMessage>}
      {linkRows && (
        <div aria-live="polite">
          <h3>{linkRows.report === "bulk" ? "Domains compared" : linkRows.target || linkRows.rivals.join(", ")}</h3>
          {linkRows.missing?.length > 0 && (
            <StatusMessage>Some figures didn’t come back. Try again in a minute to fill them in.</StatusMessage>
          )}
          <p className="field-note">
            {linkRows.report === "bulk" ? "Refreshed weekly." : "Up to 100 rows, refreshed weekly."}{" "}
            {linkRows.cached ? "From this week’s lookup, at no cost." : "One paid lookup."}
          </p>
          <LinkRows links={linkRows} />
        </div>
      )}
      {backlinks?.summary && (
        <div aria-live="polite">
          <h3>{backlinks.target}</h3>
          <div className="research-metrics">
            <Metric label="Referring domains" value={count(backlinks.summary.referringDomains)} />
            <Metric label="Backlinks" value={count(backlinks.summary.backlinks)} />
            <Metric label="Domain rank" value={dash(backlinks.summary.rank)} />
            <Metric label="Spam score" value={dash(backlinks.summary.spamScore)} />
            {backlinks.trend && (
              <Metric
                label={<>Referring domains since {backlinks.trend.from}</>}
                value={signed(backlinks.trend.referringDomains)}
              />
            )}
          </div>
          {backlinks.history.length > 0 && (
            <div className="search-performance-scroll">
              <table className="search-performance-table">
                <thead>
                  <tr>
                    <th scope="col">Month</th>
                    <th scope="col">Referring domains</th>
                    <th scope="col">New</th>
                    <th scope="col">Lost</th>
                    <th scope="col">Backlinks</th>
                  </tr>
                </thead>
                <tbody>
                  {[...backlinks.history].reverse().map((row) => (
                    <tr key={row.month}>
                      <th scope="row">{row.month}</th>
                      <td>{count(row.referringDomains)}</td>
                      <td>{row.newReferringDomains === null ? "—" : <>+{formatCount(row.newReferringDomains)}</>}</td>
                      <td>{row.lostReferringDomains === null ? "—" : <>−{formatCount(row.lostReferringDomains)}</>}</td>
                      <td>{count(row.backlinks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
