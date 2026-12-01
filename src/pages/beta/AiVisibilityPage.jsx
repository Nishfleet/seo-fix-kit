import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { PageHeader } from "../../components/AppShell.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatDate } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import {
  addAiVisibilitySite,
  fetchAiVisibility,
  fetchAiVisibilitySite,
  removeAiVisibilitySite,
  runAiVisibilitySite,
  updateAiVisibilitySite
} from "../../lib/requests.js";
import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";

const lines = (value) =>
  String(value || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

function competitorsFromText(value) {
  return lines(value.replaceAll(",", "\n")).map((entry) => (entry.includes(".") ? { url: entry } : { name: entry }));
}

export function AiVisibilityPage() {
  const query = useQuery({ queryKey: queryKeys.aiVisibility, queryFn: fetchAiVisibility });
  const data = query.data;
  const engines = (data?.engines || []).filter((engine) => engine.on);
  return (
    <div className="app-page">
      <PageHeader
        title="AI visibility"
        description="Which buyer questions ChatGPT, Claude, Perplexity and Gemini answer with your brand, which with a competitor, and which sources they cite. Checked every week."
      />
      {query.isPending && <SkeletonRows rows={3} label="Loading AI visibility" />}
      {query.isError && <LoadError message={query.error.message} onRetry={() => query.refetch()} />}
      {data && !data.plan.included && <LockedCard />}
      {data?.plan.included && (
        <>
          {!data.ready && (
            <StatusMessage tone="info">
              Checks are not switched on yet. Add your sites now: the first check runs as soon as they are.
            </StatusMessage>
          )}
          {data.ready && (
            <p className="app-card-subtle aiv-engines">
              Asking {engines.map((engine) => PROVIDER_LABELS[engine.key]).join(", ")}, with live web search on.
            </p>
          )}
          <AddSiteCard full={data.sites.length >= data.plan.siteLimit} limit={data.plan.siteLimit} />
          {data.sites.length ? (
            data.sites.map((site) => <SiteCard key={site.id} ready={data.ready} site={site} />)
          ) : (
            <EmptyState icon="sparkle">No sites tracked yet. Add one above.</EmptyState>
          )}
        </>
      )}
    </div>
  );
}

function LockedCard() {
  return (
    <section className="app-card" aria-labelledby="aiv-locked">
      <div className="app-card-head">
        <h2 id="aiv-locked">See what AI answers say about you</h2>
      </div>
      <p className="app-card-text">
        Every week we ask the answer engines the questions your buyers ask, then show how often you are named, how often
        a competitor is named instead, and which sites they quote, with the pages to publish and the listings to win.
        Included with the Pro and Agency Workspace plans.
      </p>
      <a className="app-button" href="/beta/billing">
        See plans
      </a>
    </section>
  );
}

function AddSiteCard({ full, limit }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [competitors, setCompetitors] = useState("");
  const add = useMutation({
    mutationFn: addAiVisibilitySite,
    onSuccess: () => {
      setUrl("");
      setCompetitors("");
      queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
    }
  });
  const submit = (event) => {
    event.preventDefault();
    add.mutate({ url, ...(competitors.trim() ? { competitors: competitorsFromText(competitors) } : {}) });
  };
  return (
    <section className="app-card" aria-labelledby="aiv-add">
      <div className="app-card-head">
        <h2 id="aiv-add">Track a site</h2>
        <span className="app-progress-label">Up to {limit} sites on your plan</span>
      </div>
      <p className="app-card-text">
        We write the questions from your latest audit and your Search Console queries, and take competitors from your
        benchmark. You can edit both after.
      </p>
      <form className="aiv-form" onSubmit={submit}>
        <label htmlFor="aiv-url">Your site</label>
        <input
          autoCapitalize="none"
          id="aiv-url"
          inputMode="url"
          onChange={(event) => setUrl(event.target.value)}
          placeholder="example.com"
          required
          spellCheck={false}
          value={url}
        />
        <label htmlFor="aiv-competitors">Competitors (optional, comma separated)</label>
        <input
          autoCapitalize="none"
          id="aiv-competitors"
          onChange={(event) => setCompetitors(event.target.value)}
          placeholder="rival.com, other.io"
          spellCheck={false}
          value={competitors}
        />
        <button className="app-button" disabled={add.isPending || full} type="submit">
          {full ? "Site limit reached" : add.isPending ? "Adding…" : "Start tracking"}
        </button>
        {add.error && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
      </form>
    </section>
  );
}

function SiteCard({ site, ready }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
  const run = useMutation({ mutationFn: () => runAiVisibilitySite(site.id), onSuccess: refresh });
  const toggle = useMutation({
    mutationFn: () => updateAiVisibilitySite(site.id, { status: site.status === "paused" ? "active" : "paused" }),
    onSuccess: refresh
  });
  const remove = useMutation({ mutationFn: () => removeAiVisibilitySite(site.id), onSuccess: refresh });
  const summary = site.latest?.summary;
  const brand = summary?.shareOfVoice?.find((row) => row.isBrand);
  const error = run.error || toggle.error || remove.error;
  return (
    <section className="app-card aiv-site" aria-label={`AI visibility for ${site.host}`}>
      <div className="app-card-head">
        <div>
          <h2>
            {site.brand.name} <span className="aiv-host">{site.host}</span>
          </h2>
          <p className="app-card-subtle">
            {site.running
              ? `Checking now: ${site.running.progress.done} of ${site.running.progress.total} answers`
              : site.latest
                ? `Last checked ${formatDate(site.latest.finishedAt)}`
                : ready
                  ? "First check starts within 15 minutes."
                  : "Waiting for checks to be switched on."}
            {site.status === "paused" && " · Paused"}
          </p>
        </div>
        <div className="site-row-actions">
          {ready && (
            <button
              className="app-button-secondary"
              disabled={run.isPending || !site.canRunNow}
              onClick={() => run.mutate()}
              title={site.canRunNow ? undefined : "Checked in the last 24 hours"}
              type="button"
            >
              {site.running ? "Checking…" : site.canRunNow ? "Check now" : "Checked today"}
            </button>
          )}
          <button className="app-button-secondary" onClick={() => setEditing((value) => !value)} type="button">
            {editing ? "Close" : "Edit"}
          </button>
          <button className="text-button" disabled={toggle.isPending} onClick={() => toggle.mutate()} type="button">
            {site.status === "paused" ? "Resume" : "Pause"}
          </button>
          <button
            className="text-button"
            disabled={remove.isPending}
            onClick={() => window.confirm(`Stop tracking ${site.host} and delete its history?`) && remove.mutate()}
            type="button"
          >
            Remove
          </button>
        </div>
      </div>
      {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
      {editing && <EditForm onSaved={() => setEditing(false)} site={site} />}
      {summary ? (
        <>
          <div className="aiv-metrics">
            <Stat label="Answers that name you" value={`${summary.mentionRate}%`} />
            <Stat label="Answers that cite your site" value={`${summary.citationRate}%`} />
            <Stat label="Share of voice" value={`${brand?.share ?? 0}%`} />
            <Stat
              label="Average rank when named"
              value={summary.averagePosition ? `#${summary.averagePosition}` : "—"}
            />
          </div>
          {site.trend.length > 1 && (
            <p className="app-card-subtle">
              Share of voice by week: {site.trend.map((point) => `${point.share}%`).join(" → ")}
            </p>
          )}
          <ShareOfVoice rows={summary.shareOfVoice} />
          <Recommendations items={summary.recommendations || []} />
          <button className="text-button" onClick={() => setOpen((value) => !value)} type="button">
            {open ? "Hide questions and answers" : "Show every question and answer"}
          </button>
          {open && <SiteDetail id={site.id} />}
        </>
      ) : (
        <p className="app-card-text">
          Tracking {site.prompts.length} questions against {site.competitors.length} competitors. Results show here
          after the first check.
        </p>
      )}
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function ShareOfVoice({ rows }) {
  return (
    <ul className="aiv-sov" aria-label="Share of voice">
      {rows.map((row) => (
        <li key={row.name} data-brand={row.isBrand || undefined}>
          <span>{row.name}</span>
          <span className="aiv-bar" aria-hidden="true">
            <span style={{ width: `${row.share}%` }} />
          </span>
          <span>
            {row.share}% · named {row.mentions}, cited {row.citations}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Recommendations({ items }) {
  if (!items.length) return null;
  return (
    <div className="aiv-recs">
      <h3>What to do next</h3>
      <ol>
        {items.map((item) => (
          <li key={item.title}>
            <strong>{item.title}</strong>
            <p>{item.detail}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Cell({ cell }) {
  if (!cell) return <td>—</td>;
  if (cell.error)
    return (
      <td>
        <Badge tone="neutral">No answer</Badge>
      </td>
    );
  return (
    <td>
      {cell.mentioned ? (
        <Badge tone="good">{cell.cited ? "Named + cited" : `Named #${cell.position}`}</Badge>
      ) : (
        <Badge tone="bad">Not named</Badge>
      )}
      {cell.competitors?.length > 0 && <small>{cell.competitors.join(", ")}</small>}
    </td>
  );
}

function SiteDetail({ id }) {
  const query = useQuery({ queryKey: queryKeys.aiVisibilitySite(id), queryFn: () => fetchAiVisibilitySite(id) });
  if (query.isPending) return <SkeletonRows rows={3} label="Loading answers" />;
  if (query.isError) return <LoadError message={query.error.message} onRetry={() => query.refetch()} />;
  const site = query.data.site;
  const summary = site.latest.summary;
  const engines = summary.engines || Object.keys(summary.byProvider);
  return (
    <div className="aiv-detail">
      <div className="aiv-table-wrap">
        <table className="log-bots aiv-grid">
          <caption>Each question, per engine</caption>
          <thead>
            <tr>
              <th scope="col">Question</th>
              {engines.map((key) => (
                <th key={key} scope="col">
                  {PROVIDER_LABELS[key] || key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.prompts.map((row) => (
              <tr key={row.prompt}>
                <th scope="row">{row.prompt}</th>
                {engines.map((key) => (
                  <Cell cell={row.providers[key]} key={key} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {summary.topSources.length > 0 && (
        <>
          <h3>Sources the answers cite</h3>
          <ul className="aiv-sources">
            {summary.topSources.map((source) => (
              <li key={source.host}>
                {source.host} <span>{source.count}</span>
                {source.own && <Badge tone="good">Your site</Badge>}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Answers</h3>
      {site.answers.map((answer) => (
        <details className="aiv-answer" key={`${answer.provider}-${answer.prompt}`}>
          <summary>
            {PROVIDER_LABELS[answer.provider] || answer.provider}: {answer.prompt}
          </summary>
          <p>{answer.error ? `No answer: ${answer.error}` : answer.excerpt}</p>
        </details>
      ))}
    </div>
  );
}

function EditForm({ site, onSaved }) {
  const queryClient = useQueryClient();
  const [brand, setBrand] = useState(site.brand.name);
  const [aliases, setAliases] = useState(site.brand.aliases.join(", "));
  const [competitors, setCompetitors] = useState(
    site.competitors.map((entity) => entity.host || entity.name).join("\n")
  );
  const [prompts, setPrompts] = useState(site.prompts.map((prompt) => prompt.text).join("\n"));
  const save = useMutation({
    mutationFn: () =>
      updateAiVisibilitySite(site.id, {
        brand,
        aliases: lines(aliases.replaceAll(",", "\n")),
        competitors: competitorsFromText(competitors),
        prompts: lines(prompts)
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
      onSaved();
    }
  });
  return (
    <form
      className="aiv-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label htmlFor={`aiv-brand-${site.id}`}>Brand name</label>
      <input id={`aiv-brand-${site.id}`} onChange={(event) => setBrand(event.target.value)} value={brand} />
      <label htmlFor={`aiv-aliases-${site.id}`}>Other names for it (comma separated)</label>
      <input id={`aiv-aliases-${site.id}`} onChange={(event) => setAliases(event.target.value)} value={aliases} />
      <label htmlFor={`aiv-rivals-${site.id}`}>Competitors (one per line, up to 5)</label>
      <textarea
        id={`aiv-rivals-${site.id}`}
        onChange={(event) => setCompetitors(event.target.value)}
        rows={4}
        value={competitors}
      />
      <label htmlFor={`aiv-prompts-${site.id}`}>Questions to ask (one per line, up to 25)</label>
      <textarea
        id={`aiv-prompts-${site.id}`}
        onChange={(event) => setPrompts(event.target.value)}
        rows={10}
        value={prompts}
      />
      <button className="app-button" disabled={save.isPending} type="submit">
        {save.isPending ? "Saving…" : "Save"}
      </button>
      {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </form>
  );
}
