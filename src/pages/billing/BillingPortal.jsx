import { useMutation, useQuery } from "@tanstack/react-query";
import HeardAbout from "../../components/HeardAbout.jsx";
import { heardAboutQuery } from "../../lib/heard-about-query.js";
import { billingExtrasQuery } from "../../lib/billing-extras-query.js";
import { planPaymentsQuery } from "../../lib/plan-payments-query.js";
import { useSettingsTabPending } from "../../lib/settings-tab-queries.js";
import BillingExtras from "./BillingExtras.jsx";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { newLookOn, useNewLook, wholePrice } from "../../lib/new-look.js";
import { shortDate } from "../../lib/look-date.js";
import { Link } from "../../lib/router.jsx";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import { SETTINGS_TABS, settingsSkeletonCards, settingsTabFromPath, settingsTabPath } from "./settings-tabs.js";
import { EmailUpdatesCard } from "../beta/EmailUpdatesCard.jsx";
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
import { ghostCard } from "../../lib/ghost-card.js";
import { Badge, CardSkeletons, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatDay } from "../../lib/format.js";
import { checkoutReturnNotice, statusLabel } from "../../lib/labels.js";
import { awaitingFirstAnswer, queryKeys } from "../../lib/queries.js";
import { deleteOwnAccount, fetchBillingSummary, fetchPublicPlans, requestEmailChange } from "../../lib/requests.js";
import { HelpLink } from "../../components/HelpLink.jsx";
import { DownloadLink } from "../../components/DownloadLink.jsx";
import { SettingsHint } from "./SettingsHint.jsx";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { PaymentHistory, wholeDollars } from "./PaymentHistory.jsx";
import { CANCEL_CLICKS, trialReminderDay } from "../../../shared/trial-timeline.js";
import { chosenPlan } from "../../../shared/public-check/check-handoff.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { focusIfLost } from "../../lib/focus-revealed.js";

const loadSecurityCard = () => import("./SecurityCard.jsx");
const SecurityCard = lazy(loadSecurityCard);
const loadActivityCard = () => import("./ActivityCard.jsx");
const ActivityCard = lazy(loadActivityCard);
const loadRecoveryContactCard = () => import("./RecoveryContactCard.jsx");
const RecoveryContactCard = lazy(loadRecoveryContactCard);
const RegionalSettingsCard = lazy(() => import("./RegionalSettingsCard.jsx"));
const AppearanceCard = lazy(() => import("./AppearanceCard.jsx"));
const loadSearchTermSharingCard = () => import("./SearchTermSharingCard.jsx");
const SearchTermSharingCard = lazy(loadSearchTermSharingCard);
const TeamSettings = lazy(() => import("./TeamSettings.jsx"));
const TeamSignInPanel = lazy(() => import("./TeamSignInPanel.jsx"));
const loadPushCard = () => import("../beta/PushCard.jsx");
const PushCard = lazy(loadPushCard);
const SsoCard = lazy(() => import("../beta/SsoCard.jsx").then((module) => ({ default: module.SsoCard })));

const PlanLifecycle = lazy(() => import("./PlanLifecycle.jsx").then((module) => ({ default: module.PlanLifecycle })));
const PlanCard = lazy(() => import("./PlanLifecycle.jsx").then((module) => ({ default: module.PlanCard })));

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
      <BusyButton
        className="app-button-secondary"
        disabled={open.isPending || open.isSuccess}
        onClick={() => open.mutate()}
        type="button"
      >
        {open.isPending || open.isSuccess ? "Opening billing…" : "Manage billing"}
      </BusyButton>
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
  const [code, setCode] = useState("");
  const [codeFor, setCodeFor] = useState("");
  const checks = useFieldErrors();
  const change = useMutation({
    mutationFn: requestEmailChange,
    onSuccess: (data) => setCodeFor(data?.step === "code" ? String(data.newEmail || "") : ""),
    onError: (error, request) => {
      if (isFieldError(error)) checks.setError(request.code ? "email-change-code" : "new-sign-in-email", error.message);
    }
  });
  const typed = newEmail.trim();
  const askingCode = Boolean(codeFor) && codeFor === typed.toLowerCase();
  const continueButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const codeField = useFocusResult(askingCode, continueButton);
  return (
    <section className="app-card" aria-labelledby="sign-in-email-title">
      <div className="app-card-head">
        <div>
          <div className="settings-title-row">
            <h2 id="sign-in-email-title">Sign-in email</h2>
            <SettingsHint label="What happens when you change it">
              Your reports, sites, plan, teammates and connections move with you. First we send a code to your current
              address, then a link to the new one. Nothing changes until you open it, and your current address can
              cancel it for 3 days.
            </SettingsHint>
          </div>
          <p className="app-card-subtle">
            You sign in as{" "}
            {email ? (
              <strong>{email}</strong>
            ) : (
              <span aria-label="Loading your email" className="nl-loading-bar settings-email-pending" role="status" />
            )}
            {email ? "." : null}
          </p>
        </div>
      </div>
      <form
        {...checks.formProps}
        className="developer-webhook-form settings-email-form"
        onSubmit={checks.guard((event) => {
          event.preventDefault();
          if (!typed) return;
          if (askingCode && code.trim()) change.mutate({ newEmail: typed, code: code.trim() });
          else change.mutate({ newEmail: typed });
        })}
      >
        <label htmlFor="new-sign-in-email">New email</label>
        <div className="audit-row">
          <div className="audit-field">
            <input
              {...checks.fieldProps("new-sign-in-email", "New email")}
              autoCapitalize="none"
              autoComplete="email"
              inputMode="email"
              onChange={(event) => {
                setNewEmail(event.target.value);
                setCode("");
              }}
              required
              spellCheck={false}
              type="email"
              value={newEmail}
            />
            {checks.errorFor("new-sign-in-email")}
          </div>
          {!askingCode && (
            <BusyButton className="app-button-secondary" disabled={change.isPending} ref={continueButton} type="submit">
              {change.isPending ? "Sending…" : "Continue"}
            </BusyButton>
          )}
        </div>
        {askingCode && (
          <>
            <label htmlFor="email-change-code">Code sent to {email}</label>
            <div className="audit-row">
              <div className="audit-field">
                <input
                  {...checks.fieldProps("email-change-code", "Code")}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={7}
                  onChange={(event) => setCode(event.target.value)}
                  ref={codeField}
                  required
                  value={code}
                />
                {checks.errorFor("email-change-code")}
              </div>
              <BusyButton className="app-button-secondary" disabled={change.isPending} type="submit">
                {change.isPending ? "Checking…" : "Send confirmation link"}
              </BusyButton>
              <BusyButton
                className="text-button"
                disabled={change.isPending}
                onClick={() => change.mutate({ newEmail: typed })}
                type="button"
              >
                Send a new code
              </BusyButton>
            </div>
          </>
        )}
      </form>
      {change.isError && !isFieldError(change.error) && (
        <StatusMessage tone="error">{change.error.message}</StatusMessage>
      )}
      {change.isSuccess && <StatusMessage tone="success">{change.data?.message}</StatusMessage>}
    </section>
  );
}

function DeleteAccountCard({ ownerEmail, onDeleted }) {
  const checks = useFieldErrors();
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
        {...checks.formProps}
        className="developer-webhook-form"
        onSubmit={checks.guard((event) => {
          event.preventDefault();
          if (matches) remove.mutate(confirmEmail.trim());
        })}
      >
        <label htmlFor="delete-account-email">Type your email to confirm</label>
        <div className="audit-row">
          <input
            {...checks.fieldProps("delete-account-email", "Email")}
            autoCapitalize="none"
            autoComplete="off"
            inputMode="email"
            onChange={(event) => setConfirmEmail(event.target.value)}
            spellCheck={false}
            type="email"
            value={confirmEmail}
          />
          <BusyButton className="danger-button" disabled={!matches || remove.isPending} type="submit">
            {remove.isPending ? "Deleting…" : "Delete account"}
          </BusyButton>
        </div>
        {checks.errorFor("delete-account-email")}
      </form>
      {remove.isError && <StatusMessage tone="error">{remove.error.message}</StatusMessage>}
    </section>
  );
}

/** @param {{ ghost?: boolean }} props */
function DownloadDataRow({ ghost = false }) {
  return (
    <div className="email-updates-row">
      <div>
        <h3 id={ghost ? undefined : "download-data-title"}>Download my data</h3>
        <p className="app-card-subtle">One JSON file with every record stored under your email.</p>
      </div>
      <DownloadLink className="app-button-secondary" href="/api/account/export">
        Download
      </DownloadLink>
    </div>
  );
}

/** @param {{ ownerEmail: string, onDeleted: () => void, ghost?: boolean }} props */
function DeleteAccountRow({ ownerEmail, onDeleted, ghost = false }) {
  const checks = useFieldErrors();
  const dialogRef = useRef(/** @type {HTMLDialogElement | null} */ (null));
  const emailRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [confirmEmail, setConfirmEmail] = useState("");
  const remove = useMutation({ mutationFn: deleteOwnAccount, onSuccess: onDeleted });
  const typed = confirmEmail.trim().toLowerCase();
  const matches = Boolean(typed) && typed === String(ownerEmail || "").toLowerCase();
  function open() {
    dialogRef.current?.showModal();
    emailRef.current?.focus();
  }
  function close() {
    dialogRef.current?.close();
    setConfirmEmail("");
    remove.reset();
  }
  return (
    <>
      <div className="email-updates-row">
        <div>
          <h3 id={ghost ? undefined : "delete-account-title"}>Delete account</h3>
          <p className="app-card-subtle">
            Cancels any paid plan and deletes your reports, sites and settings. This can’t be undone.
          </p>
        </div>
        <button className="danger-button" onClick={open} type="button">
          Delete account
        </button>
      </div>
      {!ghost && (
        <dialog
          aria-labelledby="delete-account-dialog-title"
          className="settings-dialog"
          onClose={close}
          ref={dialogRef}
        >
          <form
            {...checks.formProps}
            onSubmit={checks.guard((event) => {
              event.preventDefault();
              if (matches) remove.mutate(confirmEmail.trim());
            })}
          >
            <h2 id="delete-account-dialog-title">Delete your account?</h2>
            <p>
              Any paid plan is cancelled at once, paused or not, so you’re never charged again. Then your reports,
              sites, checks, alerts, API keys, settings and sign-in are deleted right away.
            </p>
            <p>
              Payment records we must keep for accounting and tax stay, with your email, site and notes removed. This
              can’t be undone, so <DownloadLink href="/api/account/export">download your data</DownloadLink> first if
              you want a copy.
            </p>
            <label htmlFor="delete-account-email">Type your email to confirm</label>
            <input
              {...checks.fieldProps("delete-account-email", "Email")}
              autoCapitalize="none"
              autoComplete="off"
              inputMode="email"
              onChange={(event) => setConfirmEmail(event.target.value)}
              ref={emailRef}
              spellCheck={false}
              type="email"
              value={confirmEmail}
            />
            {checks.errorFor("delete-account-email")}
            {remove.isError && <StatusMessage tone="error">{remove.error.message}</StatusMessage>}
            <div className="settings-dialog-actions">
              <button className="app-button-secondary" onClick={close} type="button">
                Cancel
              </button>
              <BusyButton className="danger-button" disabled={!matches || remove.isPending} type="submit">
                {remove.isPending ? "Deleting…" : "Delete account"}
              </BusyButton>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}

/** @param {{ ownerEmail?: string, onDeleted?: () => void, ghost?: boolean }} props `ghost` draws the card as its own
 * loading shape */
function PrivacyTab({ ownerEmail = "", onDeleted = () => {}, ghost = false }) {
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
    <section {...ghostCard(ghost, "privacy-title")}>
      <div className="app-card-head">
        <div>
          <h2 id={ghost ? undefined : "privacy-title"}>Your data</h2>
          <p className="app-card-subtle">What we share, and how to take your data with you or delete it.</p>
        </div>
      </div>
      <SearchTermSharingCard asRow ghost={ghost} />
      <DownloadDataRow ghost={ghost} />
      <DeleteAccountRow ghost={ghost} ownerEmail={ownerEmail} onDeleted={onDeleted} />
    </section>
  );
}

function ReferralCard({ referral }) {
  const newLook = useNewLook();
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
          {`Give ${referral.percent}%, get ${referral.percent}%`} <HelpLink article="referrals" label="Referrals" />
        </h2>
      </div>
      <p className="app-card-text">
        {newLook
          ? `Share your link. Anyone who signs up with it gets ${referral.percent}% off their first fix pack. When they pay, your next fix pack or first month of Pro is ${referral.percent}% off too, applied at checkout with no code to enter.`
          : `Share your link. Anyone who signs up with it gets ${referral.percent}% off their first Fix Pack. When they pay, your next Fix Pack or first month of Pro is ${referral.percent}% off too, applied at checkout with no code to enter.`}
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
    <div
      aria-labelledby="upgrade-confirm-title"
      className="upgrade-confirm"
      ref={focusIfLost}
      role="group"
      tabIndex={-1}
    >
      <h3 id="upgrade-confirm-title">Upgrade Pro to Agency</h3>
      {upgrade.trial ? (
        <p className="app-card-text">
          Your free trial carries on with Agency. You pay nothing today.
          {next && (
            <>
              {" "}
              {`The first charge is ${upgrade.nextAmount} on ${formatDay(upgrade.nextBillingDate)}, unless you cancel before then.`}
            </>
          )}
        </p>
      ) : (
        <p className="app-card-text">
          You pay <strong>{upgrade.dueToday || "the prorated difference"}</strong> today for the rest of this billing
          period, charged to the card on your Pro plan.
          {next && <> {`Then ${upgrade.nextAmount} from ${formatDay(upgrade.nextBillingDate)}.`}</>}
        </p>
      )}
      <p className="app-footnote">If the payment fails you stay on Pro and nothing changes.</p>
      <div className="upgrade-confirm-actions">
        <BusyButton className="app-button" disabled={busy} onClick={onConfirm} type="button">
          {busy ? "Upgrading…" : upgrade.trial ? "Upgrade now" : "Pay and upgrade"}
        </BusyButton>
        <BusyButton className="app-button-secondary" disabled={busy} onClick={onCancel} type="button">
          Not now
        </BusyButton>
      </div>
    </div>
  );
}

function yearlyLine(annual) {
  if (!annual?.price) return "the yearly price is shown at checkout";
  const line = `${annual.price} a year${annual.perMonth ? `, ${annual.perMonth} a month` : ""}${annual.savePct ? `, ${annual.savePct}% less than monthly` : ""}`;
  return newLookOn() ? wholeDollars(line) : line;
}

function TrialTimeline({ days, price: rawPrice = "", cadence = "", shopify = false }) {
  const price = newLookOn() ? wholeDollars(rawPrice) : rawPrice;
  const yearly = /year/i.test(cadence || "");
  return (
    <>
      <ol aria-label="How the free trial works" className="trial-timeline">
        <li>
          <strong>Today</strong> Full Pro access. Nothing is charged.
        </li>
        <li>
          <strong>{`Day ${trialReminderDay(days)}`}</strong> We email you a reminder.
        </li>
        <li>
          <strong>{`Day ${days}`}</strong>{" "}
          {price ? (
            <>{yearly ? `${price} a year, unless you cancel.` : `${price} a month, unless you cancel.`}</>
          ) : (
            <>Pro continues at the price shown at checkout, unless you cancel.</>
          )}
        </li>
        <li>
          <strong>Any time</strong> {`Cancel in ${CANCEL_CLICKS} clicks under Billing.`}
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
      <input checked={checked} onChange={(event) => onChange(event.target.checked)} type="checkbox" />{" "}
      {`Pay yearly (${yearlyLine(annual)})`}
    </label>
  );
}

function SettingsTabs({ tab }) {
  const navigate = useNavigate();
  const newLook = useNewLook();
  const tabs = newLook ? SETTINGS_TABS.filter(([key]) => key !== "appearance") : SETTINGS_TABS;
  return (
    <div className="report-tabs settings-tabs" role="tablist" aria-label="Settings">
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

const TAB_CHUNKS = {
  security: [loadSecurityCard, loadRecoveryContactCard, loadActivityCard],
  notifications: [loadPushCard],
  privacy: [loadSearchTermSharingCard]
};

const TAB_SKELETONS = {
  security: { cards: settingsSkeletonCards("security"), label: "Loading security" },
  notifications: { cards: settingsSkeletonCards("notifications"), label: "Loading notifications" },
  privacy: { cards: settingsSkeletonCards("privacy"), label: "Loading privacy and data" }
};

/** @param {{ tab: string, newLook: boolean }} props */
function TabSkeleton({ tab, newLook }) {
  const { cards, label } = TAB_SKELETONS[tab];
  if (!newLook) return <SkeletonRows rows={2} label={label} />;
  return (
    <Suspense fallback={<CardSkeletons cards={cards} label={label} />}>
      <span aria-label={label} className="nl-visually-hidden" role="status" />
      {tab === "privacy" ? (
        <PrivacyTab ghost />
      ) : tab === "notifications" ? (
        <EmailUpdatesCard ghost />
      ) : (
        <>
          <SecurityCard ghost />
          <RecoveryContactCard ghost />
          <ActivityCard ghost />
        </>
      )}
    </Suspense>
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
  const heardQuery = useQuery({ ...heardAboutQuery, enabled: tab === "billing" });
  const extrasQuery = useQuery({ ...billingExtrasQuery, enabled: tab === "billing" });
  const planPayments = useQuery({ ...planPaymentsQuery, enabled: tab === "billing" });
  const cardDataPending = tab === "billing" && [heardQuery, extrasQuery, planPayments].some(awaitingFirstAnswer);
  const billing = cardDataPending ? null : billingQuery.data || null;
  const tabDataPending = useSettingsTabPending(tab);
  const tabSkeleton = TAB_SKELETONS[tab];
  useEffect(() => {
    for (const load of TAB_CHUNKS[tab] || []) load();
  }, [tab]);
  const [monitoringCheckoutStatus, setMonitoringCheckoutStatus] = useState("idle");
  const [monitoringCheckoutMessage, setMonitoringCheckoutMessage] = useState("");
  const [agencyCheckoutStatus, setAgencyCheckoutStatus] = useState("idle");
  const [agencyCheckoutMessage, setAgencyCheckoutMessage] = useState("");
  const [agencyUpgrade, setAgencyUpgrade] = useState(null);
  const upgradeOpener = useFocusWhenGone(Boolean(agencyUpgrade));
  const [chosen] = useState(() => chosenPlan(window.location.search));
  const [yearly, setYearly] = useState(chosen?.interval === "year");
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
        throw new Error(
          apiErrorMessage(payload, "The upgrade didn’t go through, and nothing was charged. Try again in a minute.", [
            "error"
          ])
        );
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
      {newLook
        ? "Every report is unlocked, with client links and white-label reports."
        : "Agency Workspace is on. Every report is unlocked, with client links and white-label reports."}
      {trialEndsAt && <> {`Your free trial ends ${formatDay(trialEndsAt)}. Cancel before then and you pay nothing.`}</>}
    </>
  ) : monitoringActive ? (
    <>
      Pro is on. Every report is unlocked and your verified sites are rerun every week.
      {trialEndsAt ? (
        <> {`Your free trial ends ${formatDay(trialEndsAt)}. Cancel before then and you pay nothing.`}</>
      ) : renewsAt && !billing?.manageBilling ? (
        <> {`Renews ${formatDay(renewsAt)}.`}</>
      ) : (
        ""
      )}
    </>
  ) : billing?.teaser ? (
    newLook ? (
      "You can run audits and see what they find. Get Pro to unlock every report, or buy a fix pack for one report."
    ) : (
      "You can run audits and see what they find. Get Pro to unlock every report, or buy a Fix Pack for one report."
    )
  ) : newLook ? (
    "Audits and weekly checks for verified sites are free during the beta. You pay only if you buy a fix pack."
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
          <LoadError error={billingQuery.error} what="your billing details" onRetry={() => billingQuery.refetch()} />
        )}
        {tab === "billing" &&
          (billingQuery.isPending || cardDataPending) &&
          (newLook ? (
            <CardSkeletons cards={[3, 2, 2, 2, 2]} label="Loading billing" />
          ) : (
            <section className="app-card" aria-label="Loading billing">
              <SkeletonRows rows={4} label="Loading billing" />
            </section>
          ))}
        {tab === "billing" && billing && (
          <>
            <section
              className={`app-card${chosen?.plan === "proof_monitoring" && !monitoringActive && !agencyActive ? " is-chosen-plan" : ""}`}
              aria-labelledby="plan-title"
            >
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
                    note="Your card and billing details are on the secure Dodo Payments page. Receipts are under Payment history."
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
                    <p className="plan-card-note">Receipts for past payments are under Payment history.</p>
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
                  <div className="plan-card-actions">
                    <a className="app-button-secondary" href="/pricing#plans">
                      Compare plans
                    </a>
                    {billing.manageBilling && <ManageBillingButton />}
                  </div>
                </>
              )}
              {!monitoringActive && !agencyActive && <HeardAbout on="checkout" />}
              {monitoring.checkoutReady && !monitoringActive && !agencyActive && (
                <div>
                  {annualReady.proof_monitoring && (
                    <YearlyToggle annual={annualFor("proof_monitoring")} checked={yearly} onChange={setYearly} />
                  )}
                  <BusyButton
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
                  </BusyButton>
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
              <section
                className={`app-card${chosen?.plan === "agency_workspace" && !agencyActive ? " is-chosen-plan" : ""}`}
                aria-labelledby="agency-title"
              >
                <div className="app-card-head">
                  <h2 id="agency-title">
                    {newLook && agencyActive ? "What your plan includes" : "Agency Workspace"}{" "}
                    <HelpLink article="agency-white-label" label="Agency white label" />
                  </h2>
                  {agencyActive && !newLook && <Badge tone="good">Active</Badge>}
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
                      <BusyButton
                        className={monitoringActive ? "app-button" : "app-button-secondary"}
                        disabled={agencyCheckoutStatus === "submitting"}
                        onClick={() => startAgencyCheckout()}
                        ref={upgradeOpener}
                        type="button"
                      >
                        {agencyCheckoutStatus === "submitting"
                          ? "Checking…"
                          : monitoringActive
                            ? "Upgrade to Agency"
                            : "Start Agency Workspace"}
                      </BusyButton>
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

            <BillingExtras checkoutReturn={new URLSearchParams(window.location.search).get("checkout") || ""} />

            {billing.referral && <ReferralCard referral={billing.referral} />}

            <section className="app-card" aria-labelledby="requests-title">
              <div className="app-card-head">
                <h2 id="requests-title">{newLook ? "Fix packs" : "Fix Packs"}</h2>
                {!requests.length && !pricingUnavailable && (
                  <strong className="billing-price">{newLook ? wholePrice(priceLabel) : priceLabel}</strong>
                )}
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
                    const paid = Boolean(request.paidAt);
                    const waiting =
                      paid && readiness.status && readiness.status !== "delivered" && !readiness.readyForDelivery;
                    const preparing = paid && newLook && request.status !== "delivered" && !request.deliveryUrl;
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
                          {paid && readiness.status && !preparing && (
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
                  report, bought from its To fix tab, and you see the final price first.
                </p>
              )}
            </section>

            <PaymentHistory newLook={newLook} payments={payments} />
          </>
        )}
        {tabSkeleton && tabDataPending && <TabSkeleton tab={tab} newLook={newLook} />}
        <Suspense
          fallback={
            tabSkeleton ? (
              <TabSkeleton tab={tab} newLook={newLook} />
            ) : (
              <SkeletonRows rows={2} label="Loading settings" />
            )
          }
        >
          {tab === "general" && <SignInEmailCard email={billing?.owner?.email || ownerEmail} />}
          {tab === "general" && newLook && (
            <>
              <AppearanceCard />
              <RegionalSettingsCard />
            </>
          )}
          {tab === "notifications" && !tabDataPending && (
            <>
              <EmailUpdatesCard />
              <PushCard />
            </>
          )}
          {tab === "team" && (
            <>
              <TeamSettings />
              <TeamSignInPanel />
              <SsoCard />
            </>
          )}
          {tab === "security" && !tabDataPending && (
            <>
              <SecurityCard onSignedOut={onSignedOut} />
              <RecoveryContactCard />
              <ActivityCard />
            </>
          )}
          {tab === "appearance" && (
            <>
              <AppearanceCard />
              <RegionalSettingsCard />
            </>
          )}
          {tab === "privacy" && !tabDataPending && <PrivacyTab ownerEmail={ownerEmail} onDeleted={onAccountDeleted} />}
        </Suspense>
      </div>
    </div>
  );
}
