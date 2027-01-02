import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import StatusMessage from "../../StatusMessage.jsx";
import { EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { formatDate } from "../../lib/format.js";
import { AuditWidgetCard } from "./AuditWidgetCard.jsx";
import { ApiKeysHead } from "./DeveloperShape.jsx";
import { DEVELOPER_TABS, developerTabFromPath } from "../../lib/developer-tabs.js";
import { IntegrationsShape } from "./IntegrationsCard.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { shortDate } from "../../lib/look-date.js";
import { rememberEmptyList, rememberedEmptyList } from "../../lib/report-shape.js";
import { GhostView } from "../../components/GhostView.jsx";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";
import { SettingsHint } from "../billing/SettingsHint.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { forCount } from "../../../shared/for-count.js";

const IntegrationsTab = lazy(() => import("./IntegrationsTab.jsx"));
const WebhookEventsEditor = lazy(() => import("./WebhookEvents.jsx"));
const WebhookEventName = lazy(() =>
  import("./WebhookEvents.jsx").then((module) => ({ default: module.WebhookEventName }))
);

const CHAT_CHANNELS = {
  slack: "Slack channel",
  teams: "Microsoft Teams channel",
  discord: "Discord channel",
  googlechat: "Google Chat space"
};

const SecretBox = ({ title, value, copyRef = undefined }) => (
  <div className="secret-box" role="status">
    <span>{title}</span>
    <code>{value}</code>
    <CopyButton className="app-button-secondary" ref={copyRef} value={value} />
  </div>
);

const API_KEY_LIMIT = 5;

function webhookEventsSummary(webhook) {
  if (webhook.eventsMode === "default") return "Default chat alerts, new ones included";
  if (webhook.eventsMode === "all") return "Every event, new ones included";
  const events = webhook.events || [];
  if (events.length !== 1) return `${events.length} chosen events`;
  return (
    <Suspense fallback={events[0]}>
      <WebhookEventName event={events[0]} />
    </Suspense>
  );
}

const units = (value) => Number(value || 0).toLocaleString("en-US");

function KeyCapCell({ busy, onSave, token }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const checks = useFieldErrors();
  const { opener, region, field } = useInPlaceForm(editing, setEditing);
  const used = units(token.unitsThisMonth);
  const capped = Number(token.monthlyLimit || 0) > 0;
  const nearLimit = capped && token.unitsThisMonth >= token.monthlyLimit * 0.9;

  if (editing) {
    return (
      <form
        {...checks.formProps}
        className="key-cap-form"
        ref={region}
        onSubmit={checks.guard(async (event) => {
          event.preventDefault();
          const limit = value.trim() === "" ? null : Math.max(0, Math.floor(Number(value)));
          if (await onSave(token.id, limit)) setEditing(false);
        })}
      >
        <label className="visually-hidden" htmlFor={`key-cap-${token.id}`}>
          Monthly API units for {token.label || "this key"}
        </label>
        <input
          {...checks.fieldProps(`key-cap-${token.id}`, "Monthly cap")}
          inputMode="numeric"
          min="0"
          onChange={(event) => setValue(event.target.value)}
          placeholder="No cap"
          ref={field}
          step="1"
          type="number"
          value={value}
          {...busyControl(busy)}
        />
        <BusyButton className="app-button-secondary" disabled={busy} type="submit">
          Save
        </BusyButton>
        <BusyButton className="key-cap-link" disabled={busy} onClick={() => setEditing(false)} type="button">
          Cancel
        </BusyButton>
        {checks.errorFor(`key-cap-${token.id}`)}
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
          <>{forCount(used, "1 unit", `${used} units`)}</>
        )}
      </span>
      <BusyButton
        className="key-cap-link"
        disabled={busy}
        onClick={() => {
          setValue(capped ? String(token.monthlyLimit) : "");
          setEditing(true);
        }}
        ref={opener}
        type="button"
      >
        {capped ? "Change cap" : "Set cap"}
      </BusyButton>
    </span>
  );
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
  const [wasEmpty] = useState(() => ({
    keys: rememberedEmptyList("api-keys"),
    webhooks: rememberedEmptyList("webhooks")
  }));
  useEffect(() => {
    if (!developerData) return;
    rememberEmptyList("api-keys", !developerData.tokens?.length);
    rememberEmptyList("webhooks", !developerData.webhooks?.length);
  }, [developerData]);
  const noKeys = (
    <EmptyState art="key" icon="lock">
      No API keys yet. Create one to run audits from your own code.
    </EmptyState>
  );
  const noWebhooks = (
    <EmptyState art="webhook" icon="plug">
      No alerts yet. Add a Slack, Teams, Discord or Google Chat webhook URL above to get alerts in a channel.
    </EmptyState>
  );
  const {
    opener: createButton,
    openerProps: createButtonProps,
    field: keyNameField,
    region: keyForm
  } = useInPlaceForm(creating, setCreating);
  const webhookChecks = useFieldErrors();
  const tokens = developerData?.tokens || [];
  const keyRemoval = useRemovalFocus(
    tokens.map((token) => token.id),
    createButton
  );
  const [keyExpiry, setKeyExpiry] = useState("365");
  const [keyAccess, setKeyAccess] = useState("read_write");
  const [keyCmsWrite, setKeyCmsWrite] = useState(false);
  const [keyName, setKeyName] = useState("");
  const now = new Date().toISOString();
  const expired = (token) => Boolean(token.expiresAt) && token.expiresAt <= now;
  const liveKeys = tokens.filter((token) => !expired(token)).length;
  const webhooks = developerData?.webhooks || [];
  const webhooksTitle = useRef(null);
  const webhookRemoval = useRemovalFocus(
    webhooks.map((webhook) => webhook.id),
    webhooksTitle
  );
  const busy = developerStatus === "loading";
  const [pressed, setPressed] = useState({ tab: "", key: "" });
  const press = (key) => setPressed({ tab, key });
  const answersBeside = pressed.tab === tab && !(developerStatus === "success" && pressed.key.startsWith("gone:"));
  const answerAt = (...keys) =>
    answersBeside && !keyBannerSaysIt && !secretSaysIt && keys.includes(pressed.key) ? (
      <StatusMessage tone={developerStatus}>{developerMessage}</StatusMessage>
    ) : null;
  const [editingHook, setEditingHook] = useState("");
  const hookOpener = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const closeHookEditor = () => {
    setEditingHook("");
    hookOpener.current?.focus();
  };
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

  const tabNeedsSummary = tab === "keys" || tab === "webhooks";
  if (loadError && !developerData && tabNeedsSummary)
    return (
      <>
        <DeveloperTabs tab={tab} />
        <LoadError message={loadError} onRetry={onRetry} />
      </>
    );

  return (
    <>
      <DeveloperTabs tab={tab} />
      {loadError && tabNeedsSummary && <LoadError message={loadError} onRetry={onRetry} />}
      {!answersBeside && !secretSaysIt && !keyBannerSaysIt && (
        <StatusMessage tone={developerStatus}>{developerMessage}</StatusMessage>
      )}
      <div
        className="settings-panel"
        id="developers-panel"
        role="tabpanel"
        aria-label={DEVELOPER_TABS.find(([key]) => key === tab)[1]}
      >
        {tab === "widget" && <AuditWidgetCard />}
        {tab === "integrations" && (
          <Suspense
            fallback={
              newLook ? (
                <IntegrationsShape label="Loading integrations" />
              ) : (
                <SkeletonRows rows={2} label="Loading integrations" />
              )
            }
          >
            <IntegrationsTab />
          </Suspense>
        )}
        {tab === "docs" && <QuickStart code={quickStart} />}
        {tab === "keys" && (
          <section className="app-card" aria-labelledby="api-keys-title">
            <ApiKeysHead />
            <div className="developer-key-bar">
              <span className="app-progress-label">{loading ? "" : `${liveKeys} of ${API_KEY_LIMIT} keys`}</span>
              {!creating && (
                <BusyButton
                  {...createButtonProps}
                  busy={busy}
                  className="app-button"
                  disabled={loading || liveKeys >= API_KEY_LIMIT}
                  onClick={() => setCreating(true)}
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
                  press("key:new");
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
                  id="api-key-name"
                  maxLength={80}
                  onChange={(event) => setKeyName(event.target.value)}
                  placeholder="Like Zapier or Staging site"
                  ref={keyNameField}
                  type="text"
                  value={keyName}
                  {...busyControl(busy || loading)}
                />
                <label htmlFor="api-key-access">Access</label>
                <select
                  id="api-key-access"
                  onChange={(event) => setKeyAccess(event.target.value)}
                  value={keyAccess}
                  {...busyControl(busy || loading)}
                >
                  <option value="read_write">Read and write</option>
                  <option value="read_only">Read only (can never apply fixes or change anything)</option>
                </select>
                {keyAccess === "read_write" && (
                  <label className="checkbox-row" htmlFor="api-key-cms-write">
                    <input
                      checked={keyCmsWrite}
                      id="api-key-cms-write"
                      onChange={(event) => setKeyCmsWrite(event.target.checked)}
                      type="checkbox"
                      {...busyControl(busy || loading)}
                    />{" "}
                    Can change connected sites (cms:write): apply and undo fixes and redirects in your CMS. Leave it off
                    for keys you paste into WordPress, Google Docs or anywhere shared.
                  </label>
                )}
                <label htmlFor="api-key-expiry">Expires</label>
                <select
                  id="api-key-expiry"
                  onChange={(event) => setKeyExpiry(event.target.value)}
                  value={keyExpiry}
                  {...busyControl(busy || loading)}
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
            {answerAt("key:new")}
            {apiTokenSecret && <SecretBox copyRef={newKeyCopy} title={keyBannerText} value={apiTokenSecret} />}
            {loading ? (
              newLook && wasEmpty.keys ? (
                <GhostView label="Loading API keys">{noKeys}</GhostView>
              ) : (
                <SkeletonRows rows={2} label="Loading API keys" />
              )
            ) : tokens.length ? (
              <div className="api-keys-room">
                <div className="app-table app-table-api-keys" role="table" aria-label="API keys">
                  <div className="app-table-row app-table-headrow app-table-row-keys app-table-row-stack" role="row">
                    <span role="columnheader">Name</span>
                    <span role="columnheader" className="app-table-fact">
                      Key
                    </span>
                    <span role="columnheader" className="app-table-fact">
                      Last used
                    </span>
                    <span role="columnheader" className="app-table-fact">
                      This month
                    </span>
                    <span role="columnheader">
                      <span className="visually-hidden">Actions</span>
                    </span>
                  </div>
                  {tokens.map((token) => (
                    <div className="app-table-row app-table-row-keys app-table-row-stack" role="row" key={token.id}>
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
                      <span role="cell" className="app-table-fact" data-label="Key">
                        <code className="app-code">
                          {token.tokenPrefix
                            ? token.tokenPrefix.includes("...")
                              ? token.tokenPrefix.replace("...", "…")
                              : `${token.tokenPrefix}…`
                            : "hidden"}
                        </code>
                      </span>
                      <span role="cell" className="app-table-muted app-table-fact" data-label="Last used">
                        {token.lastUsedAt
                          ? newLook
                            ? shortDate(token.lastUsedAt)
                            : formatDate(token.lastUsedAt)
                          : "Never"}
                      </span>
                      <span role="cell" className="app-table-fact" data-label="This month">
                        <KeyCapCell
                          busy={busy}
                          onSave={(id, limit) => {
                            press(`cap:${id}`);
                            return onApiTokenCapSave(id, limit);
                          }}
                          token={token}
                        />
                      </span>
                      <span role="cell" className="app-table-action">
                        <ConfirmButton
                          confirmLabel="Revoke key"
                          disabled={busy}
                          label="Revoke"
                          onConfirm={() => {
                            keyRemoval.removing(token.id);
                            press(`gone:${token.id}`);
                            onApiTokenRevoke(token.id);
                          }}
                          ref={keyRemoval.actionRef(token.id)}
                        />
                      </span>
                      {answerAt(`cap:${token.id}`, `gone:${token.id}`)}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              noKeys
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
                      <h2 id="webhooks-title" ref={webhooksTitle} tabIndex={-1}>
                        Alerts and webhooks
                      </h2>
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
                    <h2 id="webhooks-title" ref={webhooksTitle} tabIndex={-1}>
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
            <form
              {...webhookChecks.formProps}
              className="developer-webhook-form"
              onSubmit={webhookChecks.guard(async (event) => {
                press("webhook:new");
                const refused = await onWebhookCreate(event);
                if (refused) webhookChecks.setError("webhook-url", refused);
              })}
            >
              <label htmlFor="webhook-url">Chat webhook or endpoint URL</label>
              <div className="audit-row">
                <div className="audit-field">
                  <input
                    {...webhookChecks.fieldProps("webhook-url", "Webhook URL")}
                    autoCapitalize="none"
                    autoComplete="off"
                    inputMode="url"
                    onChange={(event) => onWebhookUrlChange(event.target.value)}
                    placeholder="https://hooks.slack.com/services/…"
                    required
                    spellCheck={false}
                    type="url"
                    value={webhookUrl}
                  />
                  {webhookChecks.errorFor("webhook-url")}
                </div>
                <BusyButton busy={busy} disabled={loading} type="submit">
                  Add
                </BusyButton>
              </div>
              {answerAt("webhook:new")}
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
              newLook && wasEmpty.webhooks ? (
                <GhostView label="Loading webhooks">{noWebhooks}</GhostView>
              ) : (
                <SkeletonRows rows={1} label="Loading webhooks" />
              )
            ) : webhooks.length ? (
              <div className="app-table" role="table" aria-label="Webhook endpoints">
                {webhooks.map((webhook) => (
                  <div className="app-table-row app-table-row-hooks app-table-row-stack" role="row" key={webhook.id}>
                    <span role="cell" className="app-table-primary">
                      {CHAT_CHANNELS[webhook.kind] || webhook.url}
                      <span className="webhook-row-sites">
                        {webhook.sites?.length ? `Sites: ${webhook.sites.join(", ")}` : "All sites"}
                      </span>
                    </span>
                    <span role="cell" className="app-table-muted app-table-fact">
                      {webhookEventsSummary(webhook)}
                      {webhook.lastDeliveryStatus ? <>{` · last delivery: ${webhook.lastDeliveryStatus}`}</> : ""}
                    </span>
                    <span role="cell" className="app-table-action">
                      <BusyButton
                        aria-expanded={editingHook === webhook.id}
                        className="text-button"
                        disabled={busy}
                        onClick={(event) => {
                          hookOpener.current = event.currentTarget;
                          setEditingHook(editingHook === webhook.id ? "" : webhook.id);
                        }}
                        type="button"
                      >
                        Edit alerts
                      </BusyButton>
                      {webhook.kind === "webhook" && onWebhookRotate && (
                        <ConfirmButton
                          confirmLabel="Replace secret"
                          disabled={busy}
                          label="New secret"
                          onConfirm={() => {
                            press(`hook:${webhook.id}`);
                            onWebhookRotate(webhook.id);
                          }}
                        />
                      )}
                      <ConfirmButton
                        confirmLabel="Remove endpoint"
                        disabled={busy}
                        label="Remove"
                        onConfirm={() => {
                          webhookRemoval.removing(webhook.id);
                          press(`gone:${webhook.id}`);
                          onWebhookRevoke(webhook.id);
                        }}
                        ref={webhookRemoval.actionRef(webhook.id)}
                      />
                    </span>
                    {editingHook === webhook.id && (
                      <Suspense fallback={null}>
                        <WebhookEventsEditor
                          busy={busy}
                          onCancel={closeHookEditor}
                          onSave={async (events) => {
                            press(`hook:${webhook.id}`);
                            if (await onWebhookUpdate?.(webhook.id, { events })) closeHookEditor();
                          }}
                          webhook={webhook}
                        />
                      </Suspense>
                    )}
                    {answerAt(`hook:${webhook.id}`, `gone:${webhook.id}`)}
                  </div>
                ))}
              </div>
            ) : (
              noWebhooks
            )}
          </section>
        )}
      </div>
    </>
  );
}
