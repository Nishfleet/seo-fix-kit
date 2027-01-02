import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, lazy, useRef, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { formatDate } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";
import { useNewLook } from "../../lib/new-look.js";
import { passkeysSupported } from "../../lib/passkeys-support.js";
import { queryKeys } from "../../lib/queries.js";
import { toast } from "../../lib/toast.js";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";
import { SettingsHint } from "./SettingsHint.jsx";
import { accountSecurityQuery } from "../../lib/settings-tab-queries.js";
import { removePasskey, revokeAllSessions, revokeSession } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { ghostCard } from "../../lib/ghost-card.js";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { focusRevealed, handOnFocus } from "../../lib/focus-revealed.js";

const ACTIVE_NOW_MS = 5 * 60_000;

function lastActive(session, now = Date.now()) {
  const seen = Date.parse(session.lastSeenAt || "");
  if (session.current || (Number.isFinite(seen) && now - seen < ACTIVE_NOW_MS)) return "Active now";
  return Number.isFinite(seen) ? shortDate(session.lastSeenAt) : "—";
}

const IpAllowlistPanel = lazy(() => import("./IpAllowlistPanel.jsx"));

const METHODS = {
  passkey: "Passkey",
  sso: "Single sign-on",
  google: "Google",
  microsoft: "Microsoft",
  "email-link": "Email link",
  "invite-code": "Invite code",
  shopify: "Shopify",
  founder: "Support",
  support: "Support"
};

const regionNames =
  typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(undefined, { type: "region" }) : null;
const countryName = (code) => (code ? regionNames?.of(code) || code : "");

const EVERYWHERE_STYLE = { display: "grid", gap: "0.5rem" };

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

function SignOutEverywhere({ label, apiKeys, connectedApps, disabled, onConfirm }) {
  const [asking, setAsking] = useState(false);
  const opener = useFocusWhenGone(asking);
  const [revokeKeys, setRevokeKeys] = useState(true);
  if (!asking) {
    return (
      <BusyButton
        className="text-button"
        disabled={disabled}
        onClick={() => setAsking(true)}
        ref={opener}
        type="button"
      >
        {label}
      </BusyButton>
    );
  }
  return (
    <span className="sign-out-everywhere" role="group" aria-label="Sign out everywhere" style={EVERYWHERE_STYLE}>
      <span className="app-card-subtle">
        This ends every session, this one too
        {connectedApps ? `, and disconnects ${plural(connectedApps, "connected app", "connected apps")}` : ""}, and
        cancels any email change in progress.
      </span>
      {apiKeys > 0 && (
        <label className="checkbox-row">
          <input checked={revokeKeys} onChange={(event) => setRevokeKeys(event.target.checked)} type="checkbox" />
          Also revoke {apiKeys === 1 ? "your API key" : `all ${apiKeys} API keys`}
        </label>
      )}
      <span className="confirm-inline">
        <BusyButton
          className="text-button danger-text"
          disabled={disabled}
          onClick={() => {
            setAsking(false);
            onConfirm(apiKeys > 0 && !revokeKeys);
          }}
          ref={focusRevealed}
          type="button"
        >
          Yes, sign out everywhere
        </BusyButton>
        <button className="text-button" onClick={() => setAsking(false)} type="button">
          Cancel
        </button>
      </span>
    </span>
  );
}

const FIRST_VISIT = {
  passkeys: [],
  sessions: [{ id: "this-device", device: "Chrome on Windows", method: "email", current: true, lastSeenAt: "" }]
};

/** @param {{ onSignedOut?: () => void, ghost?: boolean }} props `ghost` draws the card as its own loading shape, with a
 * first visit's one session and no passkeys. */
export default function SecurityCard({ onSignedOut = () => {}, ghost = false }) {
  const queryClient = useQueryClient();
  const live = useQuery(accountSecurityQuery);
  const security = ghost ? { ...live, data: FIRST_VISIT, isPending: false, isError: false } : live;
  const [notice, setNotice] = useState({ at: "", tone: "", text: "" });
  const [networksOpen, setNetworksOpen] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.accountSecurity });
  const supported = passkeysSupported();
  const newLook = useNewLook();

  const add = useMutation({
    mutationFn: async () => (await import("../../lib/passkeys.js")).addPasskey(),
    onSuccess: () => {
      setNotice({
        at: "passkeys",
        tone: "success",
        text: "Passkey added. Next time, sign in with it instead of waiting for an email."
      });
      refresh();
    },
    onError: (error) => setNotice({ at: "passkeys", tone: "error", text: error.message })
  });
  const remove = useMutation({
    mutationFn: removePasskey,
    onSuccess: () => {
      toast("Passkey removed.");
      refresh();
    }
  });
  const endSession = useMutation({
    mutationFn: revokeSession,
    onSuccess: (payload) => (payload.signedOut ? onSignedOut() : refresh())
  });
  const endAll = useMutation({
    mutationFn: revokeAllSessions,
    onSuccess: (payload) => {
      if (payload.signedOut) return onSignedOut();
      setNotice({ at: "sessions", tone: "success", text: "Signed out on every other device." });
      return refresh();
    }
  });
  const noticeAt = (at) => notice.at === at && <StatusMessage tone={notice.tone}>{notice.text}</StatusMessage>;
  const busy = add.isPending || remove.isPending || endSession.isPending || endAll.isPending;
  const failureOf = (mutation) =>
    mutation.isError && <StatusMessage tone="error">{mutation.error.message}</StatusMessage>;
  const passkeys = security.data?.passkeys || [];
  const sessions = security.data?.sessions || [];
  const passkeysTitle = useRef(null);
  const passkeyRemoval = useRemovalFocus(
    passkeys.map((passkey) => passkey.id),
    passkeysTitle
  );

  return (
    <section {...ghostCard(ghost, "security-title")}>
      <div className="app-card-head">
        <div>
          <div className="settings-title-row">
            <h2 id="security-title">Sign-in and security</h2>
            <SettingsHint label="About passkeys">
              Passkeys sign you in with Face ID, Touch ID, Windows Hello or your phone, with nothing to type or phish.
              The email link always works as a backup.
            </SettingsHint>
          </div>
          <p className="app-card-subtle">How you sign in, and where.</p>
        </div>
      </div>
      {security.isPending ? (
        <SkeletonRows rows={2} label="Loading sign-in settings" />
      ) : security.isError ? (
        <LoadError error={security.error} onRetry={() => security.refetch()} />
      ) : (
        <>
          <div className="settings-subhead">
            <h3 ref={passkeysTitle} tabIndex={-1}>
              Passkeys
            </h3>
            {supported && (
              <BusyButton className="app-button-secondary" disabled={busy} onClick={() => add.mutate()} type="button">
                {add.isPending ? "Waiting for your device…" : "Add a passkey"}
              </BusyButton>
            )}
          </div>
          {noticeAt("passkeys")}
          {passkeys.length ? (
            <div className="app-table" role="table" aria-label="Passkeys">
              <div className="app-table-row app-table-headrow app-table-row-keys app-table-row-security" role="row">
                <span role="columnheader">Name</span>
                <span role="columnheader">Added</span>
                <span role="columnheader">Last used</span>
                <span role="columnheader">
                  <span className="visually-hidden">Actions</span>
                </span>
              </div>
              {passkeys.map((passkey) => (
                <div className="app-table-row app-table-row-keys app-table-row-security" role="row" key={passkey.id}>
                  <span role="cell" className="app-table-primary">
                    {passkey.name}
                    {passkey.heldUntil
                      ? ` (waiting for workspace owner approval until ${formatDate(passkey.heldUntil)})`
                      : ""}
                    <small className="security-phone-facts">
                      {`Added ${formatDate(passkey.createdAt)} · Last used ${passkey.lastUsedAt ? formatDate(passkey.lastUsedAt) : "never"}`}
                    </small>
                  </span>
                  <span role="cell" className="app-table-muted">
                    {formatDate(passkey.createdAt)}
                  </span>
                  <span role="cell" className="app-table-muted">
                    {passkey.lastUsedAt ? formatDate(passkey.lastUsedAt) : "Never"}
                  </span>
                  <span role="cell" className="app-table-action">
                    <ConfirmButton
                      confirmLabel="Remove passkey"
                      disabled={busy}
                      label="Remove"
                      onConfirm={() => {
                        passkeyRemoval.removing(passkey.id);
                        remove.mutate(passkey.id);
                      }}
                      ref={passkeyRemoval.actionRef(passkey.id)}
                    />
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState art="passkey" icon="lock">
              {supported
                ? "No passkeys yet. Add one to sign in with a glance or a touch."
                : "This browser can't use passkeys. You can add one from a newer browser or your phone."}
            </EmptyState>
          )}
          {failureOf(remove)}
          <div className="settings-subhead">
            <h3>Where you're signed in</h3>
          </div>
          <div className="app-table" role="table" aria-label="Active sessions">
            <div className="app-table-row app-table-headrow app-table-row-keys app-table-row-security" role="row">
              <span role="columnheader">Device</span>
              <span role="columnheader">Signed in with</span>
              <span role="columnheader">Last active</span>
              <span role="columnheader">
                <span className="visually-hidden">Actions</span>
              </span>
            </div>
            {sessions.map((session) => (
              <div
                ref={handOnFocus}
                className="app-table-row app-table-row-keys app-table-row-security"
                role="row"
                key={session.id}
              >
                <span role="cell" className="app-table-primary">
                  {session.device}
                  {session.country ? <>, {countryName(session.country)}</> : ""}
                  {session.current && !newLook ? " (this device)" : ""}
                  {session.current && newLook ? <small className="security-this-device">This device</small> : null}
                  <small className="security-phone-facts">
                    {`${METHODS[session.method] || "Email link"} · ${newLook ? lastActive(session) : formatDate(session.lastSeenAt)}`}
                  </small>
                </span>
                <span role="cell" className="app-table-muted">
                  {METHODS[session.method] || "Email link"}
                </span>
                <span role="cell" className="app-table-muted">
                  {newLook ? lastActive(session) : formatDate(session.lastSeenAt)}
                </span>
                <span role="cell" className="app-table-action">
                  <ConfirmButton
                    confirmLabel="Confirm sign out"
                    disabled={busy}
                    label={session.current ? "Sign out here" : "Sign out device"}
                    onConfirm={() => endSession.mutate(session.id)}
                  />
                </span>
              </div>
            ))}
          </div>
          {failureOf(endSession)}
          <div className="app-card-actions">
            {sessions.length > 1 && (
              <ConfirmButton
                confirmLabel="Sign out other devices"
                disabled={busy}
                label="Sign out other devices"
                onConfirm={() => endAll.mutate({ includeThisDevice: false })}
              />
            )}
            {!newLook && (
              <SignOutEverywhere
                apiKeys={security.data?.apiKeys || 0}
                connectedApps={security.data?.connectedApps || 0}
                disabled={busy}
                label="Sign out everywhere"
                onConfirm={(keepApiKeys) => endAll.mutate({ includeThisDevice: true, keepApiKeys })}
              />
            )}
          </div>
          {!(newLook && endAll.variables?.includeThisDevice) && failureOf(endAll)}
          {noticeAt("sessions")}
          {newLook && (
            <p className="security-lost-device">
              Lost a device?{" "}
              <SignOutEverywhere
                apiKeys={security.data?.apiKeys || 0}
                connectedApps={security.data?.connectedApps || 0}
                disabled={busy}
                label="Sign out everywhere, this device too"
                onConfirm={(keepApiKeys) => endAll.mutate({ includeThisDevice: true, keepApiKeys })}
              />
            </p>
          )}
          {newLook && endAll.variables?.includeThisDevice && failureOf(endAll)}
          <div className="settings-subhead">
            <h3>Allowed networks</h3>
          </div>
          <div className="settings-subrow">
            <p className="app-card-subtle">
              {security.data?.allowedNetworks ? (
                <>
                  {security.data.allowedNetworks === 1
                    ? "On. Sign-ins and API keys only work from 1 approved range."
                    : `On. Sign-ins and API keys only work from ${security.data.allowedNetworks} approved ranges.`}
                </>
              ) : (
                "Off. You, your teammates and your API keys can connect from any network."
              )}
            </p>
            <button
              aria-controls="ip-allowlist-panel"
              aria-expanded={networksOpen}
              className="text-button"
              onClick={() => setNetworksOpen((open) => !open)}
              type="button"
            >
              {networksOpen ? "Close" : security.data?.allowedNetworks ? "Edit" : "Set up"}
            </button>
          </div>
          {networksOpen && (
            <div id="ip-allowlist-panel">
              <Suspense fallback={<SkeletonRows rows={1} label="Loading allowed networks" />}>
                <IpAllowlistPanel />
              </Suspense>
            </div>
          )}
        </>
      )}
    </section>
  );
}
