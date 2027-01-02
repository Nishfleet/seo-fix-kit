import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatCount, hostKey } from "../../lib/format.js";
import { fetchAnalyticsSources } from "../../lib/requests.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const QUERY_KEY = ["analytics-sources"];
const FIELD_LABELS = {
  plausible: {
    siteId: "Site domain, as Plausible shows it",
    apiKey: "Stats API key",
    baseUrl: "Self-hosted address (leave empty for plausible.io)"
  },
  matomo: { baseUrl: "Matomo address, like https://you.matomo.cloud", siteId: "Site ID", token: "Auth token" },
  fathom: { siteId: "Site ID", apiKey: "API key" },
  posthog: {
    projectId: "Project ID",
    apiKey: "Personal API key",
    baseUrl: "Self-hosted or EU address (leave empty for US Cloud)"
  },
  umami: {
    websiteId: "Website ID",
    apiKey: "API key",
    baseUrl: "Self-hosted address (leave empty for Umami Cloud)"
  }
};
const HELP = {
  plausible: "In Plausible: Account settings, API keys, New API key, Stats API.",
  matomo: "In Matomo: Administration, Personal, Security, Create new token. A view-only user is enough.",
  fathom: "In Fathom: Settings, API, Create new key with read access to this site. The site ID is in the embed code.",
  posthog:
    "In PostHog: Settings, Personal API keys, Create key with Query read for this project. The project ID is in the project’s address. For EU Cloud use https://eu.posthog.com.",
  umami:
    "In Umami Cloud: Settings, API keys, Create key. The website ID is under Settings, Websites, Edit. A self-hosted Umami takes an API token instead."
};
const SECRET = /apiKey|token/;

async function call(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again."));
  return payload;
}

function SourceForm({ host, providers, onSaved, onCancel, formRef, fieldRef }) {
  const checks = useFieldErrors();
  const [provider, setProvider] = useState("plausible");
  const [config, setConfig] = useState({});
  const save = useMutation({
    mutationFn: () => call("/api/analytics-sources", { method: "PUT", body: { host, provider, config } }),
    onSuccess: (payload) => onSaved(payload)
  });
  const optional = (field) => Boolean(providers[provider]?.optional?.includes(field));
  const held = busyControl(save.isPending);
  return (
    <form
      {...checks.formProps}
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        save.mutate();
      })}
      ref={formRef}
    >
      <label htmlFor={`source-${host}`}>Analytics</label>
      <select
        id={`source-${host}`}
        ref={fieldRef}
        onChange={(event) => {
          setProvider(event.target.value);
          setConfig({});
        }}
        value={provider}
        {...held}
      >
        {Object.entries(providers).map(([id, spec]) => (
          <option key={id} value={id}>
            {spec.label}
          </option>
        ))}
      </select>
      <small>{HELP[provider]}</small>
      {providers[provider].fields.map((field) => (
        <Fragment key={field}>
          <label>
            {FIELD_LABELS[provider][field]}
            <input
              {...checks.fieldProps(`source-${host}-${field}`, FIELD_LABELS[provider][field])}
              autoComplete="off"
              onChange={(event) => setConfig({ ...config, [field]: event.target.value })}
              required={!optional(field)}
              spellCheck={false}
              type={SECRET.test(field) ? "password" : "text"}
              value={config[field] || ""}
              {...held}
            />
          </label>
          {checks.errorFor(`source-${host}-${field}`)}
        </Fragment>
      ))}
      <StatusMessage tone="error">{save.error?.message}</StatusMessage>
      <div className="google-data-actions">
        <BusyButton className="app-button" disabled={save.isPending} type="submit">
          {save.isPending ? <>Checking with {providers[provider].label}…</> : "Connect"}
        </BusyButton>
        <button className="text-button" onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
    </form>
  );
}

function SourceRow({ host, source, providers, onChanged }) {
  const [editing, setEditing] = useState(false);
  const { openerProps, region, field } = useInPlaceForm(editing, setEditing);
  const [saved, setSaved] = useState(null);
  const remove = useMutation({
    mutationFn: () => call(`/api/analytics-sources/${encodeURIComponent(host)}`, { method: "DELETE" }),
    onSuccess: () => {
      setSaved(null);
      onChanged();
    }
  });
  return (
    <li className="google-data-site">
      <div className="site-row-title">
        <h3>{host}</h3>
        {source && <Badge tone="good">{source.providerLabel}</Badge>}
      </div>
      {!editing && (
        <p>
          {source ? (
            <>
              Traffic from {source.providerLabel} ({source.label})
            </>
          ) : (
            "Traffic from GA4, if it is linked"
          )}{" "}
          <button {...openerProps} className="text-button" onClick={() => setEditing(true)} type="button">
            {source ? "Change" : "Use Plausible, Fathom, Matomo, PostHog or Umami"}
          </button>
          {source && (
            <BusyButton
              ref={handOnFocus}
              className="text-button"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
              type="button"
            >
              {remove.isPending ? "Switching…" : "Switch back to GA4"}
            </BusyButton>
          )}
        </p>
      )}
      {saved && (
        <StatusMessage tone="success">
          Connected. {formatCount(saved.lastWeek?.sessions || 0)}{" "}
          {forCount(saved.lastWeek?.sessions, "visit", "visits")} came from search engines last week. Your next audit
          uses them.
        </StatusMessage>
      )}
      <StatusMessage tone="error">{remove.error?.message}</StatusMessage>
      {editing && (
        <SourceForm
          fieldRef={field}
          formRef={region}
          host={host}
          onCancel={() => setEditing(false)}
          onSaved={(payload) => {
            setEditing(false);
            setSaved(payload);
            onChanged();
          }}
          providers={providers}
        />
      )}
    </li>
  );
}

export function AnalyticsSourceCard({ sites = [] }) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: QUERY_KEY, queryFn: fetchAnalyticsSources });
  const data = status.data;
  const verified = sites.filter((site) => site.status === "verified").map((site) => hostKey(site.host));
  const hosts = [...new Set([...verified, ...(data?.sources || []).map((source) => source.host)])];
  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  return (
    <section className="app-card" aria-labelledby="analytics-source-title">
      <div className="app-card-head">
        <div>
          <h2 id="analytics-source-title">Traffic without GA4</h2>
          <p className="app-card-subtle">
            Use Plausible, Fathom, Matomo, PostHog or Umami instead of GA4. Audits then rank fixes by the visits each
            page gets from search engines, show the visits AI assistants send, and the report says where the numbers
            came from. Read-only.
          </p>
        </div>
        {data?.available && !data.eligible && (
          <div className="app-card-actions">
            <a className="app-button-secondary" href="/pricing#plans">
              Unlock with a paid plan
            </a>
          </div>
        )}
      </div>
      {status.isPending && <SkeletonRows rows={1} label="Loading your analytics" />}
      {status.isError && <LoadError error={status.error} onRetry={() => status.refetch()} />}
      {data && !data.available && (
        <p className="app-card-text">Plausible, Fathom, Matomo, PostHog and Umami are switching on soon.</p>
      )}
      {data?.available && data.eligible && !hosts.length && (
        <p className="app-card-text">Verify a site above, then pick where its traffic comes from.</p>
      )}
      {data?.available && data.eligible && hosts.length > 0 && (
        <ul className="google-data-sites">
          {hosts.map((host) => (
            <SourceRow
              host={host}
              key={host}
              onChanged={refresh}
              providers={data.providers}
              source={data.sources.find((source) => source.host === host)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
