import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { useLocation } from "../../lib/router-hooks.js";
import { PageHeader } from "../../components/AppShell.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { formatShortDate } from "../../lib/format.js";
import { groupByProblem } from "../../../shared/fix-patterns.js";
import "./home.css";
import { Sparkline } from "../../components/Sparkline.jsx";
import { newLookOn, useNewLook } from "../../lib/new-look.js";
import { fetchWorkspaces } from "../../lib/requests.js";

const loadHomeNew = () => import("./HomeNew.jsx").then((module) => ({ default: module.HomeNew }));
if (newLookOn()) loadHomeNew();
const HomeNew = lazy(loadHomeNew);

const PasskeyNudge = lazy(() => import("./PasskeyNudge.jsx"));
const HeardAbout = lazy(() => import("../../components/HeardAbout.jsx"));
const ProposalFollowUps = lazy(() => import("./ProposalFollowUps.jsx"));
const PasskeyRequiredCard = lazy(() => import("./PasskeyRequiredCard.jsx"));
const TeamInviteCard = lazy(() => import("./TeamInviteCard.jsx"));
const HOME_SITES = 4;

function NudgeUnlessGated() {
  const workspaces = useQuery({ queryKey: ["workspaces"], queryFn: fetchWorkspaces });
  if (!workspaces.isSuccess || workspaces.data?.workspaces?.some((item) => item.needsPasskey)) return null;
  return <PasskeyNudge />;
}

function ScoreChange({ value, since }) {
  if (!value) return <span className="progress-change">No change</span>;
  return (
    <span className={`progress-change ${value > 0 ? "good" : "bad"}`}>
      {value > 0 ? "+" : "−"}
      {Math.abs(value)} since {formatShortDate(since)}
    </span>
  );
}

function siteLine(site) {
  const problems = Number(site.toFix ?? site.issuesNow) || 0;
  const counted = problems === 1 ? "1 problem to fix" : `${problems.toLocaleString("en-US")} problems to fix`;
  const count = site.toFixPending ? "Problems being counted" : counted;
  if (site.checks > 1) return `${count} in the latest audit`;
  if (site.nextCheckAt) return `${count}. Next check ${formatShortDate(site.nextCheckAt)}`;
  return `${count}. Rerun to start your trend.`;
}

const SiteRowLink = ({ to, children }) =>
  to ? (
    <Link className="progress-row" to={to}>
      {children}
    </Link>
  ) : (
    <div className="progress-row">{children}</div>
  );

function SiteScores({ sites }) {
  if (!sites.length) return null;
  return (
    <section className="home-section" aria-labelledby="home-sites-title">
      <div className="home-section-head">
        <h2 id="home-sites-title">Your sites</h2>
        <Link className="app-card-link" to="/beta/sites">
          All sites
        </Link>
      </div>
      <ul className="progress-list">
        {sites.map((site) => (
          <li key={site.host}>
            <SiteRowLink to={site.reportPath}>
              <span className="progress-site">
                <strong>{site.host}</strong>
                <span>{siteLine(site)}</span>
              </span>
              {site.checks > 1 ? <Sparkline points={site.points} /> : <span className="progress-first" />}
              <span className="progress-stat">
                <strong>{site.scoreNow}</strong>
                {site.checks > 1 && <ScoreChange since={site.since} value={site.scoreChange} />}
              </span>
              <span className="progress-open" aria-hidden="true">
                Open the report →
              </span>
            </SiteRowLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HomeSkeleton() {
  return (
    <div className="home-skeleton" aria-busy="true">
      <section className="home-section" aria-label="Loading your sites">
        <div className="home-section-head">
          <span className="home-skeleton-title" aria-hidden="true" />
        </div>
        <SkeletonRows rows={HOME_SITES} label="Loading your sites" />
      </section>
      <section className="home-section" aria-label="Loading what to fix next">
        <div className="home-section-head">
          <span className="home-skeleton-title" aria-hidden="true" />
        </div>
        <SkeletonRows rows={3} label="Loading what to fix next" />
      </section>
    </div>
  );
}

function groupFixes(items) {
  return groupByProblem(items, (item) => item.title || item.nextActionLabel || item.id).map(({ key, items: same }) => ({
    item: same[0],
    key,
    count: same.length,
    hosts: [...new Set(same.map((item) => item.targetHost).filter(Boolean))]
  }));
}

function fixWhere({ item, hosts }) {
  if (hosts.length > 1) return `${hosts.length} sites`;
  return item.targetHost || "Saved report";
}

function NextFixes({ items, nextAction, toFixByReport }) {
  if (!items.length) return null;
  const shown = groupFixes(items).slice(0, 3);
  const reportToFix = toFixByReport.get(nextAction?.href || "");
  const shownThere = shown.filter((group) => group.item.reportPath === nextAction?.href).length;
  const more = reportToFix == null ? 0 : Math.max(0, reportToFix - shownThere);
  return (
    <section className="home-section" aria-labelledby="home-fixes-title">
      <div className="home-section-head">
        <h2 id="home-fixes-title">Fix next</h2>
        {nextAction?.href && (
          <Link className="app-card-link" to={nextAction.href}>
            {more
              ? `${more.toLocaleString("en-US")} ${shownThere ? "more" : "to fix"} in the report`
              : "Open the report"}
          </Link>
        )}
      </div>
      <ol className="home-fixes">
        {shown.map((group) => {
          const { item } = group;
          const href = group.hosts.length > 1 ? "/beta/reports" : item.reportPath || nextAction?.href || "/beta";
          return (
            <li key={item.id}>
              <Link to={href}>
                <span className={`home-dot ${item.severity || "notice"}`} aria-hidden="true" />
                <span className="home-fix-text">
                  <strong>{group.count > 1 && item.title ? group.key : item.title || item.nextActionLabel}</strong>
                  <span>
                    {fixWhere(group)}
                    <span className="visually-hidden">, {item.severity || "notice"}</span>
                  </span>
                </span>
                <span className="home-fix-cta">
                  {group.hosts.length > 1 ? "See the sites" : item.nextActionLabel || "Open"} →
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function SetupSteps({ steps, onAudit }) {
  const doneCount = steps.filter((step) => step.done).length;
  const current = steps.find((step) => !step.done);
  return (
    <section className="home-section home-setup" aria-labelledby="onboarding-title">
      <div className="home-section-head">
        <h2 id="onboarding-title">Set up your account</h2>
        <span className="app-progress-label">{`${doneCount} of ${steps.length} done`}</span>
      </div>
      <ol className="home-steps">
        {steps.map((step) => (
          <li className={step.done ? "done" : step === current ? "current" : ""} key={step.title}>
            <span className="home-step-mark" aria-hidden="true">
              {step.done ? "✓" : ""}
            </span>
            <span className="home-step-text">
              <strong>
                {step.title}
                {step.done && <span className="visually-hidden"> (done)</span>}
              </strong>
              {step === current && <span>{step.detail}</span>}
            </span>
            {step === current &&
              !step.running &&
              (step.to.startsWith("#") ? (
                <a className="app-card-link" href={step.to} onClick={onAudit}>
                  {step.cta}
                </a>
              ) : (
                <Link className="app-card-link" to={step.to}>
                  {step.cta}
                </Link>
              ))}
          </li>
        ))}
      </ol>
    </section>
  );
}

function focusAuditInput(ref, tries = 40) {
  requestAnimationFrame(() => {
    const input = document.getElementById("audit-url");
    if (!input) {
      if (tries > 0) window.setTimeout(() => focusAuditInput(ref, tries - 1), 50);
      return;
    }
    const sheet = newLookOn();
    if (!sheet) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    input.focus({ preventScroll: !sheet });
  });
}

export function Overview({ accountData, auditPanel, auditRun, message, status, onRetry }) {
  const location = useLocation();
  const newLook = useNewLook();
  const metrics = accountData?.metrics || {};
  const reports = accountData?.recentReports || [];
  const primaryAction = accountData?.nextActions?.[0];
  const repairAgent = accountData?.repairAgent || {};
  const repairItems = repairAgent.nextItems || [];
  const toFixByReport = new Map(
    (accountData?.progress || [])
      .filter((site) => site.reportPath && site.toFix != null)
      .map((site) => [site.reportPath, Number(site.toFix)])
  );
  const sites = accountData?.sites || [];
  const schedules = accountData?.schedules || [];
  const verifiedCount = metrics.verifiedSites || sites.filter((site) => site.status === "verified").length;
  const monitorCount = metrics.monitors || schedules.length;
  const monitorLimit = metrics.monitorLimit ?? accountData?.monitoring?.limit ?? 5;
  const monitorLocked = accountData?.monitoring?.status === "plan_required" || monitorLimit === 0;
  const loaded = Boolean(accountData);
  const hasReports = reports.length > 0;
  const [auditOpen, setAuditOpen] = useState(false);
  const [hashClosed, setHashClosed] = useState(false);
  const hashWantsAudit = location.hash === "#new-audit" && !hashClosed;
  const auditRef = useRef(null);
  const runState = auditRun?.status || "idle";
  const auditBusy = runState === "loading" || runState === "done";
  const steps = [
    {
      done: hasReports,
      running: auditBusy,
      title: "Run your first audit",
      detail:
        runState === "loading"
          ? "In progress. The audit keeps running if you leave this page."
          : runState === "done"
            ? "Done. The report is opening, and it’s saved in Reports."
            : "Check your own site or a client’s. Start with the homepage, pricing page or a top product page.",
      to: "#new-audit",
      cta: newLook ? "Run an audit" : "Run audit"
    },
    {
      done: Number(metrics.repairItems || 0) > 0,
      title: "Review and share the fixes",
      detail:
        "Open the report to see each problem and its fix. Connect the site’s WordPress there to apply fixes, and share the report with your client.",
      to: reports[0]?.reportPath || "/beta/reports",
      cta: "Open report"
    },
    {
      done: verifiedCount > 0,
      title: "Add and verify the site",
      detail:
        "Add a DNS record or a small file to show you or your client own it. Until then you can audit its homepage.",
      to: "/beta/sites",
      cta: "Add site"
    },
    {
      done: monitorCount > 0,
      title: "Turn on weekly checks",
      detail: monitorLocked
        ? "Weekly checks come with Pro and Agency Workspace. We rerun the audit every week and show what’s fixed, still open or new."
        : "We rerun the audit every week and show what’s fixed, still open or new.",
      to: monitorLocked ? "/beta/billing" : "/beta/sites",
      cta: monitorLocked ? "See plans" : "Turn on"
    }
  ];
  const setupDone = steps.every((step) => step.done);
  const showAudit = (loaded && !hasReports) || auditOpen || hashWantsAudit;

  const focusAudit = () => focusAuditInput(auditRef);
  const openAudit = (event) => {
    event?.preventDefault();
    setAuditOpen(true);
    focusAudit();
  };

  useEffect(() => {
    if (location.hash === "#new-audit") focusAudit();
  }, [location.hash]);

  if (newLook) {
    return (
      <Suspense fallback={<div aria-busy="true" className="app-page" />}>
        <HomeNew
          accountData={accountData}
          auditPanel={auditPanel}
          auditRef={auditRef}
          auditRun={auditRun}
          fixes={groupFixes(repairItems)}
          fixesHref={primaryAction?.href || ""}
          footer={
            <>
              {loaded && !setupDone && <SetupSteps onAudit={openAudit} steps={steps} />}
              {loaded && (
                <Suspense fallback={null}>
                  <HeardAbout on="signup" />
                  <NudgeUnlessGated />
                </Suspense>
              )}
            </>
          }
          message={message}
          notice={
            loaded && (
              <div className="nl-home-actions">
                <Suspense fallback={null}>
                  <TeamInviteCard />
                  <PasskeyRequiredCard />
                  {accountData?.agencyWorkspace?.status === "active" && <ProposalFollowUps />}
                </Suspense>
              </div>
            )
          }
          onCloseAudit={() => {
            setAuditOpen(false);
            setHashClosed(true);
          }}
          onOpenAudit={openAudit}
          onRetry={onRetry}
          showAudit={showAudit}
          status={status}
        />
      </Suspense>
    );
  }

  return (
    <div className="app-page app-home">
      <PageHeader
        title="Home"
        description="Run an audit, fix what it finds, then rerun to confirm."
        actions={
          loaded && hasReports && !showAudit ? (
            <button className="app-button" onClick={openAudit} type="button">
              Run an audit
            </button>
          ) : null
        }
      />
      {!loaded && status === "loading" && <HomeSkeleton />}
      {status === "error" && <LoadError message={message} onRetry={onRetry} />}
      {showAudit && (
        <section className="app-card home-audit" id="new-audit" ref={auditRef} aria-labelledby="new-audit-title">
          <div className="app-card-head" hidden={auditBusy}>
            <h2 id="new-audit-title">
              {hasReports ? "New audit" : "Run your first audit"}{" "}
              <HelpLink article="first-audit" label="Run your first audit" />
            </h2>
            {hasReports && (
              <button
                className="app-button-secondary"
                onClick={() => {
                  setAuditOpen(false);
                  setHashClosed(true);
                }}
                type="button"
              >
                Close
              </button>
            )}
          </div>
          {auditPanel}
        </section>
      )}
      {loaded && hasReports && (
        <>
          <SiteScores sites={(accountData?.progress || []).slice(0, HOME_SITES)} />
          <NextFixes items={repairItems} nextAction={primaryAction} toFixByReport={toFixByReport} />
        </>
      )}
      {loaded && !setupDone && <SetupSteps onAudit={openAudit} steps={steps} />}
      {loaded && (
        <Suspense fallback={null}>
          <HeardAbout on="signup" />
          {accountData?.agencyWorkspace?.status === "active" && <ProposalFollowUps />}
          <TeamInviteCard />
          <PasskeyRequiredCard>
            <PasskeyNudge />
          </PasskeyRequiredCard>
        </Suspense>
      )}
    </div>
  );
}
