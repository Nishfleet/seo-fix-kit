import "../../design/signed-in-base.css";
import "../../design/audit-form-new.css";
import { CLIENT_TABS } from "../../lib/client-tabs.js";
import { EMPTY_CRAWL_FORM, crawlFormChanged, crawlSettingsPayload } from "../../lib/crawl-form.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, use, useEffect, useRef, useState } from "react";
import { BreadcrumbSlot } from "../../lib/breadcrumb-slot.js";
import { lazyRetry } from "../../lib/lazy-retry.js";
import { developerPanel, preloadDeveloperPanel } from "../../lib/developer-panel.js";
import { guardRepeatSubmits } from "../../lib/submit-guard.js";
import { OfflineNotice } from "../../components/OfflineNotice.jsx";
import { Toaster } from "../../components/Toaster.jsx";
import { toast } from "../../lib/toast.js";
import { Link } from "../../lib/router.jsx";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import { DEFAULT_CRAWL_PAGES } from "../../../shared/crawl-depth.js";
import { GRID_SIZE, GRID_SPACING_KM } from "../../../shared/local-rank-grid.js";
import { apiFetch, apiRequest, isAbortError, SIGNED_OUT_EVENT } from "../../api.js";
import { storageGet, storageRemove, storageSet } from "../../storage.js";
import { AppShell, PageHeader } from "../../components/AppShell.jsx";
import { AuditFormShape, LoadingAuditState, ErrorAuditState } from "../../components/AuditStates.jsx";
import { SkeletonRows } from "../../components/AppStates.jsx";
import { DeveloperShape } from "./DeveloperShape.jsx";
import { loadErrorText, refusalText } from "../../lib/load-error.js";
import { pageStartedAt, reportIdFromPath, readOrCreateFunnelKey } from "../../lib/browser.js";
import { betaReturnPath, handoffPageUrl } from "../../../shared/public-check/check-handoff.js";
import { BETA_SESSION_KEY, BETA_EMAIL_KEY, CHECK_URL_KEY, FUNNEL_KEY } from "../../lib/constants.js";
import { sectionFromPath } from "../../lib/app-sections.js";
import { registerAppWorker } from "../../lib/push.js";
import { queryKeys } from "../../lib/queries.js";
import { safeHostnameLabel, webhookSiteChoices } from "../../lib/format.js";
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
  checkFixPackPayment,
  fetchReport,
  loadFixKit,
  pollAuditJob,
  delay,
  loadAdmin
} from "../../lib/requests.js";
import { ReportsPage } from "./CustomerDashboard.jsx";
import { Overview } from "./HomePage.jsx";
import { SitesPage } from "./SitesPage.jsx";
import { preloadListPages } from "../../lib/list-pages.js";
import { settleField } from "../../lib/settle-field.js";
import { siteHostFromPath, sitePath, wantsNewAccount } from "../../lib/site-paths.js";
import { SignIn } from "./SignIn.jsx";
import "../../design/app-ledger.css";
import "../../design/new-look.css";
import "../../design/new-look-print.css";
import "../../design/new-look-feel.css";
import "../../design/score-card-shape.css";
import "../../design/teaser-shape.css";
import "../../design/report-head-shape.css";
import { sentences } from "../../lib/sentences.js";
import { SOCIAL_LEADS_ENABLED } from "../../../shared/feature-switches.js";
import { forgetAccountSummary } from "../../lib/account-warmup.js";
import { newLookOn, useNewLook } from "../../lib/new-look.js";
import { isFieldError } from "../../lib/use-field-errors.jsx";
import { ProblemBoundary } from "../../components/look/ProblemBoundary.jsx";
import { StartupFallback } from "../../components/StartupGuard.jsx";
import { retryKeepingFocus, takeRetryFocus } from "../../lib/focus-revealed.js";
import { aiShape, aiShapeKey } from "../../lib/ai-visibility-shape.js";
newLookOn();

const loadReportView = () => import("../report/ReportView.jsx");
const warmRepairBoard = (queryClient, reportId) =>
  import("../report/repair-board-data.js").then((module) => module.warmRepairBoard(queryClient, reportId));
const loadAuditRun = () => import("./AuditRunNew.jsx");
const AuditRunNew = lazyRetry(loadAuditRun);
const AuditForm = lazyRetry(() => import("./AuditForm.jsx"));

function checkedSiteName(value) {
  try {
    return value ? new URL(value).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}
const ReportView = lazyRetry(() => loadReportView().then((module) => ({ default: module.ReportView })));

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

const DeveloperApiPanel = developerPanel.Component;

const awaitingData = new Promise(() => {});

/** @description Keeps its Suspense boundary on the fallback until the parent draws something else in its place, so the
 * wait for a report and the wait for the code that draws it show one loading shape that is never redrawn.
 */
function AwaitingData() {
  use(awaitingData);
  return null;
}

const REPORT_VIEW_TITLES = { repair: "Repair board", insights: "Insights", share: "Share and white-label" };
/** @param {string} hash @returns {string} the report view an address opens: its own key, or Insights for one tool's #insight-<key> */
const reportViewOf = (hash) => (hash.startsWith("#insight-") ? "insights" : hash.slice(1));
const CLIENT_TAB_LABELS = CLIENT_TABS.map(([, label]) => label);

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
  const [crumbSlot, setCrumbSlot] = useState(/** @type {HTMLElement | null} */ (null));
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

  /** @param {string} email @param {string} [path] where the signed-in page opens, the current address by default */
  function setSignedIn(email, path = `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    clearPrivateData();
    storageSet(BETA_SESSION_KEY, "1");
    storageSet(BETA_EMAIL_KEY, email);
    queryClient.setQueryData(queryKeys.session, { ownerEmail: email });
    navigate(path, { replace: true, state: { ...location.state, focusHeading: true } });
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
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("access");
      cleanUrl.searchParams.delete("email");
      setSignedIn(email, `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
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
  const [auditRefusal, setAuditRefusal] = useState("");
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
  const apiTokenSecretId = useRef("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSites, setWebhookSites] = useState([]);
  const [webhookSecret, setWebhookSecret] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [adminData, setAdminData] = useState(null);
  const [adminStatus, setAdminStatus] = useState("idle");
  const [adminMessage, setAdminMessage] = useState("");
  const [accessFormStartedAt] = useState(pageStartedAt);

  const reportQuery = useQuery({
    queryKey: queryKeys.report(reportId),
    queryFn: async () => {
      loadReportView().catch(() => {});
      try {
        const loaded = await fetchReport(reportId);
        if (loaded && !loaded.teaser) {
          queryClient
            .ensureQueryData({ queryKey: queryKeys.fixKit(reportId), queryFn: () => loadFixKit(reportId) })
            .catch(() => {});
          warmRepairBoard(queryClient, reportId).catch(() => {});
        }
        const returned = ["return", "repair-sprint-return"].includes(
          new URLSearchParams(window.location.search).get("checkout")
        );
        const unlocked = ["paid", "in_progress", "delivered"].includes(loaded?.fixRequest?.status);
        if (returned && !unlocked && (await checkFixPackPayment(reportId))) return await fetchReport(reportId);
        return loaded;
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
  const accountMessage = accountQuery.isError ? loadErrorText(accountQuery.error) : "";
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
  const signingUp = !reportId && wantsNewAccount(location.search);
  const pageTitle = isAdminRoute
    ? "Ops"
    : !isAuthed
      ? signingUp
        ? "Create your free account"
        : "Sign in"
      : section === "report"
        ? newLook && REPORT_VIEW_TITLES[reportViewOf(location.hash)]
          ? [REPORT_VIEW_TITLES[reportViewOf(location.hash)], report?.url ? safeHostnameLabel(report.url) : ""]
              .filter(Boolean)
              .join(" · ")
          : report?.url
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
    if (!isAuthed) return;
    const preload = () => {
      preloadDeveloperPanel();
      if (newLookOn()) preloadListPages();
    };
    if (window.requestIdleCallback) window.requestIdleCallback(preload);
    else preload();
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
          ? betaReturnPath(
              window.location.pathname,
              handoffPageUrl(location.search, storageGet(CHECK_URL_KEY)),
              location.search
            )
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
    setSiteMessage("");
    try {
      const payload = await postSiteClaim(siteHost);
      const host = payload.site?.host || siteHost;
      setSiteStatus("idle");
      setSiteMessage("");
      settleField(setSiteHost, siteHost, "");
      await refreshAccount();
      navigate(sitePath(host), { state: { focusHeading: true } });
      toast(payload.created === false ? `${host} is already in your sites.` : `${host} added.`);
    } catch (error) {
      const message = error.message || "Couldn’t add this site. Check the domain and try again.";
      if (isFieldError(error)) {
        setSiteStatus("idle");
        setSiteMessage("");
        return message;
      }
      setSiteStatus("error");
      setSiteMessage(message);
    }
    return "";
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
      setSiteStatus("idle");
      setSiteMessage("");
      await refreshAccount();
      return true;
    } catch (error) {
      setSiteStatus("error");
      setSiteMessage(error.message || "That site wasn’t removed. Try again.");
      return false;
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
    setScheduleMessage("Turning on weekly checks…");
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

  async function createApiToken(expiresInDays = null, readOnly = false, cmsWrite = false, name = "") {
    setDeveloperStatus("loading");
    setDeveloperMessage("Creating API key…");
    setApiTokenSecret("");
    try {
      const payload = await postDeveloperToken(expiresInDays, readOnly, cmsWrite, name);
      setApiTokenSecret(payload.tokenSecret || "");
      apiTokenSecretId.current = payload.token?.id || "";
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

  /** @param {string} text confirms a removal: in a toast in the new look, inline in the old one */
  function developerDone(text) {
    const inToast = newLookOn();
    setDeveloperStatus(inToast ? "idle" : "success");
    setDeveloperMessage(inToast ? "" : text);
    if (inToast) toast(text);
  }

  async function revokeApiToken(tokenId) {
    setDeveloperStatus("loading");
    setDeveloperMessage("Revoking API key…");
    try {
      await deleteDeveloperToken(tokenId);
      if (tokenId === apiTokenSecretId.current) setApiTokenSecret("");
      developerDone("API key revoked.");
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
      settleField(setWebhookUrl, webhookUrl, "");
      settleField(setWebhookSites, webhookSites, []);
      setWebhookSecret(payload.signingSecret || "");
      setDeveloperStatus("success");
      setDeveloperMessage(
        payload.webhook?.kind && payload.webhook.kind !== "webhook" ? payload.message : "Endpoint added."
      );
      await refreshDeveloper();
    } catch (error) {
      const message = error.message || "The endpoint wasn’t added. Check the URL and try again.";
      if (isFieldError(error)) {
        setDeveloperStatus("idle");
        setDeveloperMessage("");
        return message;
      }
      setDeveloperStatus("error");
      setDeveloperMessage(message);
    }
    return "";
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
      developerDone("Endpoint removed.");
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

    let started = false;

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
      started = true;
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
      setAuditRefusal(error.status === undefined ? "" : started ? "untracked" : "unstarted");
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
      <Toaster path={location.pathname} />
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
        signingUp={signingUp}
        status={signInStatus}
        verifying={Boolean(linkSigningIn)}
      />
    );
  }

  if (isBillingRoute)
    return shell(
      <Suspense fallback={<LoadingAuditState page message="Loading settings…" shape={{ shape: "settings" }} />}>
        <BillingPortal ownerEmail={ownerEmail} onAccountDeleted={accountDeleted} onSignedOut={signedOutEverywhere} />
      </Suspense>
    );

  if (section === "report") {
    const viewTitle = newLook ? REPORT_VIEW_TITLES[reportViewOf(location.hash)] : "";
    const reportLoading = viewTitle ? (
      <LoadingAuditState
        page
        message={`Loading ${viewTitle}…`}
        shape={{ shape: "view", title: viewTitle, view: reportViewOf(location.hash), id: reportId }}
      />
    ) : (
      <LoadingAuditState page message="Loading report…" shape={{ shape: "report", id: reportId }} />
    );
    return shell(
      <div className={newLookOn() ? "app-page nl-page" : "app-page"}>
        {!(reportQuery.isError && newLookOn()) && (
          <nav className="app-breadcrumb" aria-label="Breadcrumb">
            <Link to="/beta/reports">Reports</Link>
            <span aria-hidden="true">/</span>
            <span>{report?.url ? safeHostnameLabel(report.url) : "Report"}</span>
            <span className="app-breadcrumb-tail" ref={setCrumbSlot} />
          </nav>
        )}
        <BreadcrumbSlot.Provider value={crumbSlot}>
          <section className="audit-stage" key={reportQuery.isError && newLookOn() ? "problem" : "report"}>
            {reportQuery.isError && newLookOn() && (
              <Suspense fallback={<LoadingAuditState page message="Loading…" />}>
                <ProblemPage
                  back={{ to: "/beta/reports", label: "Back to reports" }}
                  detail={reportQuery.error?.message || ""}
                  kind={
                    reportQuery.error?.status === 403
                      ? "noAccess"
                      : reportQuery.error?.status === 404
                        ? "reportMissing"
                        : refusalText(reportQuery.error)
                          ? "refused"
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
                  <button
                    className="app-button-secondary"
                    onClick={(event) => retryKeepingFocus(event.currentTarget, () => reportQuery.refetch())}
                    ref={takeRetryFocus}
                    type="button"
                  >
                    Try again
                  </button>
                )}
                <Link className="app-button-secondary" to="/beta/reports">
                  Back to reports
                </Link>
              </ErrorAuditState>
            )}
            {report?.teaser && (
              <Suspense
                fallback={
                  <LoadingAuditState page message="Loading report…" shape={{ shape: "report", id: reportId }} />
                }
              >
                <TeaserReport report={report} />
              </Suspense>
            )}
            {(reportQuery.isPending || (report && !report.teaser)) && (
              <Suspense fallback={reportLoading}>
                {report ? (
                  <ReportView
                    loading={reportLoading}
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
                ) : (
                  <AwaitingData />
                )}
              </Suspense>
            )}
          </section>
        </BreadcrumbSlot.Provider>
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
      <Suspense
        fallback={
          <LoadingAuditState
            page
            message="Loading AI visibility…"
            shape={{
              shape: aiShape(storageGet(aiShapeKey(), "local"), sessionQuery.data) === "first" ? "first-site" : "cards",
              title: "AI visibility"
            }}
          />
        }
      >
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
      <Suspense fallback={<LoadingAuditState page message="Loading…" />}>
        <LookGallery />
      </Suspense>
    );
  }

  if (section === "agency") {
    return shell(
      <Suspense
        fallback={
          <LoadingAuditState
            page
            message="Loading clients…"
            shape={{
              shape: "table",
              title: "Clients",
              described: true,
              tabs: CLIENT_TAB_LABELS,
              counted: [CLIENT_TAB_LABELS[0]],
              tabsClass: "agency-tabs",
              tools: true
            }}
          />
        }
      >
        <AgencyPage />
      </Suspense>
    );
  }

  if (section === "developers") {
    return shell(
      <div className={newLookOn() ? "app-page nl-page settings-page" : "app-page settings-page"}>
        <PageHeader title="Developers" />
        <Suspense
          fallback={
            newLookOn() ? (
              <DeveloperShape label="Loading developer settings" pathname={location.pathname} />
            ) : (
              <SkeletonRows rows={2} label="Loading developer settings" />
            )
          }
        >
          <DeveloperApiPanel
            apiTokenSecret={apiTokenSecret}
            developerData={developerData}
            developerMessage={developerMessage}
            developerStatus={developerStatus}
            loadError={developerQuery.isError ? loadErrorText(developerQuery.error) : ""}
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
        </Suspense>
      </div>
    );
  }

  if (newLookOn() && section === "overview" && !HOME_PATHS.has(location.pathname)) {
    return shell(
      <Suspense fallback={<LoadingAuditState page message="Loading…" />}>
        <ProblemPage kind="notFound" />
      </Suspense>,
      "notFound"
    );
  }

  const auditBusy = newLook && (auditStatus === "loading" || auditStatus === "done");
  const auditPanel = (
    <>
      <Suspense fallback={newLook ? <AuditFormShape hidden={auditBusy} /> : <div className="audit-form-loading" />}>
        <AuditForm
          busy={auditBusy}
          fields={{
            targetUrl,
            maxPages,
            template,
            renderedCrawlTarget,
            competitorUrls,
            backlinkRows,
            keywordRows,
            extractionRules,
            crawlForm,
            localBusinessName,
            localPhone,
            localAddress,
            googleBusinessProfileUrl,
            localKeywords,
            gridSize,
            gridSpacingKm,
            localCitations,
            setTargetUrl,
            setMaxPages,
            setTemplate,
            setRenderedCrawlTarget,
            setCompetitorUrls,
            setBacklinkRows,
            setKeywordRows,
            setExtractionRules,
            setCrawlForm,
            setLocalBusinessName,
            setLocalPhone,
            setLocalAddress,
            setGoogleBusinessProfileUrl,
            setLocalKeywords,
            setGridSize,
            setGridSpacingKm,
            setLocalCitations
          }}
          formRef={auditFormRef}
          newLook={newLook}
          onSubmit={runAudit}
          status={auditStatus}
        />
      </Suspense>
      {newLook ? (
        <Suspense fallback={null}>
          {auditStatus !== "idle" && (
            <AuditRunNew
              job={auditJob}
              message={auditMessage}
              refusal={auditRefusal}
              onEdit={() => {
                const input = /** @type {HTMLInputElement | null} */ (document.getElementById("audit-url"));
                input?.focus();
                input?.select();
              }}
              onRetry={() => auditFormRef.current?.requestSubmit()}
              origin={auditFormRef}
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
