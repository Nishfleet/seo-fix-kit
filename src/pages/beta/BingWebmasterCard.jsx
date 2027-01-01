import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { queryKeys } from "../../lib/queries.js";
import { disconnectBingWebmaster, fetchBingWebmasterStatus, saveBingWebmasterKey } from "../../lib/requests.js";
import { HelpLink } from "../../components/HelpLink.jsx";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { settleField } from "../../lib/settle-field.js";

export function BingWebmasterCard() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: queryKeys.bingWebmaster, queryFn: fetchBingWebmasterStatus });
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.bingWebmaster });
  const [apiKey, setApiKey] = useState("");
  const checks = useFieldErrors();
  const [savedSites, setSavedSites] = useState(null);
  const save = useMutation({
    mutationFn: (/** @type {string} */ value) => saveBingWebmasterKey(value.trim()),
    onSuccess: (payload, sent) => {
      settleField(setApiKey, sent, "");
      setSavedSites(payload.sites || []);
      refresh();
    },
    onError: (error) => {
      if (isFieldError(error)) checks.setError("bing-api-key", error.message);
    }
  });
  const disconnect = useMutation({ mutationFn: disconnectBingWebmaster, onSuccess: refresh });
  const heading = useFocusWhenGone(Boolean(status.data?.connection));
  const data = status.data;
  if (status.isSuccess && !data.configured) return null;
  const connection = data?.connection;
  const needsKey = data?.eligible && (!connection || connection.status !== "active");

  return (
    <section className="app-card" aria-labelledby="bing-webmaster-title">
      <div className="app-card-head">
        <div>
          <h2 id="bing-webmaster-title" ref={heading} tabIndex={-1}>
            Backlinks from Bing Webmaster Tools{" "}
            <HelpLink article="bing-webmaster-tools" label="Connect Bing Webmaster Tools" />
          </h2>
          <p className="app-card-subtle">
            Paste your free Bing Webmaster API key once. Every audit then pulls the links pointing at your most-linked
            pages and checks each one is still live, with fixes for lost, broken and risky links. Read-only.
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
      {status.isPending && <SkeletonRows rows={1} label="Loading your Bing Webmaster connection" />}
      {status.isError && <LoadError error={status.error} onRetry={() => status.refetch()} />}
      {disconnect.error && <StatusMessage tone="error">{disconnect.error.message}</StatusMessage>}
      {disconnect.isSuccess && (
        <StatusMessage tone="info">
          The key is deleted here. It still works at Bing until you change it there, under Settings, API access in Bing
          Webmaster Tools.
        </StatusMessage>
      )}
      {connection && (
        <p className="app-card-text">
          {connection.status === "active" ? (
            <Badge tone="good">Connected</Badge>
          ) : (
            <Badge tone="bad">Needs a new key</Badge>
          )}{" "}
          API key {connection.keyHint || "saved"}
        </p>
      )}
      {connection?.lastError && <StatusMessage tone="error">{connection.lastError}</StatusMessage>}
      {savedSites && (
        <StatusMessage tone="success">
          {savedSites.length ? (
            <>
              Connected. Your next audit of {savedSites.length === 1 ? "this site" : "these sites"} pulls backlinks:{" "}
              {savedSites.join(", ")}
            </>
          ) : (
            "Connected, but Bing lists no verified sites yet. Add and verify your site in Bing Webmaster Tools (you can import it from Search Console)."
          )}
        </StatusMessage>
      )}
      {needsKey && (
        <form
          {...checks.formProps}
          onSubmit={checks.guard((event) => {
            event.preventDefault();
            save.mutate(apiKey);
          })}
        >
          <label htmlFor="bing-api-key">Bing Webmaster API key</label>
          <input
            {...checks.fieldProps("bing-api-key", "API key")}
            autoComplete="off"
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="In Bing Webmaster Tools: Settings, API access, API key"
            spellCheck={false}
            required
            type="password"
            value={apiKey}
          />
          {checks.errorFor("bing-api-key")}
          <StatusMessage tone="error">{isFieldError(save.error) ? "" : save.error?.message}</StatusMessage>
          <div className="google-data-actions">
            <BusyButton className="app-button" disabled={save.isPending} type="submit">
              {save.isPending ? "Checking with Bing…" : "Save key"}
            </BusyButton>
          </div>
        </form>
      )}
      {connection && (
        <div className="google-data-actions">
          <BusyButton
            className="text-button"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate()}
            type="button"
          >
            {disconnect.isPending ? "Removing…" : "Remove key"}
          </BusyButton>
        </div>
      )}
    </section>
  );
}
