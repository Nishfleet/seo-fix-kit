import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { formatDate } from "../../lib/format.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { useUrlState } from "../../lib/use-url-state.js";
import { useViewFilter } from "../../lib/use-view-filter.js";
import "./social-leads.css";
import { SOCIAL_LEADS_ENABLED } from "../../../shared/feature-switches.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { settleForm } from "../../lib/settle-field.js";
import { toast } from "../../lib/toast.js";

const send = (method, path, body) => apiFetch(path, { method, body, fallbackError: "That didn’t work. Try again." });
const keyFor = (mode, status) => ["social-leads", mode, status];
const STATUSES = [
  ["new", "New"],
  ["replied", "Replied"],
  ["dismissed", "Dismissed"]
];
const STATUS_KEYS = STATUSES.map(([key]) => key);
const SOURCE_LABEL = { reddit: "Reddit", x: "X", manual: "Added by hand" };
const INTENT_TONE = { high: "good", medium: "warn", low: "neutral" };
const SEVERITY_TONE = { critical: "bad", warning: "warn", notice: "neutral" };
const lines = (text) =>
  String(text || "")
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

function Settings({ data, mode, onSaved }) {
  const settings = data.settings;
  const [form, setForm] = useState(() => ({
    keywords: settings.keywords.join("\n"),
    subreddits: settings.subreddits.join(", "),
    brand: settings.brand,
    siteUrl: settings.siteUrl,
    sources: settings.sources,
    enabled: settings.enabled
  }));
  const save = useMutation({
    mutationFn: () =>
      send("PUT", "/api/social-leads/settings", {
        mode,
        enabled: form.enabled,
        keywords: lines(form.keywords),
        subreddits: lines(form.subreddits),
        sources: form.sources,
        brand: form.brand,
        site_url: form.siteUrl
      }),
    onSuccess: () => {
      toast("Keywords saved.");
      return onSaved();
    }
  });
  const toggleSource = (source) =>
    setForm((current) => ({
      ...current,
      sources: current.sources.includes(source)
        ? current.sources.filter((item) => item !== source)
        : [...current.sources, source]
    }));
  return (
    <form
      className="social-leads-settings"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label htmlFor={`social-keywords-${mode}`}>Keywords, one per line</label>
      <textarea
        id={`social-keywords-${mode}`}
        onChange={(event) => setForm({ ...form, keywords: event.target.value })}
        rows={4}
        value={form.keywords}
      />
      <label htmlFor={`social-subreddits-${mode}`}>Subreddits to search</label>
      <input
        id={`social-subreddits-${mode}`}
        onChange={(event) => setForm({ ...form, subreddits: event.target.value })}
        placeholder="SEO, smallbusiness"
        value={form.subreddits}
      />
      {mode === "agency" && (
        <div className="social-leads-pair">
          <div>
            <label htmlFor="social-brand">Your name or agency</label>
            <input
              id="social-brand"
              onChange={(event) => setForm({ ...form, brand: event.target.value })}
              placeholder="Acme SEO"
              value={form.brand}
            />
          </div>
          <div>
            <label htmlFor="social-site">Your site</label>
            <input
              id="social-site"
              inputMode="url"
              onChange={(event) => setForm({ ...form, siteUrl: event.target.value })}
              placeholder="https://acme-seo.example"
              value={form.siteUrl}
            />
          </div>
        </div>
      )}
      <fieldset className="social-leads-sources">
        <legend>Search</legend>
        {["reddit", "x"].map((source) => (
          <label className="social-leads-check" key={source}>
            <input checked={form.sources.includes(source)} onChange={() => toggleSource(source)} type="checkbox" />
            {SOURCE_LABEL[source]}
            {!data.sources[source].on && <span className="social-leads-muted"> · off until keys are added</span>}
          </label>
        ))}
        <label className="social-leads-check">
          <input
            checked={form.enabled}
            onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
            type="checkbox"
          />
          Scan every 4 hours
        </label>
      </fieldset>
      <div className="social-leads-actions">
        <BusyButton className="app-button" disabled={save.isPending} type="submit">
          {save.isPending ? "Saving…" : "Save"}
        </BusyButton>
      </div>
      {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </form>
  );
}

function AddLead({ mode, onAdded }) {
  const [form, setForm] = useState({ url: "", text: "", siteUrl: "" });
  const checks = useFieldErrors();
  const add = useMutation({
    mutationFn: () =>
      send("POST", "/api/social-leads", { mode, url: form.url, text: form.text, site_url: form.siteUrl }),
    onMutate: () => form,
    onSuccess: (_data, _variables, sent) => {
      settleForm(setForm, sent, { url: "", text: "", siteUrl: "" });
      onAdded();
    }
  });
  return (
    <form
      {...checks.formProps}
      className="social-leads-add"
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        add.mutate();
      })}
    >
      <label htmlFor={`social-add-url-${mode}`}>Post link</label>
      <input
        {...checks.fieldProps(`social-add-url-${mode}`, "Post link")}
        inputMode="url"
        onChange={(event) => setForm({ ...form, url: event.target.value })}
        placeholder="https://www.reddit.com/r/SEO/comments/…"
        required
        value={form.url}
      />
      {checks.errorFor(`social-add-url-${mode}`)}
      <label htmlFor={`social-add-text-${mode}`}>What they asked</label>
      <textarea
        {...checks.fieldProps(`social-add-text-${mode}`, "What they asked")}
        onChange={(event) => setForm({ ...form, text: event.target.value })}
        required
        rows={3}
        value={form.text}
      />
      {checks.errorFor(`social-add-text-${mode}`)}
      <label htmlFor={`social-add-site-${mode}`}>Their site (optional)</label>
      <input
        id={`social-add-site-${mode}`}
        inputMode="url"
        onChange={(event) => setForm({ ...form, siteUrl: event.target.value })}
        placeholder="their-site.example"
        value={form.siteUrl}
      />
      <div className="social-leads-actions">
        <BusyButton className="app-button" disabled={add.isPending} type="submit">
          {add.isPending ? "Checking their site…" : "Draft a reply"}
        </BusyButton>
      </div>
      {add.error && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
    </form>
  );
}

function LeadItem({ lead, onChanged }) {
  const [draft, setDraft] = useState(lead.draft || "");
  const update = useMutation({
    mutationFn: (/** @type {Record<string, string>} */ body) =>
      send("PATCH", `/api/social-leads/${encodeURIComponent(lead.id)}`, body),
    onSuccess: (_data, body) => {
      if ("draft" in body) toast("Reply saved.");
      return onChanged();
    }
  });
  const pending = lead.draftStatus !== "ready";
  const edited = !pending && draft.trim() !== "" && draft !== (lead.draft || "");
  return (
    <li ref={handOnFocus} className="social-lead">
      <div className="social-lead-head">
        <Badge>{SOURCE_LABEL[lead.source] || lead.source}</Badge>
        {lead.community && <span className="social-leads-muted">r/{lead.community}</span>}
        <Badge tone={INTENT_TONE[lead.intentLabel]}>
          {lead.intentLabel === "high" ? "Strong intent" : lead.intentLabel === "medium" ? "Some intent" : "Weak"}{" "}
          {lead.intent}
        </Badge>
        <span className="social-leads-muted social-lead-date">{formatDate(lead.postedAt || lead.foundAt)}</span>
      </div>
      {lead.title && <h3 className="social-lead-title">{lead.title}</h3>}
      <p className="social-lead-body">{lead.body}</p>
      <div className="social-lead-links">
        <a href={lead.url} rel="noopener noreferrer" target="_blank">
          Open thread
        </a>
        {lead.siteUrl && (
          <a href={lead.siteUrl} rel="noopener noreferrer nofollow" target="_blank">
            {new URL(lead.siteUrl).hostname.replace(/^www\./, "")}
          </a>
        )}
      </div>
      {lead.findings.length > 0 && (
        <ul className="social-lead-findings" aria-label="Quick check of their site">
          {lead.findings.map((finding) => (
            <li key={finding.title}>
              <Badge tone={SEVERITY_TONE[finding.severity]}>{finding.severity}</Badge>
              <span>
                <strong>{finding.title}.</strong> {finding.fix}
              </span>
            </li>
          ))}
        </ul>
      )}
      {pending ? (
        <SkeletonRows rows={2} label="Checking their site and drafting a reply" />
      ) : (
        <div className="social-lead-draft">
          <label className="social-leads-muted" htmlFor={`social-draft-${lead.id}`}>
            Draft reply. Read it, make it yours, then post it yourself.
          </label>
          <textarea
            id={`social-draft-${lead.id}`}
            onChange={(event) => setDraft(event.target.value)}
            rows={Math.min(10, Math.max(4, Math.ceil(draft.length / 70)))}
            value={draft}
          />
          {lead.warnings.length > 0 && (
            <ul className="social-lead-warnings" aria-label="Fix before you post">
              {lead.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          {lead.checks.length > 0 && (
            <ul className="social-lead-checks" aria-label="Check before you post">
              {lead.checks.map((check) => (
                <li key={check}>{check}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="social-leads-actions">
        {!pending && draft.trim() && <CopyButton className="app-button-secondary" label="Copy reply" value={draft} />}
        {edited && (
          <BusyButton
            className="app-button-secondary"
            disabled={update.isPending}
            onClick={() => update.mutate({ draft })}
            type="button"
          >
            Save edit
          </BusyButton>
        )}
        {lead.status !== "replied" && (
          <BusyButton
            className="app-button"
            disabled={update.isPending}
            onClick={() => update.mutate({ status: "replied" })}
            type="button"
          >
            I replied
          </BusyButton>
        )}
        {lead.status !== "dismissed" && (
          <BusyButton
            className="action-link"
            disabled={update.isPending}
            onClick={() => update.mutate({ status: "dismissed" })}
            type="button"
          >
            Dismiss
          </BusyButton>
        )}
        {lead.status !== "new" && (
          <BusyButton
            className="action-link"
            disabled={update.isPending}
            onClick={() => update.mutate({ status: "new" })}
            type="button"
          >
            Move to new
          </BusyButton>
        )}
      </div>
      {update.error && <StatusMessage tone="error">{update.error.message}</StatusMessage>}
    </li>
  );
}

function ModePanel({ mode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useUrlState("leads", "new", { push: true, values: STATUS_KEYS });
  const [open, setOpen] = useState("");
  const query = useQuery({
    queryKey: keyFor(mode, status),
    queryFn: () => apiFetch(`/api/social-leads?mode=${mode}&status=${status}`),
    retry: false,
    refetchInterval: (state) =>
      (state.state.data?.leads || []).some((lead) => lead.draftStatus !== "ready") ? 8000 : false
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["social-leads", mode] });
  const scan = useMutation({ mutationFn: () => send("POST", "/api/social-leads/scan", { mode }), onSuccess: refresh });
  if (query.isPending) return <SkeletonRows rows={2} label="Loading leads" />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
  const data = query.data;
  if (data.locked)
    return (
      <p className="app-card-text">
        Finding people who ask for SEO help comes with Pro and Agency Workspace. <a href="/pricing#plans">See plans</a>
      </p>
    );
  const searchOn = data.settings.sources.some((source) => data.sources[source]?.on);
  const last = data.settings.lastScan || {};
  const sourceNotes = Object.entries(last.sources || {}).filter(([, value]) => typeof value === "string");
  const label = (source) => SOURCE_LABEL[source] || source;
  const failed = [
    ...sourceNotes
      .filter(([, value]) => value.startsWith("failed"))
      .map(([source, value]) => `${label(source)} search failed (${value.replace(/^failed:\s*/, "")}).`),
    ...(last.error ? [`Last scan stopped: ${last.error}`] : [])
  ];
  const skipped = sourceNotes
    .filter(([, value]) => !value.startsWith("failed"))
    .map(([source, value]) => `${label(source)}: ${value}.`);
  return (
    <div className="social-leads-mode">
      <div className="social-leads-toolbar">
        <div className="segmented social-leads-status" role="group" aria-label="Lead status">
          {STATUSES.map(([key, label]) => (
            <button
              aria-pressed={status === key}
              className={status === key ? "active" : ""}
              key={key}
              onClick={() => setStatus(key)}
              type="button"
            >
              {label}
              <span className="social-leads-count">{data.counts[key]}</span>
            </button>
          ))}
        </div>
        <div className="social-leads-actions">
          <button className="app-button-secondary" onClick={() => setOpen(open === "add" ? "" : "add")} type="button">
            Add a post
          </button>
          <button
            className="app-button-secondary"
            onClick={() => setOpen(open === "settings" ? "" : "settings")}
            type="button"
          >
            Keywords
          </button>
          <BusyButton
            className="app-button"
            disabled={scan.isPending || !searchOn}
            onClick={() => scan.mutate()}
            type="button"
          >
            {scan.isPending ? "Scanning…" : "Scan now"}
          </BusyButton>
        </div>
      </div>
      <p className="social-leads-muted">
        {searchOn
          ? `${data.today.leads} of ${data.today.leadsLimit} new ${forCount(data.today.leadsLimit, "lead", "leads")} today.${data.settings.lastScanAt ? ` Last scan ${formatDate(data.settings.lastScanAt)}${typeof last.leads === "number" ? `: ${last.leads} kept of ${last.fetched}` : ""}.` : ""}`
          : "Reddit and X search are off until the owner adds their keys. You can still add posts you find yourself."}{" "}
        Drafts only: nothing is ever posted for you.
      </p>
      {failed.length > 0 && <StatusMessage tone="error">{failed.join(" ")}</StatusMessage>}
      {skipped.length > 0 && <p className="social-leads-muted">{skipped.join(" ")}</p>}
      {scan.error && <StatusMessage tone="error">{scan.error.message}</StatusMessage>}
      {open === "settings" && <Settings data={data} mode={mode} onSaved={refresh} />}
      {open === "add" && <AddLead mode={mode} onAdded={refresh} />}
      {data.leads.length ? (
        <ul className="social-leads-list" aria-label="Leads">
          {data.leads.map((lead) => (
            <LeadItem key={`${lead.id}-${lead.draftStatus}-${lead.updatedAt}`} lead={lead} onChanged={refresh} />
          ))}
        </ul>
      ) : (
        <EmptyState art="client" icon="search">
          {status === "new" ? "No new leads yet. Scan, or add a post you found." : `No ${status} leads.`}
        </EmptyState>
      )}
    </div>
  );
}

export function SocialLeadsCard({ isFounder = false }) {
  return SOCIAL_LEADS_ENABLED ? <LeadFinder isFounder={isFounder} /> : null;
}

function LeadFinder({ isFounder }) {
  const [mode, setMode] = useViewFilter("whose", "agency", ["agency", "dogfood"]);
  return (
    <section className="app-card social-leads-card" aria-labelledby="social-leads-title">
      <div className="app-card-head">
        <div>
          <h2 id="social-leads-title">People asking for SEO help</h2>
          <p className="app-card-subtle">
            Posts on Reddit and X where someone asks how to rank or show up in ChatGPT, each with a quick check of their
            site and a reply drafted for you to post yourself.
          </p>
        </div>
        {isFounder && (
          <div className="segmented social-leads-modes" role="group" aria-label="Whose leads">
            {[
              ["agency", "My services"],
              ["dogfood", "SEO Fix Kit"]
            ].map(([key, label]) => (
              <button
                aria-pressed={mode === key}
                className={mode === key ? "active" : ""}
                key={key}
                onClick={() => setMode(key)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <ModePanel key={mode} mode={mode} />
    </section>
  );
}
