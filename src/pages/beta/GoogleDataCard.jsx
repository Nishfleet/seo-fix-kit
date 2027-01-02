import { busyControl } from "../../lib/busy-control.js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { hostKey } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import {
  disconnectGoogle,
  fetchGooglePlatforms,
  fetchGoogleProperties,
  fetchGoogleStatus,
  saveGoogleSiteLink,
  startGoogleConnect
} from "../../lib/requests.js";
import { HelpLink } from "../../components/HelpLink.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const OUTCOMES = {
  connected: ["success", "Google is connected. Your next audit uses your Search Console and GA4 data."],
  denied: ["error", "Google sign-in was cancelled, so nothing was connected."],
  expired: ["error", "That Google sign-in took too long or was opened in another browser. Try again."],
  "no-scopes": ["error", "Allow Search Console or Analytics access on Google’s screen, or nothing can be read."],
  locked: ["error", "Connecting Google comes with a paid plan."],
  error: ["error", "Google didn’t finish connecting. Try again."],
  unavailable: ["error", "Google connections are not set up on this server yet."]
};

export function GoogleDataCard({ sites = [] }) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: queryKeys.google, queryFn: fetchGoogleStatus });
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.google });
  const connect = useMutation({ mutationFn: startGoogleConnect });
  const disconnect = useMutation({ mutationFn: disconnectGoogle, onSuccess: refresh });
  const [outcome] = useState(() => OUTCOMES[new URLSearchParams(window.location.search).get("google") || ""] || null);
  const data = status.data;
  if (status.isSuccess && !data.configured) return null;
  const connection = data?.connection;
  const verified = sites.filter((site) => site.status === "verified").map((site) => hostKey(site.host));
  const hosts = [...new Set([...verified, ...(data?.siteLinks || []).map((link) => link.host)])];
  const connectFailure = (...scopes) =>
    connect.error && (connect.variables[0] || "") === (scopes[0] || "") ? (
      <StatusMessage tone="error">{connect.error.message}</StatusMessage>
    ) : null;

  return (
    <section className="app-card" aria-labelledby="google-data-title">
      <div className="app-card-head">
        <div>
          <h2 id="google-data-title">
            Google data <HelpLink article="google-search-console" label="Connect Google Search Console" />
          </h2>
          <p className="app-card-subtle">
            Connect Google once. Every audit then pulls your real queries, clicks and organic conversions, and puts the
            fixes behind your best pages first. Read-only: SEO Fix Kit cannot change anything in your Google account.{" "}
            <a href="/docs/search-console-numbers" target="_blank" rel="noopener">
              Why numbers can differ from Google
            </a>
          </p>
          {data && !data.eligible && (
            <p className="app-card-subtle">
              Paid plans also see which pages sit just off page one, which results get fewer clicks than their position
              should, where your pages split the same search, which new questions are finding you, and which pages
              Google has not indexed.
            </p>
          )}
        </div>
        {data && !data.eligible && (
          <div className="app-card-actions">
            <a className="app-button-secondary" href="/pricing#plans">
              Unlock with a paid plan
            </a>
          </div>
        )}
        {data?.eligible && (!connection || connection.status !== "active") && (
          <div className="app-card-actions">
            <BusyButton
              className="app-button"
              disabled={connect.isPending}
              onClick={() => connect.mutate([])}
              type="button"
            >
              {connect.isPending ? "Opening Google…" : connection ? "Reconnect Google" : "Connect Google"}
            </BusyButton>
          </div>
        )}
      </div>
      {outcome && <StatusMessage tone={outcome[0]}>{outcome[1]}</StatusMessage>}
      {status.isPending && <SkeletonRows rows={1} label="Loading your Google connection" />}
      {status.isError && <LoadError error={status.error} onRetry={() => status.refetch()} />}
      {connectFailure()}
      {disconnect.data?.revokedAtGoogle === false && (
        <StatusMessage tone="info">
          Google is disconnected here, but Google didn’t confirm that our access was removed.{" "}
          {disconnect.data.revokeRetrying ? "We’ll keep asking Google to remove it. " : ""}To remove it now, open{" "}
          <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener">
            your Google account’s third-party access
          </a>{" "}
          and remove SEO Fix Kit.
        </StatusMessage>
      )}
      {connection && (
        <>
          <p className="app-card-text">
            {connection.status === "active" ? (
              <Badge tone="good">Connected</Badge>
            ) : (
              <Badge tone="bad">Needs reconnecting</Badge>
            )}{" "}
            {connection.googleEmail || "Google account"} ·{" "}
            {new Intl.ListFormat("en").format(
              [
                connection.scopes.searchConsole && "Search Console",
                connection.scopes.analytics && "GA4",
                connection.scopes.business && "Business Profile",
                connection.scopes.merchant && "Merchant Center",
                connection.scopes.ads && "Google Ads",
                connection.scopes.youtube && "YouTube"
              ].filter(Boolean)
            )}
          </p>
          {connection.lastError && <StatusMessage tone="error">{connection.lastError}</StatusMessage>}
          {connection.status === "active" &&
            (!connection.scopes.business ||
              !connection.scopes.merchant ||
              !connection.scopes.youtube ||
              (data.adsReady && !connection.scopes.ads)) && (
              <div className="google-data-extras">
                <p className="app-card-subtle">
                  Also check your Google Business Profile (hours, categories, the website it links to, and that your
                  name, address and phone match the site), Merchant Center (products Google Shopping rejected or
                  limits),
                  {data.adsReady && " Google Ads (wasted spend, Quality Score, budgets),"} and your YouTube channel
                  (videos embedded nowhere, missing links back, YouTube search terms). Google only offers edit-level
                  access for these, but SEO Fix Kit only reads them.
                </p>
                <div className="app-card-actions">
                  {!connection.scopes.business && (
                    <BusyButton
                      className="app-button-secondary"
                      disabled={connect.isPending}
                      onClick={() => connect.mutate(["business"])}
                      type="button"
                    >
                      Add Business Profile
                    </BusyButton>
                  )}
                  {data.adsReady && !connection.scopes.ads && (
                    <BusyButton
                      className="app-button-secondary"
                      disabled={connect.isPending}
                      onClick={() => connect.mutate(["ads"])}
                      type="button"
                    >
                      Add Google Ads
                    </BusyButton>
                  )}
                  {!connection.scopes.youtube && (
                    <BusyButton
                      className="app-button-secondary"
                      disabled={connect.isPending}
                      onClick={() => connect.mutate(["youtube", "youtubeAnalytics"])}
                      type="button"
                    >
                      Add YouTube
                    </BusyButton>
                  )}
                  {!connection.scopes.merchant && (
                    <BusyButton
                      className="app-button-secondary"
                      disabled={connect.isPending}
                      onClick={() => connect.mutate(["merchant"])}
                      type="button"
                    >
                      Add Merchant Center
                    </BusyButton>
                  )}
                </div>
                {["business", "ads", "youtube", "merchant"].map((scope) => (
                  <Fragment key={scope}>{connectFailure(scope)}</Fragment>
                ))}
              </div>
            )}
          {connection.status === "active" && data.sitemapsReady && !connection.scopes.sitemaps && (
            <div className="google-data-extras">
              <p className="app-card-subtle">
                Let SEO Fix Kit and your AI assistant submit sitemaps to Search Console for you. Google asks for edit
                access to do this; nothing else changes.
              </p>
              <div className="app-card-actions">
                <BusyButton
                  className="app-button-secondary"
                  disabled={connect.isPending}
                  onClick={() => connect.mutate(["sitemaps"])}
                  type="button"
                >
                  Allow sitemap submits
                </BusyButton>
              </div>
              {connectFailure("sitemaps")}
            </div>
          )}
          {connection.status === "active" && hosts.length > 0 && (
            <ul className="google-data-sites">
              {hosts.map((host) => (
                <GoogleSiteRow
                  host={host}
                  key={host}
                  link={(data.siteLinks || []).find((item) => item.host === host)}
                  onSaved={refresh}
                />
              ))}
            </ul>
          )}
          {connection.status === "active" && connection.scopes.searchConsole && <GoogleSocialAccounts />}
          {connection.status === "active" && !hosts.length && (
            <p className="app-card-text">
              Verify a site above and its matching properties are picked on its first audit.
            </p>
          )}
          <div ref={handOnFocus} className="google-data-actions">
            <ConfirmButton
              confirmLabel="Disconnect: audits stop reading Google, and your stored search history is kept"
              disabled={disconnect.isPending}
              label={disconnect.isPending ? "Disconnecting…" : "Disconnect and revoke access"}
              onConfirm={() => disconnect.mutate()}
            />
          </div>
          {disconnect.error && <StatusMessage tone="error">{disconnect.error.message}</StatusMessage>}
        </>
      )}
    </section>
  );
}

const count = new Intl.NumberFormat("en");

function GoogleSocialAccounts() {
  const platforms = useQuery({
    queryKey: queryKeys.googlePlatforms,
    queryFn: fetchGooglePlatforms,
    staleTime: 30 * 60_000
  });
  const list = platforms.data?.platforms || [];
  if (platforms.isPending || platforms.isError || !list.length) return null;
  return (
    <div className="google-data-extras">
      <h3>Social accounts in Search Console</h3>
      <p className="app-card-subtle">
        Your verified social accounts, with how they showed in Google Search over the last 28 days.
      </p>
      <ul className="google-data-sites">
        {list.map((account) => (
          <li className="google-data-site" key={account.siteUrl}>
            <div className="site-row-title">
              <h3>{account.handle}</h3>
              {account.platform && <Badge>{account.platform}</Badge>}
            </div>
            <p>
              {account.performance
                ? `${count.format(account.performance.clicks)} ${forCount(account.performance.clicks, "click", "clicks")} · ${count.format(account.performance.impressions)} ${forCount(account.performance.impressions, "impression", "impressions")}`
                : "Google has no search data for this account yet."}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GoogleSiteRow({ host, link, onSaved }) {
  const [editing, setEditing] = useState(false);
  const properties = useQuery({
    queryKey: queryKeys.googleProperties,
    queryFn: fetchGoogleProperties,
    enabled: editing,
    staleTime: 5 * 60_000
  });
  const { opener, region } = useInPlaceForm(editing, setEditing);
  const firstChoice = useFocusResult(editing && properties.isSuccess, opener);
  const [choice, setChoice] = useState(null);
  const save = useMutation({
    mutationFn: saveGoogleSiteLink,
    onSuccess: () => {
      setEditing(false);
      onSaved();
    }
  });
  const current = choice || { gscSiteUrl: link?.gscSiteUrl || "", ga4PropertyId: link?.ga4PropertyId || "" };
  const summary = link
    ? [link.gscSiteUrl || "No Search Console property", link.ga4PropertyName || "No GA4 property"].join(" · ")
    : "Matched automatically on the next audit";

  return (
    <li className="google-data-site">
      <div className="site-row-title">
        <h3>{host}</h3>
        {link?.auto && <Badge>Auto-matched</Badge>}
      </div>
      {!editing && (
        <p>
          {summary}{" "}
          <button className="text-button" onClick={() => setEditing(true)} ref={opener} type="button">
            Change
          </button>
        </p>
      )}
      {editing && properties.isPending && <SkeletonRows rows={1} label="Loading your Google properties" />}
      {editing && properties.isError && <LoadError error={properties.error} onRetry={() => properties.refetch()} />}
      {editing && properties.isSuccess && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({ host, ...current });
          }}
          ref={region}
        >
          <label htmlFor={`gsc-${host}`}>Search Console property</label>
          <select
            id={`gsc-${host}`}
            onChange={(event) => setChoice({ ...current, gscSiteUrl: event.target.value })}
            ref={firstChoice}
            value={current.gscSiteUrl}
            {...busyControl(save.isPending)}
          >
            <option value="">None</option>
            {properties.data.sites.map((site) => (
              <option key={site.siteUrl} value={site.siteUrl}>
                {site.siteUrl}
              </option>
            ))}
          </select>
          <label htmlFor={`ga4-${host}`}>GA4 property</label>
          <select
            id={`ga4-${host}`}
            onChange={(event) => setChoice({ ...current, ga4PropertyId: event.target.value })}
            value={current.ga4PropertyId}
            {...busyControl(save.isPending)}
          >
            <option value="">None</option>
            {properties.data.properties.map((property) => (
              <option key={property.property} value={property.property}>
                {property.displayName}
                {property.hosts.length
                  ? ` (${property.hosts.join(", ")})`
                  : property.account
                    ? ` (${property.account})`
                    : ""}
              </option>
            ))}
          </select>
          <StatusMessage tone="error">{save.error?.message}</StatusMessage>
          <div className="google-data-actions">
            <BusyButton className="app-button" disabled={save.isPending} type="submit">
              {save.isPending ? "Saving…" : "Save"}
            </BusyButton>
            <button className="text-button" onClick={() => setEditing(false)} type="button">
              Cancel
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
