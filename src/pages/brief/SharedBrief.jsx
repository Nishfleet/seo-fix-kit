import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import "./shared-brief-editor-new.css";
import { shortDate } from "../../lib/look-date.js";
import { scoreDraft } from "../../../shared/content-score.js";
import { BriefNotes, BriefPlan, LiveScore } from "../report/BriefScore.jsx";
import { DraftConflict, DraftVersions } from "../report/DraftVersions.jsx";
import "../../app.css";
import { formatDay } from "../../lib/format.js";
import { useNewLook } from "../../lib/new-look.js";
import "./brief-new.css";
import { languageDirection } from "../../../shared/report-language.js";
import { forCount } from "../../../shared/for-count.js";

const SAVE_DELAY_MS = 1500;

const writerWho = (by) =>
  by === "writer" ? "Another writer on this link" : by === "api" ? "A plugin or the API" : "The person who shared this";
const versionWho = (by) => (by === "writer" ? "Writer" : by === "api" ? "Plugin or API" : "Owner");

const browserLanguages = () =>
  (typeof navigator === "undefined" ? [] : navigator.languages || [navigator.language]).map(
    (code) => String(code || "").split("-")[0]
  );

async function goneState(payload = {}, error = "") {
  const { PAGE_EN, PAGE_STRINGS } = await import("../../../shared/client-page-strings.js");
  const language =
    [payload.language, ...browserLanguages()].find((code) => code === "en" || Object.hasOwn(PAGE_STRINGS, code)) ||
    "en";
  const text = (key) => PAGE_STRINGS[language]?.[key] ?? PAGE_EN[key];
  const message =
    payload.reason === "paused" ? text("briefPaused") : payload.reason === "gone" || !error ? text("briefGone") : error;
  return {
    status: "error",
    error: message,
    gone: { language, label: text("sharedBrief"), title: text("briefNotFound") },
    data: null
  };
}

const tokenFromPath = (pathname) => pathname.match(/^\/beta\/brief\/([a-f0-9]{40})\/?$/)?.[1] || "";

export default function SharedBrief({ pathname }) {
  const token = tokenFromPath(pathname);
  const base = `/api/brief-shares/${token}`;
  const newLook = useNewLook();
  const [state, setState] = useState({
    status: "loading",
    error: "",
    gone: { language: "en", label: "", title: "" },
    data: null
  });
  const [draft, setDraft] = useState({ title: "", body: "" });
  const [saved, setSaved] = useState("");
  const lastSaved = useRef("");
  const serverAt = useRef(null);
  const keepPrevious = useRef(false);
  const [conflict, setConflict] = useState(null);
  const deferred = useDeferredValue(draft);
  const data = state.data;
  const score = useMemo(() => (data ? scoreDraft(data.brief.benchmark, deferred) : null), [data, deferred]);
  const editable = data?.mode === "edit";

  useEffect(() => {
    if (!token) {
      goneState().then(setState);
      return;
    }
    apiRequest(base).then(({ ok, payload }) => {
      if (!ok || !payload.ok) {
        goneState(payload, apiErrorMessage(payload, "This brief didn’t load. Try again.")).then(setState);
        return;
      }
      const start = { title: payload.draft?.title || "", body: payload.draft?.body || "" };
      lastSaved.current = JSON.stringify(start);
      serverAt.current = payload.draft?.updatedAt ?? null;
      setDraft(start);
      setState((current) => ({ ...current, status: "ready", error: "", data: payload }));
    });
  }, [base, token]);

  useEffect(() => {
    if (!editable || conflict) return undefined;
    const text = JSON.stringify(draft);
    if (text === lastSaved.current) return undefined;
    const timer = setTimeout(async () => {
      setSaved("Saving…");
      const body = {
        ...draft,
        baseUpdatedAt: serverAt.current,
        ...(keepPrevious.current ? { keepPrevious: true } : {})
      };
      const { ok, status, payload } = await apiRequest(`${base}/draft`, { method: "PUT", body });
      if (status === 409 && payload.draft) {
        setConflict(payload.draft);
        setSaved("");
        return;
      }
      if (!ok || !payload.ok) {
        setSaved(apiErrorMessage(payload, "Not saved. Keep this tab open and we’ll retry when you type."));
        return;
      }
      lastSaved.current = text;
      keepPrevious.current = false;
      if (payload.updatedAt) serverAt.current = payload.updatedAt;
      setSaved("Saved. The person who shared this sees it too.");
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [base, conflict, draft, editable]);

  if (state.status === "loading")
    return (
      <div className="app-loading" aria-busy="true">
        <span className="app-brand app-loading-brand">SEO Fix Kit</span>
      </div>
    );

  const field = (name) => (event) => setDraft({ ...draft, [name]: event.target.value });

  function takeTheirs() {
    const theirs = { title: conflict.title || "", body: conflict.body || "" };
    serverAt.current = conflict.updatedAt;
    lastSaved.current = JSON.stringify(theirs);
    setDraft(theirs);
    setConflict(null);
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

  return (
    <main
      className={`beta-shell shared-brief${state.status === "error" ? " shared-brief-gone" : ""}`}
      {...(state.status === "error" ? { lang: state.gone.language, dir: languageDirection(state.gone.language) } : {})}
    >
      <header className="shared-brief-head">
        {state.status === "error" ? (
          <a className="shared-brief-lockup" href="/">
            <span className="shared-brief-tile" aria-hidden="true">
              SF
            </span>
            <span>
              <strong>SEO Fix Kit</strong>
              <span>{state.gone.label}</span>
            </span>
          </a>
        ) : (
          <a className="app-brand" href="/">
            SEO Fix Kit
          </a>
        )}
        {data && <span className="beta-eyebrow">{editable ? "Shared to write" : "Shared to view"}</span>}
      </header>
      {state.status === "error" && newLook ? (
        <section className="shared-brief-unavailable">
          <h1>{state.gone.title}</h1>
          <p role="status">{state.error}</p>
        </section>
      ) : state.status === "error" ? (
        <section className="app-card shared-brief-error">
          <h1>{state.gone.title}</h1>
          <StatusMessage tone="error">{state.error}</StatusMessage>
        </section>
      ) : (
        <section className="app-card content-editor">
          <div className="section-heading">
            <p className="beta-eyebrow">Content brief</p>
            <h1>{data.brief.keyword}</h1>
            <p>
              {editable
                ? "Write the page here. The score updates as you type against the pages that rank for this search term, and your draft saves for the person who shared it."
                : "The brief and the current draft, scored against the pages that rank for this search term."}{" "}
              {`Compared with ${data.brief.benchmark.competitors.length} ${forCount(data.brief.benchmark.competitors.length, "page", "pages")}, read ${
                newLook ? shortDate(data.brief.checkedAt) : formatDay(data.brief.checkedAt)
              }.`}
            </p>
          </div>
          <BriefNotes notes={data.brief.notes} />
          <BriefPlan open overrides={{ targetWords: data.brief.targetWords }} plan={data.brief.plan} />
          <div className="content-editor-grid">
            <div className="content-editor-draft">
              <label>
                Title tag
                <input maxLength={300} onChange={field("title")} readOnly={!editable} value={draft.title} />
              </label>
              <label>
                Draft (Markdown or HTML: # for the H1, ## for sections)
                <textarea
                  onChange={field("body")}
                  readOnly={!editable}
                  rows={24}
                  spellCheck={editable}
                  value={draft.body}
                />
              </label>
              {editable && <small aria-live="polite">{saved}</small>}
              {editable && (
                <>
                  <DraftConflict
                    conflict={conflict}
                    mine={`${draft.title}\n\n${draft.body}`}
                    onMine={keepMine}
                    onTheirs={takeTheirs}
                    who={writerWho}
                  />
                  <DraftVersions
                    disabled={Boolean(conflict)}
                    onRestore={restoreVersion}
                    url={`${base}/drafts`}
                    who={versionWho}
                  />
                </>
              )}
            </div>
            {score?.status === "ready" && <LiveScore benchmark={data.brief.benchmark} score={score} />}
          </div>
        </section>
      )}
    </main>
  );
}
