import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, LoadError } from "../../components/AppStates.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { apiFetch } from "../../api.js";
import { BusyButton } from "../../components/BusyButton.jsx";

const SSO_SETTINGS_KEY = ["sso-settings"];
const loadSettings = () => apiFetch("/api/sso/settings", { fallbackError: "Your sign-in settings didn’t load." });
const saveSettings = (requireSso) =>
  apiFetch("/api/sso/settings", {
    method: "POST",
    body: { requireSso },
    fallbackError: "That setting didn’t save. Try again."
  });
const checkDns = () =>
  apiFetch("/api/sso/verify", { method: "POST", fallbackError: "We couldn’t check your DNS. Try again." });

export function SsoCard() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: SSO_SETTINGS_KEY, queryFn: loadSettings });
  const save = useMutation({
    mutationFn: saveSettings,
    onSuccess: (data) => queryClient.setQueryData(SSO_SETTINGS_KEY, data)
  });
  const verify = useMutation({
    mutationFn: checkDns,
    onSuccess: (data) => queryClient.setQueryData(SSO_SETTINGS_KEY, data)
  });
  const data = settings.data;
  if (!data && settings.errorUpdatedAt) {
    return (
      <section className="app-card" aria-labelledby="sso-title">
        <div className="app-card-head">
          <h2 id="sso-title">Require single sign-on</h2>
        </div>
        <LoadError error={settings.error} what="your single sign-on settings" onRetry={() => settings.refetch()} />
      </section>
    );
  }
  if (!data?.providers?.length) return null;
  const ready = data.unlocked && data.eligible && !data.claimedByOther;
  const enabled = save.isPending ? save.variables : Boolean(data.requireSso);
  const pendingDns = ready && enabled && !save.isPending && !data.verified && data.verification;
  return (
    <section className="app-card email-updates" aria-labelledby="sso-title">
      <div className="app-card-head">
        <div>
          <div className="site-row-title">
            <h2 id="sso-title">Require single sign-on</h2>
            {ready && data.requireSso && (
              <Badge tone={data.verified ? "good" : "warn"}>
                {data.verified ? "Domain verified" : "Waiting for DNS"}
              </Badge>
            )}
          </div>
          <p className="app-card-subtle">
            {pendingDns ? (
              <>Add this DNS record to prove you own {data.domain}. Email links keep working until it’s verified.</>
            ) : ready ? (
              <>
                Everyone with an @{data.domain} address signs in with Google Workspace or Microsoft instead of an email
                link.
              </>
            ) : !data.unlocked ? (
              "Your team can sign in with Google Workspace or Microsoft. Included with Agency Workspace."
            ) : data.claimedByOther ? (
              <>Another account already manages sign-in for {data.domain}.</>
            ) : (
              "Single sign-on needs a company email domain. You’re signed in with a personal address."
            )}
          </p>
        </div>
        {ready ? (
          <BusyButton
            aria-checked={enabled}
            aria-labelledby="sso-title"
            className={`app-switch${enabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate(!enabled)}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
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
      {pendingDns && (
        <>
          <dl className="verification-records">
            <div className="verification-record">
              <dt>DNS TXT record</dt>
              {[
                ["Name", data.verification.name],
                ["Value", data.verification.value]
              ].map(([label, value]) => (
                <dd key={label}>
                  <span className="verification-field-label">{label}</span>
                  <code>{value}</code>
                  <CopyButton className="text-button accent-text" label={`Copy ${label.toLowerCase()}`} value={value} />
                </dd>
              ))}
            </div>
          </dl>
          <div className="app-card-actions">
            <BusyButton
              className="app-button"
              disabled={verify.isPending}
              onClick={() => verify.mutate()}
              type="button"
            >
              {verify.isPending ? "Checking…" : "Check DNS"}
            </BusyButton>
          </div>
        </>
      )}
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
      {verify.isError && <StatusMessage tone="error">{verify.error.message}</StatusMessage>}
    </section>
  );
}
