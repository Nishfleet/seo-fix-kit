import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { passkeysSupported } from "../../lib/passkeys-support.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAccountSecurity } from "../../lib/requests.js";
import { storageGet, storageSet } from "../../storage.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";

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
    <section ref={handOnFocus} className="passkey-line" aria-label="Sign in without email">
      <p>
        Skip the email next time: sign in with Face ID, Touch ID, Windows Hello or your phone.{" "}
        <BusyButton className="text-button" disabled={add.isPending} onClick={() => add.mutate()} type="button">
          {add.isPending ? "Waiting for your device…" : "Add a passkey"}
        </BusyButton>
      </p>
      <button aria-label="Dismiss" className="passkey-line-dismiss" onClick={dismiss} type="button">
        ×
      </button>
      {add.isError && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
    </section>
  );
}
