import { apiErrorMessage, apiFetch, apiRequest } from "../../api.js";
import { queryKeys } from "../../lib/queries.js";
import {
  fetchDataAssets,
  fetchFanOut,
  fetchKeywordTrends,
  fetchLinkOpportunities,
  fetchMailbox,
  fetchOutreachMessages,
  fetchPostStacks,
  fetchPowerLinks,
  fetchPublishAccounts,
  fetchReportsPage,
  fetchReviewRequests,
  fetchReviews,
  fetchReviewSources,
  fetchSerpInsights,
  loadAiFixes,
  loadFixKit,
  loadFixPullRequests,
  loadGitHubConnection,
  loadMetaTemplates,
  loadProof,
  loadScoreBadge,
  loadTrackers
} from "../../lib/requests.js";
import { fetchClientTools } from "./client-tools.js";

/** @file The queries behind the report's views, one definition each, so a view and the warm-up that fetches its data
 *   ahead of time ask for the same thing under the same key. */

const enc = encodeURIComponent;

/** @param {string} reportId whether this report's fixes are unlocked, and the fix files that come with them */
export const fixKitQuery = (reportId) => ({
  queryKey: queryKeys.fixKit(reportId),
  queryFn: () => loadFixKit(reportId)
});

/** @param {string} reportId the AI-written titles, descriptions and alt text on the Repair board */
export const aiFixesQuery = (reportId) => ({
  queryKey: [...queryKeys.cmsFixes(reportId), "ai"],
  queryFn: () => loadAiFixes(reportId)
});

/** @param {string} reportId title and description templates per page type, beside the AI-written fixes */
export const metaTemplatesQuery = (reportId) => ({
  queryKey: [...queryKeys.cmsFixes(reportId), "templates"],
  queryFn: () => loadMetaTemplates(reportId)
});

/** @description the account's GitHub connection, for pull requests from the Repair board */
export const gitHubConnectionQuery = () => ({ queryKey: queryKeys.github, queryFn: loadGitHubConnection });

/** @param {string} reportId pull requests already opened for this report */
export const fixPullRequestsQuery = (reportId) => ({
  queryKey: queryKeys.fixPullRequests(reportId),
  queryFn: () => loadFixPullRequests(reportId)
});

/** @param {string} reportId the GitLab connection and merge requests for this report */
export const gitLabMergeRequestsQuery = (reportId) => ({
  queryKey: ["gitlab-mr", reportId],
  queryFn: async () => {
    const { ok, payload } = await apiRequest(`/api/reports/${enc(reportId)}/gitlab-mr`);
    if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "GitLab didn’t load."));
    return payload;
  }
});

/** @description the ways the account can connect an issue tracker or code host */
export const trackersQuery = () => ({ queryKey: ["trackers"], queryFn: loadTrackers });

/** @param {string} reportId client links, branding and domains for the Share view */
export const clientToolsQuery = (reportId) => ({
  queryKey: queryKeys.clientTools(reportId),
  queryFn: () => fetchClientTools(reportId)
});

/** @param {string} reportId @param {string} [language] the client summary written from this report */
export const clientSummaryQuery = (reportId, language = "en") => ({
  queryKey: ["report", reportId, "client-summary", language],
  queryFn: () => apiFetch(`/api/reports/${enc(reportId)}/client-summary?language=${language}`)
});

/** @description the agency workspace's proposals */
export const agencyProposalsQuery = () => ({
  queryKey: ["agency", "proposals"],
  queryFn: () => apiFetch("/api/agency/proposals")
});

/** @param {string} reportId the score badge for this report's site */
export const scoreBadgeQuery = (reportId) => ({
  queryKey: queryKeys.scoreBadge(reportId),
  queryFn: () => loadScoreBadge(reportId)
});

/** @param {string} reportId each earlier check of this site with its score, for the History view */
export const scoreStepsQuery = (reportId) => ({
  queryKey: ["report", reportId, "compare", "steps"],
  queryFn: () => apiFetch(`/api/reports/${enc(reportId)}/compare?steps=1`),
  retry: false
});

/** @param {string} path @param {string} failure @returns {Promise<any>} the payload of a request that answers ok */
async function okPayload(path, failure) {
  const { ok, payload } = await apiRequest(path);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, failure));
  return payload;
}

/** @param {string} reportId what the applied fixes did: before and after clicks and split tests */
export const proofQuery = (reportId) => ({
  queryKey: queryKeys.proof(reportId),
  queryFn: () => loadProof(reportId),
  retry: false
});

/** @param {string} reportId phone calls CallRail counted for this site's pages */
export const callRailReportQuery = (reportId) => ({
  queryKey: ["callrail-report", reportId],
  queryFn: () => okPayload(`/api/reports/${enc(reportId)}/callrail`, "That didn’t work. Try again.")
});

/** @param {string} reportId content scores saved for this report */
export const contentScoreQuery = (reportId) => ({
  queryKey: ["content-score", reportId],
  queryFn: () => okPayload(`/api/reports/${enc(reportId)}/content-score`, "Content scores didn’t load.")
});

/** @param {string} reportId whether keyword research is available, and what it found */
export const researchQuery = (reportId) => ({
  queryKey: ["research", reportId],
  queryFn: async () => {
    const { ok, payload } = await apiRequest(`/api/reports/${enc(reportId)}/research`);
    return ok && payload.ok ? payload : { available: false };
  }
});

/** @description the account's first page of reports, which the migration check compares against */
export const reportsPageQuery = () => ({
  queryKey: ["reports-page", ""],
  queryFn: () => fetchReportsPage(""),
  retry: false
});

/** @param {string} reportId tags and settings for the tracked keywords' search results */
export const serpInsightsQuery = (reportId) => ({
  queryKey: ["serp-insights", reportId],
  queryFn: async () => (await fetchSerpInsights(reportId)).serp,
  retry: false
});

/** @param {string} reportId internal links worth adding from the site's strongest pages */
export const powerLinksQuery = (reportId) => ({
  queryKey: queryKeys.powerLinks(reportId),
  queryFn: () => fetchPowerLinks(reportId),
  retry: false
});

/** @param {string} reportId the posts drafted for each keyword on the site's own channels */
export const postStacksQuery = (reportId) => ({
  queryKey: ["report", reportId, "post-stacks"],
  queryFn: () => fetchPostStacks(reportId),
  retry: false
});

/** @description the channels the account can publish posts to */
export const publishAccountsQuery = () => ({
  queryKey: ["post-publish"],
  queryFn: fetchPublishAccounts,
  retry: false
});

/** @param {string} reportId data studies the site could publish to earn links */
export const dataAssetsQuery = (reportId) => ({
  queryKey: ["report", reportId, "data-assets"],
  queryFn: () => fetchDataAssets(reportId),
  retry: false
});

/** @param {string} reportId where the business's reviews come from */
export const reviewSourcesQuery = (reportId) => ({
  queryKey: ["report", reportId, "review-sources"],
  queryFn: () => fetchReviewSources(reportId),
  retry: false
});

/** @param {string} reportId the review request kit and its sends */
export const reviewRequestsQuery = (reportId) => ({
  queryKey: ["report", reportId, "review-requests"],
  queryFn: () => fetchReviewRequests(reportId),
  retry: false
});

/** @param {string} reportId @param {string} [month] how the busiest pages grade, for a month or the latest */
export const contentInventoryQuery = (reportId, month = "") => ({
  queryKey: ["report", reportId, "content-inventory", month],
  queryFn: async () => {
    const query = month ? `?month=${enc(month)}` : "";
    const { ok, payload } = await apiRequest(`/api/reports/${enc(reportId)}/content-inventory${query}`);
    return ok && payload.ok ? payload.inventory : null;
  }
});

/** @param {string} reportId the follow-up searches AI engines run before answering, and whether the check can run */
export const fanOutQuery = (reportId) => ({
  queryKey: ["report", reportId, "fan-out"],
  queryFn: () => fetchFanOut(reportId),
  retry: false
});

/** @param {string} reportId @param {{ keywords?: string[], years?: number }} [pick] monthly demand for the keywords
 *   picked, over the range picked; the first load picks neither */
export const keywordTrendsQuery = (reportId, { keywords = [], years = 0 } = {}) => ({
  queryKey: ["report", reportId, "keyword-trends", keywords.join(","), years],
  queryFn: async () => (await fetchKeywordTrends(reportId, { keywords, years })).trends ?? null,
  retry: false
});

/** @param {string} reportId the competitor playbook built from an uploaded Top Pages export, or null without one */
export const competitorPlaybookQuery = (reportId) => ({
  queryKey: ["report", reportId, "competitor-playbook"],
  queryFn: async () =>
    (
      await apiFetch(`/api/reports/${enc(reportId)}/competitor-playbook`, {
        fallbackError: "The competitor playbook didn’t load. Try again."
      })
    ).playbook ?? null,
  retry: false
});

/** @param {string} reportId sites worth asking for a link, and the outreach so far */
export const linkOpportunitiesQuery = (reportId) => ({
  queryKey: ["report", reportId, "link-opportunities"],
  queryFn: async () => (await fetchLinkOpportunities(reportId)).links ?? null,
  retry: false
});

/** @description the mailbox outreach sends from, or null when the account can't send outreach */
export const outreachMailboxQuery = () => ({
  queryKey: ["outreach", "mailbox"],
  queryFn: async () => {
    const payload = await fetchMailbox().catch(() => null);
    return payload?.eligible ? payload : null;
  }
});

/** @param {string} reportId outreach emails sent and scheduled for this report */
export const outreachMessagesQuery = (reportId) => ({
  queryKey: ["report", reportId, "outreach-messages"],
  queryFn: async () => (await fetchOutreachMessages(reportId)).messages || [],
  retry: false
});

/** @param {string} reportId the Amazon keywords and products tracked for this store, or null when Amazon search
 *   isn't available */
export const amazonSearchQuery = (reportId) => ({
  queryKey: ["report", reportId, "amazon-search"],
  queryFn: async () => {
    const { ok, payload } = await apiRequest(`/api/reports/${enc(reportId)}/amazon-search`).catch(() => ({
      ok: false,
      payload: {}
    }));
    return ok && payload.ok ? payload : null;
  }
});

/** @param {string} reportId recent Google reviews waiting for a reply, or null when replies aren't available */
export const reviewRepliesQuery = (reportId) => ({
  queryKey: ["report", reportId, "reviews"],
  queryFn: async () => {
    const payload = await fetchReviews(reportId).catch(() => null);
    return payload && !payload.locked ? payload : null;
  }
});

/** @param {string} reportId the site's own content rules, as typed */
export const contentPolicyQuery = (reportId) => ({
  queryKey: ["report", reportId, "content-policy"],
  queryFn: async () => {
    const { ok, payload } = await apiRequest(`/api/reports/${enc(reportId)}/content-policy`).catch(() => ({
      ok: false,
      payload: {}
    }));
    return ok && payload.ok ? payload.rules || "" : "";
  }
});
