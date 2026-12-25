export const SDK_INFO =
  "SEO Fix Kit API client 0.9.0. Generated from https://seofixkit.com/openapi.json by server/generate-sdk.js; do not edit by hand.";

export class SeoFixKitError extends Error {
  constructor(status, body) {
    super(body?.error || body?.message || `SEO Fix Kit API request failed with status ${status}`);
    this.name = "SeoFixKitError";
    this.status = status;
    this.code = body?.code;
    this.body = body;
  }
}

const need = (params, name) => {
  if (params[name] === undefined || params[name] === null || params[name] === "")
    throw new TypeError(`${name} is required`);
  return params[name];
};

const pick = (params, names) =>
  Object.fromEntries(names.filter((name) => params[name] !== undefined).map((name) => [name, params[name]]));

export class SeoFixKit {
  constructor({ apiKey, baseUrl = "https://seofixkit.com", fetch: fetchImpl = globalThis.fetch } = {}) {
    if (!apiKey) throw new TypeError("apiKey is required: create one under Alerts & API in SEO Fix Kit");
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.fetch = fetchImpl;
  }

  async request(method, path, { body, query, text } = {}) {
    const url = new URL(this.baseUrl + path);
    for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, String(value));
    const response = await this.fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        accept: text ? "text/markdown" : "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const raw = await response.text();
    let parsed = raw;
    if (!text) {
      try {
        parsed = raw ? JSON.parse(raw) : null;
      } catch {
        parsed = { error: raw };
      }
    }
    if (!response.ok)
      throw new SeoFixKitError(response.status, typeof parsed === "string" ? { error: parsed } : parsed);
    return parsed;
  }

  listAgencyClients(params = {}) {
    return this.request("GET", `/v1/agency/clients`, { query: pick(params, ["hosts", "archived"]) });
  }

  updateAgencyClient(params = {}, body) {
    return this.request("PATCH", `/v1/agency/clients/${encodeURIComponent(need(params, "host"))}`, { body });
  }

  getAgencyWorkLog(params = {}) {
    return this.request("GET", `/v1/agency/clients/${encodeURIComponent(need(params, "host"))}/log`);
  }

  addAgencyWorkNote(params = {}, body) {
    return this.request("POST", `/v1/agency/clients/${encodeURIComponent(need(params, "host"))}/log`, { body });
  }

  setClientReport(params = {}, body) {
    return this.request("PUT", `/v1/agency/clients/${encodeURIComponent(need(params, "host"))}/report`, { body });
  }

  listPortalUsers(params = {}) {
    return this.request("GET", `/v1/agency/clients/${encodeURIComponent(need(params, "host"))}/portal-users`);
  }

  addPortalUser(params = {}, body) {
    return this.request("POST", `/v1/agency/clients/${encodeURIComponent(need(params, "host"))}/portal-users`, {
      body
    });
  }

  removePortalUser(params = {}) {
    return this.request("DELETE", `/v1/agency/clients/${encodeURIComponent(need(params, "host"))}/portal-users`, {
      query: pick(params, ["email"])
    });
  }

  createIntakeLink(body) {
    return this.request("POST", `/v1/agency/intake-links`, { body });
  }

  revokeIntakeLink(params = {}) {
    return this.request("DELETE", `/v1/agency/intake-links/${encodeURIComponent(need(params, "intake_link_id"))}`);
  }

  revokeProposal(params = {}) {
    return this.request("DELETE", `/v1/agency/proposals/${encodeURIComponent(need(params, "proposal_id"))}`);
  }

  revokeClientLink(params = {}) {
    return this.request(
      "DELETE",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/shares/${encodeURIComponent(need(params, "share_id"))}`
    );
  }

  listProspects() {
    return this.request("GET", `/v1/agency/prospects`);
  }

  startProspects(body) {
    return this.request("POST", `/v1/agency/prospects`, { body });
  }

  findLeads(body) {
    return this.request("POST", `/v1/agency/leads`, { body });
  }

  listProposals() {
    return this.request("GET", `/v1/agency/proposals`);
  }

  createProposal(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/proposals`, { body });
  }

  listClientLinks(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/shares`);
  }

  createClientLink(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/share`, { body });
  }

  getClientSummary(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/client-summary`, {
      query: pick(params, ["language"])
    });
  }

  draftClientSummary(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/client-summary`, { body });
  }

  editClientSummary(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/client-summary`, { body });
  }

  sendReportToClients(params = {}) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/send-to-clients`);
  }

  listAiVisibilitySites() {
    return this.request("GET", `/v1/ai-visibility/sites`);
  }

  createAiVisibilitySite(body) {
    return this.request("POST", `/v1/ai-visibility/sites`, { body });
  }

  getAiVisibilitySite(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}`);
  }

  updateAiVisibilitySite(params = {}, body) {
    return this.request("PATCH", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}`, { body });
  }

  deleteAiVisibilitySite(params = {}) {
    return this.request("DELETE", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}`);
  }

  getAiVisibilityIdeas(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/ideas`);
  }

  getAiFollowUps(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/follow-ups`);
  }

  trackAiFollowUp(params = {}, body) {
    return this.request("POST", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/follow-ups/track`, {
      body
    });
  }

  getAiVisibilityTopics(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/topics`);
  }

  getAiVisibilityAnswersCsv(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/answers.csv`, {
      text: true
    });
  }

  getAiVisibilityCitedSources(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/cited-sources`);
  }

  getAiVisibilityConsensus(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/consensus`);
  }

  getAiVisibilitySentiment(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/sentiment`);
  }

  getAiVisibilityTrend(params = {}) {
    return this.request("GET", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/trend`);
  }

  runAiVisibilityCheck(params = {}) {
    return this.request("POST", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/run`);
  }

  exploreAiVisibility(body) {
    return this.request("POST", `/v1/ai-visibility/explore`, { body });
  }

  getAiPromptVolumes(params = {}, body) {
    return this.request("POST", `/v1/ai-visibility/sites/${encodeURIComponent(need(params, "id"))}/prompt-volumes`, {
      body
    });
  }

  lookupAiMentions(body) {
    return this.request("POST", `/v1/ai-visibility/mentions`, { body });
  }

  listLookerAuditRows(params = {}) {
    return this.request("GET", `/v1/looker/audits`, { query: pick(params, ["site", "from", "to", "cursor"]) });
  }

  listLookerAiVisibilityRows(params = {}) {
    return this.request("GET", `/v1/looker/ai-visibility`, { query: pick(params, ["site", "from", "to"]) });
  }

  listLookerAiTrafficRows(params = {}) {
    return this.request("GET", `/v1/looker/ai-traffic`, { query: pick(params, ["site", "from", "to"]) });
  }

  listLookerLocalRows(params = {}) {
    return this.request("GET", `/v1/looker/local`, { query: pick(params, ["site", "from", "to"]) });
  }

  listLookerBusinessProfileRows(params = {}) {
    return this.request("GET", `/v1/looker/business-profile`, { query: pick(params, ["site", "from", "to"]) });
  }

  listLookerReviewThemeRows(params = {}) {
    return this.request("GET", `/v1/looker/review-themes`, { query: pick(params, ["site", "from", "to"]) });
  }

  listLookerRankingRows(params = {}) {
    return this.request("GET", `/v1/looker/rankings`, { query: pick(params, ["site", "from", "to", "cursor"]) });
  }

  listAudits() {
    return this.request("GET", `/v1/audits`);
  }

  createAudit(body) {
    return this.request("POST", `/v1/audits`, { body });
  }

  getAudit(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}`);
  }

  deleteAudit(params = {}) {
    return this.request("DELETE", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}`);
  }

  getAuditIssues(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/issues`, {
      query: pick(params, ["severity", "page_url", "limit", "offset"])
    });
  }

  getAuditReport(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/report`);
  }

  compareAudits(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/compare`, {
      query: pick(params, ["with"])
    });
  }

  getPaidAds(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/paid-ads`);
  }

  writeAdCopy(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/ad-copy`, { body });
  }

  applyAdsChanges(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/ads-changes`, { body });
  }

  publishAdDraft(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/ad-drafts`, { body });
  }

  getRepairQueue(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/repair-queue`);
  }

  updateRepairQueue(params = {}, body) {
    return this.request("PATCH", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/repair-queue`, { body });
  }

  createRepairAction(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/repair-actions`, { body });
  }

  updateRepairAction(params = {}, body) {
    return this.request(
      "PATCH",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/repair-actions/${encodeURIComponent(need(params, "action_id"))}`,
      { body }
    );
  }

  getCmsFixes(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/cms-fixes`);
  }

  previewCmsFixes(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/cms-fixes/preview`, {
      body
    });
  }

  getPowerLinks(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/power-links`);
  }

  traceRedirect(params = {}) {
    return this.request("GET", `/v1/redirects/trace`, { query: pick(params, ["url"]) });
  }

  listRedirects(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/redirects`, {
      query: pick(params, ["compare"])
    });
  }

  setRedirect(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/redirects`, { body });
  }

  previewRedirect(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/redirects/preview`, {
      body
    });
  }

  applyCmsFixes(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/cms-fixes/apply`, { body });
  }

  rollbackCmsFix(params = {}) {
    return this.request(
      "POST",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/cms-fixes/${encodeURIComponent(need(params, "application_id"))}/rollback`
    );
  }

  verifyCmsFix(params = {}) {
    return this.request(
      "POST",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/cms-fixes/${encodeURIComponent(need(params, "application_id"))}/verify`
    );
  }

  getLocalGrid(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/local-grid`);
  }

  getGbpPerformance(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/gbp-performance`);
  }

  listReviews(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/reviews`);
  }

  getReviewThemes(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-themes`);
  }

  runReviewThemes(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-themes`, { body });
  }

  draftReviewReplies(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-drafts`, { body });
  }

  postReviewReply(params = {}, body) {
    return this.request(
      "PUT",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/reviews/${encodeURIComponent(need(params, "review_id"))}/reply`,
      { body }
    );
  }

  getReviewWatch(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-watch`);
  }

  setReviewWatch(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-watch`, { body });
  }

  undoAutoReply(params = {}) {
    return this.request(
      "DELETE",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-watch/replies/${encodeURIComponent(need(params, "review_id"))}`
    );
  }

  listGbpPosts(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/gbp-posts`);
  }

  createGbpPost(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/gbp-posts`, { body });
  }

  cancelGbpPost(params = {}) {
    return this.request(
      "DELETE",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/gbp-posts/${encodeURIComponent(need(params, "post_id"))}`
    );
  }

  getReviewRequests(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-requests`);
  }

  sendReviewRequests(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-requests`, { body });
  }

  getAmazonSearch(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/amazon-search`);
  }

  setAmazonSearch(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/amazon-search`, { body });
  }

  checkAmazonSearch(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/amazon-search/check`, {
      body
    });
  }

  getLocalBaseline(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/local-baseline`);
  }

  saveLocalBaseline(params = {}) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/local-baseline`);
  }

  cancelReviewRequests(params = {}) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-requests/cancel`);
  }

  getReviewSources(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-sources`);
  }

  setReviewSource(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-sources`, { body });
  }

  replyToSourceReview(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-sources/reply`, {
      body
    });
  }

  removeReviewSource(params = {}) {
    return this.request(
      "DELETE",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/review-sources/${encodeURIComponent(need(params, "source"))}`
    );
  }

  getGbpEdits(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/gbp-edits`);
  }

  previewGbpEdit(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/gbp-edits/preview`, {
      body
    });
  }

  applyGbpEdit(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/gbp-edits/apply`, { body });
  }

  undoGbpEdit(params = {}) {
    return this.request(
      "POST",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/gbp-edits/${encodeURIComponent(need(params, "edit_id"))}/undo`
    );
  }

  getRepairActionImplementationPack(params = {}) {
    return this.request(
      "GET",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/repair-actions/${encodeURIComponent(need(params, "action_id"))}/implementation.md`,
      { text: true }
    );
  }

  getRepairActionProofReceipt(params = {}) {
    return this.request(
      "GET",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/repair-actions/${encodeURIComponent(need(params, "action_id"))}/proof.md`,
      { text: true }
    );
  }

  getLinkOpportunities(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/link-opportunities`);
  }

  getDataAssetIdeas(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/data-assets`);
  }

  getRankDepth(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/rank-depth`);
  }

  setDailyRankChecks(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/rank-depth`, { body });
  }

  keywordResearch(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/keyword-research`, {
      body
    });
  }

  keywordGap(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/keyword-gap`, { body });
  }

  findCompetitors(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/competitors`, { body });
  }

  keywordMetrics(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/keyword-metrics`, { body });
  }

  serpResults(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/serp-results`, { body });
  }

  competitorAds(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/competitor-ads`, { body });
  }

  getCompetitorPlaybook(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/competitor-playbook`);
  }

  uploadCompetitorPlaybook(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/competitor-playbook`, {
      body
    });
  }

  backlinkHistory(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/backlink-depth`, { body });
  }

  listPostStacks(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/post-stacks`);
  }

  createPostStack(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/post-stacks`, { body });
  }

  checkPostStackLinks(params = {}) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/post-stacks/check`);
  }

  recordPost(params = {}, body) {
    return this.request(
      "PUT",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/post-stacks/${encodeURIComponent(need(params, "stack_id"))}`,
      { body }
    );
  }

  publishPost(params = {}, body) {
    return this.request(
      "POST",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/post-stacks/${encodeURIComponent(need(params, "stack_id"))}/publish`,
      { body }
    );
  }

  nudgePostStackIndexing(params = {}) {
    return this.request(
      "POST",
      `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/post-stacks/${encodeURIComponent(need(params, "stack_id"))}/index`
    );
  }

  importRankHistory(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/rank-history`, { body });
  }

  getSerpInsights(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/serp-insights`);
  }

  updateSerpSettings(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/serp-insights`, { body });
  }

  getTagRules(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/tag-rules`);
  }

  getRankDevices(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/rank-devices`);
  }

  setRankDevices(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/rank-devices`, { body });
  }

  getTrackedKeywords(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/rank-keywords`);
  }

  updateTrackedKeywords(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/rank-keywords`, { body });
  }

  getContentInventory(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/content-inventory`, {
      query: pick(params, ["month"])
    });
  }

  getKeywordTrends(params = {}) {
    return this.request("GET", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/keyword-trends`, {
      query: pick(params, ["keywords", "years"])
    });
  }

  saveOutreach(params = {}, body) {
    return this.request("PUT", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/outreach`, { body });
  }

  listDoNotContact() {
    return this.request("GET", `/v1/outreach/do-not-contact`);
  }

  addToDoNotContact(body) {
    return this.request("POST", `/v1/outreach/do-not-contact`, { body });
  }

  checkDoNotContact(params = {}) {
    return this.request("GET", `/v1/outreach/do-not-contact/check`, { query: pick(params, ["to", "domain", "site"]) });
  }

  removeFromDoNotContact(params = {}) {
    return this.request("DELETE", `/v1/outreach/do-not-contact/${encodeURIComponent(need(params, "entry"))}`);
  }

  getContentAiVisibility(params = {}) {
    return this.request("GET", `/v1/content-ai-visibility`, { query: pick(params, ["site", "keyword", "url"]) });
  }

  listContentBriefs(params = {}) {
    return this.request("GET", `/v1/content-briefs`, { query: pick(params, ["site"]) });
  }

  createContentBrief(body) {
    return this.request("POST", `/v1/content-briefs`, { body });
  }

  getContentBrief(params = {}) {
    return this.request("GET", `/v1/content-briefs/${encodeURIComponent(need(params, "brief_id"))}`);
  }

  customiseContentBrief(params = {}, body) {
    return this.request("PATCH", `/v1/content-briefs/${encodeURIComponent(need(params, "brief_id"))}`, { body });
  }

  saveContentDraft(params = {}, body) {
    return this.request("POST", `/v1/content-briefs/${encodeURIComponent(need(params, "brief_id"))}/draft`, { body });
  }

  listContentDraftVersions(params = {}) {
    return this.request("GET", `/v1/content-briefs/${encodeURIComponent(need(params, "brief_id"))}/drafts`, {
      query: pick(params, ["at"])
    });
  }

  scoreContentDraft(params = {}, body) {
    return this.request("POST", `/v1/content-briefs/${encodeURIComponent(need(params, "brief_id"))}/score`, { body });
  }

  pageCheck(body) {
    return this.request("POST", `/v1/page-check`, { body });
  }

  askAudit(params = {}, body) {
    return this.request("POST", `/v1/audits/${encodeURIComponent(need(params, "audit_id"))}/ask`, { body });
  }

  draftCheck(body) {
    return this.request("POST", `/v1/draft-check`, { body });
  }

  getLinkAlerts() {
    return this.request("GET", `/v1/link-alerts`);
  }

  updateLinkAlerts(body) {
    return this.request("PATCH", `/v1/link-alerts`, { body });
  }

  getUsage() {
    return this.request("GET", `/v1/usage`);
  }

  listProjects() {
    return this.request("GET", `/v1/projects`);
  }

  createProject(body) {
    return this.request("POST", `/v1/projects`, { body });
  }

  deleteProject(params = {}) {
    return this.request("DELETE", `/v1/projects/${encodeURIComponent(need(params, "project_id"))}`, {
      query: pick(params, ["confirm_host"])
    });
  }

  verifyProject(params = {}) {
    return this.request("POST", `/v1/projects/${encodeURIComponent(need(params, "project_id"))}/verify`);
  }

  createProjectsBulk(body) {
    return this.request("POST", `/v1/projects/bulk`, { body });
  }

  getAiCrawlers(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/ai-crawlers`);
  }

  getAgentDesk(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/agent-desk`);
  }

  getAiReferrals(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/ai-referrals`, {
      query: pick(params, ["period"])
    });
  }

  getClarityInsights(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/clarity`, {
      query: pick(params, ["days"])
    });
  }

  getAiFixVerdicts(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/ai-fix-verdicts`, {
      query: pick(params, ["day", "window"])
    });
  }

  getAiSearchPerformance(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/ai-search-performance`);
  }

  importAiSearchPerformance(params = {}, body) {
    return this.request("POST", `/v1/sites/${encodeURIComponent(need(params, "host"))}/ai-search-performance`, {
      body,
      query: pick(params, ["source"])
    });
  }

  clearAiSearchPerformance(params = {}) {
    return this.request("DELETE", `/v1/sites/${encodeURIComponent(need(params, "host"))}/ai-search-performance`, {
      query: pick(params, ["source", "from", "to"])
    });
  }

  listSiteNotes(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/notes`, {
      query: pick(params, ["from", "to"])
    });
  }

  createSiteNote(params = {}, body) {
    return this.request("POST", `/v1/sites/${encodeURIComponent(need(params, "host"))}/notes`, { body });
  }

  deleteSiteNote(params = {}) {
    return this.request(
      "DELETE",
      `/v1/sites/${encodeURIComponent(need(params, "host"))}/notes/${encodeURIComponent(need(params, "note_id"))}`
    );
  }

  getSiteSettings(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/settings`);
  }

  updateSiteSettings(params = {}, body) {
    return this.request("PATCH", `/v1/sites/${encodeURIComponent(need(params, "host"))}/settings`, { body });
  }

  getSiteProfile(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/profile`);
  }

  updateSiteProfile(params = {}, body) {
    return this.request("PUT", `/v1/sites/${encodeURIComponent(need(params, "host"))}/profile`, { body });
  }

  getSiteSegments(params = {}) {
    return this.request("GET", `/v1/sites/${encodeURIComponent(need(params, "host"))}/segments`);
  }

  updateSiteSegments(params = {}, body) {
    return this.request("PUT", `/v1/sites/${encodeURIComponent(need(params, "host"))}/segments`, { body });
  }

  getLinkProfile(params = {}) {
    return this.request("GET", `/v1/links`, { query: pick(params, ["domain", "competitors"]) });
  }

  createWebhook(body) {
    return this.request("POST", `/v1/webhooks`, { body });
  }

  updateWebhook(params = {}, body) {
    return this.request("PATCH", `/v1/webhooks/${encodeURIComponent(need(params, "webhook_id"))}`, { body });
  }

  deleteWebhook(params = {}) {
    return this.request("DELETE", `/v1/webhooks/${encodeURIComponent(need(params, "webhook_id"))}`);
  }

  listWebhookDeliveries(params = {}) {
    return this.request("GET", `/v1/webhooks/${encodeURIComponent(need(params, "webhook_id"))}/deliveries`, {
      query: pick(params, ["limit", "before", "status"])
    });
  }

  redeliverWebhookEvent(params = {}) {
    return this.request(
      "POST",
      `/v1/webhooks/${encodeURIComponent(need(params, "webhook_id"))}/deliveries/${encodeURIComponent(need(params, "delivery_id"))}/redeliver`
    );
  }

  sendWebhookTestEvent(params = {}) {
    return this.request("POST", `/v1/webhooks/${encodeURIComponent(need(params, "webhook_id"))}/test`);
  }

  listLargeCrawls() {
    return this.request("GET", `/v1/large-crawls`);
  }

  createLargeCrawl(body) {
    return this.request("POST", `/v1/large-crawls`, { body });
  }

  getLargeCrawl(params = {}) {
    return this.request("GET", `/v1/large-crawls/${encodeURIComponent(need(params, "large_crawl_id"))}`);
  }

  retryLargeCrawl(params = {}) {
    return this.request("POST", `/v1/large-crawls/${encodeURIComponent(need(params, "large_crawl_id"))}/retry`);
  }

  completeLargeCrawl(params = {}) {
    return this.request("POST", `/v1/large-crawls/${encodeURIComponent(need(params, "large_crawl_id"))}/merge`);
  }

  getLargeCrawlIssueCsv(params = {}) {
    return this.request(
      "GET",
      `/v1/large-crawls/${encodeURIComponent(need(params, "large_crawl_id"))}/issues/${encodeURIComponent(need(params, "issue_file"))}`,
      { text: true }
    );
  }

  listSearchConsoleProperties() {
    return this.request("GET", `/v1/search-console/properties`);
  }

  listSearchConsoleSitemaps(params = {}) {
    return this.request("GET", `/v1/search-console/sitemaps`, { query: pick(params, ["site"]) });
  }

  submitSearchConsoleSitemap(body) {
    return this.request("POST", `/v1/search-console/sitemaps`, { body });
  }

  listBingSites() {
    return this.request("GET", `/v1/bing/sites`);
  }

  getBingQueries(params = {}) {
    return this.request("GET", `/v1/bing/queries`, { query: pick(params, ["site", "period", "limit"]) });
  }

  getBingPages(params = {}) {
    return this.request("GET", `/v1/bing/pages`, { query: pick(params, ["site", "period", "limit"]) });
  }

  getBingTraffic(params = {}) {
    return this.request("GET", `/v1/bing/traffic`, { query: pick(params, ["site", "period"]) });
  }

  getBingCrawlIssues(params = {}) {
    return this.request("GET", `/v1/bing/crawl-issues`, { query: pick(params, ["site", "limit"]) });
  }

  getBingUrlInfo(body) {
    return this.request("POST", `/v1/bing/url-info`, { body });
  }

  submitBingUrls(body) {
    return this.request("POST", `/v1/bing/submit-urls`, { body });
  }

  listBingSitemaps(params = {}) {
    return this.request("GET", `/v1/bing/sitemaps`, { query: pick(params, ["site"]) });
  }

  submitBingSitemap(body) {
    return this.request("POST", `/v1/bing/sitemaps`, { body });
  }

  analyzeBingAiCitations(body) {
    return this.request("POST", `/v1/bing/ai-citations`, { body });
  }

  getSearchConsoleOpportunities(params = {}) {
    return this.request("GET", `/v1/search-console/opportunities`, { query: pick(params, ["site"]) });
  }

  getSearchConsoleIntent(params = {}) {
    return this.request("GET", `/v1/search-console/intent`, { query: pick(params, ["kind", "period", "site"]) });
  }

  querySearchConsole(body) {
    return this.request("POST", `/v1/search-console/query`, { body });
  }

  inspectUrls(body) {
    return this.request("POST", `/v1/search-console/inspect`, { body });
  }
}
