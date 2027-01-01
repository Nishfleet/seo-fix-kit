import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { apiFetch } from "../../api.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchWorkspaces, switchWorkspace } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";

const ROLE_LABELS = { admin: "an admin", editor: "an editor", viewer: "a viewer" };

/** @param {{ owner: string, accept: boolean }} choice */
const answer = ({ owner, accept }) =>
  apiFetch("/api/team/invites", {
    method: "POST",
    body: { owner, accept },
    fallbackError: "That didn’t save. Try again."
  });

/** @param {{ invited?: { owner: string, role: string }[] }} props from the account summary, so the card arrives
 *   with the page */
export default function TeamInviteCard({ invited = [] }) {
  const queryClient = useQueryClient();
  const button = useNewLook() ? "app-button-secondary" : "app-button";
  const workspaces = useQuery({ queryKey: ["workspaces"], queryFn: fetchWorkspaces });
  const reply = useMutation({
    /** @param {{ owner: string, accept: boolean }} choice */
    mutationFn: async (choice) => {
      await answer(choice);
      if (choice.accept) await switchWorkspace(choice.owner).catch(() => {});
      return choice;
    },
    onSuccess: (choice) => {
      if (choice.accept) return window.location.assign("/beta");
      queryClient.invalidateQueries({ queryKey: queryKeys.account });
      return queryClient.invalidateQueries({ queryKey: ["workspaces"] });
    }
  });
  const invites = workspaces.data?.invites || invited;
  if (!invites.length) return null;
  return invites.map((invite) => (
    <section
      ref={handOnFocus}
      className="app-card nl-home-note"
      aria-labelledby={`invite-${invite.owner}`}
      key={invite.owner}
    >
      <div className="app-card-head">
        <div>
          <h2 id={`invite-${invite.owner}`}>{invite.owner} invited you to their workspace</h2>
          <p className="app-card-subtle">
            Join as {ROLE_LABELS[invite.role] || "an editor"} to work on their sites. Don’t know them? Decline, and
            nothing changes.
          </p>
        </div>
        <div className="app-card-actions">
          <BusyButton
            className={button}
            disabled={reply.isPending}
            onClick={() => reply.mutate({ owner: invite.owner, accept: true })}
            type="button"
          >
            Join
          </BusyButton>
          <BusyButton
            className="text-button"
            disabled={reply.isPending}
            onClick={() => reply.mutate({ owner: invite.owner, accept: false })}
            type="button"
          >
            Decline
          </BusyButton>
        </div>
      </div>
      {reply.isError && <StatusMessage tone="error">{reply.error.message}</StatusMessage>}
    </section>
  ));
}
