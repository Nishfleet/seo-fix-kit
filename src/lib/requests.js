import { DEFAULT_CRAWL_PAGES } from "../../shared/crawl-depth.js";
import { ApiError, apiErrorMessage, apiFetch, apiRequest, isAbortError } from "../api.js";
import { developerWebhookRequest } from "../developer-webhooks.js";
import { storageRemove, storageSet } from "../storage.js";
import { fixPackCheckoutBody } from "../fix-pack-checkout.js";
import { repairActionUpdateRequest } from "../repair-action-requests.js";
import { trackingPayload } from "./browser.js";
import { BETA_SESSION_KEY, BETA_EMAIL_KEY } from "./constants.js";

export async function fetchSession() {
  const { response, payload } = await apiRequest("/api/beta/session");
  if (response.status === 401) {
    storageRemove(BETA_SESSION_KEY);
    storageRemove(BETA_EMAIL_KEY);
    return null;
  }
  if (!response.ok) {
    throw new ApiError("We couldn’t check your sign-in. Retrying…", { status: response.status, payload });
  }
  storageSet(BETA_SESSION_KEY, "1");
  storageSet(BETA_EMAIL_KEY, payload.ownerEmail || "");
  return { ownerEmail: payload.ownerEmail || "" };
}

export async function postAccessRequest({ email, company = "", source, formStartedAt, returnTo = "", funnelKey = "" }) {
  return apiFetch("/api/access/request", {
    method: "POST",
    headers: funnelKey ? { "x-seofixkit-funnel-key": funnelKey } : {},
    body: {
      email,
      company,
      source,
      ...(returnTo ? { returnTo } : {}),
      ...(funnelKey ? { funnelKey } : {}),
      ...trackingPayload(formStartedAt)
    },
    requireOkFlag: false,
    fallbackError: "The sign-in link didn’t send. Check your email address and try again."
  });
}

export async function verifyAccessToken(token, funnelKey = "") {
  return apiFetch("/api/access/verify", {
    method: "POST",
    headers: funnelKey ? { "x-seofixkit-funnel-key": funnelKey } : {},
    body: { token, ...(funnelKey ? { funnelKey } : {}) },
    fallbackError: "This sign-in link expired or was already used. Send yourself a new one."
  });
}

export async function fetchAccountSummary() {
  return apiFetch("/api/account/summary", { fallbackError: "Your dashboard didn’t load. Try again." });
}

export async function fetchReportsPage(cursor = "") {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return apiFetch(`/api/reports${query}`, { fallbackError: "Your reports didn’t load. Try again." });
}

export async function fetchDeveloperSummary() {
  return apiFetch("/api/developer", { fallbackError: "Your API keys and webhooks didn’t load. Try again." });
}

export async function postSiteClaim(host) {
  return apiFetch("/api/sites/claim", {
    method: "POST",
    body: { host },
    fallbackError: "Couldn’t add this site. Check the domain and try again."
  });
}

export async function postSiteVerify(claimId) {
  return apiFetch("/api/sites/verify", {
    method: "POST",
    body: { claimId },
    fallbackError: "The verification check didn’t run. Try again."
  });
}

export async function postAuditSchedule(url, options = {}) {
  return apiFetch("/api/audit/schedules", {
    method: "POST",
    body: {
      url,
      intervalDays: options.intervalDays || 7,
      maxPages: options.maxPages || DEFAULT_CRAWL_PAGES
    },
    fallbackError: "Weekly checks didn’t turn on. Try again."
  });
}

export async function pauseAuditSchedule(scheduleId) {
  return apiFetch(`/api/audit/schedules/${encodeURIComponent(scheduleId)}`, {
    method: "DELETE",
    fallbackError: "Weekly checks didn’t pause. Try again."
  });
}

export async function postDeveloperToken() {
  return apiFetch("/api/developer/tokens", {
    method: "POST",
    body: { label: "Default API key" },
    fallbackError: "The API key wasn’t created. Try again."
  });
}

export async function deleteDeveloperToken(tokenId) {
  return apiFetch(`/api/developer/tokens/${encodeURIComponent(tokenId)}`, {
    method: "DELETE",
    fallbackError: "The API key wasn’t revoked. Try again."
  });
}

export async function postDeveloperWebhook(url) {
  const request = developerWebhookRequest(url);
  return apiFetch(request.endpoint, {
    init: request.init,
    fallbackError: "The endpoint wasn’t added. Check the URL and try again."
  });
}

export async function deleteDeveloperWebhook(webhookId) {
  return apiFetch(`/api/developer/webhooks/${encodeURIComponent(webhookId)}`, {
    method: "DELETE",
    fallbackError: "The endpoint wasn’t removed. Try again."
  });
}

export async function loadReportBranding() {
  return apiFetch("/api/branding", { fallbackError: "Report branding didn’t load. Try again." });
}

export async function saveReportBranding(branding) {
  return apiFetch("/api/branding", {
    method: "POST",
    body: branding,
    fallbackError: "Branding didn’t save. Try again."
  });
}

export async function loadReportDomains() {
  return apiFetch("/api/report-domains", { fallbackError: "Custom domains didn’t load. Try again." });
}

export async function createReportDomain(domain) {
  return apiFetch("/api/report-domains", {
    method: "POST",
    body: { domain },
    fallbackError: "The domain wasn’t added. Check it and try again."
  });
}

export async function verifyReportDomain(domainId) {
  return apiFetch(`/api/report-domains/${encodeURIComponent(domainId)}/verify`, {
    method: "POST",
    body: {},
    fallbackError: "Domain not verified yet. DNS changes can take a few minutes. Try again shortly."
  });
}

export async function revokeReportDomain(domainId) {
  return apiFetch(`/api/report-domains/${encodeURIComponent(domainId)}`, {
    method: "DELETE",
    fallbackError: "The domain wasn’t removed. Try again."
  });
}

export async function loadReportShares(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/shares`, {
    fallbackError: "Client links didn’t load. Try again."
  });
}

export async function createReportShare(reportId, body) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/share`, {
    method: "POST",
    body,
    fallbackError: "The client link wasn’t created. Try again."
  });
}

export async function revokeReportShare(shareId) {
  return apiFetch(`/api/report-shares/${encodeURIComponent(shareId)}`, {
    method: "DELETE",
    fallbackError: "The client link wasn’t revoked. Try again."
  });
}

export async function loadReportCollaboration(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/collaboration`, {
    fallbackError: "The repair queue didn’t load. Try again."
  });
}

export async function saveReportCollaboration(reportId, body) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/collaboration`, {
    method: "PATCH",
    body,
    fallbackError: "Your changes didn’t save. Try again."
  });
}

export async function loadRepairQueue(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/repair-queue`, {
    fallbackError: "The repair queue didn’t load. Try again."
  });
}

export async function saveRepairQueue(reportId, body) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/repair-queue`, {
    method: "PATCH",
    body,
    fallbackError: "Your changes didn’t save. Try again."
  });
}

export async function createRepairAction(reportId, body) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/repair-actions`, {
    method: "POST",
    body,
    fallbackError: "The draft wasn’t created. Try again."
  });
}

export async function updateRepairAction(reportId, actionId, body) {
  const request = repairActionUpdateRequest(reportId, actionId, body);
  return apiFetch(request.endpoint, { init: request.init, fallbackError: "The draft wasn’t updated. Try again." });
}

export async function createTeamMember(member) {
  return apiFetch("/api/team/members", {
    method: "POST",
    body: member,
    fallbackError: "The teammate wasn’t added. Check the email and try again."
  });
}

export async function revokeTeamMember(memberId) {
  return apiFetch(`/api/team/members/${encodeURIComponent(memberId)}`, {
    method: "DELETE",
    fallbackError: "The teammate wasn’t removed. Try again."
  });
}

export async function fetchReport(id) {
  return apiFetch(`/api/reports/${encodeURIComponent(id)}`, {
    requireOkFlag: false,
    fallbackError: "This report didn’t load."
  });
}

export const POLL_TRANSIENT_FAILURES = 4;

function isTransientPollError(error) {
  if (isAbortError(error)) return false;
  const status = Number(error?.status || 0);
  return status === 0 || status === 429 || status >= 500;
}

export async function pollAuditJob(jobId, setMessage, { signal, wait = delay } = {}) {
  const attempts = 400;
  let failures = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    signal?.throwIfAborted();
    let payload;
    try {
      payload = await apiFetch(`/api/audit/jobs/${encodeURIComponent(jobId)}`, {
        signal,
        fallbackError: "We lost track of the audit’s progress. Check Reports in a minute."
      });
      failures = 0;
    } catch (error) {
      failures += 1;
      if (!isTransientPollError(error) || failures >= POLL_TRANSIENT_FAILURES) throw error;
      setMessage("Connection hiccup. Still checking on your audit…");
      await wait(Math.min(1500 * 2 ** failures, 10_000), signal);
      continue;
    }
    signal?.throwIfAborted();

    const job = payload.job || {};
    if (job.status === "completed") {
      setMessage("Audit done. Opening your report…");
      return job;
    }
    if (job.status === "failed") {
      throw new Error(job.error || "The audit didn’t finish. Check the URL and run it again.");
    }

    setMessage(auditProgressMessage(job));
    await wait(attempt < 80 ? Math.min(1500 + attempt * 100, 3500) : 10_000, signal);
  }

  throw new Error("The audit is still running. Check Reports in a few minutes.");
}

export function auditProgressMessage(job = {}) {
  if (job.status === "queued") return "Audit queued. Waiting to start…";
  const done = Number(job.pagesDone || 0);
  const total = Number(job.maxPages || 0);
  if (done > 0 && total > 0) {
    return `Checked ${Math.min(done, total)} of up to ${total} pages in a real browser…`;
  }
  return "Loading your pages in a browser and following links on your site…";
}

export function delay(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function fetchBrief(id) {
  const response = await fetch(`/api/reports/${encodeURIComponent(id)}/brief.md`, {
    credentials: "same-origin"
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new ApiError(
      apiErrorMessage(
        payload,
        response.status === 401 ? "Your session expired. Sign in again." : "The brief didn’t download. Try again."
      ),
      { status: response.status, payload }
    );
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `seofixkit-${id}.md`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function requestFixQuote(reportId, selectedRepair = null) {
  try {
    const { response, payload } = await apiRequest("/api/beta/fix-request", {
      method: "POST",
      body: fixPackCheckoutBody(reportId, selectedRepair)
    });
    return {
      ok: response.ok,
      checkoutUrl: response.ok ? payload.checkoutUrl || "" : "",
      mode: payload.mode || "",
      message: payload.message || "",
      error: payload.error || "",
      selectedRepair: payload.selectedRepair || null
    };
  } catch (error) {
    return { ok: false, error: error.message || "Checkout didn’t open. Try again or email support@seofixkit.com." };
  }
}

export async function patchRepairProposalApproval(reportId, proposalId, body) {
  try {
    return await apiFetch(
      `/api/reports/${encodeURIComponent(reportId)}/repair-proposals/${encodeURIComponent(proposalId)}`,
      { method: "PATCH", body, fallbackError: "That change didn’t save. Try again." }
    );
  } catch (error) {
    return { ok: false, error: error.message || "That change didn’t save. Try again." };
  }
}

export async function deleteOwnAccount(confirmEmail) {
  return apiFetch("/api/account/delete", {
    body: { confirmEmail },
    fallbackError: "Your account could not be deleted. Try again, or email support@seofixkit.com."
  });
}

export async function fetchBillingSummary() {
  return apiFetch("/api/billing/summary", { fallbackError: "Billing details didn’t load. Try again." });
}

export async function fetchPricingPreview() {
  const payload = await apiFetch("/api/pricing-preview", {
    credentials: "include",
    requireOkFlag: false,
    errorKeys: ["message"],
    fallbackError: "The price didn’t load. Try again."
  });
  return payload.pricing || {};
}

export async function fetchPublicPlans() {
  return apiFetch("/api/public-pricing", { fallbackError: "Plans didn’t load." });
}

export async function loadAdmin(token, setAdminData, setAdminStatus, setAdminMessage, onSessionReady = null) {
  setAdminStatus("loading");
  setAdminMessage("");
  try {
    if (token) {
      const session = await createAdminSession(token);
      if (!session.ok) throw new Error(session.error || "Could not unlock admin session.");
      onSessionReady?.();
    }
    const payload = await apiFetch("/admin/summary", {
      headers: adminRequestHeaders(""),
      fallbackError: "Could not load ops."
    });
    setAdminData(payload);
    setAdminStatus("success");
    setAdminMessage("");
  } catch (error) {
    setAdminStatus("error");
    setAdminMessage(error.message || "Could not load ops.");
  }
}

export async function createAdminSession(token) {
  try {
    return await apiFetch("/admin/session", {
      method: "POST",
      body: { token },
      fallbackError: "Could not unlock admin session."
    });
  } catch (error) {
    return { ok: false, error: error.message || "Could not unlock admin session." };
  }
}

export async function postAdminInvite(token, body) {
  try {
    return await apiFetch("/admin/invites", {
      method: "POST",
      headers: adminRequestHeaders(token, true),
      body,
      fallbackError: "Could not create invite."
    });
  } catch (error) {
    return { ok: false, error: error.message || "Could not create invite." };
  }
}

export async function patchAdminFixRequest(token, id, body) {
  try {
    return await apiFetch(`/admin/fix-requests/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: adminRequestHeaders(token, true),
      body,
      fallbackError: "Could not update Fix Pack request."
    });
  } catch (error) {
    return { ok: false, error: error.message || "Could not update Fix Pack request." };
  }
}

export function adminRequestHeaders(token, json = false) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (json) headers["content-type"] = "application/json";
  return headers;
}

export async function fetchEmailPreferences() {
  return apiFetch("/api/account/email-preferences", { fallbackError: "Your email settings didn’t load." });
}

export async function saveEmailPreferences(auditEmails) {
  return apiFetch("/api/account/email-preferences", {
    method: "POST",
    body: { auditEmails },
    fallbackError: "That setting didn’t save. Try again."
  });
}

export async function loadScoreBadge(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/badge`, {
    fallbackError: "Your score badge didn’t load. Try again."
  });
}

export async function createScoreBadge(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/badge`, {
    method: "POST",
    fallbackError: "The badge wasn’t turned on. Try again."
  });
}

export async function revokeScoreBadge(badgeId) {
  return apiFetch(`/api/badges/${encodeURIComponent(badgeId)}`, {
    method: "DELETE",
    fallbackError: "The badge wasn’t turned off. Try again."
  });
}

export async function fetchAuditWidget() {
  return apiFetch("/api/widget", { fallbackError: "Your audit widget didn’t load. Try again." });
}

export async function enableAuditWidget() {
  return apiFetch("/api/widget", {
    method: "POST",
    body: {},
    fallbackError: "The widget wasn’t turned on. Try again."
  });
}

export async function disableAuditWidget() {
  return apiFetch("/api/widget", {
    method: "DELETE",
    body: {},
    fallbackError: "The widget wasn’t turned off. Try again."
  });
}

export async function loadFixKit(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/fix-kit`, {
    fallbackError: "The fix files didn’t load. Try again."
  });
}

export function fixKitDownloadUrl(reportId) {
  return `/api/reports/${encodeURIComponent(reportId)}/fix-kit.zip`;
}

export async function readLogFile(file) {
  if (!/\.gz$/i.test(file.name)) return file;
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).blob();
}

export async function analyzeLogFile(reportId, file) {
  const body = await readLogFile(file);
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/log-analysis`, {
    init: { method: "POST", credentials: "same-origin", headers: { "content-type": "text/plain" }, body },
    fallbackError: "The log didn’t upload. Try again."
  });
}
export async function fetchGoogleStatus() {
  return apiFetch("/api/google", { requireOkFlag: false, fallbackError: "Your Google connection didn’t load." });
}

export async function startGoogleConnect() {
  const payload = await apiFetch("/api/google/connect", {
    method: "POST",
    fallbackError: "Google sign-in didn’t start. Try again."
  });
  window.location.assign(payload.url);
  return payload;
}

export async function fetchGoogleProperties() {
  return apiFetch("/api/google/properties", {
    requireOkFlag: false,
    fallbackError: "Google didn’t list your properties. Try again."
  });
}

export async function saveGoogleSiteLink(link) {
  return apiFetch("/api/google/sites", {
    method: "PUT",
    body: link,
    fallbackError: "That choice didn’t save. Try again."
  });
}

export async function disconnectGoogle() {
  return apiFetch("/api/google", { method: "DELETE", fallbackError: "Google didn’t disconnect. Try again." });
}

export async function fetchBingWebmasterStatus() {
  return apiFetch("/api/bing-webmaster", {
    requireOkFlag: false,
    fallbackError: "Your Bing Webmaster connection didn’t load."
  });
}

export async function saveBingWebmasterKey(apiKey) {
  return apiFetch("/api/bing-webmaster", {
    method: "PUT",
    body: { apiKey },
    fallbackError: "That API key didn’t save. Try again."
  });
}

export async function disconnectBingWebmaster() {
  return apiFetch("/api/bing-webmaster", {
    method: "DELETE",
    fallbackError: "Bing Webmaster didn’t disconnect. Try again."
  });
}

export async function loadGitHubConnection() {
  return apiFetch("/api/github", { fallbackError: "GitHub status didn’t load. Try again." });
}

export async function startGitHubConnect(reportId) {
  return apiFetch("/api/github/connect", {
    method: "POST",
    body: { reportId },
    fallbackError: "GitHub didn’t open. Try again."
  });
}

export async function disconnectGitHub() {
  return apiFetch("/api/github", {
    method: "DELETE",
    body: {},
    fallbackError: "GitHub wasn’t disconnected. Try again."
  });
}

export async function loadFixPullRequests(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/github-pr`, {
    fallbackError: "Your pull requests didn’t load. Try again."
  });
}

export async function openFixPullRequest(reportId, repoId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/github-pr`, {
    method: "POST",
    body: { repoId },
    fallbackError: "The pull request wasn’t opened. Try again."
  });
}

export async function loadCmsFixes(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/cms-fixes`, {
    fallbackError: "Your CMS connection didn’t load. Try again."
  });
}

export async function startCmsConnection(provider, body) {
  return apiFetch(`/api/fix-connections/${provider}/start`, {
    method: "POST",
    body,
    fallbackError: "The connection didn’t start. Try again."
  });
}

export async function disconnectCms(connectionId) {
  return apiFetch(`/api/fix-connections/${encodeURIComponent(connectionId)}`, {
    method: "DELETE",
    body: {},
    fallbackError: "The connection wasn’t removed. Try again."
  });
}

export async function cmsFixAction(reportId, action, body = {}) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/cms-fixes/${action}`, {
    method: "POST",
    body,
    fallbackError: "Your CMS didn’t answer. Nothing was changed. Try again."
  });
}

export async function fetchAiVisibility() {
  return apiFetch("/api/ai-visibility", { fallbackError: "AI visibility didn’t load. Try again." });
}

export async function fetchAiVisibilitySite(id) {
  return apiFetch(`/api/ai-visibility/sites/${encodeURIComponent(id)}`, {
    fallbackError: "This site’s AI answers didn’t load. Try again."
  });
}

export async function addAiVisibilitySite(body) {
  return apiFetch("/api/ai-visibility/sites", {
    method: "POST",
    body,
    fallbackError: "The site wasn’t added. Try again."
  });
}

export async function updateAiVisibilitySite(id, body) {
  return apiFetch(`/api/ai-visibility/sites/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body,
    fallbackError: "Your changes weren’t saved. Try again."
  });
}

export async function runAiVisibilitySite(id) {
  return apiFetch(`/api/ai-visibility/sites/${encodeURIComponent(id)}/run`, {
    method: "POST",
    body: {},
    fallbackError: "The check didn’t start. Try again."
  });
}

export async function removeAiVisibilitySite(id) {
  return apiFetch(`/api/ai-visibility/sites/${encodeURIComponent(id)}`, {
    method: "DELETE",
    fallbackError: "The site wasn’t removed. Try again."
  });
}

export async function fetchFanOut(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/fan-out`, {
    fallbackError: "The AI follow-up searches didn’t load."
  });
}

export async function runFanOut(reportId) {
  return apiFetch(`/api/reports/${encodeURIComponent(reportId)}/fan-out`, {
    method: "POST",
    fallbackError: "The AI follow-up searches didn’t run. Try again."
  });
}
