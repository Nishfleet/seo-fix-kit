import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../../StatusMessage.jsx";
import { Badge, LoadError, SkeletonRows } from "../../../components/AppStates.jsx";
import { CopyButton } from "../../../components/CopyButton.jsx";
import { SENDER_DOMAINS_ENABLED } from "../../../../shared/feature-switches.js";
import { get, send, KEYS } from "./helpers.js";
import { IntakeLink } from "./Intake.jsx";
import { useFieldErrors } from "../../../lib/use-field-errors.jsx";
import { busyControl } from "../../../lib/busy-control.js";
import { BusyButton } from "../../../components/BusyButton.jsx";
import { toast } from "../../../lib/toast.js";

export function SettingsTab() {
  const queryClient = useQueryClient();
  const sender = useQuery({ queryKey: KEYS.sender, queryFn: () => get("/api/agency/sender") });
  const clients = useQuery({ queryKey: KEYS.clients, queryFn: () => get("/api/agency/clients") });
  const [form, setForm] = useState(/** @type {Record<string, string> | null} */ (null));
  const checks = useFieldErrors();
  const save = useMutation({
    mutationFn: () => send("PUT", "/api/agency/sender", form),
    onSuccess: (data) => {
      setForm(null);
      queryClient.setQueryData(KEYS.sender, data);
      toast("Client emails saved.");
    }
  });
  const verify = useMutation({
    mutationFn: () => send("POST", "/api/agency/sender/verify"),
    onSuccess: (data) => queryClient.setQueryData(KEYS.sender, { ok: true, sender: data.sender })
  });
  if (sender.isPending) return <SkeletonRows rows={2} label="Loading settings" />;
  if (sender.isError) return <LoadError error={sender.error} onRetry={() => sender.refetch()} />;
  const current = sender.data.sender;
  const values = form || {
    senderName: current.senderName,
    replyTo: current.replyTo,
    senderAddress: current.senderAddress
  };
  const field = (name) => ({
    value: values[name] || "",
    onChange: (event) => setForm({ ...values, [name]: event.target.value })
  });
  const held = busyControl(save.isPending);
  const dnsError = !current.verified && (verify.data?.error || current.lastError);
  return (
    <>
      {clients.data?.unlocked && (
        <section className="app-card" aria-labelledby="agency-intake-link">
          <div className="app-card-head">
            <div>
              <h2 id="agency-intake-link">New client form</h2>
              <p className="app-card-subtle">
                If the link was shared too widely or brings in junk answers, turn it off or make a new one.
              </p>
            </div>
          </div>
          <div className="agency-actions">
            <IntakeLink manage url={clients.data.intakeUrl} />
          </div>
        </section>
      )}
      <section className="app-card" aria-labelledby="agency-sender">
        <div className="app-card-head">
          <div>
            <h2 id="agency-sender">Client emails</h2>
            <p className="app-card-subtle">Portal invites and sign-in links go out in your name.</p>
          </div>
        </div>
        <form
          {...checks.formProps}
          className="agency-form"
          onSubmit={checks.guard((event) => {
            event.preventDefault();
            save.mutate();
          })}
        >
          <div className="agency-fields">
            <div>
              <label htmlFor="sender-name">Sender name</label>
              <input
                id="sender-name"
                maxLength={80}
                placeholder={current.agencyName}
                {...field("senderName")}
                {...held}
              />
            </div>
            <div>
              <label htmlFor="sender-reply">Replies go to</label>
              <input
                {...checks.fieldProps("sender-reply", "Replies go to")}
                placeholder="you@youragency.com"
                type="email"
                {...field("replyTo")}
                {...held}
              />
              {checks.errorFor("sender-reply")}
            </div>
            {SENDER_DOMAINS_ENABLED && (
              <div>
                <label htmlFor="sender-address">Send from your domain (optional)</label>
                <input
                  {...checks.fieldProps("sender-address", "Send-from address")}
                  placeholder="reports@youragency.com"
                  type="email"
                  {...field("senderAddress")}
                  {...held}
                />
                {checks.errorFor("sender-address")}
              </div>
            )}
          </div>
          <div className="agency-actions">
            <BusyButton className="app-button" disabled={save.isPending || !form} type="submit">
              {save.isPending ? "Saving…" : "Save"}
            </BusyButton>
          </div>
        </form>
        {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
        <dl className="agency-answers">
          <div>
            <dt>From</dt>
            <dd className="agency-mono">{current.from}</dd>
          </div>
          {current.replyToShown && (
            <div>
              <dt>Reply-To</dt>
              <dd className="agency-mono">{current.replyToShown}</dd>
            </div>
          )}
        </dl>
        {!SENDER_DOMAINS_ENABLED && !current.active && (
          <p className="app-card-subtle">
            Want client emails to come from your own domain? Email{" "}
            <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> and we will tell you when it is ready.
          </p>
        )}
      </section>
      {SENDER_DOMAINS_ENABLED && current.senderAddress && (
        <section className="app-card" aria-labelledby="agency-sender-domain">
          <div className="app-card-head">
            <h2 id="agency-sender-domain">Your sending domain</h2>
            <Badge tone={current.active ? "good" : current.verified ? "warn" : "neutral"}>
              {current.active ? "Sending from your domain" : current.verified ? "Waiting for setup" : "Not verified"}
            </Badge>
          </div>
          {!current.verified && (
            <>
              <p className="app-card-text">Add this TXT record at your DNS provider, then check it.</p>
              <dl className="agency-answers">
                <div>
                  <dt>Name</dt>
                  <dd className="agency-mono">{current.dnsName}</dd>
                </div>
                <div>
                  <dt>Value</dt>
                  <dd className="agency-mono">
                    {current.dnsValue} <CopyButton className="text-button" label="Copy" value={current.dnsValue} />
                  </dd>
                </div>
              </dl>
              <div className="agency-actions">
                <BusyButton
                  className="app-button-secondary"
                  disabled={verify.isPending}
                  onClick={() => verify.mutate()}
                  type="button"
                >
                  {verify.isPending ? "Checking…" : "Check DNS"}
                </BusyButton>
              </div>
            </>
          )}
          {current.verified && !current.onboarded && (
            <p className="app-card-text">
              Verified. Sending from this domain still has to be switched on at our end, so email support with the
              domain. Until then, emails go from our address with your sender name.
            </p>
          )}
          {dnsError && <StatusMessage tone="error">{dnsError}</StatusMessage>}
          {verify.error && <StatusMessage tone="error">{verify.error.message}</StatusMessage>}
        </section>
      )}
    </>
  );
}
