import { rememberIntegrationRows, rememberReportShape, rememberReportsLocked } from "./report-shape.js";
import { DEFAULT_CRAWL_PAGES } from "../../shared/crawl-depth.js";
import { ApiError, apiFetch, apiRequest, downloadFile, isAbortError } from "../api.js";
import { storageRemove, storageSet } from "../storage.js";
import { fixPackCheckoutBody } from "../fix-pack-checkout.js";
import { BETA_SESSION_KEY, BETA_EMAIL_KEY } from "./constants.js";
import { currentUiLanguage } from "./ui-language.js";
import { forCount } from "../../shared/for-count.js";

export { fetchPaywallVariants, fetchPublicPlans, postAccessRequest } from "./public-requests.js";

const enc = encodeURIComponent;
const send = (method, path, body, fallbackError) => apiFetch(path, { method, body, fallbackError });
const sendOrFail = (path, options) =>
  apiFetch(path, options).catch((error) => ({ ok: false, error: error.message || options.fallbackError }));

export const STARTUP_TIMEOUT_MS = 15_000;

/** @param {{ id: string, url?: string, createdAt?: string, paid?: boolean }[]} reports listed reports, remembered so
 *   one not opened here yet loads with its own header */
function rememberListed(reports = []) {
  for (const { id, url, createdAt, paid } of reports)
    rememberReportShape(id, {
      listed: [url, createdAt],
      ...(paid ? { strip: "paid", offer: false, teaser: false } : {})
    });
}

export async function fetchSession() {
  const { response, payload } = await apiRequest("/api/beta/session", { signal: startupSignal() });
  if (response.status === 401) {
    storageRemove(BETA_SESSION_KEY);
    storageRemove(BETA_EMAIL_KEY);
    return null;
  }
  if (response.status === 403 && payload?.code === "IP_BLOCKED") {
    storageRemove(BETA_SESSION_KEY);
    throw new ApiError(payload.error, { status: response.status, payload });
  }
  if (!response.ok) {
    throw new ApiError("We couldn’t check your sign-in. Retrying…", { status: response.status, payload });
  }
  storageSet(BETA_SESSION_KEY, "1");
  storageSet(BETA_EMAIL_KEY, payload.ownerEmail || "");
  if (payload.integrations) rememberIntegrationRows(payload.integrations);
  if (typeof payload.reportsLocked === "boolean") rememberReportsLocked(payload.reportsLocked);
  return {
    ownerEmail: payload.ownerEmail || "",
    userEmail: payload.userEmail || payload.ownerEmail || "",
    aiSites: payload.aiSites,
    aiIncluded: payload.aiIncluded
  };
}

export const saveEmailLanguage = (language, replace = false) =>
  send("POST", "/api/account/email-language", { language, replace }, "Couldn’t save the email language.").then(
    (payload) => payload.language
  );

export const fetchWorkspaces = () => apiFetch("/api/team/workspaces", { fallbackError: "Couldn’t load workspaces." });

export const switchWorkspace = (owner) => send("POST", "/api/team/workspace", { owner }, "Couldn’t switch workspace.");

export async function verifyAccessToken(token, funnelKey) {
  return apiFetch("/api/access/verify", {
    method: "POST",
    headers: funnelKey ? { "x-seofixkit-funnel-key": funnelKey } : {},
    body: { token, uiLanguage: currentUiLanguage(), ...(funnelKey ? { funnelKey } : {}) },
    fallbackError: "This sign-in link expired or was already used. Send yourself a new one."
  });
}

export async function verifyAccessCode(email, code, funnelKey) {
  return apiFetch("/api/access/verify-code", {
    method: "POST",
    headers: funnelKey ? { "x-seofixkit-funnel-key": funnelKey } : {},
    body: { email, code, uiLanguage: currentUiLanguage(), ...(funnelKey ? { funnelKey } : {}) },
    fallbackError: "That code didn’t work. Check it, or send yourself a new one."
  });
}

export const fetchAccountSummary = async () => {
  const summary = await apiFetch("/api/account/summary", {
    fallbackError: "Your dashboard didn’t load.",
    signal: startupSignal()
  });
  rememberListed(summary?.recentReports);
  return summary;
};

function startupSignal() {
  return typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(STARTUP_TIMEOUT_MS) : undefined;
}

/** @param {string} [cursor] @param {string} [host] only this site's reports */
export async function fetchReportsPage(cursor, host = "") {
  const params = [cursor ? `cursor=${enc(cursor)}` : "", host ? `host=${enc(host)}` : ""].filter(Boolean);
  const query = params.length ? `?${params.join("&")}` : "";
  const page = await apiFetch(`/api/reports${query}`, { fallbackError: "Your reports didn’t load." });
  rememberListed(page?.reports);
  return page;
}

export const fetchDeveloperSummary = async () =>
  apiFetch("/api/developer", { fallbackError: "Your API keys and webhooks didn’t load." });
export const postSiteClaim = async (host) =>
  send("POST", "/api/sites/claim", { host }, "Couldn’t add this site. Check the domain and try again.");
export const postSiteClaimBulk = async (text) =>
  send("POST", "/api/sites/claim-bulk", { text }, "Couldn’t add these sites. Check the list and try again.");
export const deleteSite = async (host) =>
  send("DELETE", `/api/sites/${enc(host)}`, undefined, "That site wasn’t removed. Try again.");
export const postSiteVerify = async (claimId) =>
  send("POST", "/api/sites/verify", { claimId }, "The verification check didn’t run. Try again.");
export const postAuditSchedule = async (url) =>
  send(
    "POST",
    "/api/audit/schedules",
    { url, intervalDays: 7, maxPages: DEFAULT_CRAWL_PAGES },
    "Weekly checks didn’t turn on. Try again."
  );
export const pauseAuditSchedule = async (scheduleId) =>
  send("DELETE", `/api/audit/schedules/${enc(scheduleId)}`, undefined, "Weekly checks didn’t pause. Try again.");
export const postDeveloperToken = async (expiresInDays = null, readOnly = false, cmsWrite = false, name = "") => {
  const label = String(name || "").trim();
  return send(
    "POST",
    "/api/developer/tokens",
    readOnly
      ? { label: label || "Read-only key", expires_in_days: expiresInDays, access: "read_only" }
      : cmsWrite
        ? { label: label || "Site-changing key", expires_in_days: expiresInDays, cms_write: true }
        : { label: label || "Default API key", expires_in_days: expiresInDays },
    "The API key wasn’t created. Try again."
  );
};
export const patchDeveloperTokenCap = async (tokenId, monthlyLimit) =>
  send(
    "PATCH",
    `/api/developer/tokens/${enc(tokenId)}`,
    { monthly_limit: monthlyLimit },
    "The monthly cap wasn’t saved. Try again."
  );
export const deleteDeveloperToken = async (tokenId) =>
  send("DELETE", `/api/developer/tokens/${enc(tokenId)}`, undefined, "The API key wasn’t revoked. Try again.");
export const postDeveloperWebhook = async (url, sites = []) =>
  send(
    "POST",
    "/api/developer/webhooks",
    sites.length ? { url, sites } : { url },
    "The endpoint wasn’t added. Check the URL and try again."
  );
export const patchDeveloperWebhook = async (webhookId, changes) =>
  send("PATCH", `/api/developer/webhooks/${enc(webhookId)}`, changes, "The alert settings weren’t saved. Try again.");
export const deleteDeveloperWebhook = async (webhookId) =>
  send("DELETE", `/api/developer/webhooks/${enc(webhookId)}`, undefined, "The endpoint wasn’t removed. Try again.");
export const rotateDeveloperWebhookSecret = async (webhookId) =>
  send("POST", `/api/developer/webhooks/${enc(webhookId)}/rotate`, {}, "The signing secret wasn’t changed. Try again.");
export const loadReportBranding = async () =>
  apiFetch("/api/branding", { fallbackError: "Report branding didn’t load." });
export const saveReportBranding = async (branding) =>
  send("POST", "/api/branding", branding, "Branding didn’t save. Try again.");
export const loadReportDomains = async () =>
  apiFetch("/api/report-domains", { fallbackError: "Custom domains didn’t load." });
export const createReportDomain = async (domain) =>
  send("POST", "/api/report-domains", { domain }, "The domain wasn’t added. Check it and try again.");
export const verifyReportDomain = async (domainId) =>
  send(
    "POST",
    `/api/report-domains/${enc(domainId)}/verify`,
    {},
    "Domain not verified yet. DNS changes can take a few minutes. Try again shortly."
  );
export const revokeReportDomain = async (domainId) =>
  send("DELETE", `/api/report-domains/${enc(domainId)}`, undefined, "The domain wasn’t removed. Try again.");
export const loadReportShares = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/shares`, { fallbackError: "Client links didn’t load." });
export const createReportShare = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/share`, body, "The client link wasn’t created. Try again.");
export const revokeReportShare = async (shareId) =>
  send("DELETE", `/api/report-shares/${enc(shareId)}`, undefined, "The client link wasn’t revoked. Try again.");
export const loadReportCollaboration = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/collaboration`, {
    fallbackError: "The repair queue didn’t load."
  });
export const saveReportCollaboration = async (reportId, body) =>
  send("PATCH", `/api/reports/${enc(reportId)}/collaboration`, body, "Your changes didn’t save. Try again.");
export const bulkUpdateIssues = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/bulk`, body, "Those changes didn’t save. Try again.");
export const loadTrackers = async () => apiFetch("/api/trackers", { fallbackError: "Trackers didn’t load." });
export const pushIssuesToTracker = async (reportId, provider, issueIds) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/tracker-push`,
    { provider, issueIds },
    "Those problems weren’t sent. Try again."
  );
export const generateAiFixDrafts = async (reportId, pageUrls) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/ai-fixes/generate`,
    { pageUrls },
    "The AI writer didn’t answer. Try again."
  );
export const loadComments = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/comments`, { fallbackError: "Comments didn’t load." });
export const addComment = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/comments`, body, "Your comment wasn’t posted. Try again.");
export const deleteComment = async (reportId, commentId) =>
  send(
    "DELETE",
    `/api/reports/${enc(reportId)}/comments/${enc(commentId)}`,
    undefined,
    "The comment wasn’t deleted. Try again."
  );
export const fetchTours = async () => apiFetch("/api/tours", { fallbackError: "Tours didn’t load." });
export const markTourSeen = async (tour, outcome) =>
  send("POST", `/api/tours/${enc(tour)}/seen`, { outcome }, "That didn’t save.");
export const loadRepairQueue = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/repair-queue`, { fallbackError: "The repair queue didn’t load." });
export const saveRepairQueue = async (reportId, body) =>
  send("PATCH", `/api/reports/${enc(reportId)}/repair-queue`, body, "Your changes didn’t save. Try again.");
export const createRepairAction = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/repair-actions`, body, "The draft wasn’t created. Try again.");
export const updateRepairAction = async (reportId, actionId, body) =>
  send(
    "PATCH",
    `/api/reports/${enc(reportId)}/repair-actions/${enc(actionId)}`,
    body,
    "The draft wasn’t updated. Try again."
  );
export const createTeamMember = async (member) =>
  send("POST", "/api/team/members", member, "The teammate wasn’t added. Check the email and try again.");
export const updateTeamMember = async (memberId, member) =>
  send("PATCH", `/api/team/members/${enc(memberId)}`, member, "The teammate wasn’t updated. Try again.");
export const loadTeam = async () => apiFetch("/api/team", { fallbackError: "Teammates didn’t load." });
export const loadMyFixes = async () => apiFetch("/api/team/my-fixes", { fallbackError: "Your fixes didn’t load." });
export const revokeTeamMember = async (memberId) =>
  send("DELETE", `/api/team/members/${enc(memberId)}`, undefined, "The teammate wasn’t removed. Try again.");

export const fetchReport = async (id) => {
  const report = await apiFetch(`/api/reports/${enc(id)}`, {
    requireOkFlag: false,
    fallbackError: "This report didn’t load."
  });
  rememberReportShape(id, { teaser: Boolean(report?.teaser) });
  return report;
};

export const POLL_TRANSIENT_FAILURES = 4;

function isTransientPollError(error) {
  if (isAbortError(error)) return false;
  const status = Number(error?.status || 0);
  return status === 0 || status === 429 || status >= 500;
}

/** @param {string} jobId
 * @param {(message: string) => void} setMessage
 * @param {{ signal?: AbortSignal, wait?: (milliseconds: number, signal?: AbortSignal) => Promise<void>, onJob?: (job: any) => void }} [options]
 */
export async function pollAuditJob(jobId, setMessage, options = {}) {
  if (options instanceof AbortSignal) throw new TypeError("pollAuditJob takes { signal }, not a bare AbortSignal");
  const { signal, wait = delay, onJob } = options;
  const attempts = 400;
  let failures = 0;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    signal?.throwIfAborted();
    let payload;
    try {
      payload = await apiFetch(`/api/audit/jobs/${enc(jobId)}`, {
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
    onJob?.(job);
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
  const done = Number(job.pagesDone || 0);
  const total = Number(job.maxPages || 0);
  if (job.status === "queued") {
    if (Number(job.busyRetries) > 0) return busyRetryMessage(job, done, total);
    return done > 0 && total > 0
      ? forCount(
          total,
          `Checked ${Math.min(done, total)} of up to 1 page. Continuing where it left off…`,
          `Checked ${Math.min(done, total)} of up to ${total} pages. Continuing where it left off…`
        )
      : "Audit queued. Waiting to start…";
  }
  if (done > 0 && total > 0) {
    return `Checked ${Math.min(done, total)} of up to ${total} ${forCount(total, "page", "pages")} in a real browser${foundSoFar(job)}…`;
  }
  return "Loading your pages in a browser and following links on your site…";
}

export function busyRetryMessage(job = {}, done = Number(job.pagesDone || 0), total = Number(job.maxPages || 0)) {
  const attempt = Number(job.busyRetries || 0);
  const kept =
    done > 0 && total > 0
      ? forCount(
          total,
          ` ${Math.min(done, total)} of up to 1 page is already checked.`,
          ` ${Math.min(done, total)} of up to ${total} pages are already checked.`
        )
      : "";
  return `Our audit browsers are busy. Retrying every minute (attempt ${attempt}). After 10 minutes we check the raw HTML instead.${kept}`;
}

function foundSoFar(job) {
  const critical = Number(job.criticalSoFar || 0);
  const warnings = Number(job.warningsSoFar || 0);
  const parts = [];
  if (critical) parts.push(`${critical} critical ${critical === 1 ? "issue" : "issues"}`);
  if (warnings) parts.push(`${warnings} ${warnings === 1 ? "warning" : "warnings"}`);
  return parts.length ? `. Found so far: ${parts.join(" and ")}` : "";
}

/** @returns {Promise<void>} */
export function delay(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(signal.reason);
    };
    if (signal?.aborted) return reject(signal.reason);
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function fetchBrief(id) {
  return downloadFile(`/api/reports/${enc(id)}/brief.md`, "repair-brief.md");
}

export async function requestFixQuote(reportId, selectedRepair) {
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

const PAYMENT_CHECK_GAP_MS = 15_000;
const paymentCheckedAt = new Map();

/** @param {string} reportId the report whose Fix Pack checkout the customer came back from; the server asks Dodo, at most once per 15 seconds a report
 * @returns {Promise<boolean>} true once Dodo confirms the payment and the order is unlocked
 */
export async function checkFixPackPayment(reportId) {
  const now = Date.now();
  if (now - (paymentCheckedAt.get(reportId) || 0) < PAYMENT_CHECK_GAP_MS) return false;
  paymentCheckedAt.set(reportId, now);
  try {
    const { response, payload } = await apiRequest("/api/beta/fix-request/check-payment", {
      method: "POST",
      body: { reportId }
    });
    return response.ok && payload?.paid === true;
  } catch {
    return false;
  }
}

export const patchRepairProposalApproval = async (reportId, proposalId, body) =>
  sendOrFail(`/api/reports/${enc(reportId)}/repair-proposals/${enc(proposalId)}`, {
    method: "PATCH",
    body,
    fallbackError: "That change didn’t save. Try again."
  });

export const deleteOwnAccount = async (confirmEmail) =>
  send(
    "POST",
    "/api/account/delete",
    { confirmEmail },
    "Your account could not be deleted. Try again, or email support@seofixkit.com."
  );

export const requestEmailChange = async ({ newEmail, code = "" }) =>
  send(
    "POST",
    "/api/account/email",
    code ? { newEmail, code } : { newEmail },
    "The confirmation email didn’t send. Try again."
  );

export const fetchAuditLog = async (before = "") =>
  apiFetch(`/api/account/audit-log${before ? `?before=${encodeURIComponent(before)}` : ""}`, {
    fallbackError: "Account activity didn’t load."
  });

export const fetchAccountSecurity = async () =>
  apiFetch("/api/account/security", { fallbackError: "Your sign-in settings didn’t load." });

export const fetchIpAllowlist = async () =>
  apiFetch("/api/account/ip-allowlist", { fallbackError: "Your allowed networks didn’t load." });

export const saveIpAllowlist = async (cidrs, confirmLockout = false) =>
  send(
    "PUT",
    "/api/account/ip-allowlist",
    { cidrs, confirmLockout },
    "Your allowed networks weren’t saved. Try again."
  );

export const fetchAccountRecovery = async () =>
  apiFetch("/api/account/recovery", { fallbackError: "Your recovery contact didn’t load." });

export const saveRecoveryContact = async ({ email, code = "" }) =>
  send(
    "PUT",
    "/api/account/recovery/contact",
    code ? { email, code } : { email },
    "The invite didn’t send. Try again."
  );

export const removeRecoveryContact = async () =>
  send("DELETE", "/api/account/recovery/contact", undefined, "Your recovery contact wasn’t removed. Try again.");

export const cancelAccountRecovery = async () =>
  send("POST", "/api/account/recovery/cancel", {}, "The recovery wasn’t cancelled. Try again.");

export const removePasskey = async (id) =>
  send("DELETE", `/api/passkeys/${encodeURIComponent(id)}`, undefined, "That passkey wasn’t removed. Try again.");

export const revokeSession = async (id) =>
  send("POST", "/api/account/sessions/revoke", { id }, "That device wasn’t signed out. Try again.");

export const revokeAllSessions = async ({ includeThisDevice, keepApiKeys = false }) =>
  send(
    "POST",
    "/api/account/sessions/revoke-all",
    { includeThisDevice, keepApiKeys },
    "We couldn’t sign out your devices. Try again."
  );

export const fetchBillingSummary = async () =>
  apiFetch("/api/billing/summary", { fallbackError: "Billing details didn’t load." });

export async function fetchPricingPreview() {
  const payload = await apiFetch("/api/pricing-preview", {
    credentials: "include",
    requireOkFlag: false,
    errorKeys: ["message"],
    fallbackError: "The price didn’t load."
  });
  return payload.pricing || {};
}

export async function loadAdmin(token, setAdminData, setAdminStatus, setAdminMessage, onSessionReady) {
  setAdminStatus("loading");
  setAdminMessage("");
  try {
    if (token) {
      await apiFetch("/admin/session", {
        method: "POST",
        body: { token },
        fallbackError: "Could not unlock admin session."
      });
      onSessionReady();
    }
    const payload = await apiFetch("/admin/summary", { fallbackError: "Could not load ops." });
    setAdminData(payload);
    setAdminStatus("success");
    setAdminMessage("");
  } catch (error) {
    setAdminStatus("error");
    setAdminMessage(error.message || "Could not load ops.");
  }
}

export const fetchAdminRevenueMetrics = async () =>
  apiFetch("/admin/metrics/revenue", { fallbackError: "Revenue metrics didn’t load." });

export const postAdminModelCompare = async (body) =>
  apiFetch("/admin/ai-visibility/compare-models", {
    method: "POST",
    body,
    fallbackError: "The model comparison didn’t run. Try again."
  });

export const postAdminDataFeatureCheck = async () =>
  apiFetch("/admin/data-feature-check", {
    method: "POST",
    body: {},
    fallbackError: "The live data check didn’t run. Try again."
  });

const adminAuthHeaders = (token) => (token ? { authorization: `Bearer ${token}` } : {});

export const postAdminInvite = async (token, body) =>
  sendOrFail("/admin/invites", {
    method: "POST",
    headers: adminAuthHeaders(token),
    body,
    fallbackError: "Could not create invite."
  });

/** @description Sends a test alert through the real alert path and returns what carried it, also when nothing did (503). */
export async function postAdminTestAlert(token) {
  const { payload, status } = await apiRequest("/admin/ops/test-alert", {
    method: "POST",
    headers: adminAuthHeaders(token)
  });
  if (payload && typeof payload.delivered === "boolean") return payload;
  return { ok: false, delivered: false, error: payload?.error || `The test alert could not be sent (HTTP ${status}).` };
}

export const patchAdminFixRequest = async (token, id, body) =>
  sendOrFail(`/admin/fix-requests/${enc(id)}`, {
    method: "PATCH",
    headers: adminAuthHeaders(token),
    body,
    fallbackError: "Could not update Fix Pack request."
  });

export const fetchEmailPreferences = async () =>
  apiFetch("/api/account/email-preferences", { fallbackError: "Your email settings didn’t load." });
export const fetchPushSettings = async () =>
  apiFetch("/api/push", { fallbackError: "Your push settings didn’t load." });
export const savePushSubscription = async (subscription) =>
  send("POST", "/api/push/subscriptions", subscription, "Push didn’t turn on. Try again.");
export const deletePushSubscription = async (endpoint) =>
  send("POST", "/api/push/subscriptions/delete", { endpoint }, "Push didn’t turn off. Try again.");
export const sendTestPush = async (endpoint) =>
  send("POST", "/api/push/test", { endpoint }, "The test didn’t send. Try again.");
export const fetchSavedViews = async () => apiFetch("/api/saved-views", { fallbackError: "Saved views didn’t load." });
export const createSavedView = async (view) =>
  send("POST", "/api/saved-views", view, "That view didn’t save. Try again.");
export const deleteSavedView = async (id) =>
  send("DELETE", `/api/saved-views/${enc(id)}`, undefined, "That view wasn’t deleted. Try again.");
export const saveEmailPreferences = async (changes) =>
  send("POST", "/api/account/email-preferences", changes, "That setting didn’t save. Try again.");
export const saveScheduleClients = async (
  scheduleId,
  clientEmails,
  clientName,
  clientSummaryMode = undefined,
  clientSummaryFallback = undefined
) =>
  send(
    "PUT",
    `/api/audit/schedules/${enc(scheduleId)}/clients`,
    { clientEmails, clientName, clientSummaryMode, clientSummaryFallback },
    "The client addresses didn’t save. Try again."
  );
export const loadScoreBadge = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/badge`, { fallbackError: "Your score badge didn’t load." });
export const createScoreBadge = async (reportId) =>
  send("POST", `/api/reports/${enc(reportId)}/badge`, undefined, "The badge wasn’t turned on. Try again.");
export const revokeScoreBadge = async (badgeId) =>
  send("DELETE", `/api/badges/${enc(badgeId)}`, undefined, "The badge wasn’t turned off. Try again.");
export const fetchAuditWidget = async () =>
  apiFetch("/api/widget", { fallbackError: "Your audit widget didn’t load." });
export const enableAuditWidget = async () => send("POST", "/api/widget", {}, "The widget wasn’t turned on. Try again.");
export const disableAuditWidget = async () =>
  send("DELETE", "/api/widget", {}, "The widget wasn’t turned off. Try again.");
export const loadFixKit = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/fix-kit`, { fallbackError: "The fix files didn’t load." });

export const fixKitDownloadUrl = (reportId) => `/api/reports/${enc(reportId)}/fix-kit.zip`;

export async function analyzeLogFile(reportId, file) {
  const body = /\.gz$/i.test(file.name)
    ? await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).blob()
    : file;
  return apiFetch(`/api/reports/${enc(reportId)}/log-analysis`, {
    init: { method: "POST", credentials: "same-origin", headers: { "content-type": "text/plain" }, body },
    fallbackError: "The log didn’t upload. Try again."
  });
}
export const fetchGoogleStatus = async () =>
  apiFetch("/api/google", { requireOkFlag: false, fallbackError: "Your Google connection didn’t load." });

export async function startGoogleConnect(extras = []) {
  const query = extras.length ? `?add=${encodeURIComponent(extras.join(","))}` : "";
  const payload = await apiFetch(`/api/google/connect${query}`, {
    method: "POST",
    fallbackError: "Google sign-in didn’t start. Try again."
  });
  window.location.assign(payload.url);
  return payload;
}

export const fetchGoogleProperties = async () =>
  apiFetch("/api/google/properties", {
    requireOkFlag: false,
    fallbackError: "Google didn’t list your properties."
  });

export const fetchGooglePlatforms = async () =>
  apiFetch("/api/google/platforms", {
    requireOkFlag: false,
    fallbackError: "Google didn’t list your social accounts."
  });

export const saveGoogleSiteLink = async (link) =>
  send("PUT", "/api/google/sites", link, "That choice didn’t save. Try again.");
export const disconnectGoogle = async () =>
  send("DELETE", "/api/google", undefined, "Google didn’t disconnect. Try again.");

export const fetchBingWebmasterStatus = async () =>
  apiFetch("/api/bing-webmaster", {
    requireOkFlag: false,
    fallbackError: "Your Bing Webmaster connection didn’t load."
  });

export const saveBingWebmasterKey = async (apiKey) =>
  send("PUT", "/api/bing-webmaster", { apiKey }, "That API key didn’t save. Try again.");
export const disconnectBingWebmaster = async () =>
  send("DELETE", "/api/bing-webmaster", undefined, "Bing Webmaster didn’t disconnect. Try again.");
export const loadGitHubConnection = async () =>
  apiFetch("/api/github", { fallbackError: "GitHub status didn’t load." });
export const startGitHubConnect = async (reportId) =>
  send("POST", "/api/github/connect", { reportId }, "GitHub didn’t open. Try again.");
export const disconnectGitHub = async () => send("DELETE", "/api/github", {}, "GitHub wasn’t disconnected. Try again.");
export const loadFixPullRequests = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/github-pr`, { fallbackError: "Your pull requests didn’t load." });
export const openFixPullRequest = async (reportId, repoId) =>
  send("POST", `/api/reports/${enc(reportId)}/github-pr`, { repoId }, "The pull request wasn’t opened. Try again.");
export const loadCmsFixes = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/cms-fixes`, { fallbackError: "Your CMS connection didn’t load." });
export const startCmsConnection = async (provider, body) =>
  send("POST", `/api/fix-connections/${provider}/start`, body, "The connection didn’t start. Try again.");
export const connectCmsWithToken = async (provider, body) =>
  send(
    "POST",
    `/api/fix-connections/${provider}/token`,
    body,
    "Those details didn’t connect. Check them and try again."
  );
export const loadWordPressSite = async (reportId, connectionId) =>
  apiFetch(`/api/reports/${enc(reportId)}/wordpress-site?connectionId=${enc(connectionId)}`, {
    fallbackError: "WordPress didn’t answer. Try again."
  });
export const wordpressSiteAction = async (reportId, action, body) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/wordpress-site/${action}`,
    body,
    "WordPress didn’t save that. Try again."
  );
export const disconnectCms = async (connectionId) =>
  send("DELETE", `/api/fix-connections/${enc(connectionId)}`, {}, "The connection wasn’t removed. Try again.");
export const loadUninstallCheck = async (connectionId) =>
  apiFetch(`/api/fix-connections/${enc(connectionId)}/uninstall-check`, {
    fallbackError: "The list of changes didn’t load."
  });
export const revertAllCmsFixes = async (connectionId) =>
  send("POST", `/api/fix-connections/${enc(connectionId)}/revert-all`, {}, "Your CMS didn’t answer. Try again.");
export const fetchPowerLinks = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/power-links`, {
    fallbackError: "Internal link suggestions didn’t load."
  });
export const cmsFixAction = async (reportId, action, body = {}) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/cms-fixes/${action}`,
    body,
    "Your CMS didn’t answer. Nothing was changed. Try again."
  );
export const loadAutopilot = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/autopilot`, { fallbackError: "Autopilot settings didn’t load." });
export const saveAutopilot = async (reportId, body) =>
  send("PUT", `/api/reports/${enc(reportId)}/autopilot`, body, "Autopilot didn’t save. Try again.");
export const decideAutopilotRun = async (reportId, runId, decision) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/autopilot/runs/${enc(runId)}/${decision === "approve" ? "approve" : "dismiss"}`,
    {},
    decision === "approve"
      ? "The fixes didn’t go through. Nothing was changed. Try again."
      : "That didn’t save. Try again."
  );
export const loadAiFixes = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/ai-fixes`, { fallbackError: "AI-written fixes didn’t load." });
export const aiFixAction = async (reportId, action, body = {}) =>
  send("POST", `/api/reports/${enc(reportId)}/ai-fixes/${action}`, body, "The AI writer didn’t answer. Try again.");
export const loadGoldenPages = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/golden-pages`, {
    fallbackError: "Pages losing clicks didn’t load."
  });
export const loadProof = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/proof`, { fallbackError: "Your results didn’t load." });
export const saveGoal = async (reportId, goal) =>
  send("PUT", `/api/reports/${enc(reportId)}/goals`, goal, "Your goal wasn’t saved. Try again.");
export const startSplitTest = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/split-tests`, body, "The split test didn’t start. Try again.");
export const endSplitTest = async (reportId, testId) =>
  send("POST", `/api/reports/${enc(reportId)}/split-tests/${enc(testId)}/end`, {}, "The test didn’t stop. Try again.");
export const askReportAssistant = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/assistant`, body, "The assistant didn’t answer. Try again.");
export const fetchAiVisibility = async () =>
  apiFetch("/api/ai-visibility", { fallbackError: "AI visibility didn’t load." });
export const fetchAiVisibilitySite = async (id) =>
  apiFetch(`/api/ai-visibility/sites/${enc(id)}`, { fallbackError: "This site’s AI answers didn’t load." });
export const fetchAiVisibilityIdeas = (id) =>
  apiFetch(`/api/ai-visibility/sites/${enc(id)}/ideas`, {
    fallbackError: "Suggested questions didn’t load."
  });
export const fetchAiFollowUps = (id) =>
  apiFetch(`/api/ai-visibility/sites/${enc(id)}/follow-ups`, {
    fallbackError: "Questions AI suggests didn’t load."
  });
export const trackAiFollowUp = async (id, question) =>
  send(
    "POST",
    `/api/ai-visibility/sites/${enc(id)}/follow-ups/track`,
    { question },
    "That question wasn’t added. Try again."
  );
export const fetchAiFixVerdicts = (host, day = "") =>
  apiFetch(`/api/sites/${enc(host)}/ai-fix-verdicts${day ? `?day=${enc(day)}` : ""}`, {
    fallbackError: "The before-and-after check didn’t load."
  });
export const fetchAiSearchPerformance = (host) =>
  apiFetch(`/api/sites/${enc(host)}/ai-search-performance`, {
    fallbackError: "Your AI search history didn’t load."
  });
export const importAiSearchPerformance = (host, source, file) =>
  apiFetch(`/api/sites/${enc(host)}/ai-search-performance?source=${enc(source)}`, {
    init: {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": file.type || "application/octet-stream" },
      body: file
    },
    fallbackError: "That file didn’t upload. Try again."
  });
export const clearAiSearchPerformance = (host, source) =>
  apiFetch(`/api/sites/${enc(host)}/ai-search-performance?source=${enc(source)}`, {
    init: { method: "DELETE", credentials: "same-origin" },
    fallbackError: "The imported data wasn’t cleared. Try again."
  });
export const fetchAiVisibilityTopics = (id) =>
  apiFetch(`/api/ai-visibility/sites/${enc(id)}/topics`, {
    fallbackError: "The topic comparison didn’t load."
  });
export const fetchAiConsensus = (id) =>
  apiFetch(`/api/ai-visibility/sites/${enc(id)}/consensus`, {
    fallbackError: "The consensus check didn’t load."
  });
export const addAiVisibilitySite = async (body) =>
  send("POST", "/api/ai-visibility/sites", body, "The site wasn’t added. Try again.");
export const updateAiVisibilitySite = async (id, body) =>
  send("PATCH", `/api/ai-visibility/sites/${enc(id)}`, body, "Your changes weren’t saved. Try again.");
export const runAiVisibilitySite = async (id) =>
  send("POST", `/api/ai-visibility/sites/${enc(id)}/run`, {}, "The check didn’t start. Try again.");
export const removeAiVisibilitySite = async (id) =>
  send("DELETE", `/api/ai-visibility/sites/${enc(id)}`, undefined, "The site wasn’t removed. Try again.");
export const fetchFanOut = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/fan-out`, { fallbackError: "The AI follow-up searches didn’t load." });
export const fetchReportTranslation = async (reportId, language) =>
  apiFetch(`/api/reports/${enc(reportId)}/translations/${enc(language)}`, {
    fallbackError: "The translation didn’t load."
  });
export const runReportTranslation = async (reportId, language) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/translations/${enc(language)}`,
    undefined,
    "The report didn’t translate. Try again."
  );
export const runFanOut = async (reportId) =>
  send("POST", `/api/reports/${enc(reportId)}/fan-out`, undefined, "The AI follow-up searches didn’t run. Try again.");
export const writeAdCopy = async (reportId) =>
  send("POST", `/api/reports/${enc(reportId)}/ad-copy`, {}, "The ads weren’t written. Try again.");
export const fetchLinkOpportunities = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/link-opportunities`, { fallbackError: "Link opportunities didn’t load." });
export const fetchDataAssets = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/data-assets`, { fallbackError: "Data asset ideas didn’t load." });
export const fetchPostStacks = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/post-stacks`, { fallbackError: "Post stacks didn’t load." });
export const createPostStack = async (reportId, input) =>
  send("POST", `/api/reports/${enc(reportId)}/post-stacks`, input, "The posts weren’t drafted. Try again.");
export const recordPostStackPost = async (reportId, stackId, input) =>
  send("PUT", `/api/reports/${enc(reportId)}/post-stacks/${enc(stackId)}`, input, "That wasn’t saved. Try again.");
export const checkPostStackLinks = async (reportId) =>
  send("POST", `/api/reports/${enc(reportId)}/post-stacks/check`, {}, "The posts weren’t checked. Try again.");
export const nudgePostStackIndexing = async (reportId, stackId) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/post-stacks/${enc(stackId)}/index`,
    {},
    "That didn’t go through. Try again."
  );
export const publishPostStackPost = async (reportId, stackId, channel) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/post-stacks/${enc(stackId)}/publish`,
    { channel },
    "That wasn’t published. Try again."
  );
export const fetchPublishAccounts = async () =>
  apiFetch("/api/post-publish", { fallbackError: "Your publishing accounts didn’t load." });
export const saveGistToken = async (token) =>
  send("PUT", "/api/post-publish/github_gist", { token }, "That token wasn’t saved. Try again.");
export const disconnectPublishAccount = async (channel) =>
  send("DELETE", `/api/post-publish/${enc(channel)}`, undefined, "That account wasn’t disconnected. Try again.");
export async function startLinkedinConnect(returnTo) {
  const payload = await send(
    "POST",
    "/api/post-publish/linkedin/connect",
    { returnTo },
    "LinkedIn sign-in didn’t start. Try again."
  );
  window.location.assign(payload.url);
  return payload;
}
export const fetchReviews = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/reviews`, { fallbackError: "Reviews didn’t load." });
export const draftReviewReplies = async (reportId, reviews) =>
  send("POST", `/api/reports/${enc(reportId)}/review-drafts`, { reviews }, "The replies weren’t drafted. Try again.");
export const fetchReviewThemes = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/review-themes`, { fallbackError: "Review themes didn’t load." });
export const runReviewThemes = async (reportId) =>
  send("POST", `/api/reports/${enc(reportId)}/review-themes`, {}, "Your reviews weren’t read. Try again.");
export const fetchReviewWatch = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/review-watch`, { fallbackError: "Review alerts didn’t load." });
export const saveReviewWatch = async (reportId, mode) =>
  send("PUT", `/api/reports/${enc(reportId)}/review-watch`, { mode }, "That setting wasn’t saved. Try again.");
export const undoAutoReply = async (reportId, reviewId) =>
  send(
    "DELETE",
    `/api/reports/${enc(reportId)}/review-watch/replies/${enc(reviewId)}`,
    undefined,
    "Google didn’t remove that reply. Try again."
  );
export const fetchGbpEdits = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/gbp-edits`, { fallbackError: "Your Business Profile didn’t load." });
export const searchGbpCategories = async (reportId, query) =>
  apiFetch(`/api/reports/${enc(reportId)}/gbp-edits/categories?q=${encodeURIComponent(query)}`, {
    fallbackError: "Google’s categories didn’t load."
  });
export const fetchGbpAttributes = async (reportId, location) =>
  apiFetch(`/api/reports/${enc(reportId)}/gbp-edits/attributes?location=${encodeURIComponent(location)}`, {
    fallbackError: "Google’s attributes didn’t load."
  });
export const fetchGbpLinks = async (reportId, location) =>
  apiFetch(`/api/reports/${enc(reportId)}/gbp-edits/links?location=${encodeURIComponent(location)}`, {
    fallbackError: "Your profile links didn’t load."
  });
export const previewGbpEdit = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/gbp-edits/preview`, body, "The preview didn’t load.");
export const applyGbpEdit = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/gbp-edits/apply`, body, "Google didn’t take the change. Try again.");
export const resolveGoogleUpdate = async (reportId, body) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/gbp-edits/google-updates`,
    body,
    "Google didn’t take the change. Try again."
  );
export const undoGbpEdit = async (reportId, editId) =>
  send(
    "POST",
    `/api/reports/${enc(reportId)}/gbp-edits/${enc(editId)}/undo`,
    {},
    "Google didn’t take the undo. Try again."
  );
export const fetchGbpPosts = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/gbp-posts`, { fallbackError: "Your Google posts didn’t load." });
export const createGbpPost = async (reportId, post) =>
  send("POST", `/api/reports/${enc(reportId)}/gbp-posts`, post, "Google didn’t take the post. Try again.");
export const cancelGbpPost = async (reportId, postId) =>
  send(
    "DELETE",
    `/api/reports/${enc(reportId)}/gbp-posts/${enc(postId)}`,
    undefined,
    "The post wasn’t cancelled. Try again."
  );
export const postReviewReply = async (reportId, reviewId, comment) =>
  send(
    "PUT",
    `/api/reports/${enc(reportId)}/reviews/${enc(reviewId)}/reply`,
    { comment },
    "Google didn’t take that reply. Try again."
  );
export const fetchLinkOutreach = async (reportId, action, query = "") =>
  apiFetch(`/api/reports/${enc(reportId)}/link-outreach/${action}${query ? `?${query}` : ""}`, {
    fallbackError: "That didn’t load."
  });
export const runLinkOutreach = async (reportId, action, body = {}) =>
  send("POST", `/api/reports/${enc(reportId)}/link-outreach/${action}`, body, "That didn’t work. Try again.");
export const saveOutreach = async (reportId, body) =>
  send("PUT", `/api/reports/${enc(reportId)}/outreach`, body, "That outreach step didn’t save. Try again.");
export const fetchReviewRequests = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/review-requests`, { fallbackError: "Review requests didn’t load." });
export const fetchLocalBaseline = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/local-baseline`, { fallbackError: "The baseline didn’t load." });
export const saveLocalBaseline = async (reportId) =>
  send("POST", `/api/reports/${enc(reportId)}/local-baseline`, {}, "The baseline wasn’t saved. Try again.");
export const sendReviewRequests = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/review-requests`, body, "The requests didn’t send. Try again.");
export const cancelReviewRequests = async (reportId) =>
  send("POST", `/api/reports/${enc(reportId)}/review-requests/cancel`, {}, "Nothing was stopped. Try again.");
export const saveSmsSender = async (body) =>
  send("PUT", "/api/review-requests/sms", body, "Twilio wasn’t connected. Try again.");
export const removeSmsSender = async () =>
  send("DELETE", "/api/review-requests/sms", undefined, "Twilio wasn’t disconnected. Try again.");
export const fetchReviewSources = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/review-sources`, { fallbackError: "Review sites didn’t load." });
export const linkReviewSource = async (reportId, body) =>
  send("PUT", `/api/reports/${enc(reportId)}/review-sources`, body, "That page wasn’t added. Try again.");
export const unlinkReviewSource = async (reportId, source) =>
  send(
    "DELETE",
    `/api/reports/${enc(reportId)}/review-sources/${enc(source)}`,
    undefined,
    "It wasn’t removed. Try again."
  );
export const replySourceReview = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/review-sources/reply`, body, "The reply wasn’t posted. Try again.");
export const connectTrustpilotReplies = async (back) =>
  send("POST", "/api/review-sources/trustpilot/connect", { back }, "The Trustpilot sign-in didn’t start. Try again.");
export const disconnectTrustpilotReplies = async () =>
  send("DELETE", "/api/review-sources/trustpilot", undefined, "Trustpilot wasn’t disconnected. Try again.");
export const connectFacebookReviews = async (back) =>
  send("POST", "/api/review-sources/facebook/connect", { back }, "The Facebook sign-in didn’t start. Try again.");
export const disconnectFacebookReviews = async () =>
  send("DELETE", "/api/review-sources/facebook", undefined, "Facebook wasn’t disconnected. Try again.");
export const fetchMailbox = async () =>
  apiFetch("/api/outreach/mailbox", { fallbackError: "Your mailbox didn’t load." });
export const connectMailbox = async (provider, back) =>
  send("POST", "/api/outreach/mailbox/connect", { provider, back }, "The mailbox sign-in didn’t start. Try again.");
export const disconnectMailbox = async () =>
  send("DELETE", "/api/outreach/mailbox", undefined, "The mailbox wasn’t disconnected. Try again.");
export const saveOutreachTemplate = async (template) =>
  send("POST", "/api/outreach/templates", template, "The template didn’t save. Try again.");
export const sendOutreachEmail = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/outreach/send`, body, "The email didn’t send. Try again.");
export const fetchDoNotContact = async () =>
  apiFetch("/api/outreach/do-not-contact", { fallbackError: "The do-not-contact list didn’t load." });
export const addDoNotContact = async (body) =>
  send("POST", "/api/outreach/do-not-contact", body, "That didn’t save to the do-not-contact list. Try again.");
export const removeDoNotContact = async (entry) =>
  send("DELETE", `/api/outreach/do-not-contact/${enc(entry)}`, undefined, "That wasn’t taken off the list. Try again.");
export const checkDoNotContact = async (query) =>
  apiFetch(`/api/outreach/do-not-contact/check?${new URLSearchParams(query)}`, {
    fallbackError: "Couldn’t check the do-not-contact list."
  });
export const fetchOutreachMessages = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/outreach/messages`, { fallbackError: "Sent emails didn’t load." });
export const fetchSerpInsights = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/serp-insights`, { fallbackError: "Google results insights didn’t load." });
export const saveSerpSettings = async (reportId, body) =>
  send("PUT", `/api/reports/${enc(reportId)}/serp-insights`, body, "That didn’t save. Try again.");

export const fetchLargeCrawls = async () =>
  apiFetch("/api/large-crawls", { fallbackError: "Your large crawls didn’t load." });

export const fetchLargeCrawl = async (id) =>
  apiFetch(`/api/large-crawls/${enc(id)}`, { fallbackError: "This large crawl didn’t load." });

export const startLargeCrawl = async ({ url, targetPages }) =>
  send("POST", "/api/large-crawls", { url, targetPages }, "The large crawl didn’t start.");

export const fetchKeywordTrends = async (reportId, { keywords = [], years = 0 } = {}) => {
  const query = new URLSearchParams();
  if (keywords.length) query.set("keywords", keywords.join(","));
  if (years) query.set("years", String(years));
  const suffix = query.size ? `?${query}` : "";
  return apiFetch(`/api/reports/${enc(reportId)}/keyword-trends${suffix}`, {
    fallbackError: "Keyword trends didn’t load."
  });
};
export const loadMetaTemplates = async (reportId) =>
  apiFetch(`/api/reports/${enc(reportId)}/meta-templates`, { fallbackError: "Your templates didn’t load." });
export const saveMetaTemplates = async (reportId, body) =>
  send("POST", `/api/reports/${enc(reportId)}/meta-templates`, body, "Your templates weren’t saved. Try again.");
export const fetchAiPromptVolumes = async (id, keywords = []) =>
  send(
    "POST",
    `/api/ai-visibility/sites/${enc(id)}/prompt-volumes`,
    keywords.length ? { keywords } : {},
    "AI search volumes didn’t load."
  );
export const lookupAiMentions = async (body) =>
  send("POST", "/api/ai-visibility/mentions", body, "The mentions lookup didn’t finish. Try again.");
export const fetchAnalyticsSources = () =>
  apiFetch("/api/analytics-sources", { fallbackError: "Your analytics sources didn’t load." });
