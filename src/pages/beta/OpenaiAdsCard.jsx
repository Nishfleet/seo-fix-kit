import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { apiFetch } from "../../api.js";
import { Badge, LoadError } from "../../components/AppStates.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { settleField } from "../../lib/settle-field.js";

const KEY = ["openai-ads"];

export function OpenaiAdsCard() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: KEY, queryFn: () => apiFetch("/api/openai-ads", { requireOkFlag: false }) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const [apiKey, setApiKey] = useState("");
  const checks = useFieldErrors();
  const save = useMutation({
    mutationFn: (/** @type {string} */ value) =>
      apiFetch("/api/openai-ads", { method: "PUT", body: { apiKey: value.trim() } }),
    onSuccess: (_data, sent) => {
      settleField(setApiKey, sent, "");
      refresh();
    }
  });
  const disconnect = useMutation({
    mutationFn: () => apiFetch("/api/openai-ads", { method: "DELETE" }),
    onSuccess: refresh
  });
  const heading = useFocusWhenGone(Boolean(status.data?.connection));
  const data = status.data;
  if (!status.isError && !data?.configured) return null;
  const connection = data?.connection;
  const needsKey = data?.eligible && (!connection || connection.status !== "active");

  return (
    <section className="app-card" aria-labelledby="openai-ads-title">
      <div className="app-card-head">
        <div>
          <h2 id="openai-ads-title" ref={heading} tabIndex={-1}>
            ChatGPT ads (OpenAI Ads)
          </h2>
          <p className="app-card-subtle">
            Paste your OpenAI Ads API key once. Every audit then checks the last 30 days of ChatGPT ad spend, clicks and
            click rate per campaign, next to how often ChatGPT names you for free. Nothing changes in your account
            unless you approve a change in a report.
          </p>
        </div>
        {data && !data.eligible && (
          <div className="app-card-actions">
            <a className="app-button-secondary" href="/pricing#plans">
              Unlock with a paid plan
            </a>
          </div>
        )}
      </div>
      {status.isError && <LoadError error={status.error} onRetry={() => status.refetch()} />}
      {connection && (
        <p className="app-card-text">
          {connection.status === "active" ? (
            <Badge tone="good">Connected</Badge>
          ) : (
            <Badge tone="bad">Needs a new key</Badge>
          )}{" "}
          {connection.accountName || "Ad account"} · key {connection.keyHint || "saved"}{" "}
          <BusyButton
            className="action-link"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate()}
            type="button"
          >
            Remove key
          </BusyButton>
        </p>
      )}
      {disconnect.error && <StatusMessage tone="error">{disconnect.error.message}</StatusMessage>}
      {connection?.lastError && <StatusMessage tone="error">{connection.lastError}</StatusMessage>}
      {needsKey && (
        <form
          {...checks.formProps}
          onSubmit={checks.guard((event) => {
            event.preventDefault();
            save.mutate(apiKey);
          })}
        >
          <label htmlFor="openai-ads-key">OpenAI Ads API key</label>
          <input
            {...checks.fieldProps("openai-ads-key", "API key")}
            autoComplete="off"
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="In Ads Manager: Settings, API keys"
            spellCheck={false}
            required
            type="password"
            value={apiKey}
          />
          {checks.errorFor("openai-ads-key")}
          <StatusMessage tone="error">{save.error?.message}</StatusMessage>
          <div className="google-data-actions">
            <BusyButton className="app-button" disabled={save.isPending} type="submit">
              {save.isPending ? "Checking with OpenAI…" : "Save key"}
            </BusyButton>
          </div>
        </form>
      )}
    </section>
  );
}
