import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { queryKeys } from "../../lib/queries.js";
import { saveEmailPreferences } from "../../lib/requests.js";
import { emailPreferencesQuery } from "../../lib/settings-tab-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { ghostCard } from "../../lib/ghost-card.js";

const FIRST_VISIT = {
  auditEmails: true,
  marketingEmails: true,
  lostLinkEmails: true,
  newLinkEmails: true,
  newLinkScope: "strong"
};

/** @param {{ ghost?: boolean }} props `ghost` draws the card as its own loading shape, with a first visit's switches. */
export function EmailUpdatesCard({ ghost = false }) {
  const queryClient = useQueryClient();
  const live = useQuery(emailPreferencesQuery);
  const preferences = ghost ? { ...live, data: FIRST_VISIT, isSuccess: true, isPending: false, isError: false } : live;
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
  const failureFor = (key) =>
    save.isError && key in save.variables ? <StatusMessage tone="error">{save.error.message}</StatusMessage> : null;
  return (
    <section {...ghostCard(ghost, "email-updates-title", "email-updates")}>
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
          <BusyButton
            aria-checked={enabled}
            aria-labelledby="email-updates-switch-title"
            className={`app-switch${enabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ auditEmails: !enabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
        </div>
      )}
      {failureFor("auditEmails")}
      {preferences.isSuccess && (
        <div className="email-updates-row">
          <div>
            <h3 id="marketing-emails-title">Tips and offers</h3>
            <p className="app-card-subtle">
              Monday’s top three fixes, checkout reminders, plan offers, product news and the odd feedback ask. Turning
              these off never stops site alerts.
            </p>
          </div>
          <BusyButton
            aria-checked={marketingEnabled}
            aria-labelledby="marketing-emails-title"
            className={`app-switch${marketingEnabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ marketingEmails: !marketingEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
        </div>
      )}
      {failureFor("marketingEmails")}
      {preferences.isSuccess && preferences.data?.lostLinkEmails !== null && (
        <div className={`email-updates-row${enabled ? "" : " is-off"}`}>
          <div>
            <h3 id="lost-links-title">Lost links</h3>
            <p className="app-card-subtle">
              When a scheduled audit finds strong links to your site removed or made nofollow. Up to 10 a week per site.
            </p>
          </div>
          <BusyButton
            aria-checked={lostEnabled}
            aria-labelledby="lost-links-title"
            className={`app-switch${lostEnabled ? " on" : ""}`}
            disabled={save.isPending || !enabled}
            onClick={() => save.mutate({ lostLinkEmails: !lostEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
        </div>
      )}
      {failureFor("lostLinkEmails")}
      {preferences.isSuccess && preferences.data?.newLinkEmails !== null && (
        <div className={`email-updates-row${enabled ? "" : " is-off"}`}>
          <div>
            <h3 id="new-links-title">New links</h3>
            <p className="app-card-subtle">
              When a scheduled audit finds new links to your site, from sites at least as strong as your typical linking
              site. Up to 20 a week per site.
            </p>
          </div>
          <BusyButton
            aria-checked={newEnabled}
            aria-labelledby="new-links-title"
            className={`app-switch${newEnabled ? " on" : ""}`}
            disabled={save.isPending || !enabled}
            onClick={() => save.mutate({ newLinkEmails: !newEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
        </div>
      )}
      {failureFor("newLinkEmails")}
      {preferences.isSuccess && preferences.data?.newLinkEmails !== null && (
        <div className="email-updates-row">
          <div>
            <h3 id="every-new-link-title">Every new link</h3>
            <p className="app-card-subtle">
              Include weaker new links too, in emails, chat and webhooks. Useful for spotting spam bursts.
            </p>
          </div>
          <BusyButton
            aria-checked={everyNewLink}
            aria-labelledby="every-new-link-title"
            className={`app-switch${everyNewLink ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ newLinkScope: everyNewLink ? "strong" : "all" })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
        </div>
      )}
      {failureFor("newLinkScope")}
      {preferences.data?.teammate && (
        <div className="email-updates-row">
          <div>
            <h3 id="team-due-title">Fixes due</h3>
            <p className="app-card-subtle">
              A daily email when a fix assigned to you is overdue or due soon, in any workspace you belong to.
            </p>
          </div>
          <BusyButton
            aria-checked={dueEnabled}
            aria-labelledby="team-due-title"
            className={`app-switch${dueEnabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ teamDueEmails: !dueEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
        </div>
      )}
      {failureFor("teamDueEmails")}
      {preferences.isPending && <SkeletonRows rows={1} label="Loading email settings" />}
      {preferences.isError && <LoadError error={preferences.error} onRetry={() => preferences.refetch()} />}
    </section>
  );
}
