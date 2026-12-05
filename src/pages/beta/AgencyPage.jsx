import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { PageHeader } from "../../components/AppShell.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { formatDate } from "../../lib/format.js";
import "./agency.css";

const enc = encodeURIComponent;
const get = (path) => apiFetch(path, { fallbackError: "This didn’t load. Try again." });
const send = (method, path, body) => apiFetch(path, { method, body, fallbackError: "That didn’t save. Try again." });
const KEYS = {
  clients: ["agency", "clients"],
  prospects: ["agency", "prospects"],
  proposals: ["agency", "proposals"],
  widget: ["agency", "widget"]
};
const TABS = [
  ["clients", "Clients"],
  ["prospects", "Prospects"],
  ["proposals", "Proposals"],
  ["widget", "Lead widget"]
];

export default function AgencyPage() {
  const clients = useQuery({ queryKey: KEYS.clients, queryFn: () => get("/api/agency/clients") });
  const [tab, setTab] = useState("clients");
  return (
    <div className="app-page">
      <PageHeader
        title="Clients"
        description="Win clients with prospect audits and proposals, keep them with a portal, a work log and reports in their language."
      />
      {clients.isPending && <SkeletonRows rows={3} label="Loading clients" />}
      {clients.isError && <LoadError message={clients.error.message} onRetry={() => clients.refetch()} />}
      {clients.data && !clients.data.unlocked && <LockedCard />}
      {clients.data?.unlocked && (
        <>
          <div className="report-tabs agency-tabs" role="tablist" aria-label="Agency tools">
            {TABS.map(([key, label]) => (
              <button aria-selected={tab === key} key={key} onClick={() => setTab(key)} role="tab" type="button">
                {label}
              </button>
            ))}
          </div>
          {tab === "clients" && <ClientsTab data={clients.data} />}
          {tab === "prospects" && <ProspectsTab />}
          {tab === "proposals" && <ProposalsTab />}
          {tab === "widget" && <WidgetTab />}
        </>
      )}
    </div>
  );
}

const LockedCard = () => (
  <section className="app-card" aria-labelledby="agency-locked">
    <div className="app-card-head">
      <h2 id="agency-locked">Run your agency from one place</h2>
    </div>
    <p className="app-card-text">
      Check a list of prospects at once and see who needs you most, turn an audit into a proposal with a price and a
      booking link, give clients their own portal on your domain, and keep a dated log of every fix. Included with
      Agency Workspace.
    </p>
    <a className="app-button" href="/beta/billing">
      See Agency Workspace
    </a>
  </section>
);

function ClientsTab({ data }) {
  const active = data.clients.filter((client) => !client.archived);
  const archived = data.clients.filter((client) => client.archived);
  return (
    <>
      <section className="app-card" aria-labelledby="agency-portal">
        <div className="app-card-head">
          <h2 id="agency-portal">Client portal</h2>
          <CopyButton className="app-button-secondary" label="Copy portal link" value={data.portalUrl} />
        </div>
        <p className="app-card-text">
          Clients sign in with their email at <span className="agency-mono">{data.portalUrl}</span> and see only their
          own reports and proposals, in your branding. Verify a report domain to put it on your own domain.
        </p>
      </section>
      {active.length ? (
        active.map((client) => <ClientCard client={client} key={client.host} />)
      ) : (
        <EmptyState icon="browser">No clients yet. Run an audit of a client’s site and it shows up here.</EmptyState>
      )}
      {archived.length > 0 && (
        <details className="app-card agency-archived">
          <summary>Archived clients ({archived.length})</summary>
          {archived.map((client) => (
            <ClientCard client={client} key={client.host} />
          ))}
        </details>
      )}
    </>
  );
}

function ClientCard({ client }) {
  const queryClient = useQueryClient();
  const [showLog, setShowLog] = useState(false);
  const [portalEmail, setPortalEmail] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEYS.clients });
  const update = useMutation({
    mutationFn: (/** @type {Record<string, unknown>} */ body) =>
      send("PATCH", `/api/agency/clients/${enc(client.host)}`, body),
    onSuccess: refresh
  });
  const addUser = useMutation({
    mutationFn: () => send("POST", `/api/agency/clients/${enc(client.host)}/portal-users`, { email: portalEmail }),
    onSuccess: () => {
      setPortalEmail("");
      refresh();
    }
  });
  const removeUser = useMutation({
    mutationFn: (/** @type {string} */ id) => send("DELETE", `/api/agency/portal-users/${enc(id)}`),
    onSuccess: refresh
  });
  const error = update.error || addUser.error || removeUser.error;
  return (
    <section className="app-card" aria-label={client.name || client.host}>
      <div className="app-card-head">
        <div>
          <h2>{client.name || client.host}</h2>
          <p className="app-card-subtle">
            {client.name ? `${client.host} · ` : ""}
            {client.reports} {client.reports === 1 ? "audit" : "audits"} · last {formatDate(client.lastAuditAt)}
          </p>
        </div>
        <div className="app-card-actions">
          <Badge tone={client.lastScore >= 80 ? "good" : client.lastScore >= 50 ? "warn" : "bad"}>
            {client.lastScore ?? "–"}/100
          </Badge>
          <a className="app-button-secondary" href={`/beta/reports/${enc(client.lastReportId)}`}>
            Latest report
          </a>
        </div>
      </div>
      {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
      {!client.archived && (
        <form
          className="agency-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            addUser.mutate();
          }}
        >
          <label htmlFor={`portal-${client.host}`}>Give a client portal login</label>
          <div className="agency-row">
            <input
              autoComplete="off"
              id={`portal-${client.host}`}
              onChange={(event) => setPortalEmail(event.target.value)}
              placeholder="name@client.com"
              required
              type="email"
              value={portalEmail}
            />
            <button className="app-button" disabled={addUser.isPending} type="submit">
              {addUser.isPending ? "Adding…" : "Add login"}
            </button>
          </div>
        </form>
      )}
      {client.portalUsers.length > 0 && (
        <ul className="agency-list" aria-label="Portal logins">
          {client.portalUsers.map((user) => (
            <li key={user.id}>
              <span>{user.email}</span>
              <span className="app-card-subtle">
                {user.lastLoginAt ? `Signed in ${formatDate(user.lastLoginAt)}` : "Not signed in yet"}
              </span>
              <button className="text-button" onClick={() => removeUser.mutate(user.id)} type="button">
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="agency-actions">
        <button className="text-button" onClick={() => setShowLog((open) => !open)} type="button">
          {showLog ? "Hide work log" : "Work log"}
        </button>
        <button
          className="text-button"
          disabled={update.isPending}
          onClick={() => update.mutate({ archived: !client.archived })}
          type="button"
        >
          {client.archived ? "Restore client" : "Archive client"}
        </button>
      </div>
      {showLog && <WorkLog host={client.host} />}
    </section>
  );
}

function WorkLog({ host }) {
  const key = ["agency", "log", host];
  const queryClient = useQueryClient();
  const log = useQuery({ queryKey: key, queryFn: () => get(`/api/agency/clients/${enc(host)}/log`) });
  const [note, setNote] = useState("");
  const add = useMutation({
    mutationFn: () => send("POST", `/api/agency/clients/${enc(host)}/log`, { note }),
    onSuccess: (data) => {
      setNote("");
      queryClient.setQueryData(key, data);
    }
  });
  return (
    <div className="agency-log">
      <form
        className="agency-row"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate();
        }}
      >
        <input
          aria-label="Add a note"
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Add a note, like “Sent the monthly report”"
          required
          value={note}
        />
        <button className="app-button-secondary" disabled={add.isPending} type="submit">
          Add note
        </button>
      </form>
      {log.isPending && <SkeletonRows rows={2} label="Loading the work log" />}
      {log.isError && <LoadError message={log.error.message} onRetry={() => log.refetch()} />}
      {log.data && (
        <ol className="agency-timeline" aria-label="Work log">
          {log.data.entries.map((entry, index) => (
            <li key={`${entry.at}-${index}`}>
              <time dateTime={entry.at}>{formatDate(entry.at)}</time>
              <span>
                {entry.reportId ? <a href={`/beta/reports/${enc(entry.reportId)}`}>{entry.text}</a> : entry.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ProspectsTab() {
  const queryClient = useQueryClient();
  const prospects = useQuery({
    queryKey: KEYS.prospects,
    queryFn: () => get("/api/agency/prospects"),
    refetchInterval: (query) =>
      (query.state.data?.prospects || []).some((row) => row.status === "queued" || row.status === "running")
        ? 5000
        : false
  });
  const [list, setList] = useState("");
  const start = useMutation({
    mutationFn: () => send("POST", "/api/agency/prospects", { list }),
    onSuccess: (data) => {
      setList("");
      queryClient.setQueryData(KEYS.prospects, data);
    }
  });
  const rows = prospects.data?.prospects || [];
  const done = rows.filter((row) => row.status === "done").length;
  return (
    <>
      <section className="app-card" aria-labelledby="agency-prospects">
        <div className="app-card-head">
          <h2 id="agency-prospects">Check a list of prospects</h2>
        </div>
        <p className="app-card-text">
          Paste sites or upload a CSV. Each homepage gets a one-page check, then the list is ranked by how much each
          site needs help. Up to 100 at a time.
        </p>
        <form
          className="aiv-form agency-wide"
          onSubmit={(event) => {
            event.preventDefault();
            start.mutate();
          }}
        >
          <label htmlFor="prospect-list">Websites, one per line</label>
          <textarea
            id="prospect-list"
            onChange={(event) => setList(event.target.value)}
            placeholder={"acme.com\nhttps://shop.example.org"}
            rows={5}
            value={list}
          />
          <label htmlFor="prospect-file">Or upload a CSV</label>
          <input
            accept=".csv,.txt,text/csv,text/plain"
            id="prospect-file"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (file) setList(await file.text());
            }}
            type="file"
          />
          <button className="app-button" disabled={start.isPending || !list.trim()} type="submit">
            {start.isPending ? "Starting…" : "Check these sites"}
          </button>
        </form>
        {start.error && <StatusMessage tone="error">{start.error.message}</StatusMessage>}
        {start.data && (
          <StatusMessage tone="success">
            Checking {start.data.queued} {start.data.queued === 1 ? "site" : "sites"}.
            {start.data.overLimit ? ` ${start.data.overLimit} over the limit were left out.` : ""}
          </StatusMessage>
        )}
      </section>
      {prospects.isError && <LoadError message={prospects.error.message} onRetry={() => prospects.refetch()} />}
      {rows.length > 0 && (
        <section className="app-card" aria-labelledby="agency-ranked">
          <div className="app-card-head">
            <h2 id="agency-ranked">Who needs you most</h2>
            <span className="app-progress-label">
              {done} of {rows.length} checked
            </span>
            <a className="app-button-secondary" download href="/api/agency/prospects.csv">
              Download CSV
            </a>
          </div>
          <ol className="agency-list agency-prospects" aria-label="Prospects ranked by need">
            {rows.map((row) => (
              <li key={row.id}>
                <span className="agency-need">
                  {row.status === "done" ? (
                    <Badge tone={row.need >= 60 ? "bad" : row.need >= 30 ? "warn" : "good"}>Need {row.need}</Badge>
                  ) : (
                    <Badge>{row.status === "failed" ? "Failed" : "Checking…"}</Badge>
                  )}
                </span>
                <span>
                  <strong>{row.host}</strong>
                  <span className="app-card-subtle">
                    {row.status === "done"
                      ? `Score ${row.score}/100 · ${row.critical} critical · ${row.top[0]?.title || "No big problems"}`
                      : row.error || "Waiting for a browser"}
                  </span>
                </span>
                {row.reportId && (
                  <a className="text-button" href={`/beta/reports/${enc(row.reportId)}`}>
                    Open report
                  </a>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

function ProposalsTab() {
  const queryClient = useQueryClient();
  const proposals = useQuery({ queryKey: KEYS.proposals, queryFn: () => get("/api/agency/proposals") });
  const revoke = useMutation({
    mutationFn: (/** @type {string} */ id) => send("DELETE", `/api/agency/proposals/${enc(id)}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.proposals })
  });
  const rows = proposals.data?.proposals || [];
  if (proposals.isPending) return <SkeletonRows rows={2} label="Loading proposals" />;
  if (proposals.isError) return <LoadError message={proposals.error.message} onRetry={() => proposals.refetch()} />;
  if (!rows.length) {
    return (
      <EmptyState icon="file">
        No proposals yet. Open a report and use “Make a proposal” to turn its fixes into a priced plan with a booking
        link.
      </EmptyState>
    );
  }
  return (
    <section className="app-card" aria-labelledby="agency-proposals">
      <div className="app-card-head">
        <h2 id="agency-proposals">Proposals</h2>
      </div>
      <ul className="agency-list" aria-label="Proposals">
        {rows.map((row) => (
          <li key={row.id}>
            <span>
              <strong>{row.title}</strong>
              <span className="app-card-subtle">
                {row.clientName || row.host} · {row.price} {row.billing} · {row.items} fixes
              </span>
            </span>
            <span className="app-card-subtle">
              {row.firstViewedAt ? `Opened ${formatDate(row.firstViewedAt)}` : `Sent ${formatDate(row.createdAt)}`}
            </span>
            <span className="agency-actions">
              <CopyButton className="text-button" label="Copy link" value={row.url} />
              <a className="text-button" href={row.url} rel="noreferrer" target="_blank">
                Open
              </a>
              <button className="text-button" onClick={() => revoke.mutate(row.id)} type="button">
                Withdraw
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WidgetTab() {
  const queryClient = useQueryClient();
  const widget = useQuery({ queryKey: KEYS.widget, queryFn: () => get("/api/agency/widget") });
  const save = useMutation({
    mutationFn: (/** @type {string[]} */ areas) => send("PUT", "/api/agency/widget", { areas }),
    onSuccess: (data) =>
      queryClient.setQueryData(KEYS.widget, (/** @type {Record<string, unknown>} */ old) => ({
        ...old,
        areas: data.areas
      }))
  });
  if (widget.isPending) return <SkeletonRows rows={2} label="Loading the lead widget" />;
  if (widget.isError) return <LoadError message={widget.error.message} onRetry={() => widget.refetch()} />;
  const chosen = new Set(widget.data.areas);
  const toggle = (area) => {
    const next = new Set(chosen);
    if (next.has(area)) next.delete(area);
    else next.add(area);
    save.mutate([...next]);
  };
  return (
    <>
      <section className="app-card" aria-labelledby="agency-widget-checks">
        <div className="app-card-head">
          <h2 id="agency-widget-checks">Problems your widget shows</h2>
        </div>
        <p className="app-card-text">
          Pick the areas you sell. Visitors see their top problems from these areas only. Leave all off to show the
          biggest problems from any area.
        </p>
        {!widget.data.active && (
          <StatusMessage tone="info">
            Turn the widget on under <a href="/beta/developers">Alerts &amp; API</a> first.
          </StatusMessage>
        )}
        <fieldset className="agency-areas">
          <legend className="sr-only">Areas</legend>
          {widget.data.allAreas.map((area) => (
            <label key={area}>
              <input checked={chosen.has(area)} onChange={() => toggle(area)} type="checkbox" />
              {area}
            </label>
          ))}
        </fieldset>
        {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
      </section>
      <section className="app-card" aria-labelledby="agency-widget-crm">
        <div className="app-card-head">
          <h2 id="agency-widget-crm">Send leads to your CRM</h2>
        </div>
        <p className="app-card-text">
          Every lead is emailed to you. To send it to HubSpot, Pipedrive, a Google Sheet or anything else, add a webhook
          under <a href="/beta/developers">Alerts &amp; API</a>. It gets a signed lead.created event with the email,
          site, score and top problems. In Zapier, paste a “Catch Hook” URL there. A Slack or Teams webhook posts the
          lead to your channel.
        </p>
      </section>
    </>
  );
}
