import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { apiFetch } from "../../api.js";

const SSO_SETTINGS_KEY = ["sso-settings"];
const loadSettings = () => apiFetch("/api/sso/settings", { fallbackError: "Your sign-in settings didn’t load." });
const saveSettings = (requireSso) =>
  apiFetch("/api/sso/settings", {
    method: "POST",
    body: { requireSso },
    fallbackError: "That setting didn’t save. Try again."
  });

export function SsoCard() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: SSO_SETTINGS_KEY, queryFn: loadSettings });
  const save = useMutation({
    mutationFn: saveSettings,
    onSuccess: (data) => queryClient.setQueryData(SSO_SETTINGS_KEY, data)
  });
  const data = settings.data;
  if (!data?.providers?.length) return null;
  const ready = data.unlocked && data.eligible && !data.claimedByOther;
  const enabled = save.isPending ? save.variables : Boolean(data.requireSso);
  return (
    <section className="app-card email-updates" aria-labelledby="sso-title">
      <div className="app-card-head">
        <div>
          <h2 id="sso-title">Require single sign-on</h2>
          <p className="app-card-subtle">
            {ready
              ? `Everyone with an @${data.domain} address signs in with Google Workspace or Microsoft instead of an email link.`
              : !data.unlocked
                ? "Your team can sign in with Google Workspace or Microsoft. Included with Agency Workspace."
                : data.claimedByOther
                  ? `Another account already manages sign-in for ${data.domain}.`
                  : "Single sign-on needs a company email domain. You’re signed in with a personal address."}
          </p>
        </div>
        {ready ? (
          <button
            aria-checked={enabled}
            aria-labelledby="sso-title"
            className={`app-switch${enabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate(!enabled)}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        ) : (
          !data.unlocked && (
            <div className="app-card-actions">
              <a className="app-button-secondary" href="/pricing#plans">
                See Agency Workspace
              </a>
            </div>
          )
        )}
      </div>
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </section>
  );
}
