import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { passkeysSupported } from "../../lib/passkeys-support.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAccountSecurity, fetchWorkspaces, switchWorkspace } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";

/** @param {{ children?: import("react").ReactNode, asked?: { owner: string, passkeyHeld?: boolean,
 *   hasPasskey: boolean } | null }} props asked comes from the account summary, so the card arrives with the page */
export default function PasskeyRequiredCard({ children = null, asked = null }) {
  const queryClient = useQueryClient();
  const button = useNewLook() ? "app-button-secondary" : "app-button";
  const workspaces = useQuery({ queryKey: ["workspaces"], queryFn: fetchWorkspaces });
  const gate = workspaces.data ? workspaces.data.workspaces?.find((item) => item.needsPasskey) : asked;
  const security = useQuery({
    queryKey: queryKeys.accountSecurity,
    queryFn: fetchAccountSecurity,
    enabled: Boolean(gate)
  });
  const add = useMutation({
    mutationFn: async () => (await import("../../lib/passkeys.js")).addPasskey(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.accountSecurity })
  });
  const signIn = useMutation({
    mutationFn: async () => {
      await (await import("../../lib/passkeys.js")).signInWithPasskey();
      await switchWorkspace(gate.owner);
    },
    onSuccess: () => window.location.assign("/beta")
  });
  if (!workspaces.isSuccess && !gate) return null;
  if (!gate) return children;
  if (gate.passkeyHeld)
    return (
      <section className="app-card nl-home-note" aria-labelledby="passkey-required-title">
        <h2 id="passkey-required-title">Your new passkey is waiting for {gate.owner}</h2>
        <p className="app-card-subtle">
          Passkeys added after an email-link sign-in, or before you joined, open a team workspace once the owner
          approves them, or 24 hours after they were added, you joined or the owner turned the rule on, whichever is
          latest. We’ve emailed the owner. Your own workspace works as usual.
        </p>
      </section>
    );
  const supported = passkeysSupported();
  const hasPasskey = security.data ? Boolean(security.data.passkeys?.length) : Boolean(asked?.hasPasskey);
  const busy = add.isPending || signIn.isPending;
  const failure = add.error || signIn.error;
  return (
    <section className="app-card nl-home-note" aria-labelledby="passkey-required-title">
      <div className="app-card-head">
        <div>
          <h2 id="passkey-required-title">Sign in with a passkey to open {gate.owner}’s workspace</h2>
          <p className="app-card-subtle">
            {!supported
              ? "This browser can’t use passkeys. Open SEO Fix Kit in a newer browser or on your phone, add a passkey there, then sign in with it."
              : hasPasskey
                ? "The workspace owner asks every teammate to sign in with a passkey. Use yours now and we’ll take you straight there."
                : "The workspace owner asks every teammate to sign in with a passkey. Add one with Face ID, Touch ID, Windows Hello or your phone, then sign in with it. It takes a few seconds."}
          </p>
        </div>
        {supported && (security.isSuccess || asked) && (
          <div className="app-card-actions">
            {hasPasskey ? (
              <BusyButton className={button} disabled={busy} onClick={() => signIn.mutate()} type="button">
                {signIn.isPending ? "Waiting for your passkey…" : "Sign in with your passkey"}
              </BusyButton>
            ) : (
              <BusyButton className={button} disabled={busy} onClick={() => add.mutate()} type="button">
                {add.isPending ? "Waiting for your device…" : "Add a passkey"}
              </BusyButton>
            )}
          </div>
        )}
      </div>
      {add.isSuccess && hasPasskey && <StatusMessage tone="success">Passkey added. Now sign in with it.</StatusMessage>}
      {failure && <StatusMessage tone="error">{failure.message}</StatusMessage>}
    </section>
  );
}
