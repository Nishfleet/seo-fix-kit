import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { GhostView } from "../../components/GhostView.jsx";
import { rememberEmptyList, rememberedEmptyList } from "../../lib/report-shape.js";
import { teammateDetails } from "../../lib/labels.js";
import { createTeamMember, loadTeam, revokeTeamMember } from "../../lib/requests.js";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { toast } from "../../lib/toast.js";
import { useNewLook } from "../../lib/new-look.js";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { InviteTeammateForm, SeatTags } from "../../components/TeammateInvite.jsx";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";

const TEAM_KEY = ["settings-team"];
const ROLES = { admin: "Admin", editor: "Editor", viewer: "Viewer" };

const noTeammates = (
  <EmptyState art="team" icon="people">
    No teammates yet.
  </EmptyState>
);

function AddTeammate({ sites, onDone }) {
  const newLook = useNewLook();
  const [open, setOpen] = useState(false);
  const { openerProps, region, field } = useInPlaceForm(open, setOpen);
  const checks = useFieldErrors();
  const [draft, setDraft] = useState({ email: "", name: "", role: "editor" });
  const add = useMutation({
    mutationFn: () => createTeamMember({ ...draft, hosts: [] }),
    onSuccess: () => {
      toast(`Added ${draft.email.trim()} as ${(ROLES[draft.role] || draft.role).toLowerCase()}.`);
      setDraft({ email: "", name: "", role: "editor" });
      setOpen(false);
      onDone();
    },
    onError: (error) => {
      if (isFieldError(error)) checks.setError("settings-team-email", error.message);
    }
  });
  const openForm = () => {
    checks.clear();
    add.reset();
    setOpen(true);
  };
  if (!open)
    return (
      <button {...openerProps} className="app-button" onClick={openForm} type="button">
        {newLook ? "Invite" : "Add a teammate"}
      </button>
    );
  if (newLook)
    return (
      <InviteTeammateForm
        className="settings-form"
        fieldRef={field}
        formRef={region}
        idPrefix="settings-team"
        onClose={() => setOpen(false)}
        onSent={onDone}
        sites={sites}
      />
    );
  const held = busyControl(add.isPending);
  return (
    <form
      {...checks.formProps}
      className="settings-form"
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        add.mutate();
      })}
      ref={region}
    >
      <label htmlFor="settings-team-email">Email</label>
      <input
        {...checks.fieldProps("settings-team-email", "Email")}
        autoCapitalize="none"
        inputMode="email"
        onChange={(event) => setDraft({ ...draft, email: event.target.value })}
        ref={field}
        required
        type="email"
        value={draft.email}
        {...held}
      />
      {checks.errorFor("settings-team-email")}
      <label htmlFor="settings-team-name">Name (optional)</label>
      <input
        id="settings-team-name"
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        value={draft.name}
        {...held}
      />
      <label htmlFor="settings-team-role">Role</label>
      <select
        id="settings-team-role"
        onChange={(event) => setDraft({ ...draft, role: event.target.value })}
        value={draft.role}
        {...held}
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
        <BusyButton busy={add.isPending} className="app-button" type="submit">
          {add.isPending ? "Adding…" : "Add teammate"}
        </BusyButton>
        <button className="text-button" onClick={() => setOpen(false)} type="button">
          Cancel
        </button>
      </div>
      {add.isError && !isFieldError(add.error) && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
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
      toast("Teammate removed.");
      refresh();
    }
  });
  const members = team.data?.members || [];
  const newLook = useNewLook();
  const [wasEmpty] = useState(() => rememberedEmptyList("team"));
  const loaded = team.data?.members;
  useEffect(() => {
    if (loaded) rememberEmptyList("team", !loaded.length);
  }, [loaded]);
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
      {team.isPending &&
        (newLook && wasEmpty ? (
          <GhostView label="Loading teammates">
            {noTeammates}
            <AddTeammate onDone={refresh} sites={[]} />
          </GhostView>
        ) : (
          <SkeletonRows rows={2} label="Loading teammates" />
        ))}
      {team.isError && <LoadError error={team.error} onRetry={() => team.refetch()} />}
      {team.isSuccess && (
        <>
          {members.length ? (
            <ul className="settings-list">
              {members.map((member) => (
                <li key={member.id}>
                  <span>
                    <strong>
                      <bdi>{member.name || member.email}</bdi>
                      {newLook && <SeatTags member={member} />}
                    </strong>
                    <small>
                      {teammateDetails(
                        member,
                        ROLES[member.role] || member.role,
                        member.hosts?.length
                          ? `${member.hosts.length} site${member.hosts.length === 1 ? "" : "s"}`
                          : "All sites",
                        !newLook && member.status === "invited" && "Invited, not joined yet",
                        !newLook && member.overLimit && "No seat on your plan"
                      )}
                    </small>
                  </span>
                  <ConfirmButton
                    confirmDescription={`Removes ${member.email || member.name || "this teammate"} from the workspace`}
                    confirmLabel="Confirm remove"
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
            noTeammates
          )}
          <AddTeammate onDone={refresh} sites={team.data?.sites || []} />
          {remove.isError && <StatusMessage tone="error">{remove.error.message}</StatusMessage>}
        </>
      )}
    </section>
  );
}
