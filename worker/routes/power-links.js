import {
  POWER_LINK_LIMITS,
  POWER_LINK_REASONS,
  powerLinkPlan,
  powerLinkReason,
  powerLinkSuggestions
} from "../../shared/power-links.js";
import { jsonNoStore } from "../lib/http.js";
import { fetchLiveHtml, unlockedReportContext } from "./cms-fixes.js";

const NEXT_STEPS =
  "Show the owner each suggestion: the power page, the page it links to, the anchor (the target's top Search Console search) and the spot. To apply, pass the chosen suggestions' op objects (the owner may edit the sentence; keep the [anchor] in brackets) to get_cms_fix_preview, show the rows, then apply_cms_fixes with confirm: true. If the anchor words already appear on the page they are linked where they are; otherwise the sentence is added after the paragraph that best matches. rollback_cms_fix undoes it.";

export async function readPowerPages(/** @type {string[]} */ urls = [], fetchHtml = fetchLiveHtml) {
  const entries = await Promise.all(
    urls.map(async (url) => {
      try {
        return /** @type {[string, string | null]} */ ([url, await fetchHtml(url)]);
      } catch {
        return /** @type {[string, string | null]} */ ([url, null]);
      }
    })
  );
  return new Map(entries);
}

export async function powerLinksForReport(
  /** @type {Parameters<typeof powerLinkPlan>[0]} */ report,
  fetchHtml = fetchLiveHtml
) {
  const plan = powerLinkPlan(report);
  const htmlByUrl = plan.almost.length
    ? await readPowerPages(
        plan.power.map((page) => page.url),
        fetchHtml
      )
    : new Map();
  const read = [...htmlByUrl.values()].filter((html) => typeof html === "string").length;
  const { suggestions, skipped } = powerLinkSuggestions(
    /** @type {Parameters<typeof powerLinkSuggestions>[0]} shared/power-links.js infers empty types from its defaults */ (
      /** @type {unknown} */ ({ report, ...plan, htmlByUrl })
    )
  );
  const reason = suggestions.length
    ? ""
    : powerLinkReason(/** @type {Parameters<typeof powerLinkReason>[0]} */ (/** @type {unknown} */ (plan)), read) ||
      "all_linked";
  return {
    limits: {
      perTarget: POWER_LINK_LIMITS.perTarget,
      total: POWER_LINK_LIMITS.total,
      minPosition: POWER_LINK_LIMITS.minPosition,
      maxPosition: POWER_LINK_LIMITS.maxPosition
    },
    powerPages: plan.power.map((page) => ({ ...page, read: typeof htmlByUrl.get(page.url) === "string" })),
    almostPages: plan.almost,
    suggestions,
    skipped,
    ...(reason && {
      reason,
      message:
        POWER_LINK_REASONS[/** @type {keyof typeof POWER_LINK_REASONS} */ (reason)] ||
        "Your most-linked pages already link to every page that is close to page one."
    })
  };
}

export async function getPowerLinks(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ id: string }} */ params
) {
  const context =
    /** @type {{ response?: Response, report: Parameters<typeof powerLinkPlan>[0] }} cms-fixes.js does not type this yet */ (
      await unlockedReportContext(request, env, params.id)
    );
  if (context.response) return context.response;
  const result = await powerLinksForReport(context.report);
  return jsonNoStore({ ok: true, ...result, next_steps: NEXT_STEPS });
}
