import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { focusInPlace } from "../../lib/focus-in-place.js";
import { formatCount, formatShortDate } from "../../lib/format.js";
import { storageGet, storageSet } from "../../storage.js";
import {
  amazonSearchQuery,
  competitorPlaybookQuery,
  contentPolicyQuery,
  fanOutQuery,
  linkOpportunitiesQuery,
  reviewRepliesQuery,
  serpInsightsQuery
} from "./report-view-queries.js";

/** @typedef {{ label: string, setup?: boolean }} Tool */

/** @type {Record<string, Tool>} */
const TOOLS = {
  search: { label: "Search performance" },
  "update-impact": { label: "Google updates" },
  "bing-organic": { label: "Bing search" },
  callrail: { label: "Phone calls", setup: true },
  "consent-gap": { label: "Consent gap" },
  "search-opportunities": { label: "Search opportunities" },
  "content-refresh": { label: "Content to refresh" },
  "quality-audit": { label: "Content quality" },
  "buying-psychology": { label: "Buying psychology" },
  "content-policy": { label: "Content rules", setup: true },
  benchmark: { label: "Competitor benchmark" },
  playbook: { label: "Competitor playbook", setup: true },
  "content-inventory": { label: "Content inventory" },
  "content-score": { label: "Content score", setup: true },
  migration: { label: "Site migration", setup: true },
  ai: { label: "AI answer readiness" },
  "brand-authority": { label: "Brand authority" },
  "fan-out": { label: "AI follow-up searches", setup: true },
  growth: { label: "Growth opportunities" },
  geo: { label: "AI search readiness" },
  ranks: { label: "Rank tracking" },
  "rank-depth": { label: "Rank depth" },
  "keyword-trends": { label: "Keyword trends" },
  "serp-insights": { label: "Google results" },
  "ai-overviews": { label: "AI Overviews" },
  links: { label: "Link profile" },
  research: { label: "Keyword research", setup: true },
  "link-engine": { label: "Link opportunities" },
  "data-assets": { label: "Data studies", setup: true },
  "power-links": { label: "Internal links" },
  "post-stack": { label: "Post stack", setup: true },
  backlinks: { label: "Backlinks" },
  local: { label: "Local SEO" },
  "crux-history": { label: "Speed history" },
  "rank-grid": { label: "Local rank grid" },
  "review-request": { label: "Review requests", setup: true },
  "local-pack": { label: "Local pack" },
  "local-depth": { label: "Google profile and reviews" },
  "review-sources": { label: "Review sources", setup: true },
  locations: { label: "Locations" },
  keywords: { label: "Keyword rankings" },
  volumes: { label: "Keyword volumes" },
  ideas: { label: "Keyword ideas" },
  "paid-ads": { label: "Paid ads" },
  platform: { label: "Platform SEO" },
  proof: { label: "Proof of results" },
  store: { label: "Store markup" },
  "amazon-search": { label: "Amazon search", setup: true },
  verticals: { label: "Industry checks" },
  "visual-search": { label: "Visual search" }
};

const plural = (/** @type {number} */ count, /** @type {string} */ one, /** @type {string} */ many) =>
  `${formatCount(count)} ${count === 1 ? one : many}`;

/** @param {string} key @param {Record<string, any>} report @param {Record<string, any>} data
 * @returns {string} one line on where the tool stands, or "" when there is nothing more to say than its group */
function toolState(key, report, data) {
  const tracking = report.rankTracking || report.rank_tracking;
  const performance = report.searchPerformance || report.search_performance;
  switch (key) {
    case "search":
      return Number.isFinite(performance?.totals?.clicks)
        ? `${plural(performance.totals.clicks, "click", "clicks")} in ${performance.windowDays || 28} days`
        : "";
    case "ranks": {
      const count = Array.isArray(tracking?.keywords) ? tracking.keywords.length : 0;
      const checked = tracking?.checkedAt ? `, checked ${formatShortDate(tracking.checkedAt)}` : "";
      return count ? `${plural(count, "keyword", "keywords")} tracked${checked}` : "";
    }
    case "serp-insights":
      return data.serp?.keywords ? `${plural(data.serp.keywords, "results page", "results pages")} read` : "";
    case "benchmark": {
      const rivals = report.competitorBenchmark?.competitors;
      return Array.isArray(rivals) && rivals.length ? `${plural(rivals.length, "competitor", "competitors")}` : "";
    }
    case "playbook": {
      const playbook = data.playbook || (report.competitorPlaybook?.status === "ready" && report.competitorPlaybook);
      const rivals = playbook?.competitors?.length || 0;
      return rivals ? `${plural(rivals, "competitor", "competitors")} read` : "Upload a Top Pages export";
    }
    case "link-engine": {
      const fresh = data.links?.summary?.new;
      return Number.isFinite(fresh) ? `${plural(fresh, "new opportunity", "new opportunities")}` : "";
    }
    case "fan-out":
      if (data.fanOut?.result) return "Checked";
      return data.fanOut?.enabled ? "Not run yet" : "Not switched on";
    case "content-policy": {
      const rules = String(data.rules || "")
        .split("\n")
        .filter((line) => line.trim()).length;
      const run = report.contentPolicy?.checkedAt
        ? `, last run ${formatShortDate(report.contentPolicy.checkedAt)}`
        : "";
      return rules ? `${plural(rules, "rule", "rules")}${run}` : "No rules yet";
    }
    case "amazon-search": {
      const keywords = data.amazon?.keywords?.length || 0;
      return keywords ? `${plural(keywords, "keyword", "keywords")} tracked` : "Not set up yet";
    }
    case "local-depth": {
      const waiting = data.reviews?.reviews?.length || 0;
      return waiting ? `${plural(waiting, "review", "reviews")} to answer` : "";
    }
    default:
      return "";
  }
}

const storageKey = (/** @type {string} */ reportId) => `seofixkit-insights-open:${reportId}`;

/** @param {string} reportId @returns {Record<string, boolean>} the sections this person opened or closed here */
function storedChoices(reportId) {
  try {
    const saved = JSON.parse(storageGet(storageKey(reportId), "local") || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

/** @param {{ id: string, tool: Tool, state: string, open: boolean, summaryRef: (node: HTMLElement | null) => void,
 *   hidden: boolean, onToggle: (open: boolean) => void, onFilled: (filled: boolean) => void, children: import("react").ReactNode }} props
 * @description One tool, folded under a line with its name and where it stands. A click or Enter on the line opens
 *   or folds it at once, so the choice is kept before anything else happens; the browser opening it on its own (find
 *   in page) is kept too. A tool that has nothing to show this time leaves no section behind. */
function InsightSection({ id, tool, state, open, hidden, summaryRef, onToggle, onFilled, children }) {
  const body = useRef(/** @type {HTMLDivElement | null} */ (null));
  useLayoutEffect(() => {
    const node = body.current;
    if (!node) return undefined;
    const check = () => onFilled(node.childElementCount > 0);
    check();
    const watcher = new MutationObserver(check);
    watcher.observe(node, { childList: true });
    return () => watcher.disconnect();
  }, [onFilled]);
  return (
    <details
      className="nl-insight"
      data-tier={tool.setup ? "setup" : "primary"}
      hidden={hidden}
      id={id}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) onToggle(event.currentTarget.open);
      }}
      open={open}
    >
      <summary
        onClick={(event) => {
          event.preventDefault();
          onToggle(!open);
        }}
        ref={summaryRef}
      >
        <span className="nl-insight-label">{tool.label}</span>
        {state && <span className="nl-insight-state">{state}</span>}
      </summary>
      <div className="nl-insight-body" ref={body}>
        {children}
      </div>
    </details>
  );
}

/** @param {{ report: Record<string, any>, panels: import("react").ReactElement[] }} props
 * @description Insights in the new look: an overview of every tool and where it stands, each linking to its section,
 *   then the tools that read this audit, open, and the tools to set up, folded. Each section opens and closes on its
 *   own, and the choice is kept for this report. */
export default function InsightsOverviewNew({ report, panels }) {
  const reportId = String(report.id || "");
  const cached = (/** @type {any} */ query) => ({ ...query, enabled: false });
  const data = {
    serp: useQuery(cached(serpInsightsQuery(reportId))).data,
    playbook: useQuery(cached(competitorPlaybookQuery(reportId))).data,
    links: useQuery(cached(linkOpportunitiesQuery(reportId))).data,
    fanOut: useQuery(cached(fanOutQuery(reportId))).data,
    rules: useQuery(cached(contentPolicyQuery(reportId))).data,
    amazon: useQuery(cached(amazonSearchQuery(reportId))).data,
    reviews: useQuery(cached(reviewRepliesQuery(reportId))).data
  };
  const [choices, setChoices] = useState(() => storedChoices(reportId));
  const [empty, setEmpty] = useState(() => /** @type {Set<string>} */ (new Set()));
  const [filledBy] = useState(() => /** @type {Map<string, (filled: boolean) => void>} */ (new Map()));
  const summaries = useRef(/** @type {Map<string, HTMLElement>} */ (new Map()));

  const ordered = [
    ...panels.filter((panel) => panel.key !== "content-policy"),
    ...panels.filter((panel) => panel.key === "content-policy")
  ];
  const tools = ordered.map((panel) => {
    const key = String(panel.key);
    const tool = TOOLS[key] || { label: key };
    return { key, panel, tool, id: `insight-${key}`, state: toolState(key, report, data) };
  });
  const groups = [
    { name: "From this audit", tools: tools.filter((item) => !item.tool.setup) },
    { name: "Tools to set up", tools: tools.filter((item) => item.tool.setup) }
  ]
    .filter((group) => group.tools.length)
    .map((group) => ({ ...group, shown: group.tools.filter((item) => !empty.has(item.key)) }));
  const isOpen = (/** @type {{ key: string, tool: Tool }} */ item) => choices[item.key] ?? !item.tool.setup;

  function choose(/** @type {string} */ key, /** @type {boolean} */ open) {
    const next = { ...storedChoices(reportId), ...choices, [key]: open };
    storageSet(storageKey(reportId), JSON.stringify(next), "local");
    setChoices(next);
  }

  function filled(/** @type {string} */ key) {
    if (!filledBy.has(key))
      filledBy.set(key, (has) =>
        setEmpty((current) => {
          if (current.has(key) === !has) return current;
          const next = new Set(current);
          if (has) next.delete(key);
          else next.add(key);
          return next;
        })
      );
    return /** @type {(filled: boolean) => void} */ (filledBy.get(key));
  }

  function jump(/** @type {import("react").MouseEvent} */ event, /** @type {{ key: string, tool: Tool }} */ item) {
    event.preventDefault();
    if (!isOpen(item)) flushSync(() => choose(item.key, true));
    focusInPlace(summaries.current.get(item.key), { block: "start" });
  }

  return (
    <div className="nl-insights">
      <nav aria-label="Insights overview" className="nl-insights-overview">
        {groups
          .filter((group) => group.shown.length)
          .map((group) => (
            <div className="nl-insights-overview-group" key={group.name}>
              {groups.length > 1 && <p className="nl-insights-group-name">{group.name}</p>}
              <ul>
                {group.shown.map((item) => (
                  <li data-tier={item.tool.setup ? "setup" : "primary"} key={item.key}>
                    <a href={`#${item.id}`} onClick={(event) => jump(event, item)}>
                      <span className="nl-insight-label">{item.tool.label}</span>
                      <span className="nl-insight-state">{item.state || (item.tool.setup ? "Set up" : "Ready")}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </nav>
      {groups.map((group) => (
        <section aria-label={group.name} className="nl-insights-group" hidden={!group.shown.length} key={group.name}>
          <p className="nl-insights-group-name">{group.name}</p>
          {group.tools.map((item) => (
            <InsightSection
              hidden={empty.has(item.key)}
              id={item.id}
              key={item.key}
              onFilled={filled(item.key)}
              onToggle={(open) => choose(item.key, open)}
              open={isOpen(item)}
              state={item.state}
              summaryRef={(node) => {
                if (node) summaries.current.set(item.key, node);
                else summaries.current.delete(item.key);
              }}
              tool={item.tool}
            >
              {item.panel}
            </InsightSection>
          ))}
        </section>
      ))}
    </div>
  );
}
