import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { apiFetch } from "../../api.js";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { SettingsHint } from "./SettingsHint.jsx";
import { formatDate } from "../../lib/format.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { LoadError } from "../../components/AppStates.jsx";
import { useNewLook } from "../../lib/new-look.js";

const TEAM_SIGN_IN_KEY = ["team-sign-in"];
const loadTeamSignIn = () =>
  apiFetch("/api/account/team-sign-in", { fallbackError: "Teammate sign-in settings didn’t load." });
const saveTeamSignIn = (requirePasskey) =>
  apiFetch("/api/account/team-sign-in", {
    method: "PUT",
    body: { requirePasskey },
    fallbackError: "That setting didn’t save. Try again."
  });

const decideHeld = ({ id, decision }) =>
  apiFetch(`/api/account/team-sign-in/passkeys/${encodeURIComponent(id)}`, {
    method: "POST",
    body: { decision },
    fallbackError: "That didn’t save. Try again."
  });

export default function TeamSignInPanel() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: TEAM_SIGN_IN_KEY, queryFn: loadTeamSignIn });
  const save = useMutation({
    mutationFn: saveTeamSignIn,
    onSuccess: (data) => queryClient.setQueryData(TEAM_SIGN_IN_KEY, data)
  });
  const decide = useMutation({
    mutationFn: decideHeld,
    onSuccess: (data) => queryClient.setQueryData(TEAM_SIGN_IN_KEY, data)
  });
  const newLook = useNewLook();
  const pending = !settings.data && !settings.errorUpdatedAt;
  if (pending && !newLook) return null;
  if (!settings.data && !pending) {
    return (
      <section className="app-card" aria-labelledby="team-sign-in-heading">
        <div className="app-card-head">
          <h2 id="team-sign-in-heading">Teammate sign-in</h2>
        </div>
        <LoadError error={settings.error} what="teammate sign-in settings" onRetry={() => settings.refetch()} />
      </section>
    );
  }
  const data = settings.data || {};
  const held = data.heldPasskeys || [];
  const on = save.isPending ? save.variables : Boolean(data.requirePasskey);
  const missing = data.withoutPasskey || [];
  return (
    <section
      aria-busy={pending || undefined}
      aria-label={pending ? "Loading teammate sign-in" : undefined}
      aria-labelledby={pending ? undefined : "team-sign-in-heading"}
      className={pending ? "app-card nl-ghost" : "app-card"}
      inert={pending}
      role={pending ? "status" : undefined}
    >
      <div className="app-card-head">
        <div>
          <h2 id="team-sign-in-heading">Teammate sign-in</h2>
          <p className="app-card-subtle">Decide how teammates prove it’s them.</p>
        </div>
      </div>
      <div className="email-updates-row">
        <div>
          <div className="settings-title-row">
            <h3 id="team-sign-in-title">Require a passkey for teammates</h3>
            {on && (
              <SettingsHint label="How passkey sign-in works for teammates">
                With an email link teammates stay in their own workspace and are shown how to add a passkey. A passkey
                added after an email-link sign-in, or before they joined, waits until you approve it below, or 24 hours
                after it was added, they joined or you turned this on, whichever is latest. We email you when someone
                joins and about every passkey they add or remove.
              </SettingsHint>
            )}
          </div>
          <p className="app-card-subtle">
            {on
              ? "On. Teammates need a passkey, or single sign-on from a company domain you verified."
              : "Off. Teammates can open this workspace after signing in with an email link."}
          </p>
          {data.teammates > 0 && (
            <p className="app-card-subtle" role="status">
              {data.withPasskey} of {data.teammates} {data.teammates === 1 ? "teammate has" : "teammates have"} a
              passkey{missing.length ? `. Still to add one: ${missing.join(", ")}` : ""}.
            </p>
          )}
        </div>
        <BusyButton
          aria-checked={on}
          aria-labelledby="team-sign-in-title"
          className={`app-switch${on ? " on" : ""}`}
          disabled={save.isPending}
          onClick={() => save.mutate(!on)}
          role="switch"
          type="button"
        >
          <span aria-hidden="true" />
        </BusyButton>
      </div>
      {held.length > 0 && (
        <div className="app-table" role="table" aria-label="Passkeys waiting for your approval">
          <div className="app-table-row app-table-headrow app-table-row-keys app-table-row-stack" role="row">
            <span role="columnheader">Waiting for approval</span>
            <span role="columnheader" className="app-table-fact">
              Added
            </span>
            <span role="columnheader" className="app-table-fact">
              Opens anyway on
            </span>
            <span role="columnheader">
              <span className="visually-hidden">Actions</span>
            </span>
          </div>
          {held.map((item) => (
            <div className="app-table-row app-table-row-keys app-table-row-stack" role="row" key={item.id}>
              <span role="cell" className="app-table-primary">
                {item.email}, {item.name}
              </span>
              <span role="cell" className="app-table-muted app-table-fact">
                <span className="app-table-fact-label">Added</span> {formatDate(item.createdAt)}
              </span>
              <span role="cell" className="app-table-muted app-table-fact">
                <span className="app-table-fact-label">Opens anyway on</span> {formatDate(item.heldUntil)}
              </span>
              <span role="cell" className="app-table-action">
                <BusyButton
                  className="text-button"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ id: item.id, decision: "approve" })}
                  type="button"
                >
                  Approve
                </BusyButton>
                <ConfirmButton
                  confirmLabel="Block and sign out"
                  disabled={decide.isPending}
                  label="Block"
                  onConfirm={() => decide.mutate({ id: item.id, decision: "block" })}
                />
              </span>
            </div>
          ))}
        </div>
      )}
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
      {decide.isError && <StatusMessage tone="error">{decide.error.message}</StatusMessage>}
    </section>
  );
}
