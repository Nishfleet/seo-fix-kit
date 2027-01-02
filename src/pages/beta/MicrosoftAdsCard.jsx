import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { apiFetch } from "../../api.js";
import { Badge, LoadError } from "../../components/AppStates.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";

const KEY = ["microsoft-ads"];
const OUTCOMES = {
  connected: ["success", "Microsoft Advertising is connected. Your next audit checks its spend and search terms."],
  denied: ["error", "Microsoft sign-in was cancelled, so nothing was connected."],
  expired: ["error", "That Microsoft sign-in took too long or was opened in another browser. Try again."],
  locked: ["error", "Connecting Microsoft Advertising comes with a paid plan."],
  error: ["error", "Microsoft Advertising didn’t finish connecting. Try again."],
  unavailable: ["error", "Microsoft Advertising isn’t switched on yet."]
};

export function MicrosoftAdsCard() {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: KEY,
    queryFn: () => apiFetch("/api/microsoft-ads", { requireOkFlag: false })
  });
  const connect = useMutation({
    mutationFn: () => apiFetch("/api/microsoft-ads/connect", { method: "POST", body: {} }),
    onSuccess: (payload) => window.location.assign(payload.url)
  });
  const disconnect = useMutation({
    mutationFn: () => apiFetch("/api/microsoft-ads", { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY })
  });
  const [outcome] = useState(
    () => OUTCOMES[new URLSearchParams(window.location.search).get("microsoft") || ""] || null
  );
  const heading = useFocusWhenGone(Boolean(status.data?.connection));
  const data = status.data;
  if (!status.isError && !data?.configured) return null;
  const connection = data?.connection;

  return (
    <section className="app-card" aria-labelledby="microsoft-ads-title">
      <div className="app-card-head">
        <div>
          <h2 id="microsoft-ads-title" ref={heading} tabIndex={-1}>
            Microsoft Advertising
          </h2>
          <p className="app-card-subtle">
            Connect once. Every audit then checks the last 30 days of spend for searches that never convert, Quality
            Score and budgets, and suggests negative keywords. Nothing changes in your account unless you approve a
            change in a report.
          </p>
        </div>
        {data && !data.eligible && (
          <div className="app-card-actions">
            <a className="app-button-secondary" href="/pricing#plans">
              Unlock with a paid plan
            </a>
          </div>
        )}
        {data?.eligible && (!connection || connection.status !== "active") && (
          <div className="app-card-actions">
            <BusyButton
              className="app-button"
              disabled={connect.isPending}
              onClick={() => connect.mutate()}
              type="button"
            >
              {connect.isPending ? "Opening Microsoft…" : connection ? "Reconnect" : "Connect Microsoft Advertising"}
            </BusyButton>
          </div>
        )}
      </div>
      {outcome && <StatusMessage tone={outcome[0]}>{outcome[1]}</StatusMessage>}
      {status.isError && <LoadError error={status.error} onRetry={() => status.refetch()} />}
      {connect.error && <StatusMessage tone="error">{connect.error.message}</StatusMessage>}
      {connection && (
        <p className="app-card-text">
          {connection.status === "active" ? (
            <Badge tone="good">Connected</Badge>
          ) : (
            <Badge tone="bad">Needs reconnecting</Badge>
          )}{" "}
          {connection.email || "Microsoft account"}{" "}
          <BusyButton
            className="action-link"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate()}
            type="button"
          >
            Disconnect
          </BusyButton>
        </p>
      )}
      {disconnect.error && <StatusMessage tone="error">{disconnect.error.message}</StatusMessage>}
      {connection?.lastError && <StatusMessage tone="error">{connection.lastError}</StatusMessage>}
    </section>
  );
}
