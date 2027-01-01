import { Suspense, lazy, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { FreeToolHealth } from "./FreeToolHealth.jsx";
import StatusMessage from "../../StatusMessage.jsx";
import { Metric } from "../../components/Metric.jsx";
import { copyText } from "../../lib/browser.js";
import { postAdminInvite } from "../../lib/requests.js";
import { FixPackQueue } from "./FixPackQueue.jsx";
import { AlertDelivery } from "./AlertDelivery.jsx";
import { ScheduledJobs } from "./ScheduledJobs.jsx";
import { FIX_PACK_RERUN_SENTENCE } from "../../../shared/offers.js";
import { settleField } from "../../lib/settle-field.js";

const SupportOps = lazy(() => import("./SupportOps.jsx").then((module) => ({ default: module.SupportOps })));
const RevenueProductPanel = lazy(() =>
  import("./RevenueProductPanel.jsx").then((module) => ({ default: module.RevenueProductPanel }))
);
const DataFeatureCheck = lazy(() =>
  import("./DataFeatureCheck.jsx").then((module) => ({ default: module.DataFeatureCheck }))
);
const AnswerModelCompare = lazy(() =>
  import("./AnswerModelCompare.jsx").then((module) => ({ default: module.AnswerModelCompare }))
);

export function AdminDashboard({
  adminData,
  adminMessage,
  adminStatus,
  adminToken,
  onInviteCreated,
  onLoad,
  onTokenChange
}) {
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteLabel, setInviteLabel] = useState("");
  const [inviteResult, setInviteResult] = useState(null);
  const [showRevenue, setShowRevenue] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [showDataCheck, setShowDataCheck] = useState(false);
  const metrics = adminData?.metrics || {};
  const opsLoaded = Boolean(adminData) && adminStatus !== "error";
  const stat = (value) => (adminData ? value || 0 : "—");

  async function createInvite(event) {
    event.preventDefault();
    setInviteResult(null);
    const result = await postAdminInvite(adminToken, {
      email: inviteEmail,
      label: inviteLabel || "Private beta invite"
    });
    setInviteResult(result);
    if (result?.ok) {
      settleField(setInviteEmail, inviteEmail, "");
      settleField(setInviteLabel, inviteLabel, "");
      onInviteCreated();
    }
  }

  return (
    <section className="admin-shell">
      <div className="section-heading admin-heading">
        <div>
          <p className="beta-eyebrow">Admin</p>
          <h1>Beta ops</h1>
        </div>
        {!opsLoaded && (
          <form
            className="admin-token-form"
            onSubmit={(event) => {
              event.preventDefault();
              onLoad();
            }}
          >
            <label htmlFor="admin-token">Admin token</label>
            <input
              id="admin-token"
              onChange={(event) => onTokenChange(event.target.value)}
              placeholder="Bearer token"
              type="password"
              value={adminToken}
            />
            <button className="action-link" type="submit">
              {adminStatus === "loading" ? "Loading" : "Load ops"}
            </button>
          </form>
        )}
      </div>

      <StatusMessage tone={adminStatus}>{adminMessage}</StatusMessage>
      {opsLoaded && adminData?.admin && (
        <p className="admin-identity">
          {adminData.admin.verifiedBy
            ? `Signed in as ${adminData.admin.actorEmail}, checked by your ${
                adminData.admin.verifiedBy === "access" ? "Cloudflare Access" : "account"
              } sign-in.`
            : "This admin session isn’t tied to a checked identity. Sign in to your own account in this browser, then unlock admin again."}
        </p>
      )}

      <section className="metric-strip admin-metrics" aria-label="Beta ops summary">
        <Metric label="Waitlist" value={stat(metrics.waitlist)} />
        <Metric label="Invites" value={stat(metrics.invites)} />
        <Metric label="Audits today" value={stat(metrics.auditsToday)} />
        <Metric label="Expiring" value={stat(metrics.reportsExpiringSoon)} />
        <Metric label="Fix requests" value={stat(metrics.fixRequests)} />
      </section>

      <FixPackQueue
        adminToken={adminToken}
        emailConfigured={Boolean(metrics.emailNotificationsConfigured)}
        requests={adminData?.fixQueue || []}
        opsHealth={adminData?.opsHealth || {}}
        statusCounts={metrics.fixRequestStatuses || {}}
        onUpdated={onLoad}
      />

      {opsLoaded && (
        <>
          <AlertDelivery adminToken={adminToken} delivery={adminData?.alertDelivery} onSent={onLoad} />
          <ScheduledJobs summary={adminData?.scheduledJobs} />
          <Suspense fallback={null}>
            <SupportOps />
          </Suspense>
          <section className="admin-panel" aria-label="Revenue and product">
            <div className="section-heading admin-heading">
              <div>
                <p className="beta-eyebrow">Revenue &amp; product</p>
                <h2>MRR, signup funnel, cohorts, adoption and refunds</h2>
              </div>
              {!showRevenue && (
                <button className="action-link" onClick={() => setShowRevenue(true)} type="button">
                  Show revenue &amp; product
                </button>
              )}
            </div>
            {showRevenue && (
              <Suspense fallback={<p className="quiet-note">Loading…</p>}>
                <RevenueProductPanel />
              </Suspense>
            )}
          </section>
          <section className="admin-panel" aria-label="Live data check">
            <div className="section-heading admin-heading">
              <div>
                <p className="beta-eyebrow">Data providers</p>
                <h2>Check every AI engine and data feature live</h2>
              </div>
              {!showDataCheck && (
                <button className="action-link" onClick={() => setShowDataCheck(true)} type="button">
                  Open live check
                </button>
              )}
            </div>
            {showDataCheck && (
              <Suspense fallback={<p className="quiet-note">Loading…</p>}>
                <DataFeatureCheck />
              </Suspense>
            )}
          </section>
          <section className="admin-panel" aria-label="Answer model comparison">
            <div className="section-heading admin-heading">
              <div>
                <p className="beta-eyebrow">AI visibility</p>
                <h2>Compare Claude answer models</h2>
              </div>
              {!showCompare && (
                <button className="action-link" onClick={() => setShowCompare(true)} type="button">
                  Compare models
                </button>
              )}
            </div>
            {showCompare && (
              <Suspense fallback={<p className="quiet-note">Loading…</p>}>
                <AnswerModelCompare />
              </Suspense>
            )}
          </section>
        </>
      )}

      {opsLoaded && <FreeToolHealth tools={adminData?.opsHealth?.freeTools} />}

      <section className="admin-grid">
        <div className="admin-panel">
          <div className="section-heading">
            <p className="beta-eyebrow">Recent audits</p>
            <h2>What people are running</h2>
          </div>
          <div className="ops-table">
            {(adminData?.recentAudits || []).map((audit) => (
              <Link className="ops-row" to={audit.reportPath} key={audit.id}>
                <span>{audit.targetHost || new URL(audit.url).hostname}</span>
                <span>{audit.ownerEmail || "unknown"}</span>
                <strong>{audit.score}</strong>
                <span>{audit.totalFindings} findings</span>
              </Link>
            ))}
            {!adminData?.recentAudits?.length && (
              <p className="quiet-note">{adminData ? "No recent audits yet." : "Load ops to see recent audits."}</p>
            )}
          </div>
        </div>

        <div className="admin-panel">
          <div className="section-heading">
            <p className="beta-eyebrow">Invite codes</p>
            <h2>Create a beta invite</h2>
          </div>
          <form className="invite-form" onSubmit={createInvite}>
            <label htmlFor="invite-email">Invite email</label>
            <input
              id="invite-email"
              onChange={(event) => setInviteEmail(event.target.value)}
              placeholder="founder@example.com"
              required
              type="email"
              value={inviteEmail}
            />
            <label htmlFor="invite-label">Label (optional)</label>
            <input
              id="invite-label"
              onChange={(event) => setInviteLabel(event.target.value)}
              placeholder="Label"
              value={inviteLabel}
            />
            <button className="action-link paid-action" type="submit">
              Create invite
            </button>
          </form>
          {inviteResult?.invite?.url && (
            <div className="invite-result">
              <strong>Invite ready</strong>
              <button type="button" onClick={() => copyText(inviteResult.invite.url)}>
                Copy invite link
              </button>
              <code>{inviteResult.invite.url}</code>
            </div>
          )}
          <StatusMessage tone="error">{inviteResult?.error}</StatusMessage>
          <div className="invite-list">
            {(adminData?.invites || []).slice(0, 6).map((invite) => (
              <div key={invite.id}>
                <strong>{invite.ownerEmail}</strong>
                <span>
                  {invite.status} · {invite.usedCount}/{invite.maxUses}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="admin-grid">
        <div className="admin-panel">
          <div className="section-heading">
            <p className="beta-eyebrow">Repeated issue patterns</p>
            <h2>What the product keeps finding</h2>
          </div>
          <div className="pattern-list">
            {(adminData?.issuePatterns || []).map((pattern) => (
              <div key={pattern.title}>
                <strong>{pattern.title}</strong>
                <span>{pattern.count} reports</span>
              </div>
            ))}
            {!adminData?.issuePatterns?.length && <p className="quiet-note">No issue pattern data yet.</p>}
          </div>
        </div>
        <div className="admin-panel paid-ops-panel">
          <p className="beta-eyebrow">First paid offer</p>
          <h2>{adminData?.offer?.name || "SEO Fix Pack"}</h2>
          <strong>
            {adminData?.paymentHealth?.dodo?.checkoutReady ? "Dodo checkout ready" : "Dodo checkout paused"}
          </strong>
          <p>{adminData?.offer?.description || `One proof-backed repair pass. ${FIX_PACK_RERUN_SENTENCE}`}</p>
          {adminData?.paymentHealth?.dodo?.missing?.length > 0 && (
            <p className="quiet-note">Missing: {adminData.paymentHealth.dodo.missing.join(", ")}</p>
          )}
        </div>
      </section>
    </section>
  );
}
