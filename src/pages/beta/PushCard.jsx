import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { queryKeys } from "../../lib/queries.js";
import { pushSettingsQuery } from "../../lib/settings-tab-queries.js";
import { deletePushSubscription, savePushSubscription, sendTestPush } from "../../lib/requests.js";
import { currentPushSubscription, deviceLabel, pushSupport, subscribeToPush } from "../../lib/push.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";

export default function PushCard() {
  const queryClient = useQueryClient();
  const settings = useQuery(pushSettingsQuery);
  const [support] = useState(pushSupport);
  const [endpoint, setEndpoint] = useState("");
  const [note, setNote] = useState({ at: "", tone: "idle", text: "" });

  useEffect(() => {
    if (support !== "ready") return;
    let live = true;
    currentPushSubscription().then((subscription) => live && setEndpoint(subscription?.endpoint || ""));
    return () => {
      live = false;
    };
  }, [support]);

  const mine = settings.data?.subscriptions?.find((item) => item.endpoint === endpoint) || null;
  const kinds = settings.data?.kinds || [];
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.pushSettings });

  const turnOn = useMutation({
    mutationFn: async () => {
      const subscription = await subscribeToPush(settings.data.publicKey);
      const json = subscription.toJSON();
      await savePushSubscription({
        endpoint: json.endpoint,
        keys: json.keys,
        kinds: settings.data.defaultKinds,
        deviceLabel: deviceLabel()
      });
      return json.endpoint;
    },
    onSuccess: (value) => {
      setEndpoint(value);
      setNote({ at: "switch", tone: "success", text: "Push is on for this device." });
      refresh();
    },
    onError: (error) => setNote({ at: "switch", tone: "error", text: error.message })
  });

  const turnOff = useMutation({
    mutationFn: async () => {
      const subscription = await currentPushSubscription();
      await deletePushSubscription(endpoint);
      await subscription?.unsubscribe();
    },
    onSuccess: () => {
      setEndpoint("");
      setNote({ at: "switch", tone: "success", text: "Push is off for this device." });
      refresh();
    },
    onError: (error) => setNote({ at: "switch", tone: "error", text: error.message })
  });

  const saveKinds = useMutation({
    mutationFn: async (next) => {
      const subscription = await currentPushSubscription();
      const json = subscription.toJSON();
      return savePushSubscription({
        endpoint: json.endpoint,
        keys: json.keys,
        kinds: next,
        deviceLabel: deviceLabel()
      });
    },
    onSuccess: refresh,
    onError: (error) => setNote({ at: "", tone: "error", text: error.message })
  });

  const test = useMutation({
    mutationFn: () => sendTestPush(endpoint),
    onSuccess: () => setNote({ at: "", tone: "success", text: "Sent. It should arrive in a few seconds." }),
    onError: (error) => setNote({ at: "", tone: "error", text: error.message })
  });

  const on = Boolean(mine);
  const busy = turnOn.isPending || turnOff.isPending;
  const configured = Boolean(settings.data?.configured);
  if (settings.isSuccess && !configured) return null;
  const blocked = support === "denied";

  return (
    <section className="app-card push-card" aria-labelledby="push-title">
      <div className="app-card-head">
        <div>
          <h2 id="push-title">
            Push notifications <HelpLink article="install-app" label="Install the app and get push alerts" />
          </h2>
          <p className="app-card-subtle">
            Get an alert on this device when something needs you: a critical change, a drop in clicks, a fix that comes
            back or a problem assigned to you.
          </p>
        </div>
        {settings.isSuccess && configured && support === "ready" && (
          <BusyButton
            aria-checked={on}
            aria-labelledby="push-title"
            className={`app-switch${on ? " on" : ""}`}
            disabled={busy}
            onClick={() => (on ? turnOff.mutate() : turnOn.mutate())}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
        )}
      </div>
      {note.at === "switch" && <StatusMessage tone={note.tone}>{note.text}</StatusMessage>}
      {settings.isPending && <SkeletonRows rows={1} label="Loading push settings" />}
      {settings.isError && <LoadError error={settings.error} onRetry={() => settings.refetch()} />}
      {settings.isSuccess && !configured && (
        <p className="quiet-note">
          Push alerts aren’t switched on for SEO Fix Kit yet. Email and chat alerts still work.
        </p>
      )}
      {settings.isSuccess && configured && support === "install" && (
        <p className="quiet-note">
          On iPhone and iPad, add SEO Fix Kit to your Home Screen first: tap Share, then Add to Home Screen, and open it
          from there.
        </p>
      )}
      {settings.isSuccess && configured && support === "unsupported" && (
        <p className="quiet-note">This browser can’t receive push alerts. Try Chrome, Edge, Firefox or Safari.</p>
      )}
      {settings.isSuccess && configured && blocked && (
        <p className="quiet-note">
          Notifications are blocked for this site. Allow them in your browser’s site settings, then reload.
        </p>
      )}
      {on && (
        <fieldset className="push-kinds">
          <legend>Alert me when</legend>
          {kinds.map((kind) => (
            <label key={kind.key}>
              <input
                checked={mine.kinds.includes(kind.key)}
                onChange={(event) =>
                  saveKinds.mutate(
                    event.target.checked ? [...mine.kinds, kind.key] : mine.kinds.filter((item) => item !== kind.key)
                  )
                }
                type="checkbox"
                {...busyControl(saveKinds.isPending)}
              />
              {kind.label}
            </label>
          ))}
          <BusyButton
            className="app-button-secondary"
            disabled={test.isPending}
            onClick={() => test.mutate()}
            type="button"
          >
            Send a test
          </BusyButton>
        </fieldset>
      )}
      {settings.data?.subscriptions?.length > (on ? 1 : 0) && (
        <p className="quiet-note">
          Also on:{" "}
          {settings.data.subscriptions
            .filter((item) => item.endpoint !== endpoint)
            .map((item) => item.deviceLabel || "another device")
            .join(", ")}
        </p>
      )}
      {note.at !== "switch" && <StatusMessage tone={note.tone}>{note.text}</StatusMessage>}
    </section>
  );
}
