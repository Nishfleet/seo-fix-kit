import { EMPTY_CRAWL_FORM, crawlFormChanged, crawlSettingsPayload } from "../../lib/crawl-form.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useRef, useState } from "react";
import { lazyRetry } from "../../lib/lazy-retry.js";
import { guardRepeatSubmits } from "../../lib/submit-guard.js";
import { OfflineNotice } from "../../components/OfflineNotice.jsx";
import { Toaster } from "../../components/Toaster.jsx";
import { Link } from "../../lib/router.jsx";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import { AUDIT_TEMPLATES } from "../../../shared/agency-constants.js";
import { CRAWL_DEPTH_TIERS, DEFAULT_CRAWL_PAGES, SELF_SERVE_MAX_CRAWL_PAGES } from "../../../shared/crawl-depth.js";
import { RENDERED_CRAWL_TARGETS } from "../../../shared/rendered-crawl-scale.js";
import {
  GRID_SIZE,
  GRID_SIZES,
  GRID_SPACING_KM,
  GRID_SPACINGS_KM,
  MAPS_COST_USD,
  gridCostUsd
} from "../../../shared/local-rank-grid.js";
import { apiFetch, apiRequest, isAbortError, SIGNED_OUT_EVENT } from "../../api.js";
import { storageGet, storageRemove, storageSet } from "../../storage.js";
import { AppShell, PageHeader } from "../../components/AppShell.jsx";
import { LoadingAuditState, ErrorAuditState } from "../../components/AuditStates.jsx";
import { reportIdFromPath, readOrCreateFunnelKey } from "../../lib/browser.js";
import { betaReturnPath, handoffPageUrl } from "../../../shared/public-check/check-handoff.js";
import { BETA_SESSION_KEY, BETA_EMAIL_KEY, CHECK_URL_KEY, FUNNEL_KEY } from "../../lib/constants.js";
import { sectionFromPath } from "../../lib/app-sections.js";
import { registerAppWorker } from "../../lib/push.js";
import { queryKeys } from "../../lib/queries.js";
import { formatCount, safeHostnameLabel, webhookSiteChoices } from "../../lib/format.js";
import {
  fetchSession,
  postAccessRequest,
  verifyAccessToken,
  fetchAccountSummary,
  fetchDeveloperSummary,
  deleteSite,
  postSiteClaim,
  postSiteVerify,
  postAuditSchedule,
  pauseAuditSchedule,
  postDeveloperToken,
  deleteDeveloperToken,
  patchDeveloperTokenCap,
  postDeveloperWebhook,
  deleteDeveloperWebhook,
  patchDeveloperWebhook,
  rotateDeveloperWebhookSecret,
  fetchReport,
  pollAuditJob,
  delay,
  loadAdmin
} from "../../lib/requests.js";
import { DeveloperApiPanel, ReportsPage } from "./CustomerDashboard.jsx";
import { Overview } from "./HomePage.jsx";
import { SitesPage } from "./SitesPage.jsx";
import { siteHostFromPath } from "../../lib/site-paths.js";
import { SignIn } from "./SignIn.jsx";
import "../../app.css";
import "../../design/app-ledger.css";
import "../../design/new-look.css";
import "../../design/new-look-print.css";
import "../../design/new-look-feel.css";
import { sentences } from "../../lib/sentences.js";
import { SOCIAL_LEADS_ENABLED } from "../../../shared/feature-switches.js";
import { forgetAccountSummary } from "../../lib/account-warmup.js";
import { newLookOn, useNewLook } from "../../lib/new-look.js";
import "../../design/audit-form-new.css";
import { ProblemBoundary } from "../../components/look/ProblemBoundary.jsx";
import { StartupFallback } from "../../components/StartupGuard.jsx";
newLookOn();

const loadReportView = () => import("../report/ReportView.jsx");
const loadAuditRun = () => import("./AuditRunNew.jsx");
const AuditRunNew = lazyRetry(loadAuditRun);

function AuditMore({ newLook, children }) {
  if (newLook)
    return (
      <details className="audit-more">
        <summary>More options</summary>
        <div className="audit-more-body">{children}</div>
      </details>
    );
  return (
    <details className="advanced-inputs">
      <summary>More options</summary>
      {children}
    </details>
  );
}

function checkedSiteName(value) {
  try {
    return value ? new URL(value).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}
const ReportView = lazyRetry(() => loadReportView().then((module) => ({ default: module.ReportView })));

const CrawlSettingsFields = lazyRetry(() =>
  import("./CrawlSettingsFields.jsx").then((module) => ({ default: module.CrawlSettingsFields }))
);
const TeaserReport = lazyRetry(() =>
  import("../report/TeaserReport.jsx").then((module) => ({ default: module.TeaserReport }))
);
const AgencyPage = lazyRetry(() => import("./AgencyPage.jsx"));
const AdminDashboard = lazyRetry(() =>
  import("../admin/AdminDashboard.jsx").then((module) => ({ default: module.AdminDashboard }))
);
const LookGallery = lazyRetry(() => import("./LookGallery.jsx"));
const ProblemPage = lazyRetry(() =>
  import("../../components/look/ProblemPage.jsx").then((module) => ({ default: module.ProblemPage }))
);
const BillingPortal = lazyRetry(() =>
  import("../billing/BillingPortal.jsx").then((module) => ({ default: module.BillingPortal }))
);
const SocialLeadsCard = lazyRetry(() =>
  import("./SocialLeadsCard.jsx").then((module) => ({ default: module.SocialLeadsCard }))
);
const AiVisibilityPage = lazyRetry(() =>
  import("./AiVisibilityPage.jsx").then((module) => ({ default: module.AiVisibilityPage }))
);

const AUDIT_SCOPES = [
  ["", "Any site", ""],
  ...Object.entries(AUDIT_TEMPLATES).map(([key, item]) => [key, item.label, String(item.maxPages)])
];

const SECTION_TITLES = {
  overview: "Home",
  reports: "Reports",
  sites: "Sites & monitoring",
  aiVisibility: "AI visibility",
  leads: "Leads",
  agency: "Clients",
  developers: "Developers",
  billing: "Settings",
  admin: "Ops"
};

/** @type {Promise<unknown>} */
let pendingSignOut = Promise.resolve();

/** @type {Set<unknown>} */
const SESSION_QUERY_ROOTS = new Set(["session", "access-token"]);
const HOME_PATHS = new Set(["/beta", "/beta/", "/beta/connect-ai", "/beta/leads"]);

async function fetchPendingConnect() {
  const { response, payload } = await apiRequest("/oauth/authorize/pending");
  return response.ok && payload?.pending ? String(payload.app || "") : "";
}

export function BetaApp() {
  const location = useLocation();
  const navigate = useNavigate();
  const reportId = reportIdFromPath(location.pathname);
  const isAdminRoute = location.pathname === "/beta/admin";
  const isBillingRoute =
    location.pathname.startsWith("/beta/billing") || location.pathname.startsWith("/beta/settings");
  const inviteParams = new URLSearchParams(location.search);
  const replaceUrl = (path) => navigate(path, { replace: true });
  useEffect(() => {
    if (!SOCIAL_LEADS_ENABLED && location.pathname === "/beta/leads") navigate("/beta", { replace: true });
  }, [location.pathname, navigate]);
  const onConnect = location.pathname === "/beta/connect-ai";
  const pendingConnect = useQuery({
    queryKey: queryKeys.pendingConnect,
    queryFn: fetchPendingConnect,
    initialData: () => document.documentElement.dataset.connect,
    enabled: onConnect,
    retry: false,
    staleTime: Infinity
  });
  const connectingApp = onConnect ? (pendingConnect.isError ? "" : pendingConnect.data) : null;
  const accessToken = inviteParams.get("access") || "";
  const hasInviteParam = inviteParams.has("invite");
  const queryClient = useQueryClient();
  const [loginEmail, setLoginEmail] = useState(() => inviteParams.get("email") || storageGet(BETA_EMAIL_KEY) || "");
  const [inviteCode, setInviteCode] = useState(inviteParams.get("invite") || "");
  const [loginStatus, setLoginStatus] = useState("idle");
  const [loginMessage, setLoginMessage] = useState("");

  const sessionQuery = useQuery({
    queryKey: queryKeys.session,
    queryFn: async () => {
      const next = await fetchSession().catch((error) => {
        if (error?.payload?.code !== "IP_BLOCKED") throw error;
        setLoginStatus("error");
        setLoginMessage(error.message);
        return null;
      });
      const previous = /** @type {{ ownerEmail: string } | null | undefined} */ (
        queryClient.getQueryData(queryKeys.session)
      );
      if (!next || (previous && previous.ownerEmail !== next.ownerEmail)) clearPrivateData();
      return next;
    },
    enabled: !accessToken,
    staleTime: 5 * 60_000
  });
  const session = sessionQuery.data;
  const isAuthed =
    session === undefined
      ? storageGet(BETA_SESSION_KEY) === "1" || Boolean(queryClient.getQueryData(queryKeys.account))
      : Boolean(session);
  const ownerEmail =
    session === undefined ? inviteParams.get("email") || storageGet(BETA_EMAIL_KEY) || "" : session?.ownerEmail || "";

  function clearPrivateData() {
    forgetAccountSummary();
    queryClient.removeQueries({ predicate: (query) => !SESSION_QUERY_ROOTS.has(query.queryKey[0]) });
  }

  function setSignedIn(email) {
    clearPrivateData();
    storageSet(BETA_SESSION_KEY, "1");
    storageSet(BETA_EMAIL_KEY, email);
    queryClient.setQueryData(queryKeys.session, { ownerEmail: email });
  }

  function markSignedOut() {
    clearPrivateData();
    storageRemove(BETA_SESSION_KEY);
    storageRemove(BETA_EMAIL_KEY);
    queryClient.setQueryData(queryKeys.session, null);
    setTargetUrl("");
    setCompetitorUrls("");
    setBacklinkRows("");
    setKeywordRows("");
    setLocalBusinessName("");
    setLocalPhone("");
    setLocalAddress("");
    setGoogleBusinessProfileUrl("");
    setLocalKeywords("");
    setLocalCitations("");
    setSiteHost("");
    setWebhookUrl("");
    setWebhookSites([]);
    setWebhookSecret("");
    setApiTokenSecret("");
    setAdminToken("");
    setAdminData(null);
  }

  const accessQuery = useQuery({
    queryKey: ["access-token", accessToken],
    queryFn: async () => {
      await pendingSignOut;
      const payload = await verifyAccessToken(accessToken, storageGet(FUNNEL_KEY) || "");
      const email = payload.ownerEmail || loginEmail;
      setSignedIn(email);
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("access");
      cleanUrl.searchParams.delete("email");
      replaceUrl(`${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
      return { ownerEmail: email };
    },
    enabled: Boolean(accessToken),
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity
  });
  const linkSigningIn = loginStatus === "idle" && accessToken && accessQuery.isPending;
  const linkFailed = loginStatus === "idle" && accessQuery.isError;
  const signInStatus = linkSigningIn ? "submitting" : linkFailed ? "error" : loginStatus;
  const signInMessage = linkSigningIn
    ? "Signing you in…"
    : linkFailed
      ? accessQuery.error?.message || "This sign-in link expired or was already used. Send yourself a new one below."
      : loginMessage;
  const [targetUrl, setTargetUrl] = useState(() => handoffPageUrl(location.search, storageGet(CHECK_URL_KEY)));
  const [maxPages, setMaxPages] = useState(String(DEFAULT_CRAWL_PAGES));
  const [template, setTemplate] = useState("");
  const [renderedCrawlTarget, setRenderedCrawlTarget] = useState("0");
  const [competitorUrls, setCompetitorUrls] = useState("");
  const [backlinkRows, setBacklinkRows] = useState("");
  const [keywordRows, setKeywordRows] = useState("");
  const [extractionRules, setExtractionRules] = useState("");
  const [crawlForm, setCrawlForm] = useState(EMPTY_CRAWL_FORM);
  const [localBusinessName, setLocalBusinessName] = useState("");
  const [localPhone, setLocalPhone] = useState("");
  const [localAddress, setLocalAddress] = useState("");
  const [googleBusinessProfileUrl, setGoogleBusinessProfileUrl] = useState("");
  const [localKeywords, setLocalKeywords] = useState("");
  const [gridSize, setGridSize] = useState(String(GRID_SIZE));
  const [gridSpacingKm, setGridSpacingKm] = useState(String(GRID_SPACING_KM));
  const [localCitations, setLocalCitations] = useState("");
  const [auditStatus, setAuditStatus] = useState("idle");
  const [auditMessage, setAuditMessage] = useState("");
  const [auditJob, setAuditJob] = useState(null);
  const auditFormRef = useRef(/** @type {HTMLFormElement | null} */ (null));
  const newLook = useNewLook();
  const [rerunStatus, setRerunStatus] = useState("idle");
  const [rerunMessage, setRerunMessage] = useState("");
  const [siteHost, setSiteHost] = useState("");
  const [siteStatus, setSiteStatus] = useState("idle");
  const [siteMessage, setSiteMessage] = useState("");
  const [scheduleStatus, setScheduleStatus] = useState("idle");
  const [scheduleMessage, setScheduleMessage] = useState(/** @type {string | string[]} */ (""));
  const [developerStatus, setDeveloperStatus] = useState("idle");
  const [developerMessage, setDeveloperMessage] = useState("");
  const [apiTokenSecret, setApiTokenSecret] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSites, setWebhookSites] = useState([]);
  const [webhookSecret, setWebhookSecret] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [adminData, setAdminData] = useState(null);
  const [adminStatus, setAdminStatus] = useState("idle");
  const [adminMessage, setAdminMessage] = useState("");
  const [accessFormStartedAt] = useState(() => Date.now());

  const reportQuery = useQuery({
    queryKey: queryKeys.report(reportId),
    queryFn: async () => {
      loadReportView().catch(() => {});
      try {
        return await fetchReport(reportId);
      } catch (error) {
        if (error.status === 401) markSignedOut();
        throw error;
      }
    },
    enabled: isAuthed && Boolean(reportId),
    refetchInterval: (query) =>
      query.state.data &&
      (query.state.data.teaser ||
        !["paid", "in_progress", "delivered"].includes(query.state.data.fixRequest?.status)) &&
      new URLSearchParams(window.location.search).get("checkout") === "return" &&
      query.state.dataUpdateCount < 40
        ? 3000
        : false
  });
  const report = reportQuery.data || null;

  const accountQuery = useQuery({
    queryKey: queryKeys.account,
    queryFn: fetchAccountSummary,
    enabled: isAuthed && !isAdminRoute,
    refetchInterval: (query) =>
      !reportId && !isBillingRoute && Number(query.state.data?.metrics?.runningAudits || 0) ? 3500 : false
  });
  const accountData = accountQuery.data || null;
  const accountStatus = accountQuery.isError ? "error" : accountQuery.isLoading ? "loading" : "success";
  const accountMessage = accountQuery.isError
    ? accountQuery.error?.message || "Your dashboard didn’t load. Try again."
    : "";
  const retryAccount = () => accountQuery.refetch();
  const refreshAccount = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.account }),
      queryClient.invalidateQueries({ queryKey: queryKeys.reports })
    ]);

  const developerQuery = useQuery({
    queryKey: queryKeys.developer,
    queryFn: fetchDeveloperSummary,
    enabled: isAuthed && !reportId && !isAdminRoute && !isBillingRoute
  });
  const developerData = developerQuery.data || null;
  const refreshDeveloper = () => queryClient.invalidateQueries({ queryKey: queryKeys.developer });

  const section = sectionFromPath(location.pathname);
  const pageTitle = isAdminRoute
    ? "Ops"
    : !isAuthed
      ? "Sign in"
      : section === "report"
        ? report?.url
          ? `${safeHostnameLabel(report.url)} report`
          : "Report"
        : SECTION_TITLES[section] || "Home";
  useEffect(() => {
    document.title = `${pageTitle} · SEO Fix Kit`;
  }, [pageTitle]);

  const expiredRef = useRef(() => {});
  expiredRef.current = () => {
    if (isAuthed) markSignedOut();
  };
  useEffect(() => guardRepeatSubmits(document), []);

  useEffect(() => {
    const expired = () => expiredRef.current();
    window.addEventListener(SIGNED_OUT_EVENT, expired);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, expired);
  }, []);

  useEffect(() => {
    if (isAuthed) registerAppWorker();
  }, [isAuthed]);

  useEffect(() => {
    if (!hasInviteParam) return;
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("invite");
    navigate(`${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`, { replace: true });
  }, [hasInviteParam, navigate]);

  useEffect(() => {
    const checkedPage = handoffPageUrl(location.search, "");
    if (checkedPage) storageSet(CHECK_URL_KEY, checkedPage);
  }, [location.search]);

  useEffect(() => {
    if (location.pathname === "/beta/connect-ai" && session?.ownerEmail) {
      window.location.assign("/oauth/authorize/resume");
    }
  }, [location.pathname, session?.ownerEmail]);

  const auditPollRef = useRef(null);
  useEffect(() => () => auditPollRef.current?.abort(), []);

  const autoAuditStarted = useRef(false);
  useEffect(() => {
    if (autoAuditStarted.current || !ownerEmail || section !== "overview" || auditStatus !== "idle") return;
    const checkedPage = handoffPageUrl(location.search, storageGet(CHECK_URL_KEY));
    if (!checkedPage || checkedPage !== targetUrl) return;
    autoAuditStarted.current = true;
    storageRemove(CHECK_URL_KEY);
    runAudit({ preventDefault() {} });
  });

  async function login(event) {
    event.preventDefault();
    setLoginStatus("submitting");
    setLoginMessage("");

    try {
      await pendingSignOut;
      const payload = await apiFetch("/api/beta/login", {
        method: "POST",
        body: { email: loginEmail, inviteCode },
        requireOkFlag: false,
        fallbackError: "That invite code isn’t valid. Check it and try again."
      });
      setSignedIn(payload.ownerEmail || loginEmail);
      setLoginStatus("success");
      setInviteCode("");
    } catch (error) {
      setLoginStatus("error");
      setLoginMessage(error.message || "Sign-in didn’t work. Try again.");
    }
  }

  async function requestGateAccess() {
    setLoginStatus("submitting");
    setLoginMessage("");
    try {
      const gateFunnelKey = readOrCreateFunnelKey();
      const payload = await postAccessRequest({
        email: loginEmail,
        source: "beta-gate-access",
        formStartedAt: accessFormStartedAt,
        returnTo: window.location.pathname.startsWith("/beta")
          ? betaReturnPath(window.location.pathname, handoffPageUrl(location.search, storageGet(CHECK_URL_KEY)))
          : "",
        funnelKey: gateFunnelKey
      });
      setLoginStatus("success");
      setLoginMessage(payload.accessUrl ? "Local access link created." : "");
      if (payload.accessUrl) window.location.assign(payload.accessUrl);
      return true;
    } catch (error) {
      setLoginStatus("error");
      setLoginMessage(error.message || "The sign-in link didn’t send. Check your email address and try again.");
      return false;
    }
  }

  async function claimSite(event) {
    event.preventDefault();
    setSiteStatus("loading");
    setSiteMessage("Adding site…");
    try {
      const payload = await postSiteClaim(siteHost);
      setSiteStatus("success");
      setSiteMessage(`${payload.site?.host || siteHost} added. Add the DNS record or file below, then click Verify.`);
      setSiteHost("");
      await refreshAccount();
    } catch (error) {
      setSiteStatus("error");
      setSiteMessage(error.message || "Couldn’t add this site. Check the domain and try again.");
    }
  }

  async function verifySite(claimId) {
    setSiteStatus("loading");
    setSiteMessage("Looking for your DNS record or file…");
    try {
      const payload = await postSiteVerify(claimId);
      setSiteStatus(payload.verified ? "success" : "error");
      setSiteMessage(
        payload.verified
          ? `${payload.site.host} is verified.`
          : payload.message ||
              "We didn’t find the DNS record or file yet. DNS changes can take a few minutes, so try again shortly."
      );
      await refreshAccount();
    } catch (error) {
      setSiteStatus("error");
      setSiteMessage(error.message || "The verification check didn’t run. Try again.");
    }
  }

  async function removeSite(host) {
    setSiteStatus("loading");
    setSiteMessage(`Removing ${host}…`);
    try {
      await deleteSite(host);
      setSiteStatus("success");
      setSiteMessage(`${host} is removed. Its checks, tracking and automations are stopped.`);
      await refreshAccount();
    } catch (error) {
      setSiteStatus("error");
      setSiteMessage(error.message || "That site wasn’t removed. Try again.");
    }
  }

  async function createSchedule(url) {
    setScheduleStatus("loading");
    setScheduleMessage("Turning on weekly checks…");
    try {
      const payload = await postAuditSchedule(url);
      setScheduleStatus("success");
      setScheduleMessage(`${payload.schedule?.targetHost || safeHostnameLabel(url)} will be checked weekly.`);
      await refreshAccount();
    } catch (error) {
      setScheduleStatus("error");
      setScheduleMessage(error.message || "Weekly checks didn’t turn on. Try again.");
    }
  }

  async function createAllSchedules(urls) {
    const room = Math.max(0, Number(accountData?.monitoring?.limit ?? 5) - (accountData?.schedules?.length || 0));
    const batch = urls.slice(0, room);
    if (!batch.length) {
      setScheduleStatus("error");
      setScheduleMessage("You’ve used all your weekly checks. Pause one to add another.");
      return;
    }
    setScheduleStatus("loading");
    setScheduleMessage(`Turning on weekly checks for ${batch.length} sites…`);
    let failed = 0;
    for (const url of batch) {
      await postAuditSchedule(url).catch(() => {
        failed += 1;
      });
    }
    const skipped = urls.length - batch.length;
    const done = batch.length - failed;
    setScheduleStatus(failed || skipped ? "error" : "success");
    setScheduleMessage(
      sentences([
        `Weekly checks are on for ${done} ${done === 1 ? "site" : "sites"}.`,
        failed ? `${failed} didn’t turn on. Try those again.` : "",
        skipped ? `${skipped} skipped because you’ve used all your weekly checks.` : ""
      ])
    );
    await refreshAccount();
  }

  async function deleteSchedule(scheduleId) {
    setScheduleStatus("loading");
    setScheduleMessage("Pausing weekly checks…");
    try {
      await pauseAuditSchedule(scheduleId);
      setScheduleStatus("success");
      setScheduleMessage("Weekly checks paused.");
      await refreshAccount();
    } catch (error) {
      setScheduleStatus("error");
      setScheduleMessage(error.message || "Weekly checks didn’t pause. Try again.");
    }
  }

  async function createApiToken(expiresInDays = null, readOnly = false) {
    setDeveloperStatus("loading");
    setDeveloperMessage("Creating API key…");
    setApiTokenSecret("");
    try {
      const payload = await postDeveloperToken(expiresInDays, readOnly);
      setApiTokenSecret(payload.tokenSecret || "");
      setDeveloperStatus("success");
      setDeveloperMessage(payload.message || "API key created.");
      await refreshDeveloper();
    } catch (error) {
      setDeveloperStatus("error");
      setDeveloperMessage(error.message || "The API key wasn’t created. Try again.");
    }
  }

  async function saveApiTokenCap(tokenId, monthlyLimit) {
    setDeveloperStatus("loading");
    setDeveloperMessage("Saving monthly cap…");
    try {
      const payload = await patchDeveloperTokenCap(tokenId, monthlyLimit);
      setDeveloperStatus("success");
      setDeveloperMessage(payload.message || "Monthly cap saved.");
      await refreshDeveloper();
      return true;
    } catch (error) {
      setDeveloperStatus("error");
      setDeveloperMessage(error.message || "The monthly cap wasn’t saved. Try again.");
      return false;
    }
  }

  async function revokeApiToken(tokenId) {
    setDeveloperStatus("loading");
    setDeveloperMessage("Revoking API key…");
    try {
      await deleteDeveloperToken(tokenId);
      setDeveloperStatus("success");
      setDeveloperMessage("API key revoked.");
      await refreshDeveloper();
    } catch (error) {
      setDeveloperStatus("error");
      setDeveloperMessage(error.message || "The API key wasn’t revoked. Try again.");
    }
  }

  async function createWebhook(event) {
    event.preventDefault();
    setDeveloperStatus("loading");
    setDeveloperMessage("Adding endpoint…");
    setWebhookSecret("");
    try {
      const payload = await postDeveloperWebhook(webhookUrl, webhookSites);
      setWebhookUrl("");
      setWebhookSites([]);
      setWebhookSecret(payload.signingSecret || "");
      setDeveloperStatus("success");
      setDeveloperMessage(
        payload.webhook?.kind && payload.webhook.kind !== "webhook" ? payload.message : "Endpoint added."
      );
      await refreshDeveloper();
    } catch (error) {
      setDeveloperStatus("error");
      setDeveloperMessage(error.message || "The endpoint wasn’t added. Check the URL and try again.");
    }
  }

  async function updateWebhook(webhookId, changes) {
    setDeveloperStatus("loading");
    setDeveloperMessage("Saving alert settings…");
    try {
      await patchDeveloperWebhook(webhookId, changes);
      setDeveloperStatus("success");
      setDeveloperMessage("Alert settings saved.");
      await refreshDeveloper();
      return true;
    } catch (error) {
      setDeveloperStatus("error");
      setDeveloperMessage(error.message || "The alert settings weren’t saved. Try again.");
      return false;
    }
  }

  async function rotateWebhookSecret(webhookId) {
    setDeveloperStatus("loading");
    setDeveloperMessage("Making a new signing secret…");
    setWebhookSecret("");
    try {
      const payload = await rotateDeveloperWebhookSecret(webhookId);
      setWebhookSecret(payload.signingSecret || "");
      setDeveloperStatus("success");
      setDeveloperMessage("New signing secret ready. The old one stopped working.");
    } catch (error) {
      setDeveloperStatus("error");
      setDeveloperMessage(error.message || "The signing secret wasn’t changed. Try again.");
    }
  }

  async function revokeWebhook(webhookId) {
    setDeveloperStatus("loading");
    setDeveloperMessage("Removing endpoint…");
    try {
      await deleteDeveloperWebhook(webhookId);
      setDeveloperStatus("success");
      setDeveloperMessage("Endpoint removed.");
      await refreshDeveloper();
    } catch (error) {
      setDeveloperStatus("error");
      setDeveloperMessage(error.message || "The endpoint wasn’t removed. Try again.");
    }
  }

  async function runAudit(event) {
    event.preventDefault();
    setAuditStatus("loading");
    setAuditJob(null);
    if (newLook) loadAuditRun().catch(() => {});
    const localSeo = {
      businessName: localBusinessName,
      phone: localPhone,
      address: localAddress,
      googleBusinessProfileUrl,
      localKeywords,
      citations: localCitations
    };
    setAuditMessage(
      competitorUrls.trim() ||
        backlinkRows.trim() ||
        keywordRows.trim() ||
        extractionRules.trim() ||
        crawlFormChanged(crawlForm) ||
        Object.values(localSeo).some((value) => value.trim())
        ? "Loading your pages in a browser and checking the extra data you added…"
        : "Loading your pages in a browser and following links on your site…"
    );
    const localSeoInput = { ...localSeo, gridSize: Number(gridSize), gridSpacingKm: Number(gridSpacingKm) };
    auditPollRef.current?.abort();
    const auditPoll = new AbortController();
    auditPollRef.current = auditPoll;

    try {
      const payload = await apiFetch("/api/audit", {
        method: "POST",
        body: {
          url: targetUrl,
          maxPages: Number(maxPages),
          template,
          renderedCrawlTarget: Number(renderedCrawlTarget),
          competitorUrls,
          backlinkRows,
          keywordRows,
          extractionRules,
          localSeo: localSeoInput,
          ...(crawlFormChanged(crawlForm) ? { crawlSettings: crawlSettingsPayload(crawlForm) } : {})
        },
        requireOkFlag: false,
        fallbackError: "The audit didn’t finish. Try again."
      });
      storageRemove(CHECK_URL_KEY);
      let nextPath = payload.reportPath;
      if (payload.mode === "queued" && (payload.jobId || payload.job?.id)) {
        setAuditMessage("Audit queued. Waiting to start…");
        const job = await pollAuditJob(payload.jobId || payload.job.id, setAuditMessage, {
          signal: auditPoll.signal,
          onJob: setAuditJob
        });
        if (!job.reportId) throw new Error("The audit finished but the report didn’t save. Run it again.");
        nextPath = job.reportPath || `/beta/reports/${encodeURIComponent(job.reportId)}`;
      } else if (payload.id) {
        queryClient.setQueryData(queryKeys.report(payload.id), payload);
        setAuditJob({
          targetUrl: payload.url,
          pagesDone: payload.summary?.pagesScanned ?? payload.pages?.length,
          reportId: payload.id
        });
      }
      if (newLook) {
        const doneId = nextPath ? decodeURIComponent(nextPath.split("/").pop() || "") : "";
        if (doneId) {
          const finished = await Promise.race([
            queryClient
              .fetchQuery({ queryKey: queryKeys.report(doneId), queryFn: () => fetchReport(doneId) })
              .catch(() => null),
            delay(2500, auditPoll.signal).then(() => null)
          ]);
          if (finished) setAuditJob((current) => ({ ...current, report: finished }));
        }
        setAuditStatus("done");
        await delay(1400, auditPoll.signal);
      }
      setAuditStatus("idle");
      setAuditMessage("");
      refreshAccount();
      if (nextPath) replaceUrl(nextPath);
      window.requestAnimationFrame(() => window.scrollTo(0, 0));
    } catch (error) {
      if (isAbortError(error) || auditPoll.signal.aborted) return;
      setAuditStatus("error");
      setAuditMessage(error.message || "The audit didn’t finish. Check the URL and run it again.");
    }
  }

  async function rerunReport(source, morePages = 0) {
    setRerunStatus("loading");
    setRerunMessage("Starting a fresh check…");
    auditPollRef.current?.abort();
    const auditPoll = new AbortController();
    auditPollRef.current = auditPoll;
    try {
      const payload = await apiFetch("/api/audit", {
        method: "POST",
        body: {
          url: source.url,
          maxPages: Number(morePages || source.summary?.maxPages || DEFAULT_CRAWL_PAGES),
          extractionRules: source.customExtraction?.rules || [],
          ...(source.crawlSettings ? { crawlSettings: { ...source.crawlSettings, reuseAuth: true } } : {})
        },
        requireOkFlag: false,
        fallbackError: "The check didn’t start. Try again."
      });
      let nextPath = payload.reportPath;
      if (payload.mode === "queued" && (payload.jobId || payload.job?.id)) {
        const job = await pollAuditJob(payload.jobId || payload.job.id, setRerunMessage, { signal: auditPoll.signal });
        if (!job.reportId) throw new Error("The check finished but the report didn’t save. Try again.");
        nextPath = job.reportPath || `/beta/reports/${encodeURIComponent(job.reportId)}`;
      } else if (payload.id) queryClient.setQueryData(queryKeys.report(payload.id), payload);
      setRerunStatus("idle");
      setRerunMessage("");
      refreshAccount();
      if (nextPath) navigate(nextPath, { state: { rerunOf: source.id } });
      window.requestAnimationFrame(() => window.scrollTo(0, 0));
    } catch (error) {
      if (isAbortError(error) || auditPoll.signal.aborted) return;
      setRerunStatus("error");
      setRerunMessage(error.message || "The check didn’t finish. Try again.");
    }
  }

  function signOut() {
    pendingSignOut = fetch("/api/beta/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
    queryClient.clear();
    markSignedOut();
    setLoginEmail("");
    setInviteCode("");
    navigate("/beta", { replace: true });
  }

  function signedOutEverywhere() {
    queryClient.clear();
    markSignedOut();
    setLoginStatus("success");
    setLoginMessage("You’re signed out. Sign in again with a passkey or an email link.");
    replaceUrl("/beta");
  }

  function accountDeleted() {
    queryClient.clear();
    markSignedOut();
    setLoginEmail("");
    setInviteCode("");
    setLoginStatus("success");
    setLoginMessage("Your account and its data were deleted.");
    replaceUrl("/beta");
  }

  const shell = (children, current = section) => (
    <AppShell
      onSignOut={signOut}
      ownerEmail={ownerEmail}
      section={current}
      userEmail={session?.userEmail || ""}
      showOps={accountData?.owner?.accessMode === "founder-override" || isAdminRoute}
    >
      <OfflineNotice />
      <Toaster />
      {newLookOn() ? <ProblemBoundary resetKey={location.pathname}>{children}</ProblemBoundary> : children}
    </AppShell>
  );

  if (isAdminRoute) {
    return shell(
      <div className="app-page app-page-wide">
        <Suspense fallback={<LoadingAuditState page message="Loading the admin dashboard" />}>
          <AdminDashboard
            adminData={adminData}
            adminMessage={adminMessage}
            adminStatus={adminStatus}
            adminToken={adminToken}
            onLoad={() => loadAdmin(adminToken, setAdminData, setAdminStatus, setAdminMessage, () => setAdminToken(""))}
            onTokenChange={setAdminToken}
            onInviteCreated={() => loadAdmin("", setAdminData, setAdminStatus, setAdminMessage)}
          />
        </Suspense>
      </div>
    );
  }

  if (!isAuthed && session === undefined && sessionQuery.isFetching) return <StartupFallback />;

  if (!isAuthed) {
    return (
      <SignIn
        checkedSite={checkedSiteName(targetUrl)}
        connectingApp={connectingApp}
        email={loginEmail}
        inviteCode={inviteCode}
        message={signInMessage}
        onCodeSubmit={login}
        onEmailChange={setLoginEmail}
        onInviteCodeChange={setInviteCode}
        onLinkRequest={requestGateAccess}
        onPasskeySignIn={setSignedIn}
        returningToReport={Boolean(reportId)}
        status={signInStatus}
        verifying={Boolean(linkSigningIn)}
      />
    );
  }

  if (isBillingRoute)
    return shell(
      <Suspense fallback={<LoadingAuditState page message="Loading settings…" />}>
        <BillingPortal ownerEmail={ownerEmail} onAccountDeleted={accountDeleted} onSignedOut={signedOutEverywhere} />
      </Suspense>
    );

  if (section === "report") {
    return shell(
      <div className={newLookOn() ? "app-page nl-page" : "app-page"}>
        {!(reportQuery.isError && newLookOn()) && (
          <nav className="app-breadcrumb" aria-label="Breadcrumb">
            <Link to="/beta/reports">Reports</Link>
            <span aria-hidden="true">/</span>
            <span>{report?.url ? safeHostnameLabel(report.url) : "Report"}</span>
          </nav>
        )}
        <section className="audit-stage">
          {reportQuery.isPending && <LoadingAuditState page message="Loading report…" />}
          {reportQuery.isError && newLookOn() && (
            <Suspense fallback={null}>
              <ProblemPage
                back={{ to: "/beta/reports", label: "Back to reports" }}
                detail={reportQuery.error?.message || ""}
                kind={
                  reportQuery.error?.status === 403
                    ? "noAccess"
                    : reportQuery.error?.status === 404
                      ? "reportMissing"
                      : "error"
                }
                onRetry={[403, 404].includes(reportQuery.error?.status) ? null : () => reportQuery.refetch()}
              />
            </Suspense>
          )}
          {reportQuery.isError && !newLookOn() && (
            <ErrorAuditState
              hint={
                reportQuery.error?.status === 503
                  ? "This is usually a brief hiccup on our side. Your report is safe."
                  : reportQuery.error?.status === 409
                    ? "Your report wasn’t deleted. We’ve logged the problem so support can look into it."
                    : "It may have expired, or it belongs to another account."
              }
              message={reportQuery.error?.message || "This report didn’t load."}
              title="Report unavailable"
            >
              {reportQuery.error?.status === 503 && (
                <button className="app-button-secondary" onClick={() => reportQuery.refetch()} type="button">
                  Try again
                </button>
              )}
              <Link className="app-button-secondary" to="/beta/reports">
                Back to reports
              </Link>
            </ErrorAuditState>
          )}
          {report?.teaser && (
            <Suspense fallback={<LoadingAuditState page message="Loading report…" />}>
              <TeaserReport report={report} />
            </Suspense>
          )}
          {report && !report.teaser && (
            <Suspense fallback={<LoadingAuditState page message="Loading report…" />}>
              <ReportView
                onRerun={(morePages) => rerunReport(report, morePages)}
                onSchedule={() => createSchedule(report.url)}
                report={report}
                scheduled={(accountData?.schedules || []).some(
                  (schedule) =>
                    safeHostnameLabel(schedule.targetHost || schedule.targetUrl) === safeHostnameLabel(report.url)
                )}
                scheduleMessage={[].concat(scheduleMessage).join(" ")}
                scheduleStatus={scheduleStatus}
                rerunMessage={rerunMessage}
                rerunStatus={rerunStatus}
              />
            </Suspense>
          )}
        </section>
      </div>
    );
  }

  if (section === "reports") {
    return shell(
      <ReportsPage accountData={accountData} message={accountMessage} onRetry={retryAccount} status={accountStatus} />
    );
  }

  if (section === "sites" || section === "site") {
    return shell(
      <SitesPage
        host={section === "site" ? siteHostFromPath(location.pathname) : ""}
        accountData={accountData}
        onRunAudit={(url) => {
          setTargetUrl(url);
          navigate("/beta#new-audit");
        }}
        message={accountMessage}
        onRetry={retryAccount}
        onScheduleAll={createAllSchedules}
        onScheduleCreate={createSchedule}
        onScheduleDelete={deleteSchedule}
        onSiteClaim={claimSite}
        onSiteHostChange={setSiteHost}
        onSiteRemove={removeSite}
        onSiteVerify={verifySite}
        scheduleMessage={scheduleMessage}
        scheduleStatus={scheduleStatus}
        siteHost={siteHost}
        siteMessage={siteMessage}
        siteStatus={siteStatus}
        status={accountStatus}
      />
    );
  }

  if (section === "aiVisibility") {
    return shell(
      <Suspense fallback={<LoadingAuditState page message="Loading AI visibility…" />}>
        <AiVisibilityPage />
      </Suspense>
    );
  }

  if (section === "leads" && SOCIAL_LEADS_ENABLED) {
    return shell(
      <div className="app-page">
        <PageHeader title="Leads" />
        <Suspense fallback={<LoadingAuditState page message="Loading leads…" />}>
          <SocialLeadsCard isFounder={accountData?.owner?.accessMode === "founder-override"} />
        </Suspense>
      </div>
    );
  }

  if (section === "look") {
    return shell(
      <Suspense fallback={null}>
        <LookGallery />
      </Suspense>
    );
  }

  if (section === "agency") {
    return shell(
      <Suspense fallback={<LoadingAuditState page message="Loading clients…" />}>
        <AgencyPage />
      </Suspense>
    );
  }

  if (section === "developers") {
    return shell(
      <div className={newLookOn() ? "app-page nl-page settings-page" : "app-page settings-page"}>
        <PageHeader title="Developers" />
        <DeveloperApiPanel
          apiTokenSecret={apiTokenSecret}
          developerData={developerData}
          developerMessage={developerMessage}
          developerStatus={developerStatus}
          loadError={
            developerQuery.isError ? developerQuery.error?.message || "Your API keys didn’t load. Try again." : ""
          }
          loading={developerQuery.isLoading}
          onApiTokenCapSave={saveApiTokenCap}
          onApiTokenCreate={createApiToken}
          onApiTokenRevoke={revokeApiToken}
          onRetry={() => developerQuery.refetch()}
          onWebhookCreate={createWebhook}
          onWebhookRevoke={revokeWebhook}
          onWebhookUpdate={updateWebhook}
          onWebhookSitesChange={setWebhookSites}
          onWebhookRotate={rotateWebhookSecret}
          onWebhookUrlChange={setWebhookUrl}
          webhookSecret={webhookSecret}
          webhookSiteOptions={webhookSiteChoices(accountData)}
          webhookSites={webhookSites}
          webhookUrl={webhookUrl}
        />
      </div>
    );
  }

  if (newLookOn() && section === "overview" && !HOME_PATHS.has(location.pathname)) {
    return shell(
      <Suspense fallback={null}>
        <ProblemPage kind="notFound" />
      </Suspense>,
      "notFound"
    );
  }

  const auditBusy = newLook && (auditStatus === "loading" || auditStatus === "done");
  const fold = (title, children) =>
    newLook ? (
      <details className="audit-fold">
        <summary>{title}</summary>
        <div className="audit-fold-body">{children}</div>
      </details>
    ) : (
      children
    );
  const auditBasics = (
    <div className="audit-options">
      <div>
        <label htmlFor="crawl-depth">How many pages</label>
        <select id="crawl-depth" onChange={(event) => setMaxPages(event.target.value)} value={maxPages}>
          {CRAWL_DEPTH_TIERS.map((tier) => (
            <option
              key={tier.id}
              value={tier.pages}
            >{`${tier.label} (${formatCount(tier.pages)} ${tier.pages === 1 ? "page" : "pages"})`}</option>
          ))}
        </select>
        <p className="field-note">{`Up to ${formatCount(SELF_SERVE_MAX_CRAWL_PAGES)} pages per audit.`}</p>
      </div>
      <div>
        <label htmlFor="audit-template">Audit scope</label>
        <select
          id="audit-template"
          onChange={(event) => {
            const scope = AUDIT_SCOPES.find(([key]) => key === event.target.value);
            setTemplate(event.target.value);
            if (scope?.[2]) setMaxPages(scope[2]);
          }}
          value={template}
        >
          {AUDIT_SCOPES.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
  const auditPanel = (
    <>
      <form className="audit-form" hidden={auditBusy} onSubmit={runAudit} ref={auditFormRef}>
        <label htmlFor="audit-url">Page or site URL</label>
        <div className="audit-row">
          <input
            autoCapitalize="none"
            autoComplete="url"
            id="audit-url"
            inputMode="url"
            onChange={(event) => setTargetUrl(event.target.value)}
            placeholder="https://example.com"
            required
            spellCheck={false}
            type="text"
            value={targetUrl}
          />
          <button disabled={auditStatus === "loading" || auditStatus === "done"} type="submit">
            {auditStatus === "loading" ? "Running…" : newLook ? "Run an audit" : "Run audit"}
          </button>
        </div>
        {newLook && auditBasics}
        <AuditMore newLook={newLook}>
          {!newLook && auditBasics}
          {fold(
            "Very large sites",
            <>
              <label htmlFor="rendered-crawl-target">Very large sites (early access)</label>
              <select
                id="rendered-crawl-target"
                onChange={(event) => setRenderedCrawlTarget(event.target.value)}
                value={renderedCrawlTarget}
              >
                <option value="0">Off</option>
                {RENDERED_CRAWL_TARGETS.slice(1).map((tier) => (
                  <option
                    key={tier.id}
                    value={tier.pages}
                  >{`${tier.label} (${formatCount(tier.pages)} ${tier.pages === 1 ? "page" : "pages"})`}</option>
                ))}
              </select>
              <p className="field-note">
                Big crawls run in batches in the background and can take days to weeks. The report shows how many pages
                are done so far.
              </p>
            </>
          )}
          {fold(
            "Competitor URLs",
            <>
              <label htmlFor="competitor-urls">Competitor URLs (one per line)</label>
              <textarea
                id="competitor-urls"
                onChange={(event) => setCompetitorUrls(event.target.value)}
                placeholder="https://competitor.com"
                rows={3}
                value={competitorUrls}
              />
            </>
          )}
          {fold(
            "Custom extraction",
            <>
              <label htmlFor="extraction-rules">Custom extraction (one rule per line)</label>
              <textarea
                id="extraction-rules"
                onChange={(event) => setExtractionRules(event.target.value)}
                placeholder={"Price | .price\nSKU | [itemprop=sku] @content\nAnalytics ID | /G-[A-Z0-9]+/"}
                rows={3}
                value={extractionRules}
              />
              <p className="field-note">
                Pull anything from every page: a CSS selector for the text, add @attribute for an attribute, or a
                /regex/ on the page HTML. Up to 10 rules. Results show in the report and download as extraction.csv.
              </p>
            </>
          )}
          {fold(
            "Crawl settings",
            <>
              <Suspense fallback={null}>
                <CrawlSettingsFields onChange={setCrawlForm} value={crawlForm} />
              </Suspense>
            </>
          )}
          {fold(
            "Backlinks",
            <>
              <label htmlFor="backlink-rows">Backlinks (CSV rows)</label>
              <textarea
                id="backlink-rows"
                onChange={(event) => setBacklinkRows(event.target.value)}
                placeholder="https://source.com/page,https://example.com/page,anchor text"
                rows={4}
                value={backlinkRows}
              />
            </>
          )}
          {fold(
            "Keywords",
            <>
              <label htmlFor="keyword-rows">Keywords (CSV rows)</label>
              <textarea
                id="keyword-rows"
                onChange={(event) => setKeywordRows(event.target.value)}
                placeholder="query,page,clicks,impressions,ctr,position,previous_clicks,previous_position&#10;Or just a target keyword and its page: blue widgets,https://example.com/widgets"
                rows={4}
                value={keywordRows}
              />
            </>
          )}
          {fold(
            "Local SEO",
            <>
              <div className="local-seo-fields">
                <label htmlFor="local-business-name">Business name</label>
                <input
                  id="local-business-name"
                  onChange={(event) => setLocalBusinessName(event.target.value)}
                  placeholder="Bright Dental Austin"
                  type="text"
                  value={localBusinessName}
                />
                <label htmlFor="local-phone">Phone</label>
                <input
                  id="local-phone"
                  onChange={(event) => setLocalPhone(event.target.value)}
                  placeholder="+1 512 555 0199"
                  type="tel"
                  value={localPhone}
                />
                <label htmlFor="local-address">Address</label>
                <textarea
                  id="local-address"
                  onChange={(event) => setLocalAddress(event.target.value)}
                  placeholder="123 Main St, Austin, TX 78701"
                  rows={2}
                  value={localAddress}
                />
                <label htmlFor="google-business-profile-url">Google Business Profile</label>
                <input
                  id="google-business-profile-url"
                  inputMode="url"
                  onChange={(event) => setGoogleBusinessProfileUrl(event.target.value)}
                  placeholder="https://maps.google.com/?cid=..."
                  type="url"
                  value={googleBusinessProfileUrl}
                />
                <label htmlFor="local-keywords">Local keywords</label>
                <textarea
                  id="local-keywords"
                  onChange={(event) => setLocalKeywords(event.target.value)}
                  placeholder="dentist Austin"
                  rows={3}
                  value={localKeywords}
                />
                <div className="local-grid-setting">
                  <div>
                    <label htmlFor="local-grid-size">Maps grid</label>
                    <select id="local-grid-size" onChange={(event) => setGridSize(event.target.value)} value={gridSize}>
                      {GRID_SIZES.map((size) => (
                        <option key={size} value={size}>{`${size} × ${size} points`}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="local-grid-spacing">Distance between points</label>
                    <select
                      id="local-grid-spacing"
                      onChange={(event) => setGridSpacingKm(event.target.value)}
                      value={gridSpacingKm}
                    >
                      {GRID_SPACINGS_KM.map((km) => (
                        <option key={km} value={km}>{`${km} km`}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="field-note">{`${Number(gridSize) ** 2} Maps searches per keyword, about $${gridCostUsd(Number(gridSize), 1, MAPS_COST_USD).toFixed(2)} each from your plan’s monthly Google data allowance. Covers ${((Number(gridSize) - 1) * Number(gridSpacingKm)).toFixed(1)} km across.`}</p>
                <label htmlFor="local-citations">Directory listings (CSV rows)</label>
                <textarea
                  id="local-citations"
                  onChange={(event) => setLocalCitations(event.target.value)}
                  placeholder="https://directory.com/profile,Bright Dental Austin,+1 512 555 0199,123 Main St Austin TX"
                  rows={3}
                  value={localCitations}
                />
              </div>
            </>
          )}
        </AuditMore>
      </form>
      {newLook ? (
        <Suspense fallback={null}>
          {auditStatus !== "idle" && (
            <AuditRunNew
              job={auditJob}
              message={auditMessage}
              onEdit={() => {
                const input = /** @type {HTMLInputElement | null} */ (document.getElementById("audit-url"));
                input?.focus();
                input?.select();
              }}
              onRetry={() => auditFormRef.current?.requestSubmit()}
              status={auditStatus}
              target={targetUrl}
            />
          )}
        </Suspense>
      ) : (
        <div className="audit-stage" role="status">
          {auditStatus === "loading" && <LoadingAuditState message={auditMessage} />}
          {auditStatus === "error" && <ErrorAuditState message={auditMessage} />}
        </div>
      )}
    </>
  );

  return shell(
    <Overview
      accountData={accountData}
      auditPanel={auditPanel}
      auditRun={
        newLook ? { status: auditStatus, host: auditJob?.targetHost || safeHostnameLabel(targetUrl) } : undefined
      }
      message={accountMessage}
      onRetry={retryAccount}
      status={accountStatus}
    />
  );
}
