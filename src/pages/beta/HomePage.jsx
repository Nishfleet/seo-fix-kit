import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { useLocation } from "../../lib/router-hooks.js";
import { PageHeader } from "../../components/AppShell.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { formatShortDate } from "../../lib/format.js";
import "./home.css";

const PasskeyNudge = lazy(() => import("./PasskeyNudge.jsx"));
const PasskeyRequiredCard = lazy(() => import("./PasskeyRequiredCard.jsx"));
const TeamInviteCard = lazy(() => import("./TeamInviteCard.jsx"));
const HOME_SITES = 4;

function Sparkline({ points }) {
  const width = 120;
  const height = 32;
  const scores = points.map((point) => point.score);
  const low = Math.max(0, Math.min(...scores) - 5);
  const high = Math.min(100, Math.max(...scores) + 5);
  const span = Math.max(1, high - low);
  const xy = points.map((point, index) => [
    points.length === 1 ? width / 2 : 3 + (index * (width - 6)) / (points.length - 1),
    3 + (height - 6) * (1 - (point.score - low) / span)
  ]);
  const [lastX, lastY] = xy[xy.length - 1];
  const change = scores[scores.length - 1] - scores[0];
  const tone = change > 0 ? "up" : change < 0 ? "down" : "flat";
  return (
    <svg
      aria-hidden="true"
      className={`progress-spark ${tone}`}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <polyline fill="none" points={xy.map(([x, y]) => `${x},${y}`).join(" ")} />
      <circle cx={lastX} cy={lastY} r="3" />
    </svg>
  );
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
  const problems = Number(site.issuesNow) || 0;
  const count = problems === 1 ? "1 problem" : `${problems.toLocaleString("en-US")} problems`;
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

function groupFixes(items) {
  const groups = new Map();
  for (const item of items) {
    const key = item.title || item.nextActionLabel || item.id;
    const group = groups.get(key);
    if (group) {
      group.count += 1;
      if (item.targetHost && !group.hosts.includes(item.targetHost)) group.hosts.push(item.targetHost);
    } else {
      groups.set(key, { item, count: 1, hosts: item.targetHost ? [item.targetHost] : [] });
    }
  }
  return [...groups.values()];
}

function fixWhere({ item, hosts }) {
  if (hosts.length > 1) return `${hosts.length} sites`;
  return item.targetHost || "Saved report";
}

function NextFixes({ items, nextAction, total }) {
  if (!items.length) return null;
  const shown = groupFixes(items).slice(0, 3);
  const covered = shown.reduce((sum, group) => sum + group.count, 0);
  const more = Math.max(0, total - covered);
  return (
    <section className="home-section" aria-labelledby="home-fixes-title">
      <div className="home-section-head">
        <h2 id="home-fixes-title">Fix next</h2>
        {nextAction?.href && (
          <a className="app-card-link" href={nextAction.href}>
            {more ? `${more.toLocaleString("en-US")} more in the report` : "Open the report"}
          </a>
        )}
      </div>
      <ol className="home-fixes">
        {shown.map((group) => {
          const { item } = group;
          const href = group.hosts.length > 1 ? "/beta/reports" : item.reportPath || nextAction?.href || "/beta";
          return (
            <li key={item.id}>
              <a href={href}>
                <span className={`home-dot ${item.severity || "notice"}`} aria-hidden="true" />
                <span className="home-fix-text">
                  <strong>{item.title || item.nextActionLabel}</strong>
                  <span>
                    {fixWhere(group)}
                    <span className="visually-hidden">, {item.severity || "notice"}</span>
                  </span>
                </span>
                <span className="home-fix-cta">
                  {group.hosts.length > 1 ? "See the sites" : item.nextActionLabel || "Open"} →
                </span>
              </a>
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
        <span className="app-progress-label">
          {doneCount} of {steps.length} done
        </span>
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

export function Overview({ accountData, auditPanel, message, status, onRetry }) {
  const location = useLocation();
  const metrics = accountData?.metrics || {};
  const reports = accountData?.recentReports || [];
  const primaryAction = accountData?.nextActions?.[0];
  const repairAgent = accountData?.repairAgent || {};
  const repairItems = repairAgent.nextItems || [];
  const openFixes = Number(metrics.openRepairs || repairAgent.counts?.active || repairItems.length) || 0;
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
  const steps = [
    {
      done: hasReports,
      title: "Run your first audit",
      detail: "Start with your homepage, pricing page or best-selling product page.",
      to: "#new-audit",
      cta: "Run audit"
    },
    {
      done: Number(metrics.repairItems || 0) > 0,
      title: "Review your fixes",
      detail: "Open a report to see each problem, its evidence and the fix.",
      to: reports[0]?.reportPath || "/beta/reports",
      cta: "Open report"
    },
    {
      done: verifiedCount > 0,
      title: "Add and verify your site",
      detail: "Add a DNS record or a small file to show you own it. Until then you can audit your homepage.",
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
  const showAudit = !hasReports || auditOpen || hashWantsAudit;

  const focusAudit = () => {
    requestAnimationFrame(() => {
      auditRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("audit-url")?.focus({ preventScroll: true });
    });
  };
  const openAudit = (event) => {
    event?.preventDefault();
    setAuditOpen(true);
    focusAudit();
  };

  useEffect(() => {
    if (location.hash === "#new-audit") focusAudit();
  }, [location.hash]);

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
      {!loaded && status === "loading" && (
        <section className="app-card" aria-label="Loading your dashboard">
          <SkeletonRows rows={4} label="Loading your dashboard" />
        </section>
      )}
      {status === "error" && <LoadError message={message} onRetry={onRetry} />}
      {showAudit && (
        <section className="app-card home-audit" id="new-audit" ref={auditRef} aria-labelledby="new-audit-title">
          <div className="app-card-head">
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
          <NextFixes items={repairItems} nextAction={primaryAction} total={openFixes} />
        </>
      )}
      {loaded && !setupDone && <SetupSteps onAudit={openAudit} steps={steps} />}
      {loaded && (
        <Suspense fallback={null}>
          <TeamInviteCard />
          <PasskeyRequiredCard>
            <PasskeyNudge />
          </PasskeyRequiredCard>
        </Suspense>
      )}
    </div>
  );
}
