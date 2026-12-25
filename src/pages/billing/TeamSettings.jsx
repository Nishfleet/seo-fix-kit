import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { createTeamMember, loadTeam, revokeTeamMember } from "../../lib/requests.js";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { toast } from "../../lib/toast.js";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";

const TEAM_KEY = ["settings-team"];
const ROLES = { admin: "Admin", editor: "Editor", viewer: "Viewer" };

function AddTeammate({ onDone }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ email: "", name: "", role: "editor" });
  const add = useMutation({
    mutationFn: () => createTeamMember({ ...draft, hosts: [] }),
    onSuccess: () => {
      toast(`Added ${draft.email.trim()} as ${(ROLES[draft.role] || draft.role).toLowerCase()}`);
      setDraft({ email: "", name: "", role: "editor" });
      setOpen(false);
      onDone();
    }
  });
  if (!open)
    return (
      <button className="app-button" onClick={() => setOpen(true)} type="button">
        Add a teammate
      </button>
    );
  return (
    <form
      className="settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
    >
      <label htmlFor="settings-team-email">Email</label>
      <input
        autoCapitalize="none"
        id="settings-team-email"
        inputMode="email"
        onChange={(event) => setDraft({ ...draft, email: event.target.value })}
        required
        type="email"
        value={draft.email}
      />
      <label htmlFor="settings-team-name">Name (optional)</label>
      <input
        id="settings-team-name"
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        value={draft.name}
      />
      <label htmlFor="settings-team-role">Role</label>
      <select
        id="settings-team-role"
        onChange={(event) => setDraft({ ...draft, role: event.target.value })}
        value={draft.role}
      >
        {Object.entries(ROLES).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      <p className="app-footnote">
        They see every site. To limit them to some sites, edit them from a report’s Team tab.
      </p>
      <div className="settings-form-actions">
        <button className="app-button" disabled={add.isPending} type="submit">
          {add.isPending ? "Adding…" : "Add teammate"}
        </button>
        <button className="text-button" onClick={() => setOpen(false)} type="button">
          Cancel
        </button>
      </div>
      {add.isError && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
    </form>
  );
}

export default function TeamSettings() {
  const queryClient = useQueryClient();
  const team = useQuery({ queryKey: TEAM_KEY, queryFn: loadTeam });
  const refresh = () => queryClient.invalidateQueries({ queryKey: TEAM_KEY });
  const remove = useMutation({
    mutationFn: revokeTeamMember,
    onSuccess: () => {
      toast("Teammate removed");
      refresh();
    }
  });
  const members = team.data?.members || [];
  const teamTitle = useRef(null);
  const memberRemoval = useRemovalFocus(
    members.map((member) => member.id),
    teamTitle
  );
  return (
    <section className="app-card" aria-labelledby="settings-team-title">
      <div className="app-card-head">
        <div>
          <h2 id="settings-team-title" ref={teamTitle} tabIndex={-1}>
            Teammates
          </h2>
          <p className="app-card-subtle">People who can open this workspace and work on its fixes.</p>
        </div>
      </div>
      {team.isPending && <SkeletonRows rows={2} label="Loading teammates" />}
      {team.isError && <LoadError error={team.error} onRetry={() => team.refetch()} />}
      {team.isSuccess && (
        <>
          {members.length ? (
            <ul className="settings-list">
              {members.map((member) => (
                <li key={member.id}>
                  <span>
                    <strong>{member.name || member.email}</strong>
                    <small>
                      {member.email} · {ROLES[member.role] || member.role}
                      {member.hosts?.length
                        ? ` · ${member.hosts.length} site${member.hosts.length === 1 ? "" : "s"}`
                        : " · All sites"}
                      {member.status === "invited" ? " · Invited, not joined yet" : ""}
                      {member.overLimit ? " · No seat on your plan" : ""}
                    </small>
                  </span>
                  <ConfirmButton
                    confirmLabel={`Remove ${member.email || "teammate"}`}
                    disabled={remove.isPending}
                    label="Remove"
                    onConfirm={() => {
                      memberRemoval.removing(member.id);
                      remove.mutate(member.id);
                    }}
                    ref={memberRemoval.actionRef(member.id)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="message">No teammates yet.</EmptyState>
          )}
          <AddTeammate onDone={refresh} />
          {remove.isError && <StatusMessage tone="error">{remove.error.message}</StatusMessage>}
        </>
      )}
    </section>
  );
}
