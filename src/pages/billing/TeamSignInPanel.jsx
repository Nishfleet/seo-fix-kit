import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { apiFetch } from "../../api.js";

const TEAM_SIGN_IN_KEY = ["team-sign-in"];
const loadTeamSignIn = () =>
  apiFetch("/api/account/team-sign-in", { fallbackError: "Teammate sign-in settings didn’t load." });
const saveTeamSignIn = (requirePasskey) =>
  apiFetch("/api/account/team-sign-in", {
    method: "PUT",
    body: { requirePasskey },
    fallbackError: "That setting didn’t save. Try again."
  });

export default function TeamSignInPanel() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: TEAM_SIGN_IN_KEY, queryFn: loadTeamSignIn });
  const save = useMutation({
    mutationFn: saveTeamSignIn,
    onSuccess: (data) => queryClient.setQueryData(TEAM_SIGN_IN_KEY, data)
  });
  const data = settings.data;
  if (!data) return null;
  const on = save.isPending ? save.variables : Boolean(data.requirePasskey);
  const missing = data.withoutPasskey || [];
  return (
    <>
      <div className="app-card-head">
        <div>
          <h3 id="team-sign-in-title">Require a passkey for teammates</h3>
          <p className="app-card-subtle">
            {on
              ? "On. Teammates open this workspace only after signing in with a passkey, or with single sign-on from a company domain you verified. With an email link they stay in their own workspace and are shown how to add a passkey. You see every passkey they add or remove in Account activity."
              : "Off. Teammates can open this workspace after signing in with an email link."}
          </p>
          {data.teammates > 0 && (
            <p className="app-card-subtle" role="status">
              {data.withPasskey} of {data.teammates} {data.teammates === 1 ? "teammate has" : "teammates have"} a
              passkey{missing.length ? `. Still to add one: ${missing.join(", ")}` : ""}.
            </p>
          )}
        </div>
        <button
          aria-checked={on}
          aria-labelledby="team-sign-in-title"
          className={`app-switch${on ? " on" : ""}`}
          disabled={save.isPending}
          onClick={() => save.mutate(!on)}
          role="switch"
          type="button"
        >
          <span aria-hidden="true" />
        </button>
      </div>
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </>
  );
}
