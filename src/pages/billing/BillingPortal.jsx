import { useMutation, useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useRef, useState } from "react";
import { useNewLook } from "../../lib/new-look.js";
import { shortDate } from "../../lib/look-date.js";
import { useSelectedTabVisible } from "../../lib/use-selected-tab-visible.js";
import { Link } from "../../lib/router.jsx";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import { SETTINGS_TABS, settingsTabFromPath, settingsTabPath } from "./settings-tabs.js";
import { EmailUpdatesCard } from "../beta/CustomerDashboard.jsx";
import "./settings.css";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { deliveryReadinessLabel, deliveryReadinessText } from "../../delivery-readiness-copy.js";
import {
  monitoringCheckoutDisabled,
  monitoringCheckoutErrorOutcome,
  monitoringCheckoutOutcome
} from "../../monitoring-checkout.js";
import { PageHeader } from "../../components/AppShell.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatDate, formatDay } from "../../lib/format.js";
import { checkoutReturnNotice, statusLabel } from "../../lib/labels.js";
import { queryKeys } from "../../lib/queries.js";
import { deleteOwnAccount, fetchBillingSummary, fetchPublicPlans, requestEmailChange } from "../../lib/requests.js";
import { HelpLink } from "../../components/HelpLink.jsx";
import { DownloadLink } from "../../components/DownloadLink.jsx";
import { SettingsHint } from "./SettingsHint.jsx";
import { CANCEL_CLICKS, trialReminderDay } from "../../../shared/trial-timeline.js";

const SecurityCard = lazy(() => import("./SecurityCard.jsx"));
const ActivityCard = lazy(() => import("./ActivityCard.jsx"));
const RegionalSettingsCard = lazy(() => import("./RegionalSettingsCard.jsx"));
const AppearanceCard = lazy(() => import("./AppearanceCard.jsx"));
const SearchTermSharingCard = lazy(() => import("./SearchTermSharingCard.jsx"));
const TeamSettings = lazy(() => import("./TeamSettings.jsx"));
const TeamSignInPanel = lazy(() => import("./TeamSignInPanel.jsx"));
const PushCard = lazy(() => import("../beta/PushCard.jsx"));
const SsoCard = lazy(() => import("../beta/SsoCard.jsx").then((module) => ({ default: module.SsoCard })));

const PlanLifecycle = lazy(() => import("./PlanLifecycle.jsx").then((module) => ({ default: module.PlanLifecycle })));
const PlanCard = lazy(() => import("./PlanLifecycle.jsx").then((module) => ({ default: module.PlanCard })));
const BillingExtras = lazy(() => import("./BillingExtras.jsx"));

const PAYMENT_TONES = { payment: "good", refund: "neutral", dispute: "bad", failed_payment: "bad" };

function paymentTypeLabel(type = "") {
  const text = String(type).replaceAll("_", " ");
  return text ? text[0].toUpperCase() + text.slice(1) : "Payment";
}

const NEW_LOOK_PAYMENT_KINDS = {
  payment: "Fix Pack",
  refund: "Fix Pack refund",
  dispute: "Fix Pack dispute",
  failed_payment: "Fix Pack, payment failed"
};

function ManageBillingButton({ compact = false }) {
  const open = useMutation({
    mutationFn: async () => {
      const { response, payload } = await apiRequest("/api/billing/portal", {
        method: "POST",
        credentials: "include",
        headers: { accept: "application/json" },
        body: {}
      });
      if (!response.ok || !payload.url)
        throw new Error(apiErrorMessage(payload, "The billing page didn’t open. Try again.", ["error"]));
      window.location.href = payload.url;
    }
  });
  return (
    <div>
      <button
        className="app-button-secondary"
        disabled={open.isPending || open.isSuccess}
        onClick={() => open.mutate()}
        type="button"
      >
        {open.isPending || open.isSuccess ? "Opening billing…" : "Manage billing"}
      </button>
      {!compact && (
        <p className="app-footnote">
          Update your card, change billing details and download invoices on the secure Dodo Payments page.
        </p>
      )}
      {open.isError && <StatusMessage tone="error">{open.error.message}</StatusMessage>}
    </div>
  );
}

function SignInEmailCard({ email }) {
  const [newEmail, setNewEmail] = useState("");
  const change = useMutation({ mutationFn: requestEmailChange });
  const typed = newEmail.trim();
  return (
    <section className="app-card" aria-labelledby="sign-in-email-title">
      <div className="app-card-head">
        <div>
          <div className="settings-title-row">
            <h2 id="sign-in-email-title">Sign-in email</h2>
            <SettingsHint label="What happens when you change it">
              Your reports, sites, plan, teammates and connections move with you. We send a link to the new address, and
              nothing changes until you open it.
            </SettingsHint>
          </div>
          <p className="app-card-subtle">
            You sign in as <strong>{email}</strong>.
          </p>
        </div>
      </div>
      <form
        className="developer-webhook-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (typed) change.mutate(typed);
        }}
      >
        <label htmlFor="new-sign-in-email">New email</label>
        <div className="audit-row">
          <input
            autoCapitalize="none"
            autoComplete="email"
            id="new-sign-in-email"
            inputMode="email"
            onChange={(event) => setNewEmail(event.target.value)}
            spellCheck={false}
            type="email"
            value={newEmail}
          />
          <button className="app-button-secondary" disabled={!typed || change.isPending} type="submit">
            {change.isPending ? "Sending…" : "Send confirmation link"}
          </button>
        </div>
      </form>
      {change.isError && <StatusMessage tone="error">{change.error.message}</StatusMessage>}
      {change.isSuccess && <StatusMessage tone="success">{change.data?.message}</StatusMessage>}
    </section>
  );
}

function DeleteAccountCard({ ownerEmail, onDeleted }) {
  const [confirmEmail, setConfirmEmail] = useState("");
  const remove = useMutation({ mutationFn: deleteOwnAccount, onSuccess: onDeleted });
  const typed = confirmEmail.trim().toLowerCase();
  const matches = Boolean(typed) && typed === String(ownerEmail || "").toLowerCase();
  return (
    <section className="app-card" aria-labelledby="delete-account-title">
      <div className="app-card-head">
        <div>
          <h2 id="delete-account-title">
            Delete account <HelpLink article="delete-account" label="Delete your account" />
          </h2>
          <p className="app-card-subtle">
            Cancels any paid plan at once, paused or not, so you’re never charged again. Then deletes your reports,
            sites, checks, alerts, API keys, settings and sign-in right away. Payment records we must keep for
            accounting and tax stay, with your email, site and notes removed. This can’t be undone.
          </p>
          <p className="app-card-subtle">
            <DownloadLink href="/api/account/export">Download my data</DownloadLink> first if you want a copy: one JSON
            file with every record stored under your email.
          </p>
        </div>
      </div>
      <form
        className="developer-webhook-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (matches) remove.mutate(confirmEmail.trim());
        }}
      >
        <label htmlFor="delete-account-email">Type your email to confirm</label>
        <div className="audit-row">
          <input
            autoCapitalize="none"
            autoComplete="off"
            id="delete-account-email"
            inputMode="email"
            onChange={(event) => setConfirmEmail(event.target.value)}
            spellCheck={false}
            type="email"
            value={confirmEmail}
          />
          <button className="danger-button" disabled={!matches || remove.isPending} type="submit">
            {remove.isPending ? "Deleting…" : "Delete account"}
          </button>
        </div>
      </form>
      {remove.isError && <StatusMessage tone="error">{remove.error.message}</StatusMessage>}
    </section>
  );
}

function DownloadDataRow() {
  return (
    <div className="email-updates-row">
      <div>
        <h3 id="download-data-title">Download my data</h3>
        <p className="app-card-subtle">One JSON file with every record stored under your email.</p>
      </div>
      <DownloadLink className="app-button-secondary" href="/api/account/export">
        Download
      </DownloadLink>
    </div>
  );
}

function DeleteAccountRow({ ownerEmail, onDeleted }) {
  const dialogRef = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const [confirmEmail, setConfirmEmail] = useState("");
  const remove = useMutation({ mutationFn: deleteOwnAccount, onSuccess: onDeleted });
  const typed = confirmEmail.trim().toLowerCase();
  const matches = Boolean(typed) && typed === String(ownerEmail || "").toLowerCase();
  function close() {
    dialogRef.current?.close();
    setConfirmEmail("");
    remove.reset();
  }
  return (
    <>
      <div className="email-updates-row">
        <div>
          <h3 id="delete-account-title">Delete account</h3>
          <p className="app-card-subtle">
            Cancels any paid plan and deletes your reports, sites and settings. This can’t be undone.
          </p>
        </div>
        <button className="danger-button" onClick={() => dialogRef.current?.showModal()} type="button">
          Delete account
        </button>
      </div>
      <dialog aria-labelledby="delete-account-dialog-title" className="settings-dialog" onClose={close} ref={dialogRef}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (matches) remove.mutate(confirmEmail.trim());
          }}
        >
          <h2 id="delete-account-dialog-title">Delete your account?</h2>
          <p>
            Any paid plan is cancelled at once, paused or not, so you’re never charged again. Then your reports, sites,
            checks, alerts, API keys, settings and sign-in are deleted right away.
          </p>
          <p>
            Payment records we must keep for accounting and tax stay, with your email, site and notes removed. This
            can’t be undone, so <DownloadLink href="/api/account/export">download your data</DownloadLink> first if you
            want a copy.
          </p>
          <label htmlFor="delete-account-email">Type your email to confirm</label>
          <input
            autoCapitalize="none"
            autoComplete="off"
            id="delete-account-email"
            inputMode="email"
            onChange={(event) => setConfirmEmail(event.target.value)}
            spellCheck={false}
            type="email"
            value={confirmEmail}
          />
          {remove.isError && <StatusMessage tone="error">{remove.error.message}</StatusMessage>}
          <div className="settings-dialog-actions">
            <button className="app-button-secondary" onClick={close} type="button">
              Cancel
            </button>
            <button className="danger-button" disabled={!matches || remove.isPending} type="submit">
              {remove.isPending ? "Deleting…" : "Delete account"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

function PrivacyTab({ ownerEmail, onDeleted }) {
  const newLook = useNewLook();
  if (!newLook) {
    return (
      <>
        <SearchTermSharingCard />
        <DeleteAccountCard ownerEmail={ownerEmail} onDeleted={onDeleted} />
      </>
    );
  }
  return (
    <section className="app-card" aria-labelledby="privacy-title">
      <div className="app-card-head">
        <div>
          <h2 id="privacy-title">Your data</h2>
          <p className="app-card-subtle">What we share, and how to take your data with you or delete it.</p>
        </div>
      </div>
      <SearchTermSharingCard asRow />
      <DownloadDataRow />
      <DeleteAccountRow ownerEmail={ownerEmail} onDeleted={onDeleted} />
    </section>
  );
}

function ReferralCard({ referral }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(referral.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <section className="app-card" aria-labelledby="referral-title">
      <div className="app-card-head">
        <h2 id="referral-title">
          Give {referral.percent}%, get {referral.percent}% <HelpLink article="referrals" label="Referrals" />
        </h2>
      </div>
      <p className="app-card-text">
        Share your link. Anyone who signs up with it gets {referral.percent}% off their first Fix Pack. When they pay,
        your next Fix Pack or first month of Pro is {referral.percent}% off too, applied at checkout with no code to
        enter.
      </p>
      <div className="referral-link">
        <code>{referral.url}</code>
        <button className="app-button-secondary" onClick={copy} type="button">
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </section>
  );
}

function planStateOf(billing) {
  const agency = (billing?.offers || []).find((offer) => offer.key === "agency_workspace");
  return {
    monitoringActive: billing?.monitoring?.status === "active",
    agencyActive: agency?.entitlementStatus === "active",
    upgradeFailed: Boolean(billing?.monitoring?.upgradeFailedAt)
  };
}

function UpgradeConfirm({ upgrade, busy, onConfirm, onCancel }) {
  const next = upgrade.nextAmount && upgrade.nextBillingDate;
  return (
    <div className="upgrade-confirm" role="group" aria-labelledby="upgrade-confirm-title">
      <h3 id="upgrade-confirm-title">Upgrade Pro to Agency</h3>
      {upgrade.trial ? (
        <p className="app-card-text">
          Your free trial carries on with Agency. You pay nothing today.
          {next && (
            <>
              {" "}
              The first charge is {upgrade.nextAmount} on {formatDate(upgrade.nextBillingDate)}, unless you cancel
              before then.
            </>
          )}
        </p>
      ) : (
        <p className="app-card-text">
          You pay <strong>{upgrade.dueToday || "the prorated difference"}</strong> today for the rest of this billing
          period, charged to the card on your Pro plan.
          {next && (
            <>
              {" "}
              Then {upgrade.nextAmount} from {formatDate(upgrade.nextBillingDate)}.
            </>
          )}
        </p>
      )}
      <p className="app-footnote">If the payment fails you stay on Pro and nothing changes.</p>
      <div className="upgrade-confirm-actions">
        <button className="app-button" disabled={busy} onClick={onConfirm} type="button">
          {busy ? "Upgrading…" : upgrade.trial ? "Upgrade now" : "Pay and upgrade"}
        </button>
        <button className="app-button-secondary" disabled={busy} onClick={onCancel} type="button">
          Not now
        </button>
      </div>
    </div>
  );
}

function yearlyLine(annual) {
  if (!annual?.price) return "the yearly price is shown at checkout";
  return `${annual.price} a year${annual.perMonth ? `, ${annual.perMonth} a month` : ""}${annual.savePct ? `, ${annual.savePct}% less than monthly` : ""}`;
}

function TrialTimeline({ days, price = "", cadence = "", shopify = false }) {
  const yearly = /year/i.test(cadence || "");
  return (
    <>
      <ol aria-label="How the free trial works" className="trial-timeline">
        <li>
          <strong>Today</strong> Full Pro access. Nothing is charged.
        </li>
        <li>
          <strong>Day {trialReminderDay(days)}</strong> We email you a reminder.
        </li>
        <li>
          <strong>Day {days}</strong>{" "}
          {price ? (
            <>
              {price}
              {yearly ? " a year" : " a month"}, unless you cancel.
            </>
          ) : (
            <>Pro continues at the price shown at checkout, unless you cancel.</>
          )}
        </li>
        <li>
          <strong>Any time</strong> Cancel in {CANCEL_CLICKS} clicks under Billing.
        </li>
      </ol>
      <p className="app-footnote">
        {shopify ? "Billed through Shopify, with no card to add. First plan only." : "Card required. First plan only."}
      </p>
    </>
  );
}

function YearlyToggle({ checked, onChange, annual }) {
  return (
    <label className="app-checkbox">
      <input checked={checked} onChange={(event) => onChange(event.target.checked)} type="checkbox" /> Pay yearly (
      {yearlyLine(annual)})
    </label>
  );
}

function SettingsTabs({ tab }) {
  const navigate = useNavigate();
  const tabsRef = useSelectedTabVisible(tab);
  const newLook = useNewLook();
  const tabs = newLook ? SETTINGS_TABS.filter(([key]) => key !== "appearance") : SETTINGS_TABS;
  return (
    <div className="report-tabs settings-tabs" ref={tabsRef} role="tablist" aria-label="Settings">
      {tabs.map(([key, label]) => (
        <button
          aria-controls="settings-panel"
          aria-selected={tab === key}
          key={key}
          onClick={() => navigate(settingsTabPath(key))}
          role="tab"
          type="button"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function BillingPortal({ ownerEmail = "", onAccountDeleted = () => {}, onSignedOut = () => {} }) {
  const pathTab = settingsTabFromPath(useLocation().pathname);
  const newLook = useNewLook();
  const tab = newLook && pathTab === "appearance" ? "general" : pathTab;
  const [checkoutParam] = useState(() => new URLSearchParams(window.location.search).get("checkout") || "");
  const [returnedAt] = useState(() => Date.now());
  const billingQuery = useQuery({
    queryKey: queryKeys.billing,
    queryFn: fetchBillingSummary,
    refetchInterval: (query) => {
      const notice = checkoutReturnNotice(checkoutParam, planStateOf(query.state.data));
      return notice?.waiting && Date.now() - returnedAt < 180_000 ? 4000 : false;
    }
  });
  const billing = billingQuery.data || null;
  const [monitoringCheckoutStatus, setMonitoringCheckoutStatus] = useState("idle");
  const [monitoringCheckoutMessage, setMonitoringCheckoutMessage] = useState("");
  const [agencyCheckoutStatus, setAgencyCheckoutStatus] = useState("idle");
  const [agencyCheckoutMessage, setAgencyCheckoutMessage] = useState("");
  const [agencyUpgrade, setAgencyUpgrade] = useState(null);
  const [yearly, setYearly] = useState(false);
  const annualReady = billing?.provider?.annualReady || {};
  const plansQuery = useQuery({
    queryKey: queryKeys.publicPlans,
    queryFn: fetchPublicPlans,
    enabled: Boolean(annualReady.proof_monitoring || annualReady.agency_workspace),
    staleTime: 300_000
  });
  const annualFor = (key) => (plansQuery.data?.plans || []).find((plan) => plan.key === key)?.annual || null;
  const interval = (offerKey) => (yearly && annualReady[offerKey] ? "year" : "month");
  const agencyOffer = (billing?.offers || []).find((offer) => offer.key === "agency_workspace") || null;
  const agencyActive = agencyOffer?.entitlementStatus === "active";

  const requests = billing?.requests || [];
  const payments = billing?.payments || [];
  const pricing = billing?.pricing || {};
  const monitoring = billing?.monitoring || {};
  const monitoringOffer = monitoring.offer || {};
  const pricingUnavailable = pricing.status !== "available";
  const priceLabel = pricing.status === "available" ? pricing.displayPrice : "";
  const monitoringDisabled = monitoringCheckoutDisabled({
    checkoutReady: Boolean(monitoring.checkoutReady),
    status: monitoringCheckoutStatus,
    hasEligibleSite: monitoring.hasEligibleSite !== false
  });

  async function startMonitoringCheckout() {
    setMonitoringCheckoutStatus("submitting");
    setMonitoringCheckoutMessage("");
    try {
      const { response, payload } = await apiRequest("/api/beta/monitoring-checkout", {
        method: "POST",
        credentials: "include",
        headers: { accept: "application/json" },
        body: { interval: interval("proof_monitoring") }
      });
      if (!response.ok && payload.checkoutAvailable !== false) {
        throw new Error(apiErrorMessage(payload, "Pro checkout is unavailable.", ["error", "message"]));
      }
      const outcome = monitoringCheckoutOutcome(payload);
      setMonitoringCheckoutStatus(outcome.status === "redirecting" ? "success" : outcome.status);
      setMonitoringCheckoutMessage(outcome.message);
      if (outcome.checkoutUrl) {
        window.location.href = outcome.checkoutUrl;
      }
    } catch (error) {
      const outcome = monitoringCheckoutErrorOutcome(error);
      setMonitoringCheckoutStatus(outcome.status);
      setMonitoringCheckoutMessage(outcome.message);
    }
  }

  async function startAgencyCheckout(confirm = false) {
    setAgencyCheckoutStatus("submitting");
    setAgencyCheckoutMessage("");
    try {
      const { response, payload } = await apiRequest("/api/beta/agency-checkout", {
        method: "POST",
        credentials: "include",
        headers: { accept: "application/json" },
        body: { interval: interval("agency_workspace"), ...(confirm ? { confirm: true } : {}) }
      });
      if (!response.ok)
        throw new Error(apiErrorMessage(payload, "Agency Workspace checkout is unavailable.", ["error"]));
      if (payload.mode === "upgrade_preview") {
        setAgencyUpgrade(payload.upgrade || {});
        setAgencyCheckoutStatus("idle");
        return;
      }
      setAgencyUpgrade(null);
      setAgencyCheckoutStatus("success");
      setAgencyCheckoutMessage(payload.message || "");
      if (payload.checkoutUrl) window.location.href = payload.checkoutUrl;
      else if (payload.mode === "upgraded") window.location.href = "/beta/billing?checkout=agency_workspace-return";
    } catch (error) {
      setAgencyCheckoutStatus("error");
      setAgencyCheckoutMessage(error.message);
    }
  }

  const monitoringActive = monitoring.status === "active";
  const checkoutNotice = checkoutReturnNotice(checkoutParam, planStateOf(billing));
  const planName = agencyActive ? "Agency" : monitoringActive ? "Pro" : billing?.teaser ? "No plan" : "Free beta";
  const renewsAt = (billing?.subscriptions || [])[0]?.currentPeriodEnd || "";
  const trialDays = Number(monitoring.trial?.days || 0);
  const trialEndsAt = monitoring.trial?.endsAt || "";
  const planText = agencyActive ? (
    <>
      Agency Workspace is on. Every report is unlocked, with client links and white-label reports.
      {trialEndsAt && <> Your free trial ends {formatDate(trialEndsAt)}. Cancel before then and you pay nothing.</>}
    </>
  ) : monitoringActive ? (
    <>
      Pro is on. Every report is unlocked and your verified sites are rerun every week.
      {trialEndsAt ? (
        <> Your free trial ends {formatDate(trialEndsAt)}. Cancel before then and you pay nothing.</>
      ) : renewsAt && !billing?.manageBilling ? (
        <> Renews {formatDate(renewsAt)}.</>
      ) : (
        ""
      )}
    </>
  ) : billing?.teaser ? (
    "You can run audits and see what they find. Get Pro to unlock every report, or buy a Fix Pack for one report."
  ) : (
    "Audits and weekly checks for verified sites are free during the beta. You pay only if you buy a Fix Pack."
  );
  return (
    <div className={newLook ? "app-page nl-page settings-page" : "app-page settings-page"}>
      <PageHeader title="Settings" />
      {checkoutNotice && <StatusMessage tone={checkoutNotice.tone}>{checkoutNotice.text}</StatusMessage>}
      <SettingsTabs tab={tab} />
      <div
        className="settings-panel"
        id="settings-panel"
        role="tabpanel"
        aria-label={SETTINGS_TABS.find(([key]) => key === tab)[1]}
      >
        {tab === "billing" && billingQuery.isError && (
          <LoadError
            message={billingQuery.error?.message || "Billing details didn’t load. Try again."}
            onRetry={() => billingQuery.refetch()}
          />
        )}
        {tab === "billing" && billingQuery.isPending && (
          <section className="app-card" aria-label="Loading billing">
            <SkeletonRows rows={4} label="Loading billing" />
          </section>
        )}
        {tab === "billing" && billing && (
          <>
            <section className="app-card" aria-labelledby="plan-title">
              <div className="app-card-head">
                <h2 id="plan-title">
                  Your plan <HelpLink article="plans" label="Plans" />
                </h2>
                {!newLook && <Badge tone={monitoringActive || agencyActive ? "good" : "info"}>{planName}</Badge>}
              </div>
              {newLook && billing.manageBilling && (monitoringActive || agencyActive) ? (
                <Suspense fallback={null}>
                  <PlanCard
                    manage={<ManageBillingButton compact />}
                    note="Your card, billing details and invoices are on the secure Dodo Payments page."
                    trialEndsAt={trialEndsAt}
                  />
                </Suspense>
              ) : newLook ? (
                <div className="plan-card">
                  <div className="plan-card-top">
                    <strong>{planName}</strong>
                  </div>
                  <p className="plan-card-state">{planText}</p>
                  <div className="plan-card-actions">
                    <a className="app-button-secondary" href="/pricing#plans">
                      Compare plans
                    </a>
                    {billing.manageBilling && <ManageBillingButton compact />}
                  </div>
                  {billing.manageBilling && (
                    <p className="plan-card-note">Receipts for past payments are on the secure Dodo Payments page.</p>
                  )}
                </div>
              ) : (
                <>
                  <p className="app-card-text">{planText}</p>
                  {billing.manageBilling && (
                    <Suspense fallback={null}>
                      <PlanLifecycle />
                    </Suspense>
                  )}
                  {billing.manageBilling && <ManageBillingButton />}
                </>
              )}
              {monitoring.checkoutReady && !monitoringActive && !agencyActive && (
                <div>
                  {annualReady.proof_monitoring && (
                    <YearlyToggle annual={annualFor("proof_monitoring")} checked={yearly} onChange={setYearly} />
                  )}
                  <button
                    className="app-button"
                    disabled={monitoringDisabled}
                    onClick={startMonitoringCheckout}
                    type="button"
                  >
                    {monitoringCheckoutStatus === "submitting"
                      ? "Opening checkout…"
                      : trialDays
                        ? `Start ${trialDays}-day free trial`
                        : "Get Pro"}
                  </button>
                  <StatusMessage tone={monitoringCheckoutStatus}>{monitoringCheckoutMessage}</StatusMessage>
                  {trialDays > 0 && (
                    <TrialTimeline
                      cadence={monitoring.trial?.cadence}
                      days={trialDays}
                      price={monitoring.trial?.price}
                      shopify={monitoring.trial?.provider === "shopify"}
                    />
                  )}
                  <p className="app-footnote">{monitoring.message || monitoringOffer.description}</p>
                </div>
              )}
            </section>

            {(agencyOffer?.checkoutLive || agencyActive) && (
              <section className="app-card" aria-labelledby="agency-title">
                <div className="app-card-head">
                  <h2 id="agency-title">
                    Agency Workspace <HelpLink article="agency-white-label" label="Agency white label" />
                  </h2>
                  {agencyActive && <Badge tone="good">Active</Badge>}
                </div>
                <p className="app-card-text">{agencyOffer.description}</p>
                {!agencyActive && (
                  <div>
                    {annualReady.agency_workspace && !agencyUpgrade && (
                      <YearlyToggle annual={annualFor("agency_workspace")} checked={yearly} onChange={setYearly} />
                    )}
                    {agencyUpgrade ? (
                      <UpgradeConfirm
                        upgrade={agencyUpgrade}
                        busy={agencyCheckoutStatus === "submitting"}
                        onConfirm={() => startAgencyCheckout(true)}
                        onCancel={() => setAgencyUpgrade(null)}
                      />
                    ) : (
                      <button
                        className={monitoringActive ? "app-button" : "app-button-secondary"}
                        disabled={agencyCheckoutStatus === "submitting"}
                        onClick={() => startAgencyCheckout()}
                        type="button"
                      >
                        {agencyCheckoutStatus === "submitting"
                          ? "Checking…"
                          : monitoringActive
                            ? "Upgrade to Agency"
                            : "Start Agency Workspace"}
                      </button>
                    )}
                    <StatusMessage tone={agencyCheckoutStatus}>{agencyCheckoutMessage}</StatusMessage>
                    {!agencyUpgrade && (
                      <p className="app-footnote">
                        {monitoringActive
                          ? "You see the exact amount and confirm before anything is charged."
                          : "You see the price on the Dodo checkout before you pay."}
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}

            <Suspense fallback={null}>
              <BillingExtras checkoutReturn={new URLSearchParams(window.location.search).get("checkout") || ""} />
            </Suspense>

            {billing.referral && <ReferralCard referral={billing.referral} />}

            <section className="app-card" aria-labelledby="requests-title">
              <div className="app-card-head">
                <h2 id="requests-title">Fix Packs</h2>
                {!requests.length && !pricingUnavailable && <strong className="billing-price">{priceLabel}</strong>}
              </div>
              {requests.length ? (
                <ul className="site-list">
                  {requests.map((request) => {
                    const readiness = request.deliveryReadiness || {};
                    const facts = [
                      request.issueCount > 0 &&
                        `${request.issueCount} ${request.issueCount === 1 ? "problem" : "problems"}`,
                      request.score !== null && request.score !== undefined && `score ${request.score}`,
                      request.paidAt && `Paid ${newLook ? shortDate(request.paidAt) : formatDay(request.paidAt)}`,
                      request.dueAt && `Due ${formatDay(request.dueAt)}`,
                      request.nextUpdateAt && `Next update ${formatDay(request.nextUpdateAt)}`,
                      request.deliveredAt && `Delivered ${formatDay(request.deliveredAt)}`
                    ].filter(Boolean);
                    const waiting = readiness.status && readiness.status !== "delivered" && !readiness.readyForDelivery;
                    const preparing = newLook && request.status !== "delivered" && !request.deliveryUrl;
                    return (
                      <li className="site-row" key={request.id}>
                        <div className="site-row-main">
                          <div className="site-row-title">
                            <h3>{request.targetHost || request.targetUrl}</h3>
                            <Badge tone={request.status === "delivered" ? "good" : "info"}>
                              {preparing ? "Preparing your files" : request.statusLabel || statusLabel(request.status)}
                            </Badge>
                          </div>
                          {facts.length > 0 && <p>{facts.join(" · ")}</p>}
                          {readiness.status && !preparing && (
                            <p className="site-row-note">
                              {waiting ? (
                                <>
                                  <strong>Not ready yet.</strong> We’re preparing your fix files and the rerun report.
                                </>
                              ) : (
                                <>
                                  <strong>{deliveryReadinessLabel(readiness)}.</strong>{" "}
                                  {deliveryReadinessText(readiness)}
                                </>
                              )}
                            </p>
                          )}
                        </div>
                        <div className="site-row-actions">
                          {request.reportPath && (
                            <Link className="app-button-secondary" to={request.reportPath}>
                              Open report
                            </Link>
                          )}
                          {request.briefPath && !preparing && (
                            <DownloadLink className="app-button-secondary" href={request.briefPath}>
                              Download brief
                            </DownloadLink>
                          )}
                          {request.deliveryUrl && (
                            <a className="app-button" href={request.deliveryUrl} target="_blank" rel="noreferrer">
                              Open delivery
                            </a>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="app-card-text">
                  One guided repair pass on a report’s problems, plus a rerun to check the fixes. One payment per
                  report, bought from its Problems tab, and you see the final price first.
                </p>
              )}
            </section>

            <section className="app-card" aria-labelledby="payments-title">
              <div className="app-card-head">
                <h2 id="payments-title">
                  Payment history <HelpLink article="billing" label="Billing" />
                </h2>
              </div>
              {payments.length ? (
                <div className="app-table" role="table" aria-label="Payments">
                  <div className="app-table-row app-table-headrow app-table-row-payments" role="row">
                    <span role="columnheader">Date</span>
                    <span role="columnheader">Description</span>
                    <span role="columnheader">Amount</span>
                    <span role="columnheader">Type</span>
                  </div>
                  {payments.map((payment) => {
                    const date = payment.disputedAt || payment.refundedAt || payment.paidAt;
                    const description = newLook
                      ? [NEW_LOOK_PAYMENT_KINDS[payment.type] || "Fix Pack", payment.targetHost]
                          .filter(Boolean)
                          .join(", ")
                      : [payment.targetHost, payment.displayReference].filter(Boolean).join(" · ");
                    return (
                      <div
                        className="app-table-row app-table-row-payments"
                        role="row"
                        key={`${payment.id}-${payment.type}`}
                      >
                        <span role="cell" className="app-table-muted">
                          {date ? (newLook ? shortDate(date) : formatDay(date)) : "–"}
                        </span>
                        <span role="cell" className="app-table-primary">
                          {payment.reportPath ? (
                            <Link to={payment.reportPath}>{description || "Payment"}</Link>
                          ) : (
                            description || payment.statusLabel || "Payment"
                          )}
                        </span>
                        <span role="cell">
                          {payment.displayRefundAmount ? (
                            <>−{payment.displayRefundAmount}</>
                          ) : (
                            payment.displayAmount || "–"
                          )}
                        </span>
                        <span role="cell">
                          <Badge tone={PAYMENT_TONES[payment.type] || "neutral"}>
                            {paymentTypeLabel(payment.type)}
                          </Badge>
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState icon="receipt">No payments yet.</EmptyState>
              )}
            </section>
          </>
        )}
        <Suspense fallback={<SkeletonRows rows={2} label="Loading settings" />}>
          {tab === "general" && <SignInEmailCard email={billing?.owner?.email || ownerEmail} />}
          {tab === "general" && newLook && (
            <>
              <AppearanceCard />
              <RegionalSettingsCard />
            </>
          )}
          {tab === "notifications" && (
            <>
              <EmailUpdatesCard />
              <PushCard />
            </>
          )}
          {tab === "team" && (
            <>
              <TeamSettings />
              <section className="app-card" aria-labelledby="team-sign-in-heading">
                <TeamSignInPanel />
              </section>
              <SsoCard />
            </>
          )}
          {tab === "security" && (
            <>
              <SecurityCard onSignedOut={onSignedOut} />
              <ActivityCard />
            </>
          )}
          {tab === "appearance" && (
            <>
              <AppearanceCard />
              <RegionalSettingsCard />
            </>
          )}
          {tab === "privacy" && <PrivacyTab ownerEmail={ownerEmail} onDeleted={onAccountDeleted} />}
        </Suspense>
      </div>
    </div>
  );
}
