import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import "../billing/settings.css";
import StatusMessage from "../../StatusMessage.jsx";
import { PageHeader } from "../../components/AppShell.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { formatDate, safeHostnameLabel } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchEmailPreferences, fetchReportsPage, saveEmailPreferences } from "../../lib/requests.js";
import { AuditWidgetCard } from "./AuditWidgetCard.jsx";
import { statusLabel, auditJobDetail } from "../../lib/labels.js";
import { HelpLink } from "../../components/HelpLink.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { sentenceCase } from "../../lib/sentence-case.js";
import { shortDate } from "../../lib/look-date.js";
import { SettingsHint } from "../billing/SettingsHint.jsx";
import { IntegrationsList } from "./IntegrationsList.jsx";
import { WEBHOOK_EVENT_DETAILS, WEBHOOK_EVENTS } from "../../../shared/webhook-events.js";

const HighLevelCard = lazy(() => import("./HighLevelCard.jsx").then((module) => ({ default: module.HighLevelCard })));

const MyFixes = lazy(() => import("./MyFixes.jsx"));

const ReportsListNew = lazy(() => import("./ReportsListNew.jsx"));

function reportLabel(item) {
  try {
    const url = new URL(item.url);
    return `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return item.targetHost || safeHostnameLabel(item.url) || "Report";
  }
}

function ReportRows({ reports, detailed = false }) {
  if (!reports.length) {
    return <EmptyState icon="file">No reports yet. Run your first audit to see problems here.</EmptyState>;
  }
  const rowClass = detailed ? "app-table-row app-table-row-reports" : "app-table-row";
  return (
    <div className="app-table" role="table" aria-label="Reports">
      <div className={`${rowClass} app-table-headrow`} role="row">
        <span role="columnheader">Page</span>
        <span role="columnheader">Score</span>
        {detailed && <span role="columnheader">Pages</span>}
        {detailed && <span role="columnheader">Problems</span>}
        <span role="columnheader">Date</span>
      </div>
      {reports.map((item) => (
        <div className={`${rowClass} app-table-linkrow`} role="row" key={item.id}>
          <span role="cell" className="app-table-primary">
            <Link className="app-table-rowlink" to={item.reportPath}>
              {reportLabel(item)}
            </Link>
          </span>
          <span role="cell">
            <ScoreBadge score={item.score} />
          </span>
          {detailed && (
            <span role="cell" className="app-table-num">
              {Number(item.pagesScanned || 0).toLocaleString("en-US")}
            </span>
          )}
          {detailed && (
            <span role="cell" className="app-table-num">
              {Number(item.toFix ?? item.totalFindings ?? 0).toLocaleString("en-US")}
            </span>
          )}
          <span role="cell" className="app-table-muted">
            {formatDate(item.createdAt || item.savedAt || item.generatedAt)}
          </span>
        </div>
      ))}
    </div>
  );
}

function ScoreBadge({ score }) {
  const value = Number(score);
  if (score === null || score === undefined || score === "" || !Number.isFinite(value)) {
    return <span className="score-badge">–</span>;
  }
  const tone = value >= 90 ? "good" : value >= 70 ? "ok" : "bad";
  return <span className={`score-badge ${tone}`}>{value}</span>;
}

const CHAT_CHANNELS = {
  slack: "Slack channel",
  teams: "Microsoft Teams channel",
  discord: "Discord channel",
  googlechat: "Google Chat space"
};

const JOB_TONES = { queued: "neutral", running: "info", failed: "bad", completed: "good" };

function jobsHeading(jobs) {
  const active = jobs.filter((job) => job.status === "queued" || job.status === "running").length;
  if (active === jobs.length) return "In progress";
  return active ? "Recent audits" : "Didn’t finish";
}

export function ReportsPage(props) {
  const newLook = useNewLook();
  if (!newLook) return <ReportsPageToday {...props} />;
  return (
    <Suspense fallback={null}>
      <ReportsListNew
        {...props}
        myFixes={
          <Suspense fallback={null}>
            <MyFixes />
          </Suspense>
        }
      />
    </Suspense>
  );
}

function ReportsPageToday({ accountData, message, status, onRetry }) {
  const reportPages = useInfiniteQuery({
    queryKey: queryKeys.reports,
    queryFn: ({ pageParam }) => fetchReportsPage(pageParam),
    initialPageParam: "",
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined
  });
  const reports = reportPages.data
    ? reportPages.data.pages.flatMap((page) => page.reports || [])
    : accountData?.recentReports || [];
  const auditJobs = (accountData?.recentAuditJobs || []).filter((job) => !job.reportPath);
  const fixRequests = accountData?.fixRequests || [];
  const loaded = Boolean(accountData);
  const reportsFailed = reportPages.isError && status !== "error";
  return (
    <div className="app-page">
      <PageHeader
        title="Reports"
        description="Every audit you run is saved here for 30 days."
        actions={
          <Link className="app-button" to="/beta#new-audit">
            Run an audit
          </Link>
        }
      />
      {status === "error" && <LoadError message={message} onRetry={onRetry} />}
      <Suspense fallback={null}>
        <MyFixes />
      </Suspense>
      {Boolean(auditJobs.length) && (
        <section className="app-card" aria-labelledby="running-title">
          <div className="app-card-head">
            <h2 id="running-title">{jobsHeading(auditJobs)}</h2>
          </div>
          <div className="app-table" role="table" aria-label="Audits in progress">
            {auditJobs.slice(0, 5).map((job) => (
              <div className="app-table-row app-table-row-job" role="row" key={job.id}>
                <span role="cell" className="app-table-primary">
                  {job.targetHost || safeHostnameLabel(job.targetUrl)}
                </span>
                <span role="cell" className="app-table-muted">
                  {auditJobDetail(job)}
                </span>
                <span role="cell">
                  <Badge tone={JOB_TONES[job.status] || "neutral"}>{statusLabel(job.status)}</Badge>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {(loaded || status !== "error") && (
        <section className="app-card app-card-plain" aria-labelledby="all-reports-title">
          <div className="app-card-head">
            <h2 id="all-reports-title">Saved reports</h2>
          </div>
          {reportsFailed && (
            <LoadError
              message="The full list didn’t load, so only your newest reports are showing."
              onRetry={() => reportPages.refetch()}
            />
          )}
          {loaded ? <ReportRows detailed reports={reports} /> : <SkeletonRows label="Loading reports" />}
          {reportPages.hasNextPage && (
            <button
              className="app-button-secondary app-load-more"
              disabled={reportPages.isFetchingNextPage}
              onClick={() => reportPages.fetchNextPage()}
              type="button"
            >
              {reportPages.isFetchingNextPage ? "Loading…" : "Show older reports"}
            </button>
          )}
        </section>
      )}
      {loaded && (
        <section className="app-card app-card-plain" aria-labelledby="fix-packs-title">
          <div className="app-card-head">
            <h2 id="fix-packs-title">
              Fix Packs <HelpLink article="fix-files" label="Use your fix files" />
            </h2>
            <Link className="app-card-link" to="/beta/billing">
              Billing
            </Link>
          </div>
          {fixRequests.length ? (
            <div className="app-table" role="table" aria-label="Fix Packs">
              <div className="app-table-row app-table-headrow" role="row">
                <span role="columnheader">Site</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Updated</span>
              </div>
              {fixRequests.map((request) => (
                <div className="app-table-row app-table-linkrow" role="row" key={request.id}>
                  <span role="cell" className="app-table-primary">
                    <Link className="app-table-rowlink" to={request.reportPath || "/beta/billing"}>
                      {request.targetHost || request.targetUrl || "Fix Pack"}
                    </Link>
                  </span>
                  <span role="cell">{request.statusLabel || statusLabel(request.status)}</span>
                  <span role="cell" className="app-table-muted">
                    {formatDate(request.updatedAt || request.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon="wrench">No Fix Packs yet. You can buy one from the To fix tab of any report.</EmptyState>
          )}
        </section>
      )}
    </div>
  );
}

const SecretBox = ({ title, value, copyRef = undefined }) => (
  <div className="secret-box" role="status">
    <span>{title}</span>
    <code>{value}</code>
    <CopyButton className="app-button-secondary" ref={copyRef} value={value} />
  </div>
);

const API_KEY_LIMIT = 5;

function webhookEventLabel(event, newLook) {
  const label = WEBHOOK_EVENT_DETAILS[event]?.[0] || event;
  return newLook ? sentenceCase(label) : label;
}

function webhookEventsSummary(webhook, newLook) {
  if (webhook.eventsMode === "default") return "Default chat alerts, new ones included";
  if (webhook.eventsMode === "all") return "Every event, new ones included";
  const events = webhook.events || [];
  return events.length === 1 ? webhookEventLabel(events[0], newLook) : `${events.length} chosen events`;
}

function WebhookEventsEditor({ busy, onCancel, onSave, webhook }) {
  const newLook = useNewLook();
  const chat = webhook.kind && webhook.kind !== "webhook";
  const [mode, setMode] = useState(webhook.eventsMode || "chosen");
  const [picked, setPicked] = useState(webhook.events || []);
  const choices = [
    ...(chat ? [["default", "Default chat alerts", "Alerts we add later reach this channel too."]] : []),
    ["all", "Every event", "Includes every event we add later."],
    ["chosen", "Only these events", "Pick from the list below."]
  ];
  return (
    <form
      className="webhook-events-editor"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(mode === "chosen" ? picked : mode);
      }}
    >
      <fieldset className="webhook-sites">
        <legend>Which alerts go here</legend>
        {choices.map(([value, label, hint]) => (
          <label key={value} title={hint}>
            <input
              checked={mode === value}
              name={`events-${webhook.id}`}
              onChange={() => setMode(value)}
              type="radio"
            />
            {label}
          </label>
        ))}
      </fieldset>
      {mode === "chosen" && (
        <fieldset className="webhook-sites">
          <legend>Events</legend>
          {WEBHOOK_EVENTS.map((event) => (
            <label key={event} title={WEBHOOK_EVENT_DETAILS[event]?.[1] || event}>
              <input
                checked={picked.includes(event)}
                onChange={(change) =>
                  setPicked(change.target.checked ? [...picked, event] : picked.filter((item) => item !== event))
                }
                type="checkbox"
              />
              {webhookEventLabel(event, newLook)}
            </label>
          ))}
        </fieldset>
      )}
      <div className="webhook-events-actions">
        <button className="app-button" disabled={busy || (mode === "chosen" && !picked.length)} type="submit">
          Save alerts
        </button>
        <button className="app-button-secondary" disabled={busy} onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
    </form>
  );
}

export function EmailUpdatesCard() {
  const queryClient = useQueryClient();
  const preferences = useQuery({ queryKey: queryKeys.emailPreferences, queryFn: fetchEmailPreferences });
  const save = useMutation({
    mutationFn: saveEmailPreferences,
    onSuccess: (data) => queryClient.setQueryData(queryKeys.emailPreferences, data)
  });
  const pending = save.isPending ? save.variables || {} : {};
  const enabled = pending.auditEmails ?? Boolean(preferences.data?.auditEmails);
  const marketingEnabled = pending.marketingEmails ?? Boolean(preferences.data?.marketingEmails);
  const dueEnabled = pending.teamDueEmails ?? Boolean(preferences.data?.teamDueEmails);
  const lostEnabled = pending.lostLinkEmails ?? Boolean(preferences.data?.lostLinkEmails);
  const newEnabled = pending.newLinkEmails ?? Boolean(preferences.data?.newLinkEmails);
  const everyNewLink = (pending.newLinkScope ?? preferences.data?.newLinkScope) === "all";
  return (
    <section className="app-card email-updates" aria-labelledby="email-updates-title">
      <div className="app-card-head">
        <div>
          <h2 id="email-updates-title">
            Email updates <HelpLink article="monitoring-and-alerts" label="Monitoring and alerts" />
          </h2>
          <p className="app-card-subtle">
            Choose which emails we send you. Sign-in links, receipts, billing notices and security emails always arrive.
          </p>
        </div>
      </div>
      {preferences.isSuccess && preferences.data?.auditEmails !== null && (
        <div className="email-updates-row">
          <div>
            <h3 id="email-updates-switch-title">Site alerts and audit results</h3>
            <p className="app-card-subtle">
              Alerts when a site goes down, a domain or certificate is about to expire, traffic drops or a connection
              breaks, plus audit results and weekly checks.
            </p>
          </div>
          <button
            aria-checked={enabled}
            aria-labelledby="email-updates-switch-title"
            className={`app-switch${enabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ auditEmails: !enabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.isSuccess && (
        <div className="email-updates-row">
          <div>
            <h3 id="marketing-emails-title">Tips and offers</h3>
            <p className="app-card-subtle">
              Monday’s top three fixes, checkout reminders, plan offers, product news and the odd feedback ask. Turning
              these off never stops site alerts.
            </p>
          </div>
          <button
            aria-checked={marketingEnabled}
            aria-labelledby="marketing-emails-title"
            className={`app-switch${marketingEnabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ marketingEmails: !marketingEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.isSuccess && preferences.data?.lostLinkEmails !== null && (
        <div className={`email-updates-row${enabled ? "" : " is-off"}`}>
          <div>
            <h3 id="lost-links-title">Lost links</h3>
            <p className="app-card-subtle">
              When a scheduled audit finds strong links to your site removed or made nofollow. Up to 10 a week per site.
            </p>
          </div>
          <button
            aria-checked={lostEnabled}
            aria-labelledby="lost-links-title"
            className={`app-switch${lostEnabled ? " on" : ""}`}
            disabled={save.isPending || !enabled}
            onClick={() => save.mutate({ lostLinkEmails: !lostEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.isSuccess && preferences.data?.newLinkEmails !== null && (
        <div className={`email-updates-row${enabled ? "" : " is-off"}`}>
          <div>
            <h3 id="new-links-title">New links</h3>
            <p className="app-card-subtle">
              When a scheduled audit finds new links to your site, from sites at least as strong as your typical linking
              site. Up to 20 a week per site.
            </p>
          </div>
          <button
            aria-checked={newEnabled}
            aria-labelledby="new-links-title"
            className={`app-switch${newEnabled ? " on" : ""}`}
            disabled={save.isPending || !enabled}
            onClick={() => save.mutate({ newLinkEmails: !newEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.isSuccess && preferences.data?.newLinkEmails !== null && (
        <div className="email-updates-row">
          <div>
            <h3 id="every-new-link-title">Every new link</h3>
            <p className="app-card-subtle">
              Include weaker new links too, in emails, chat and webhooks. Useful for spotting spam bursts.
            </p>
          </div>
          <button
            aria-checked={everyNewLink}
            aria-labelledby="every-new-link-title"
            className={`app-switch${everyNewLink ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ newLinkScope: everyNewLink ? "strong" : "all" })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.data?.teammate && (
        <div className="email-updates-row">
          <div>
            <h3 id="team-due-title">Fixes due</h3>
            <p className="app-card-subtle">
              A daily email when a fix assigned to you is overdue or due soon, in any workspace you belong to.
            </p>
          </div>
          <button
            aria-checked={dueEnabled}
            aria-labelledby="team-due-title"
            className={`app-switch${dueEnabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ teamDueEmails: !dueEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.isPending && <SkeletonRows rows={1} label="Loading email settings" />}
      {preferences.isError && <LoadError error={preferences.error} onRetry={() => preferences.refetch()} />}
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </section>
  );
}

const units = (value) => Number(value || 0).toLocaleString("en-US");

function KeyCapCell({ busy, onSave, token }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const used = units(token.unitsThisMonth);
  const capped = Number(token.monthlyLimit || 0) > 0;
  const nearLimit = capped && token.unitsThisMonth >= token.monthlyLimit * 0.9;

  if (editing) {
    return (
      <form
        className="key-cap-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const limit = value.trim() === "" ? null : Math.max(0, Math.floor(Number(value)));
          if (await onSave(token.id, limit)) setEditing(false);
        }}
      >
        <label className="visually-hidden" htmlFor={`key-cap-${token.id}`}>
          Monthly API units for {token.label || "this key"}
        </label>
        <input
          id={`key-cap-${token.id}`}
          inputMode="numeric"
          min="0"
          onChange={(event) => setValue(event.target.value)}
          placeholder="No cap"
          step="1"
          type="number"
          value={value}
        />
        <button className="app-button-secondary" disabled={busy} type="submit">
          Save
        </button>
        <button className="key-cap-link" disabled={busy} onClick={() => setEditing(false)} type="button">
          Cancel
        </button>
      </form>
    );
  }

  return (
    <span className="key-cap">
      <span className={nearLimit ? "key-cap-usage is-near" : "key-cap-usage"}>
        {capped ? (
          <>
            {used} of {units(token.monthlyLimit)}
          </>
        ) : (
          <>{`${used} units`}</>
        )}
      </span>
      <button
        className="key-cap-link"
        disabled={busy}
        onClick={() => {
          setValue(capped ? String(token.monthlyLimit) : "");
          setEditing(true);
        }}
        type="button"
      >
        {capped ? "Change cap" : "Set cap"}
      </button>
    </span>
  );
}

const DEVELOPER_TABS = [
  ["keys", "API keys"],
  ["webhooks", "Webhooks and chat"],
  ["widget", "Audit widget"],
  ["integrations", "Integrations"],
  ["docs", "Docs"]
];

function developerTabFromPath(pathname = "") {
  const key = pathname.replace(/^\/beta\/developers\/?/, "").split("/")[0];
  return DEVELOPER_TABS.some(([tab]) => tab === key) ? key : "keys";
}

function DeveloperTabs({ tab }) {
  const navigate = useNavigate();
  return (
    <div className="report-tabs settings-tabs" role="tablist" aria-label="Developers">
      {DEVELOPER_TABS.map(([key, label]) => (
        <button
          aria-controls="developers-panel"
          aria-selected={tab === key}
          key={key}
          onClick={() => navigate(`/beta/developers/${key}`)}
          role="tab"
          type="button"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function QuickStart({ code }) {
  return (
    <section className="app-card" aria-labelledby="quick-start-title">
      <div className="app-card-head">
        <div>
          <h2 id="quick-start-title">Quick start</h2>
          <p className="app-card-subtle">Run an audit with your API key and get its ID back.</p>
        </div>
      </div>
      <CodeBlock code={code} />
      <ul className="api-endpoints" aria-label="Main endpoints">
        <li>
          <code>POST /v1/audits</code>
          <span>Run an audit</span>
        </li>
        <li>
          <code>GET /v1/audits/{"{audit_id}"}</code>
          <span>Check status and score</span>
        </li>
        <li>
          <code>GET /v1/audits/{"{audit_id}"}/issues</code>
          <span>List the problems found</span>
        </li>
        <li>
          <code>GET /v1/projects</code>
          <span>List your projects</span>
        </li>
      </ul>
      <p className="app-card-text">
        <a className="inline-link" href="/docs/api">
          Full API reference
        </a>{" "}
        ·{" "}
        <a className="inline-link" href="/docs/mcp">
          MCP server for AI agents
        </a>
      </p>
    </section>
  );
}

export function DeveloperApiPanel({
  apiTokenSecret,
  developerData,
  developerMessage,
  developerStatus,
  loadError,
  loading,
  onApiTokenCapSave,
  onApiTokenCreate,
  onApiTokenRevoke,
  onRetry,
  onWebhookCreate,
  onWebhookRevoke,
  onWebhookUpdate,
  onWebhookSitesChange,
  onWebhookRotate,
  onWebhookUrlChange,
  webhookSecret,
  webhookSiteOptions = [],
  webhookSites = [],
  webhookUrl
}) {
  const tab = developerTabFromPath(useLocation().pathname);
  const newLook = useNewLook();
  const [creating, setCreating] = useState(false);
  const createButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const keyNameField = useRef(/** @type {HTMLInputElement | null} */ (null));
  const keyForm = useRef(/** @type {HTMLFormElement | null} */ (null));
  useEffect(() => {
    if (!creating) return undefined;
    function cancelOnEscape(event) {
      if (event.key !== "Escape" || !keyForm.current?.contains(/** @type {Node} */ (event.target))) return;
      event.preventDefault();
      setCreating(false);
    }
    document.addEventListener("keydown", cancelOnEscape);
    return () => document.removeEventListener("keydown", cancelOnEscape);
  }, [creating]);
  const wasCreating = useRef(false);
  useEffect(() => {
    if (creating) keyNameField.current?.focus();
    else if (wasCreating.current) createButton.current?.focus();
    wasCreating.current = creating;
  }, [creating]);
  const tokens = developerData?.tokens || [];
  const [keyExpiry, setKeyExpiry] = useState("365");
  const [keyAccess, setKeyAccess] = useState("read_write");
  const [keyCmsWrite, setKeyCmsWrite] = useState(false);
  const [keyName, setKeyName] = useState("");
  const now = new Date().toISOString();
  const expired = (token) => Boolean(token.expiresAt) && token.expiresAt <= now;
  const liveKeys = tokens.filter((token) => !expired(token)).length;
  const webhooks = developerData?.webhooks || [];
  const busy = developerStatus === "loading";
  const [editingHook, setEditingHook] = useState("");
  const origin = typeof window === "undefined" ? "https://seofixkit.com" : window.location.origin;
  const quickStart = [
    `curl -X POST ${origin}/v1/audits \\`,
    `  -H "Authorization: Bearer YOUR_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"url": "https://example.com/"}'`
  ].join("\n");

  const [keyBanner, setKeyBanner] = useState({ secret: "", text: "" });
  if (apiTokenSecret && apiTokenSecret !== keyBanner.secret && developerStatus === "success")
    setKeyBanner({ secret: apiTokenSecret, text: developerMessage });
  const keyBannerText =
    (keyBanner.secret === apiTokenSecret && keyBanner.text) || "Copy this key now. You won’t be able to see it again.";
  const newKeyCopy = useFocusResult(apiTokenSecret, createButton);
  const keyBannerSaysIt = Boolean(tab === "keys" && apiTokenSecret && developerMessage === keyBannerText);
  const secretSaysIt = Boolean(
    newLook && tab === "webhooks" && webhookSecret && developerStatus === "success" && developerMessage
  );

  if (loadError && !developerData && (tab === "keys" || tab === "webhooks"))
    return (
      <>
        <DeveloperTabs tab={tab} />
        <LoadError message={loadError} onRetry={onRetry} />
      </>
    );

  return (
    <>
      <DeveloperTabs tab={tab} />
      {loadError && <LoadError message={loadError} onRetry={onRetry} />}
      {!secretSaysIt && !keyBannerSaysIt && <StatusMessage tone={developerStatus}>{developerMessage}</StatusMessage>}
      <div
        className="settings-panel"
        id="developers-panel"
        role="tabpanel"
        aria-label={DEVELOPER_TABS.find(([key]) => key === tab)[1]}
      >
        {tab === "widget" && <AuditWidgetCard />}
        {tab === "integrations" && (
          <Suspense fallback={<SkeletonRows rows={2} label="Loading integrations" />}>
            {newLook && <IntegrationsList />}
            <HighLevelCard />
            {!newLook && (
              <section className="app-card" aria-labelledby="site-connections-title">
                <div className="app-card-head">
                  <div>
                    <h2 id="site-connections-title">Site connections</h2>
                    <p className="app-card-subtle">Data sources and publishing, set up for each site.</p>
                  </div>
                </div>
                <p className="app-card-text">
                  Search Console, Analytics, Bing Webmaster Tools and your CMS connect from each site on the{" "}
                  <Link className="inline-link" to="/beta/sites">
                    Sites
                  </Link>{" "}
                  page. GitHub pull requests connect from a report’s fixes.{" "}
                  <a className="inline-link" href="/integrations">
                    See every integration
                  </a>
                </p>
              </section>
            )}
          </Suspense>
        )}
        {tab === "docs" && <QuickStart code={quickStart} />}
        {tab === "keys" && (
          <section className="app-card" aria-labelledby="api-keys-title">
            <div className="app-card-head">
              <div>
                <h2 id="api-keys-title">
                  API keys <HelpLink article="api-keys" label="API keys" />
                </h2>
                <p className="app-card-subtle">
                  Run audits and read results from your own code or an AI agent. Each API or MCP call uses one unit; cap
                  a key to keep a script within budget.
                </p>
              </div>
            </div>
            <div className="developer-key-bar">
              <span className="app-progress-label">{loading ? "" : `${liveKeys} of ${API_KEY_LIMIT} keys`}</span>
              {!creating && (
                <BusyButton
                  busy={busy}
                  className="app-button"
                  disabled={loading || liveKeys >= API_KEY_LIMIT}
                  onClick={() => setCreating(true)}
                  ref={createButton}
                >
                  Create API key
                </BusyButton>
              )}
            </div>
            {creating && (
              <form
                className="settings-form developer-key-form"
                ref={keyForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (busy || loading || liveKeys >= API_KEY_LIMIT) return;
                  onApiTokenCreate(
                    keyExpiry ? Number(keyExpiry) : null,
                    keyAccess === "read_only",
                    keyAccess === "read_write" && keyCmsWrite,
                    keyName
                  );
                  setKeyName("");
                  setCreating(false);
                }}
              >
                <label htmlFor="api-key-name">Name (optional)</label>
                <input
                  autoComplete="off"
                  disabled={busy || loading}
                  id="api-key-name"
                  maxLength={80}
                  onChange={(event) => setKeyName(event.target.value)}
                  placeholder="Like Zapier or Staging site"
                  ref={keyNameField}
                  type="text"
                  value={keyName}
                />
                <label htmlFor="api-key-access">Access</label>
                <select
                  disabled={busy || loading}
                  id="api-key-access"
                  onChange={(event) => setKeyAccess(event.target.value)}
                  value={keyAccess}
                >
                  <option value="read_write">Read and write</option>
                  <option value="read_only">Read only (can never apply fixes or change anything)</option>
                </select>
                {keyAccess === "read_write" && (
                  <label htmlFor="api-key-cms-write">
                    <input
                      checked={keyCmsWrite}
                      disabled={busy || loading}
                      id="api-key-cms-write"
                      onChange={(event) => setKeyCmsWrite(event.target.checked)}
                      type="checkbox"
                    />{" "}
                    Can change connected sites (cms:write): apply and undo fixes and redirects in your CMS. Leave it off
                    for keys you paste into WordPress, Google Docs or anywhere shared.
                  </label>
                )}
                <label htmlFor="api-key-expiry">Expires</label>
                <select
                  disabled={busy || loading}
                  id="api-key-expiry"
                  onChange={(event) => setKeyExpiry(event.target.value)}
                  value={keyExpiry}
                >
                  <option value="30">In 30 days</option>
                  <option value="90">In 90 days</option>
                  <option value="365">In 1 year</option>
                  <option value="">Never</option>
                </select>
                <div className="settings-form-actions">
                  <BusyButton
                    busy={busy}
                    className="app-button"
                    disabled={loading || liveKeys >= API_KEY_LIMIT}
                    type="submit"
                  >
                    Create API key
                  </BusyButton>
                  <button className="text-button" onClick={() => setCreating(false)} type="button">
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {apiTokenSecret && <SecretBox copyRef={newKeyCopy} title={keyBannerText} value={apiTokenSecret} />}
            {loading ? (
              <SkeletonRows rows={2} label="Loading API keys" />
            ) : tokens.length ? (
              <div className="app-table" role="table" aria-label="API keys">
                <div className="app-table-row app-table-headrow app-table-row-keys" role="row">
                  <span role="columnheader">Name</span>
                  <span role="columnheader">Key</span>
                  <span role="columnheader">Last used</span>
                  <span role="columnheader">This month</span>
                  <span role="columnheader">
                    <span className="visually-hidden">Actions</span>
                  </span>
                </div>
                {tokens.map((token) => (
                  <div className="app-table-row app-table-row-keys" role="row" key={token.id}>
                    <span role="cell" className="app-table-primary">
                      {token.label || "API key"}
                      <small className="app-table-muted">
                        {" "}
                        {token.readOnly
                          ? "Read only"
                          : token.cmsWrite
                            ? "Read and write, changes connected sites"
                            : "Read and write"}
                      </small>
                      {token.expiresAt && (
                        <small className="app-table-muted">
                          {" "}
                          {expired(token) ? "Expired" : "Expires"}{" "}
                          {newLook ? shortDate(token.expiresAt) : formatDate(token.expiresAt)}
                        </small>
                      )}
                    </span>
                    <span role="cell">
                      <code className="app-code">
                        {token.tokenPrefix
                          ? token.tokenPrefix.includes("...")
                            ? token.tokenPrefix.replace("...", "…")
                            : `${token.tokenPrefix}…`
                          : "hidden"}
                      </code>
                    </span>
                    <span role="cell" className="app-table-muted">
                      {token.lastUsedAt
                        ? newLook
                          ? shortDate(token.lastUsedAt)
                          : formatDate(token.lastUsedAt)
                        : "Never"}
                    </span>
                    <span role="cell">
                      <KeyCapCell busy={busy} onSave={onApiTokenCapSave} token={token} />
                    </span>
                    <span role="cell" className="app-table-action">
                      <ConfirmButton
                        confirmLabel="Revoke key"
                        disabled={busy}
                        label="Revoke"
                        onConfirm={() => onApiTokenRevoke(token.id)}
                      />
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="lock">No API keys yet. Create one to run audits from your own code.</EmptyState>
            )}
            {newLook && !loading && !tokens.length && (
              <p className="app-card-text">
                <Link className="inline-link" to="/beta/developers/docs">
                  Quick start: your first API call
                </Link>
              </p>
            )}
          </section>
        )}
        {tab === "keys" && !loading && !tokens.length && !newLook && <QuickStart code={quickStart} />}

        {tab === "webhooks" && (
          <section className="app-card" aria-labelledby="webhooks-title">
            <div className="app-card-head">
              <div>
                {newLook ? (
                  <>
                    <div className="settings-title-row">
                      <h2 id="webhooks-title">Alerts and webhooks</h2>
                      <SettingsHint label="What gets sent">
                        A message goes to the channel when an audit finishes, a page turns noindex or breaks, a rerun
                        confirms a fix, or a fixed problem comes back. Slack, Microsoft Teams (Workflows), Discord and
                        Google Chat URLs get a chat message; any other HTTPS URL gets a signed JSON request.
                      </SettingsHint>
                    </div>
                    <p className="app-card-subtle">
                      Get alerts in Slack, Teams, Discord or Google Chat, or at your own endpoint.
                    </p>
                  </>
                ) : (
                  <>
                    <h2 id="webhooks-title">
                      Alerts and webhooks <HelpLink article="webhooks" label="Webhooks" />
                    </h2>
                    <p className="app-card-subtle">
                      Paste a Slack, Microsoft Teams (Workflows), Discord or Google Chat webhook URL to get a message in
                      a channel when an audit finishes, a page turns noindex or breaks, a rerun confirms a fix, or a
                      fixed problem comes back. Any other HTTPS URL gets a signed JSON request instead.
                    </p>
                  </>
                )}
              </div>
            </div>
            <form className="developer-webhook-form" onSubmit={onWebhookCreate}>
              <label htmlFor="webhook-url">Chat webhook or endpoint URL</label>
              <div className="audit-row">
                <input
                  autoCapitalize="none"
                  autoComplete="off"
                  id="webhook-url"
                  inputMode="url"
                  onChange={(event) => onWebhookUrlChange(event.target.value)}
                  placeholder="https://hooks.slack.com/services/…"
                  required
                  spellCheck={false}
                  type="url"
                  value={webhookUrl}
                />
                <button disabled={busy || loading} type="submit">
                  Add
                </button>
              </div>
              {webhookSiteOptions.length > 1 && (
                <fieldset className="webhook-sites">
                  <legend>Only for these sites</legend>
                  {webhookSiteOptions.map((host) => (
                    <label key={host}>
                      <input
                        checked={webhookSites.includes(host)}
                        onChange={(event) =>
                          onWebhookSitesChange(
                            event.target.checked
                              ? [...webhookSites, host]
                              : webhookSites.filter((item) => item !== host)
                          )
                        }
                        type="checkbox"
                      />
                      {host}
                    </label>
                  ))}
                  <p className="webhook-sites-hint">
                    {!webhookSites.length
                      ? "Leave all off to get alerts for every site."
                      : webhookSites.length === 1
                        ? "Only alerts about this site go to this channel."
                        : "Only alerts about these sites go to this channel."}
                  </p>
                </fieldset>
              )}
            </form>
            {webhookSecret && (
              <SecretBox
                title={
                  secretSaysIt
                    ? `${developerMessage} Copy the signing secret now. You won’t be able to see it again.`
                    : "Signing secret. Copy it now. You won’t be able to see it again."
                }
                value={webhookSecret}
              />
            )}
            {loading ? (
              <SkeletonRows rows={1} label="Loading webhooks" />
            ) : webhooks.length ? (
              <div className="app-table" role="table" aria-label="Webhook endpoints">
                {webhooks.map((webhook) => (
                  <div className="app-table-row app-table-row-hooks" role="row" key={webhook.id}>
                    <span role="cell" className="app-table-primary">
                      {CHAT_CHANNELS[webhook.kind] || webhook.url}
                      <span className="webhook-row-sites">
                        {webhook.sites?.length ? `Sites: ${webhook.sites.join(", ")}` : "All sites"}
                      </span>
                    </span>
                    <span role="cell" className="app-table-muted">
                      {webhookEventsSummary(webhook, newLook)}
                      {webhook.lastDeliveryStatus ? <>{` · last delivery: ${webhook.lastDeliveryStatus}`}</> : ""}
                    </span>
                    <span role="cell" className="app-table-action">
                      <button
                        aria-expanded={editingHook === webhook.id}
                        className="text-button"
                        disabled={busy}
                        onClick={() => setEditingHook(editingHook === webhook.id ? "" : webhook.id)}
                        type="button"
                      >
                        Edit alerts
                      </button>
                      {webhook.kind === "webhook" && onWebhookRotate && (
                        <ConfirmButton
                          confirmLabel="Replace secret"
                          disabled={busy}
                          label="New secret"
                          onConfirm={() => onWebhookRotate(webhook.id)}
                        />
                      )}
                      <ConfirmButton
                        confirmLabel="Remove endpoint"
                        disabled={busy}
                        label="Remove"
                        onConfirm={() => onWebhookRevoke(webhook.id)}
                      />
                    </span>
                    {editingHook === webhook.id && (
                      <WebhookEventsEditor
                        busy={busy}
                        onCancel={() => setEditingHook("")}
                        onSave={async (events) => {
                          if (await onWebhookUpdate?.(webhook.id, { events })) setEditingHook("");
                        }}
                        webhook={webhook}
                      />
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="plug">
                No alerts yet. Add a Slack, Teams, Discord or Google Chat webhook URL above to get alerts in a channel.
              </EmptyState>
            )}
          </section>
        )}
      </div>
    </>
  );
}
