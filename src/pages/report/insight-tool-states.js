import { formatCount, formatShortDate } from "../../lib/format.js";
import { forCount } from "../../../shared/for-count.js";

/** @typedef {"good" | "warning" | "neutral"} Tone */
/** @typedef {{ text: string, tone: Tone }} ToolState */

const plural = (/** @type {number} */ count, /** @type {string} */ one, /** @type {string} */ many) =>
  `${formatCount(count)} ${count === 1 ? one : many}`;

const holds = (/** @type {string} */ text) => /** @type {ToolState} */ ({ text, tone: "good" });
const waits = (/** @type {string} */ text) => /** @type {ToolState} */ ({ text, tone: "neutral" });
const needs = (/** @type {string} */ text) => /** @type {ToolState} */ ({ text, tone: "warning" });

const CONNECT_SEARCH_CONSOLE = "Connect Search Console";

/** @param {string} key @param {Record<string, any>} report @param {Record<string, any>} data
 * @returns {ToolState | null} what this tool holds when it can say more than its tier does */
function stateFromData(key, report, data) {
  const tracking = report.rankTracking || report.rank_tracking;
  const performance = report.searchPerformance || report.search_performance;
  switch (key) {
    case "search":
      return Number.isFinite(performance?.totals?.clicks)
        ? holds(
            `${plural(performance.totals.clicks, "click", "clicks")} in ${performance.windowDays || 28} ${forCount(performance.windowDays || 28, "day", "days")}`
          )
        : null;
    case "ranks": {
      const count = Array.isArray(tracking?.keywords) ? tracking.keywords.length : 0;
      const checked = tracking?.checkedAt ? `, checked ${formatShortDate(tracking.checkedAt)}` : "";
      return count ? holds(`${plural(count, "keyword", "keywords")} tracked${checked}`) : null;
    }
    case "serp-insights":
      return data.serp?.keywords ? holds(`${plural(data.serp.keywords, "results page", "results pages")} read`) : null;
    case "benchmark": {
      const rivals = report.competitorBenchmark?.competitors;
      return Array.isArray(rivals) && rivals.length ? holds(plural(rivals.length, "competitor", "competitors")) : null;
    }
    case "playbook": {
      const playbook = data.playbook || (report.competitorPlaybook?.status === "ready" && report.competitorPlaybook);
      const rivals = playbook?.competitors?.length || 0;
      return rivals ? holds(`${plural(rivals, "competitor", "competitors")} read`) : waits("Upload a Top Pages export");
    }
    case "link-engine": {
      const fresh = data.links?.summary?.new;
      return Number.isFinite(fresh) ? holds(plural(fresh, "new opportunity", "new opportunities")) : null;
    }
    case "fan-out":
      if (data.fanOut?.result) return holds("Checked");
      return waits(data.fanOut?.enabled ? "Not run yet" : "Not switched on");
    case "content-policy": {
      const rules = String(data.rules || "")
        .split("\n")
        .filter((line) => line.trim()).length;
      const run = report.contentPolicy?.checkedAt
        ? `, last run ${formatShortDate(report.contentPolicy.checkedAt)}`
        : "";
      return rules ? holds(`${plural(rules, "rule", "rules")}${run}`) : waits("No rules yet");
    }
    case "amazon-search": {
      const keywords = data.amazon?.keywords?.length || 0;
      return keywords ? holds(`${plural(keywords, "keyword", "keywords")} tracked`) : waits("Not set up yet");
    }
    case "local-depth": {
      const waiting = data.reviews?.reviews?.length || 0;
      return waiting ? holds(`${plural(waiting, "review", "reviews")} to answer`) : null;
    }
    case "content-inventory": {
      const graded = data.inventory?.rows?.length || 0;
      return graded ? holds(`${plural(graded, "page", "pages")} graded`) : needs(CONNECT_SEARCH_CONSOLE);
    }
    case "proof": {
      const proof = data.proof?.locked ? null : data.proof;
      const measured = proof?.impact?.length || 0;
      if (measured) return holds(`${plural(measured, "fix", "fixes")} measured`);
      if (proof && !proof.connected) return needs(CONNECT_SEARCH_CONSOLE);
      if (report.searchForecast || report.search_forecast) return holds("Forecast from this audit");
      return waits("No fixes measured yet");
    }
    case "consent-gap":
      return (report.consentGap || report.consent_gap)?.status === "needs-google" ? needs("Connect Google") : null;
    case "content-score": {
      const scored = data.contentScore?.scores?.length || 0;
      return scored ? holds(`${plural(scored, "page", "pages")} scored`) : null;
    }
    default:
      return null;
  }
}

/** @param {string} key @param {boolean} setup whether the tool waits on the person to set it up
 * @param {Record<string, any>} report @param {Record<string, any>} data the tool's own cached data, by name
 * @returns {ToolState} where the tool stands, for its overview tile and its folded row alike. A tool that read this
 *   audit and has nothing more to say is ready, since the report only lists it when the audit filled it; a tool to set
 *   up that says nothing more is not set up. A tool that needs a connection to show anything says so, in a warning
 *   tone, and never reads as ready. */
export function insightToolState(key, setup, report, data) {
  return stateFromData(key, report, data) || (setup ? waits("Not set up") : holds("Ready"));
}
