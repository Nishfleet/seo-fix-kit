import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import StatusMessage from "../../StatusMessage.jsx";
import { useActionResult } from "../../lib/use-action-result.js";
import { reveal } from "../../lib/reveal.js";
import { safeHostnameLabel } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchClientTools } from "./client-tools.js";
import {
  saveReportBranding,
  createReportDomain,
  verifyReportDomain,
  revokeReportDomain,
  loadReportShares,
  createReportShare,
  revokeReportShare
} from "../../lib/requests.js";
import { EmptyState } from "../../components/AppStates.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";
import { colorContrast } from "../../../shared/email-layout.js";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { Link } from "../../lib/router.jsx";
import { settleField } from "../../lib/settle-field.js";

const NO_ITEMS = [];
const DEFAULT_LOGO = "/brand/mark.svg";
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const day = (value) => (value ? DAY.format(new Date(value)) : "");
const DEFAULT_BRANDING = {
  agencyName: "",
  logoUrl: "",
  brandColor: "#163f5f",
  accentColor: "#0f9f6e",
  customDomain: "",
  footerText: ""
};

export function ClientReportPanel({ report, view = "all", focusCreateLink = 0 }) {
  const queryClient = useQueryClient();
  const newLook = useNewLook();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const brandChecks = useFieldErrors();
  const domainChecks = useFieldErrors();
  const shareChecks = useFieldErrors();
  const toolsKey = queryKeys.clientTools(report.id);
  const tools = useQuery({
    queryKey: toolsKey,
    queryFn: () => fetchClientTools(report.id),
    enabled: Boolean(report.id)
  });
  const [brandingDraft, setBrandingDraft] = useState(null);
  const branding = brandingDraft || { ...DEFAULT_BRANDING, ...(tools.data?.branding || {}) };
  const shares = tools.data?.shares || NO_ITEMS;
  const domains = tools.data?.domains || NO_ITEMS;
  const brandingUnlocked = tools.data?.unlocked !== false;
  const domainsEnabled = tools.data?.domainsEnabled !== false;
  const [domainName, setDomainName] = useState("");
  const [typedClientName, setClientName] = useState(/** @type {string | null} */ (null));
  const clientName = typedClientName ?? (tools.data?.clientName || safeHostnameLabel(report.url));
  const [password, setPassword] = useState("");
  const [passwordHint, setPasswordHint] = useState("");
  const [expiresDays, setExpiresDays] = useState("");
  const [actionStatus, actionMessage, showResult] = useActionResult(view !== "all");
  const status =
    actionStatus !== "idle"
      ? actionStatus
      : tools.isLoading
        ? "loading"
        : tools.isError
          ? "error"
          : tools.isSuccess
            ? "success"
            : "idle";
  const createLinkRef = useRef(null);
  const domainField = useRef(null);
  const domainRemoval = useRemovalFocus(
    domains.map((domain) => domain.id),
    domainField
  );
  const [createdShareId, setCreatedShareId] = useState("");
  const [creating, setCreating] = useState(false);
  const createdListed = shares.some((share) => share.id === createdShareId);
  const newShareCopy = useFocusResult(createdListed ? createdShareId : "", createLinkRef);
  const shareRemoval = useRemovalFocus(
    shares.map((share) => share.id),
    createLinkRef
  );
  const focusedRequest = useRef(0);
  useEffect(() => {
    const button = createLinkRef.current;
    if (!focusCreateLink || focusCreateLink === focusedRequest.current || status === "loading" || !button) return;
    focusedRequest.current = focusCreateLink;
    reveal(button, "center");
    button.focus({ preventScroll: true });
  }, [focusCreateLink, status]);
  const message =
    actionMessage ||
    (tools.isLoading
      ? "Loading client links and branding…"
      : tools.isError
        ? tools.error?.message || "Client links and branding didn’t load. Reload the page to try again."
        : "");

  function updateTools(field, update) {
    queryClient.setQueryData(
      toolsKey,
      (/** @type {Record<string, any>} */ current = { branding: {}, shares: [], domains: [] }) => ({
        ...current,
        [field]: typeof update === "function" ? update(current[field] || []) : update
      })
    );
  }
  const setShares = (update) => updateTools("shares", update);
  const setDomains = (update) => updateTools("domains", update);
  function updateBranding(field, value) {
    setBrandingDraft((current) => ({ ...(current || branding), [field]: value }));
  }

  async function onBrandingSave(event) {
    event.preventDefault();
    showResult("loading", "Saving branding…");
    try {
      const payload = await saveReportBranding(branding);
      updateTools("branding", { ...branding, ...(payload.branding || {}) });
      setBrandingDraft(null);
      showResult("success", "Branding saved.");
    } catch (error) {
      showResult("error", error.message || "Branding didn’t save. Try again.");
    }
  }

  async function onShareCreate(event) {
    event.preventDefault();
    if (status === "loading") return;
    showResult("loading", "Creating client link…");
    setCreating(true);
    try {
      const payload = await createReportShare(report.id, {
        clientName,
        password,
        passwordHint,
        expiresDays: expiresDays ? Number(expiresDays) : 0
      });
      setShares((current) => [payload.share, ...current.filter((share) => share.id !== payload.share.id)]);
      settleField(setPassword, password, "");
      setCreatedShareId(payload.share.id);
      showResult("success", "Client link created.");
    } catch (error) {
      if (isFieldError(error) && error.payload?.field === "password") {
        showResult("idle", "");
        flushSync(() => setOptionsOpen(true));
        shareChecks.setError("client-password", error.message);
      } else showResult("error", error.message || "The client link wasn’t created. Try again.");
    } finally {
      setCreating(false);
    }
  }

  async function onShareRevoke(id) {
    showResult("loading", "Revoking client link…");
    try {
      await revokeReportShare(id);
      setShares((current) => current.filter((share) => share.id !== id));
      showResult("success", "Client link revoked.");
    } catch (error) {
      showResult("error", error.message || "The client link wasn’t revoked. Try again.");
    }
  }

  async function onDomainCreate(event) {
    event.preventDefault();
    showResult("loading", "Adding domain…");
    try {
      const payload = await createReportDomain(domainName);
      setDomains((current) => [payload.domain, ...current.filter((domain) => domain.id !== payload.domain.id)]);
      settleField(setDomainName, domainName, "");
      showResult("success", "Domain added. Add the DNS records shown, then click Verify.");
    } catch (error) {
      if (isFieldError(error) || (newLook && error.status === 409)) {
        showResult("idle", "");
        domainChecks.setError("report-domain", error.message);
      } else showResult("error", error.message || "The domain wasn’t added. Check it and try again.");
    }
  }

  async function onDomainVerify(id) {
    showResult("loading", "Checking DNS records…");
    try {
      const payload = await verifyReportDomain(id);
      setDomains((current) => [payload.domain, ...current.filter((domain) => domain.id !== payload.domain.id)]);
      showResult("success", "Domain verified.");
      const sharesPayload = await loadReportShares(report.id);
      setShares(sharesPayload.shares || []);
    } catch (error) {
      showResult(
        "error",
        error.message || "Domain not verified yet. DNS changes can take a few minutes. Try again shortly."
      );
    }
  }

  async function onDomainRevoke(id) {
    showResult("loading", "Removing domain…");
    try {
      await revokeReportDomain(id);
      setDomains((current) => current.filter((domain) => domain.id !== id));
      showResult("success", "Domain removed.");
      const sharesPayload = await loadReportShares(report.id);
      setShares(sharesPayload.shares || []);
    } catch (error) {
      showResult("error", error.message || "The domain wasn’t removed. Try again.");
    }
  }

  const lockedBrandingCard = (
    <div className="client-report-card client-report-locked">
      <div className="client-report-card-head">
        <strong>Your branding</strong>
      </div>
      <p>
        {domainsEnabled
          ? "Put your agency name, logo, colours and your own report domain on every client link and PDF. Comes with Agency Workspace."
          : "Put your agency name, logo and colours on every client link and PDF. Comes with Agency Workspace."}
      </p>
      <Link className="app-button-secondary" to="/beta/billing">
        Choose it under Billing
      </Link>
    </div>
  );
  const brandingCard = brandingUnlocked ? (
    <form {...brandChecks.formProps} className="client-report-card" onSubmit={brandChecks.guard(onBrandingSave)}>
      <div className="client-report-card-head">
        <strong>Branding</strong>
        <BusyButton className={view === "all" ? undefined : "app-button"} disabled={status === "loading"} type="submit">
          Save branding
        </BusyButton>
      </div>
      <label htmlFor="agency-name">Agency name</label>
      <input
        {...brandChecks.fieldProps("agency-name", "Agency name")}
        onChange={(event) => updateBranding("agencyName", event.target.value)}
        required
        value={branding.agencyName || ""}
      />
      {brandChecks.errorFor("agency-name")}
      <label htmlFor="logo-url">Logo URL</label>
      <input
        id="logo-url"
        inputMode="url"
        onChange={(event) => updateBranding("logoUrl", event.target.value)}
        placeholder="https://example.com/logo.png"
        type="text"
        value={branding.logoUrl === DEFAULT_LOGO ? "" : branding.logoUrl || ""}
      />
      <div className="color-row">
        <label htmlFor="brand-color">
          Brand color
          <input
            id="brand-color"
            onChange={(event) => updateBranding("brandColor", event.target.value)}
            type="color"
            value={branding.brandColor || "#163f5f"}
          />
        </label>
        <label htmlFor="accent-color">
          Accent color
          <input
            id="accent-color"
            onChange={(event) => updateBranding("accentColor", event.target.value)}
            type="color"
            value={branding.accentColor || "#0f9f6e"}
          />
        </label>
      </div>
      {/^#[0-9a-f]{6}$/i.test(branding.brandColor || "") && colorContrast(branding.brandColor, "#ffffff") < 3 ? (
        <p className="field-note" id="brand-color-note" role="status">
          This brand color is hard to read on white. Your audit widget will use dark text on its button and score so
          visitors can still read them.
        </p>
      ) : null}
      <label htmlFor="custom-domain">Display domain</label>
      <input
        id="custom-domain"
        onChange={(event) => updateBranding("customDomain", event.target.value)}
        placeholder="reports.example.com"
        value={branding.customDomain || ""}
      />
      <label htmlFor="footer-text">Footer text</label>
      <input
        id="footer-text"
        onChange={(event) => updateBranding("footerText", event.target.value)}
        value={branding.footerText || ""}
      />
    </form>
  ) : (
    lockedBrandingCard
  );
  const domainCard = brandingUnlocked ? (
    <form {...domainChecks.formProps} className="client-report-card" onSubmit={domainChecks.guard(onDomainCreate)}>
      <div className="client-report-card-head">
        <strong>Custom domain</strong>
        <BusyButton className={view === "all" ? undefined : "app-button"} disabled={status === "loading"} type="submit">
          Add domain
        </BusyButton>
      </div>
      <label htmlFor="report-domain">Report subdomain</label>
      <input
        {...domainChecks.fieldProps("report-domain", "Report subdomain")}
        onChange={(event) => setDomainName(event.target.value)}
        placeholder="reports.example.com"
        ref={domainField}
        required
        value={domainName}
      />
      {domainChecks.errorFor("report-domain")}
      <div className="domain-list">
        {domains.map((domain) => (
          <article className={`domain-row ${domain.status}`} key={domain.id}>
            <div>
              <strong>{domain.domain}</strong>
              <span>{domain.status === "verified" ? "Verified" : "Not verified yet"}</span>
              {domain.cnameTarget && <code>{`CNAME ${domain.cnameTarget}`}</code>}
              {domain.dnsName ? (
                <code>
                  {domain.dnsType || "TXT"} {domain.dnsName}
                  {" -> "}
                  {domain.dnsValue || domain.verificationToken}
                </code>
              ) : (
                <code>
                  {domain.verificationPath}
                  {" -> "}
                  {domain.verificationToken}
                </code>
              )}
              {domain.lastError && <small>{domain.lastError}</small>}
            </div>
            <div className="domain-actions">
              {domain.status !== "verified" && (
                <BusyButton
                  className="text-button accent-text"
                  disabled={status === "loading"}
                  onClick={() => onDomainVerify(domain.id)}
                  type="button"
                >
                  Verify
                </BusyButton>
              )}
              <ConfirmButton
                confirmLabel="Remove domain"
                disabled={status === "loading"}
                label="Remove"
                onConfirm={() => {
                  domainRemoval.removing(domain.id);
                  onDomainRevoke(domain.id);
                }}
                ref={domainRemoval.actionRef(domain.id)}
              />
            </div>
          </article>
        ))}
        {!domains.length && (
          <p className="quiet-note">No custom domain yet. Add a subdomain like reports.example.com.</p>
        )}
      </div>
    </form>
  ) : (
    lockedBrandingCard
  );
  const shareList = (
    <div className="client-share-list">
      {tools.data?.paused && (
        <StatusMessage tone="error">
          Your client links are paused because your plan no longer includes full reports. Clients who open them are
          asked to contact you for a new link. Renew your plan in Settings and the same links work again.
        </StatusMessage>
      )}
      {shares.map((share) => (
        <article className="client-share-row" key={share.id}>
          <div>
            <strong>{share.clientName || safeHostnameLabel(report.url)}</strong>
            <span>
              {share.passwordProtected ? "Password protected" : "No password"}
              {share.expiresAt ? <> {`· Expires ${day(share.expiresAt)}`}</> : ""}
              {share.lastViewedAt ? <> {`· Viewed ${day(share.lastViewedAt)}`}</> : ""}
            </span>
            <code>{share.shareUrl}</code>
          </div>
          <div className="client-share-actions">
            <CopyButton
              className="text-button accent-text"
              label="Copy link"
              ref={share.id === createdShareId ? newShareCopy : undefined}
              value={share.shareUrl}
            />
            <a className="text-button accent-text" href={share.sharePath} target="_blank" rel="noreferrer">
              Open
            </a>
            <a className="text-button accent-text" href={share.pdfPath || `${share.sharePath}.pdf`}>
              PDF
            </a>
            <ConfirmButton
              confirmLabel="Revoke link"
              disabled={status === "loading"}
              label="Revoke"
              onConfirm={() => {
                shareRemoval.removing(share.id);
                onShareRevoke(share.id);
              }}
              ref={shareRemoval.actionRef(share.id)}
            />
          </div>
        </article>
      ))}
      {!shares.length && <EmptyState art="report">No client links yet. Create one above.</EmptyState>}
    </div>
  );
  const sendForm = (
    <form {...shareChecks.formProps} className="share-nl-send-form" onSubmit={shareChecks.guard(onShareCreate)}>
      <div className="share-nl-send-row">
        <div>
          <label htmlFor="client-name">Client name</label>
          <input
            {...shareChecks.fieldProps("client-name", "Client name")}
            onChange={(event) => setClientName(event.target.value)}
            required
            value={clientName}
          />
          {shareChecks.errorFor("client-name")}
        </div>
        <BusyButton busy={status === "loading"} className="app-button" ref={createLinkRef} type="submit">
          {creating ? "Creating link…" : "Create link"}
        </BusyButton>
      </div>
      <details
        className="share-nl-options"
        onToggle={(event) => setOptionsOpen(event.currentTarget.open)}
        open={optionsOpen}
      >
        <summary>Options</summary>
        <div className="share-nl-options-body">
          <label htmlFor="client-password">Password</label>
          <input
            {...shareChecks.fieldProps("client-password", "Password")}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Optional"
            type="password"
            value={password}
          />
          {shareChecks.errorFor("client-password")}
          <label htmlFor="client-password-hint">Password hint</label>
          <input
            id="client-password-hint"
            onChange={(event) => setPasswordHint(event.target.value)}
            placeholder="Optional"
            value={passwordHint}
          />
          <label htmlFor="expires-days">Expires after (days)</label>
          <input
            id="expires-days"
            inputMode="numeric"
            min="1"
            max="180"
            onChange={(event) => setExpiresDays(event.target.value)}
            placeholder="Never"
            type="number"
            value={expiresDays}
          />
        </div>
      </details>
    </form>
  );
  if (view === "send")
    return (
      <div className="share-nl-send-body">
        <StatusMessage tone={status}>{message}</StatusMessage>
        {sendForm}
        {shareList}
      </div>
    );
  if (view === "branding" || view === "domain")
    return (
      <div className="share-nl-card">
        <StatusMessage tone={status}>{message}</StatusMessage>
        {view === "branding" ? brandingCard : domainCard}
      </div>
    );
  return (
    <section className="client-report-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">Client reports</p>
        <h2>
          Share this report with a client <HelpLink article="share-report" label="Share a report" />
        </h2>
        <p>
          {brandingUnlocked
            ? "Send a link or PDF with your own name, logo and colours."
            : "Send a link or PDF branded as SEO Fix Kit. Your own name, logo, colours and domain come with Agency Workspace."}
        </p>
        <StatusMessage tone={status}>{message}</StatusMessage>
      </div>
      <div className="client-report-grid">
        {brandingUnlocked ? (
          <>
            {brandingCard}
            {domainsEnabled && domainCard}
          </>
        ) : (
          brandingCard
        )}

        <form {...shareChecks.formProps} className="client-report-card" onSubmit={shareChecks.guard(onShareCreate)}>
          <div className="client-report-card-head">
            <strong>Client link</strong>
            <BusyButton busy={status === "loading"} ref={createLinkRef} type="submit">
              {creating ? "Creating link…" : "Create link"}
            </BusyButton>
          </div>
          <label htmlFor="client-name">Client name</label>
          <input
            {...shareChecks.fieldProps("client-name", "Client name")}
            onChange={(event) => setClientName(event.target.value)}
            required
            value={clientName}
          />
          {shareChecks.errorFor("client-name")}
          <label htmlFor="client-password">Password</label>
          <input
            {...shareChecks.fieldProps("client-password", "Password")}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Optional"
            type="password"
            value={password}
          />
          {shareChecks.errorFor("client-password")}
          <label htmlFor="client-password-hint">Password hint</label>
          <input
            id="client-password-hint"
            onChange={(event) => setPasswordHint(event.target.value)}
            placeholder="Optional"
            value={passwordHint}
          />
          <label htmlFor="expires-days">Expires after (days)</label>
          <input
            id="expires-days"
            inputMode="numeric"
            min="1"
            max="180"
            onChange={(event) => setExpiresDays(event.target.value)}
            placeholder="Never"
            type="number"
            value={expiresDays}
          />
        </form>
      </div>

      {shareList}
    </section>
  );
}
