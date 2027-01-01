import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { formatCount, formatDay } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { toast } from "../../lib/toast.js";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";
import { COUNTRY_OPTIONS } from "../../lib/countries.js";
import { scoreDraft } from "../../../shared/content-score.js";
import { BriefPlan, LiveScore } from "./BriefScore.jsx";
import BriefCustomise from "./BriefCustomise.jsx";
import { useBriefCustomise } from "./useBriefCustomise.js";
import { BRIEF_PLANNED_EVENT } from "./PlanBriefButton.jsx";
import { DraftConflict, DraftVersions } from "./DraftVersions.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { forCount } from "../../../shared/for-count.js";

const draftKey = (briefId) => `seofixkit:draft:${briefId}`;

const ownerWho = (by) =>
  by === "writer" ? "Your writer" : by === "api" ? "A plugin or the API" : "You, in another tab,";

const ENGINE_NAMES = {
  openai: "ChatGPT",
  anthropic: "Claude",
  perplexity: "Perplexity",
  gemini: "Gemini",
  xai: "Grok",
  meta: "Meta AI",
  brave: "Brave top 10",
  google_aio: "Google AI Overview"
};

function AiVisibilityCard({ reportId, keyword }) {
  const [pageUrl, setPageUrl] = useState("");
  const [state, setState] = useState({ status: "idle", data: null, error: "" });
  const checks = useFieldErrors();

  async function check(event) {
    event.preventDefault();
    setState({ status: "loading", data: null, error: "" });
    const query = new URLSearchParams({ keyword, ...(pageUrl.trim() ? { url: pageUrl.trim() } : {}) });
    const { ok, payload } = await apiRequest(
      `/api/reports/${encodeURIComponent(reportId)}/content-ai-visibility?${query}`
    );
    if (!ok || !payload.ok) {
      setState({ status: "error", data: null, error: apiErrorMessage(payload, "That didn’t load. Try again.") });
      return;
    }
    setState({ status: "ready", data: payload, error: "" });
  }

  const data = state.data;
  return (
    <aside aria-label="AI visibility for this search term" className="content-editor-ai">
      <h4>AI answers for “{keyword}”</h4>
      <form {...checks.formProps} className="content-score-form" onSubmit={checks.guard(check)}>
        <label>
          Page address (optional)
          <input
            {...checks.fieldProps("content-ai-page", "Page address")}
            onChange={(event) => setPageUrl(event.target.value)}
            placeholder="https://"
            type="url"
            value={pageUrl}
          />
        </label>
        {checks.errorFor("content-ai-page")}
        <BusyButton className="app-button-secondary" disabled={state.status === "loading"} type="submit">
          {state.status === "loading" ? "Checking…" : "Check AI answers"}
        </BusyButton>
      </form>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {data && (
        <div aria-live="polite">
          {data.overview && (
            <p>
              {data.overview.shown
                ? data.overview.cited
                  ? `Google’s AI Overview cites you${data.overview.citedUrl ? ` (${data.overview.citedUrl})` : ""}.`
                  : `Google’s AI Overview cites ${data.overview.sources.slice(0, 3).join(", ") || "other sites"}, not you.`
                : "Google showed no AI Overview for this term at the last check."}
              {data.overview.pageCited === false && " It cites a different page of yours."}
            </p>
          )}
          {!data.tracked ? (
            <p>Track this site on the AI visibility page to see how AI assistants answer.</p>
          ) : !data.questions.length ? (
            <p>None of your tracked AI questions match this term. Add one on the AI visibility page.</p>
          ) : (
            <ul>
              {data.questions.map((question) => (
                <li key={question.prompt}>
                  {question.prompt}{" "}
                  <small>
                    {question.engines
                      .map(
                        (cell) =>
                          `${ENGINE_NAMES[cell.provider] || cell.provider}: ${cell.cited ? "cites you" : cell.named ? "names you" : "skips you"}`
                      )
                      .join(" · ")}
                  </small>
                </li>
              ))}
            </ul>
          )}
          {data.page && (
            <p>
              {data.page.citations
                ? forCount(
                    data.page.citations,
                    "This page was cited 1 time in those answers.",
                    `This page was cited ${formatCount(data.page.citations)} times in those answers.`
                  )
                : "This page isn’t cited in those answers yet."}
            </p>
          )}
          {data.rivalPages.length > 0 && (
            <details>
              <summary>Pages AI cites instead</summary>
              <ul>
                {data.rivalPages.map((row) => (
                  <li key={row.url}>
                    <a href={row.url} rel="noopener noreferrer" target="_blank">
                      {row.title || row.url}
                    </a>{" "}
                    <small>{formatCount(row.count)}×</small>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {data.lost.length > 0 && (
            <details open>
              <summary>Citations lost on this topic</summary>
              <ul>
                {data.lost.map((row) => (
                  <li key={`${row.source}-${row.prompt}`}>
                    {row.prompt}{" "}
                    <small>
                      {`${ENGINE_NAMES[row.source] || row.source}${row.withinNoise ? " · within noise" : ""}${row.citesInstead.length ? ` · now cites ${row.citesInstead[0]}` : ""}`}
                    </small>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </aside>
  );
}

const STATUS_LABELS = { planned: "Planned", writing: "Writing", done: "Done" };
const SAVE_DELAY_MS = 1500;
const EMPTY_DRAFT = { title: "", body: "" };

function localDraft(briefId) {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(draftKey(briefId)) || "null");
  } catch {
    return null;
  }
}

function pickDraft(briefId, server) {
  const local = localDraft(briefId);
  if (!server) return local ? { title: local.title || "", body: local.body || "" } : EMPTY_DRAFT;
  if (local?.savedAt && local.savedAt > Date.parse(server.updatedAt || 0)) return local;
  return { title: server.title || "", body: server.body || "" };
}

const shortDate = (value) => (value ? formatDay(value) : "—");

function BriefShare({ entry, onShare, onRevoke, busy }) {
  if (!entry.checkedAt) return <small>Share once it’s opened</small>;
  if (!entry.share)
    return (
      <span className="content-brief-actions">
        <BusyButton className="text-button" disabled={busy} onClick={() => onShare(entry, "edit")} type="button">
          Share to write
        </BusyButton>
        <BusyButton className="text-button" disabled={busy} onClick={() => onShare(entry, "view")} type="button">
          Share to view
        </BusyButton>
        <CopyButton className="text-button" label="Copy ID for Docs or WordPress" value={entry.id} />
      </span>
    );
  return (
    <span className="content-brief-actions">
      <CopyButton
        className="text-button"
        label={entry.share.mode === "edit" ? "Copy writer link" : "Copy view link"}
        value={entry.share.url}
      />
      <CopyButton className="text-button" label="Copy ID for Docs or WordPress" value={entry.id} />
      <ConfirmButton confirmLabel="Turn off link" disabled={busy} label="Turn off" onConfirm={() => onRevoke(entry)} />
    </span>
  );
}

function YourBriefs({ briefs, openId, busy, onOpen, onStatus, onShare, onRevoke, onRemove, titleRef }) {
  const removal = useRemovalFocus(
    briefs.map((entry) => entry.id),
    titleRef
  );
  if (!briefs.length)
    return (
      <p className="field-note">
        Briefs you start or plan show up here, with their score and a link to hand to a writer.
      </p>
    );
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table content-brief-list">
        <thead>
          <tr>
            <th scope="col">Search term</th>
            <th scope="col">Status</th>
            <th scope="col">Score</th>
            <th scope="col">Updated</th>
            <th scope="col">Link</th>
            <th scope="col">
              <span className="visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {briefs.map((entry) => (
            <tr data-open={entry.id === openId ? "true" : undefined} key={entry.id}>
              <th scope="row">
                <BusyButton className="text-button" disabled={busy} onClick={() => onOpen(entry)} type="button">
                  {entry.keyword}
                </BusyButton>
              </th>
              <td>
                <select
                  aria-label={`Status of ${entry.keyword}`}
                  {...busyControl(busy)}
                  onChange={(event) => onStatus(entry, event.target.value)}
                  value={entry.status}
                >
                  {Object.entries(STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </td>
              <td>{entry.score === null ? "—" : `${formatCount(entry.score)}/100`}</td>
              <td>{shortDate(entry.updatedAt)}</td>
              <td>
                <BriefShare busy={busy} entry={entry} onRevoke={onRevoke} onShare={onShare} />
              </td>
              <td>
                <ConfirmButton
                  confirmLabel="Remove brief"
                  disabled={busy}
                  label="Remove"
                  onConfirm={() => {
                    removal.removing(entry.id);
                    onRemove(entry);
                  }}
                  ref={removal.actionRef(entry.id)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ContentEditor({ reportId, serpAvailable }) {
  const checks = useFieldErrors();
  const base = `/api/reports/${encodeURIComponent(reportId)}/content-briefs`;
  const [setup, setSetup] = useState({ keyword: "", competitorUrls: "", country: "" });
  const [brief, setBrief] = useState(null);
  const [state, setState] = useState({ status: "idle", error: "" });
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [listBusy, setListBusy] = useState(false);
  const [saved, setSaved] = useState({ status: "idle", at: "" });
  const plannedId = useRef("");
  const [openPlanned, setOpenPlanned] = useState("");
  const lastSaved = useRef("");
  const serverAt = useRef(null);
  const keepPrevious = useRef(false);
  const [conflict, setConflict] = useState(null);
  const deferred = useDeferredValue(draft);
  const score = useMemo(() => (brief ? scoreDraft(brief.benchmark, deferred) : null), [brief, deferred]);
  const customise = useBriefCustomise(base, brief || { id: "" }, (next) => setBrief(next));
  const [rereading, setRereading] = useState(false);

  const queryClient = useQueryClient();
  const briefsKey = useMemo(() => ["content-briefs", reportId], [reportId]);
  const briefs =
    useQuery({
      queryKey: briefsKey,
      queryFn: async () => {
        const { ok, payload } = await apiRequest(base);
        return ok && payload.ok ? payload.briefs : [];
      }
    }).data || [];
  const loadBriefs = useCallback(
    () => queryClient.invalidateQueries({ queryKey: briefsKey }),
    [queryClient, briefsKey]
  );
  const setBriefs = useCallback(
    (update) => queryClient.setQueryData(briefsKey, (list) => update(list || [])),
    [queryClient, briefsKey]
  );

  useEffect(() => {
    window.addEventListener(BRIEF_PLANNED_EVENT, loadBriefs);
    return () => window.removeEventListener(BRIEF_PLANNED_EVENT, loadBriefs);
  }, [loadBriefs]);

  useEffect(() => {
    if (!brief) return undefined;
    const text = JSON.stringify(draft);
    const cache = setTimeout(() => {
      try {
        globalThis.localStorage?.setItem(draftKey(brief.id), JSON.stringify({ ...draft, savedAt: Date.now() }));
      } catch {
        return;
      }
    }, 400);
    const blank = !draft.title && !draft.body && !lastSaved.current;
    if (text === lastSaved.current || blank || conflict) return () => clearTimeout(cache);
    const save = setTimeout(async () => {
      setSaved({ status: "saving", at: "" });
      const body = {
        ...draft,
        baseUpdatedAt: serverAt.current,
        ...(keepPrevious.current ? { keepPrevious: true } : {})
      };
      const { ok, status, payload } = await apiRequest(`${base}/${brief.id}/draft`, { method: "PUT", body });
      if (status === 409 && payload.draft) {
        setConflict(payload.draft);
        setSaved({ status: "idle", at: "" });
        return;
      }
      if (!ok || !payload.ok) {
        setSaved({ status: "error", at: "" });
        return;
      }
      lastSaved.current = text;
      keepPrevious.current = false;
      if (payload.updatedAt) serverAt.current = payload.updatedAt;
      if (payload.stored === false) {
        setSaved({ status: "idle", at: "" });
        return;
      }
      setSaved({ status: "saved", at: payload.updatedAt });
      setBriefs((list) =>
        list.map((entry) =>
          entry.id === brief.id
            ? { ...entry, score: payload.score, status: payload.status, updatedAt: payload.updatedAt }
            : entry
        )
      );
    }, SAVE_DELAY_MS);
    return () => {
      clearTimeout(cache);
      clearTimeout(save);
    };
  }, [base, brief, conflict, draft, setBriefs]);

  function takeTheirs() {
    const theirs = { title: conflict.title || "", body: conflict.body || "" };
    serverAt.current = conflict.updatedAt;
    lastSaved.current = JSON.stringify(theirs);
    setDraft(theirs);
    setConflict(null);
    setSaved({ status: "saved", at: conflict.updatedAt });
  }

  function keepMine() {
    serverAt.current = conflict.updatedAt;
    keepPrevious.current = true;
    lastSaved.current = "";
    setConflict(null);
  }

  function restoreVersion(version) {
    keepPrevious.current = true;
    setDraft({ title: version.title || "", body: version.body || "" });
  }

  function showBrief(next, serverDraft, sent) {
    const picked = pickDraft(next.id, serverDraft);
    lastSaved.current = serverDraft ? JSON.stringify({ title: serverDraft.title, body: serverDraft.body }) : "";
    serverAt.current = serverDraft?.updatedAt ?? null;
    keepPrevious.current = false;
    setConflict(null);
    setBrief(next);
    const opened = { title: picked.title || "", body: picked.body || "" };
    setDraft((current) => (sent && current !== sent ? current : opened));
    setSaved({ status: serverDraft ? "saved" : "idle", at: serverDraft?.updatedAt || "" });
  }

  async function create(keyword, competitorUrls, country, replaces = "") {
    setState({ status: "loading", error: "" });
    const { ok, payload } = await apiRequest(`/api/reports/${encodeURIComponent(reportId)}/content-brief`, {
      method: "POST",
      body: {
        keyword,
        competitorUrls: competitorUrls.split(/\s+/).filter(Boolean),
        ...(country ? { country } : {}),
        ...(replaces ? { replaces, refresh: true } : {}),
        ...(plannedId.current ? { plannedId: plannedId.current } : {})
      }
    });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That didn’t work. Try again.") });
      return;
    }
    plannedId.current = "";
    setOpenPlanned("");
    showBrief(payload.brief, payload.draft || null, replaces ? draft : undefined);
    setState({ status: "idle", error: "" });
    loadBriefs();
  }

  async function reread(urls) {
    setRereading(true);
    await create(brief.keyword, urls.join("\n"), brief.market, brief.id);
    setRereading(false);
  }

  function start(event) {
    event.preventDefault();
    create(setup.keyword, setup.competitorUrls, setup.country);
  }

  async function open(entry) {
    setSetup({ keyword: entry.keyword, competitorUrls: "", country: entry.market || "" });
    if (!entry.checkedAt) {
      plannedId.current = entry.id;
      setOpenPlanned(entry.id);
      setBrief(null);
      if (serpAvailable) create(entry.keyword, "", entry.market);
      else setState({ status: "idle", error: "" });
      return;
    }
    setState({ status: "loading", error: "" });
    const { ok, payload } = await apiRequest(`${base}/${entry.id}`);
    if (!ok || !payload.ok || !payload.brief) {
      setState({ status: "error", error: apiErrorMessage(payload, "That brief didn’t open. Try again.") });
      return;
    }
    showBrief(payload.brief, payload.draft);
    setState({ status: "idle", error: "" });
  }

  const briefsTitle = useRef(null);

  async function change(path, init, fallback) {
    setListBusy(true);
    const { ok, payload } = await apiRequest(path, init);
    setListBusy(false);
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, fallback) });
      return false;
    }
    loadBriefs();
    return true;
  }

  const onStatus = (entry, status) =>
    change(`${base}/${entry.id}`, { method: "PATCH", body: { status } }, "The status didn’t save. Try again.");
  const onShare = (entry, mode) =>
    change(`${base}/${entry.id}/share`, { method: "POST", body: { mode } }, "The link didn’t work. Try again.");
  const onRevoke = (entry) =>
    change(`${base}/${entry.id}/share`, { method: "DELETE" }, "The link is still on. Try again.");
  const onRemove = async (entry) => {
    const removed = await change(`${base}/${entry.id}`, { method: "DELETE" }, "That brief is still here. Try again.");
    if (!removed) return;
    toast("Brief removed.");
    if (brief?.id === entry.id) setBrief(null);
  };

  const field = (name) => (event) => setDraft({ ...draft, [name]: event.target.value });
  const saveNote =
    saved.status === "saving"
      ? "Saving…"
      : saved.status === "saved"
        ? `Saved ${saved.at ? new Date(saved.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}`
        : saved.status === "error"
          ? "Not saved yet. Kept in this browser; we’ll retry when you type."
          : "";

  return (
    <div className="content-editor">
      <h3>Write with a live score</h3>
      <p className="quiet-note">
        Draft here, or paste an existing page. The score updates as you type against the pages that rank for your search
        term. Drafts save to your account, so they follow you to any device, and you can share a brief with a writer or
        client.
      </p>
      <h4 ref={briefsTitle} tabIndex={-1}>
        Your briefs
      </h4>
      <YourBriefs
        briefs={briefs}
        busy={listBusy || state.status === "loading"}
        onOpen={open}
        onRemove={onRemove}
        onRevoke={onRevoke}
        onShare={onShare}
        onStatus={onStatus}
        openId={brief?.id || openPlanned}
        titleRef={briefsTitle}
      />
      <form {...checks.formProps} className="content-score-form" onSubmit={(event) => checks.guard(start)(event)}>
        <label>
          Search term
          <input
            {...checks.fieldProps("content-brief-term", "Search term")}
            maxLength={120}
            onChange={(event) => setSetup({ ...setup, keyword: event.target.value })}
            required
            value={setup.keyword}
          />
        </label>
        {checks.errorFor("content-brief-term")}
        <label>
          Country
          <select onChange={(event) => setSetup({ ...setup, country: event.target.value })} value={setup.country}>
            <option value="">The site’s country</option>
            {COUNTRY_OPTIONS.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {!serpAvailable && (
          <>
            <label>
              Competing pages, one per line
              <textarea
                {...checks.fieldProps("content-brief-pages", "Competing pages")}
                onChange={(event) => setSetup({ ...setup, competitorUrls: event.target.value })}
                required
                rows={3}
                value={setup.competitorUrls}
              />
            </label>
            {checks.errorFor("content-brief-pages")}
          </>
        )}
        <BusyButton className="app-button-secondary" disabled={state.status === "loading"} type="submit">
          {state.status === "loading" ? "Reading the top pages…" : brief ? "Switch search term" : "Start writing"}
        </BusyButton>
      </form>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {brief && score?.status === "ready" && (
        <>
          <BriefPlan overrides={brief.overrides} plan={brief.plan} />
          <BriefCustomise brief={brief} customise={customise} key={brief.id} onRivals={reread} rereading={rereading} />
          <div className="content-editor-grid">
            <div className="content-editor-draft">
              <label>
                Title tag
                <input maxLength={300} onChange={field("title")} value={draft.title} />
              </label>
              <label>
                Draft (Markdown or HTML: # for the H1, ## for sections)
                <textarea onChange={field("body")} rows={22} spellCheck value={draft.body} />
              </label>
              <small aria-live="polite">
                Compared with {brief.benchmark.competitors.length}{" "}
                {forCount(brief.benchmark.competitors.length, "page", "pages")}
                {brief.source === "google-top-results" ? " from Google’s top results" : ""}, read{" "}
                {formatDay(brief.checkedAt)}.{saveNote ? ` ${saveNote}` : ""}
              </small>
              <DraftConflict
                conflict={conflict}
                mine={`${draft.title}\n\n${draft.body}`}
                onMine={keepMine}
                onTheirs={takeTheirs}
                who={ownerWho}
              />
              <DraftVersions
                disabled={Boolean(conflict)}
                key={brief.id}
                onRestore={restoreVersion}
                url={`${base}/${brief.id}/drafts`}
                who={(by) => (by === "writer" ? "Your writer" : by === "api" ? "A plugin or the API" : "You")}
              />
            </div>
            <LiveScore
              benchmark={brief.benchmark}
              onExclude={(term) => customise.save({ excludedTerms: [...(brief.overrides?.excludedTerms || []), term] })}
              score={score}
            />
          </div>
        </>
      )}
      {brief && <AiVisibilityCard keyword={brief.keyword || setup.keyword} reportId={reportId} />}
    </div>
  );
}
