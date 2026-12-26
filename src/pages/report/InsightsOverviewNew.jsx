import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { EmptyState, StatusLabel } from "../../components/look/Look.jsx";
import { focusInPlace } from "../../lib/focus-in-place.js";
import { useLocationSelector } from "../../lib/router-hooks.js";
import { useFocusRequest } from "../../lib/use-focus-result.js";
import { storageGet, storageSet } from "../../storage.js";
import { insightToolState } from "./insight-tool-states.js";
import {
  amazonSearchQuery,
  competitorPlaybookQuery,
  contentInventoryQuery,
  contentPolicyQuery,
  contentScoreQuery,
  fanOutQuery,
  fixKitQuery,
  linkOpportunitiesQuery,
  proofQuery,
  reviewRepliesQuery,
  serpInsightsQuery
} from "./report-view-queries.js";
import { rememberReportShape } from "../../lib/report-shape.js";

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

/** @typedef {import("./insight-tool-states.js").ToolState} ToolState */

/** @param {{ id: string, tool: Tool, state: ToolState, open: boolean, summaryRef: (node: HTMLElement | null) => void,
 *   hidden: boolean, onToggle: (open: boolean) => void, onFilled: (filled: boolean) => void, children: import("react").ReactNode }} props
 * @description One tool, folded under a line with its name and where it stands. A click or Enter on the line opens
 *   or folds it at once, so the choice is kept before anything else happens; the browser opening it on its own (find
 *   in page) is kept too. A tool that has nothing to show this time leaves no section behind. The line carries the
 *   tool's #insight-<key> anchor, so a link to the tool lands on the line that takes focus, and the browser's own
 *   jump to the anchor (on Back) keeps that focus. */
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
      onToggle={(event) => {
        if (event.currentTarget.open !== open) onToggle(event.currentTarget.open);
      }}
      open={open}
    >
      <summary
        id={id}
        onClick={(event) => {
          event.preventDefault();
          onToggle(!open);
        }}
        ref={summaryRef}
      >
        <span className="nl-insight-label">{tool.label}</span>
        <StatusLabel className="nl-insight-state" tone={state.tone}>
          {state.text}
        </StatusLabel>
      </summary>
      <div className="nl-insight-body" ref={body}>
        {children}
      </div>
    </details>
  );
}

/** @param {{ report: Record<string, any>, panels: import("react").ReactElement[] }} props
 * @description Insights in the new look: an overview of every tool and where it stands (one state per tool, shared by
 *   its tile and its folded row), each linking to its section, drawn only when there are two groups to tell apart
 *   (one group would repeat the rows right under it); arriving at one tool's link opens it and focuses it,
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
    reviews: useQuery(cached(reviewRepliesQuery(reportId))).data,
    inventory: useQuery(cached(contentInventoryQuery(reportId))).data,
    proof: useQuery(cached(proofQuery(reportId))).data,
    contentScore: useQuery(cached(contentScoreQuery(reportId))).data
  };
  const fixKit = /** @type {{ unlocked?: boolean } | undefined} */ (useQuery(cached(fixKitQuery(reportId))).data);
  const fixPackOnOffer =
    fixKit?.unlocked === false &&
    report.repairPlan?.length > 0 &&
    !["paid", "in_progress", "delivered"].includes(report.fixRequest?.status);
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
    return { key, panel, tool, id: `insight-${key}`, state: insightToolState(key, Boolean(tool.setup), report, data) };
  });
  const groups = [
    { name: "From this audit", tools: tools.filter((item) => !item.tool.setup) },
    { name: "Tools to set up", tools: tools.filter((item) => item.tool.setup) }
  ]
    .filter((group) => group.tools.length)
    .map((group) => ({ ...group, shown: group.tools.filter((item) => !empty.has(item.key)) }));
  const isOpen = (/** @type {{ key: string, tool: Tool }} */ item) => choices[item.key] ?? !item.tool.setup;
  const tiles = groups.map((group) => group.shown.length).join();
  const overview = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    if (!reportId) return;
    const insightsHeight = overview.current?.offsetHeight || 0;
    rememberReportShape(reportId, { insights: tiles.split(",").map(Number), insightsHeight });
  }, [reportId, tiles]);

  function choose(/** @type {string} */ key, /** @type {boolean} */ open) {
    const next = { ...storedChoices(reportId), ...choices, [key]: open };
    storageSet(storageKey(reportId), JSON.stringify(next), "local");
    setChoices(next);
  }

  const arrival = useLocationSelector((location) => (location.hash.startsWith("#insight-") ? location : null));
  const anchored = (arrival && tools.find((item) => `#${item.id}` === arrival.hash)) || null;
  const [arrivedAt, setArrivedAt] = useState(/** @type {unknown} */ (null));
  if (anchored && arrivedAt !== arrival) {
    setArrivedAt(arrival);
    if (!isOpen(anchored)) setChoices({ ...choices, [anchored.key]: true });
  }
  useFocusRequest(anchored ? arrival : null, () => {
    if (!anchored) return;
    choose(anchored.key, true);
    focusInPlace(summaries.current.get(anchored.key), { block: "start" });
  });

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
      {fixPackOnOffer && (
        <section aria-label="Fix Pack" className="nl-insights-offer">
          <EmptyState
            action={
              <a className="app-button" href="#fix-pack">
                See the Fix Pack
              </a>
            }
            art="first-check"
            text="The Fix Pack writes the fixes for this site. Apply them and check again to see the change."
            title="See what your fixes change"
          />
        </section>
      )}
      {groups.filter((group) => group.shown.length).length > 1 && (
        <nav aria-label="Insights overview" className="nl-insights-overview" ref={overview}>
          {groups
            .filter((group) => group.shown.length)
            .map((group) => (
              <div className="nl-insights-overview-group" key={group.name}>
                <p className="nl-insights-group-name">{group.name}</p>
                <ul>
                  {group.shown.map((item) => (
                    <li data-tier={item.tool.setup ? "setup" : "primary"} key={item.key}>
                      <a href={`#${item.id}`} onClick={(event) => jump(event, item)}>
                        <span className="nl-insight-label">{item.tool.label}</span>
                        <StatusLabel className="nl-insight-state" tone={item.state.tone}>
                          {item.state.text}
                        </StatusLabel>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </nav>
      )}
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
