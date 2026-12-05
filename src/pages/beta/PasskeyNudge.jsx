import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { passkeysSupported } from "../../lib/passkeys-support.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAccountSecurity } from "../../lib/requests.js";
import { storageGet, storageSet } from "../../storage.js";

const DISMISSED_KEY = "sfk_passkey_nudge_dismissed";

export default function PasskeyNudge() {
  const queryClient = useQueryClient();
  const [hidden, setHidden] = useState(() => !passkeysSupported() || storageGet(DISMISSED_KEY, "local") === "1");
  const security = useQuery({ queryKey: queryKeys.accountSecurity, queryFn: fetchAccountSecurity, enabled: !hidden });
  const add = useMutation({
    mutationFn: async () => (await import("../../lib/passkeys.js")).addPasskey(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.accountSecurity })
  });
  if (hidden || !security.data) return null;
  if (add.isSuccess) {
    return <StatusMessage tone="success">Passkey added. Next time, sign in with it instead of an email.</StatusMessage>;
  }
  if (security.data.passkeys.length) return null;
  const dismiss = () => {
    storageSet(DISMISSED_KEY, "1", "local");
    setHidden(true);
  };
  return (
    <section className="app-card" aria-labelledby="passkey-nudge-title">
      <div className="app-card-head">
        <div>
          <h2 id="passkey-nudge-title">Skip the email next time</h2>
          <p className="app-card-subtle">
            Add a passkey and sign in with Face ID, Touch ID, Windows Hello or your phone. The email link still works.
          </p>
        </div>
        <div className="app-card-actions">
          <button className="app-button-secondary" disabled={add.isPending} onClick={() => add.mutate()} type="button">
            {add.isPending ? "Waiting for your device…" : "Add a passkey"}
          </button>
          <button className="text-button" onClick={dismiss} type="button">
            Not now
          </button>
        </div>
      </div>
      {add.isError && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
    </section>
  );
}
