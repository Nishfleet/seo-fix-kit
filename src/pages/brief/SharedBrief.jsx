import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { scoreDraft } from "../../../shared/content-score.js";
import { BriefNotes, BriefPlan, LiveScore } from "../report/BriefScore.jsx";
import "../../app.css";

const SAVE_DELAY_MS = 1500;

const tokenFromPath = (pathname) => pathname.match(/^\/beta\/brief\/([a-f0-9]{40})\/?$/)?.[1] || "";

export default function SharedBrief({ pathname }) {
  const token = tokenFromPath(pathname);
  const base = `/api/brief-shares/${token}`;
  const [state, setState] = useState({ status: token ? "loading" : "error", error: "", data: null });
  const [draft, setDraft] = useState({ title: "", body: "" });
  const [saved, setSaved] = useState("");
  const lastSaved = useRef("");
  const deferred = useDeferredValue(draft);
  const data = state.data;
  const score = useMemo(() => (data ? scoreDraft(data.brief.benchmark, deferred) : null), [data, deferred]);
  const editable = data?.mode === "edit";

  useEffect(() => {
    if (!token) return;
    apiRequest(base).then(({ ok, payload }) => {
      if (!ok || !payload.ok) {
        setState({
          status: "error",
          error: apiErrorMessage(payload, "This brief didn’t load. Try again."),
          data: null
        });
        return;
      }
      const start = { title: payload.draft?.title || "", body: payload.draft?.body || "" };
      lastSaved.current = JSON.stringify(start);
      setDraft(start);
      setState({ status: "ready", error: "", data: payload });
    });
  }, [base, token]);

  useEffect(() => {
    if (!editable) return undefined;
    const text = JSON.stringify(draft);
    if (text === lastSaved.current) return undefined;
    const timer = setTimeout(async () => {
      setSaved("Saving…");
      const { ok, payload } = await apiRequest(`${base}/draft`, { method: "PUT", body: draft });
      if (!ok || !payload.ok) {
        setSaved(apiErrorMessage(payload, "Not saved. Keep this tab open and we’ll retry when you type."));
        return;
      }
      lastSaved.current = text;
      setSaved("Saved. The person who shared this sees it too.");
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [base, draft, editable]);

  if (state.status === "loading")
    return (
      <div className="app-loading" aria-busy="true">
        <span className="app-brand app-loading-brand">SEO Fix Kit</span>
      </div>
    );

  const field = (name) => (event) => setDraft({ ...draft, [name]: event.target.value });
  return (
    <main className="beta-shell shared-brief">
      <header className="shared-brief-head">
        <a className="app-brand" href="/">
          SEO Fix Kit
        </a>
        {data && <span className="beta-eyebrow">{editable ? "Shared to write" : "Shared to view"}</span>}
      </header>
      {state.status === "error" ? (
        <section className="app-card">
          <h1>Brief unavailable</h1>
          <StatusMessage tone="error">
            {state.error || "This link isn’t right. Ask the sender for a new one."}
          </StatusMessage>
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
              Compared with {data.brief.benchmark.competitors.length} pages, read{" "}
              {new Date(data.brief.checkedAt).toLocaleDateString()}.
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
            </div>
            {score?.status === "ready" && <LiveScore benchmark={data.brief.benchmark} score={score} />}
          </div>
        </section>
      )}
    </main>
  );
}
