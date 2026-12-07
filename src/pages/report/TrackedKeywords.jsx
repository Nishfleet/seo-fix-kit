import { useEffect, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";

export default function TrackedKeywords({ reportId }) {
  const path = `/api/reports/${encodeURIComponent(reportId)}/rank-keywords`;
  const [list, setList] = useState(null);
  const [draft, setDraft] = useState("");
  const [state, setState] = useState({ busy: false, error: "", saved: false });

  useEffect(() => {
    let live = true;
    apiRequest(path).then(({ ok, payload }) => {
      if (live && ok && payload.ok) setList(payload.rankKeywords);
    });
    return () => {
      live = false;
    };
  }, [path]);

  async function change(body) {
    setState({ busy: true, error: "", saved: false });
    const { ok, payload } = await apiRequest(path, { method: "PUT", body });
    if (ok && payload.ok) {
      setList(payload.rankKeywords);
      setState({ busy: false, error: "", saved: true });
      return true;
    }
    setState({ busy: false, error: apiErrorMessage(payload, "That didn’t save. Try again."), saved: false });
    return false;
  }

  async function add(event) {
    event.preventDefault();
    const keywords = draft
      .split(/[\n,]+/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (keywords.length && (await change({ add: keywords }))) setDraft("");
  }

  if (!list || !list.cap) return null;
  return (
    <div className="tracked-keywords">
      <h3>Your keywords</h3>
      <p className="field-note">
        {list.keywords.length
          ? `${list.keywords.length} of ${list.cap} saved. They’re checked on every audit, scheduled ones too${list.searchConsoleFill ? `, and your top Search Console searches fill the other ${list.searchConsoleFill}` : ""}.`
          : `Add the keywords you want checked on every audit, even ones you don’t rank for yet. Until then your top Search Console searches are tracked.`}
      </p>
      {list.keywords.length > 0 && (
        <ul className="tracked-keyword-list" aria-label="Saved keywords">
          {list.keywords.map((row) => (
            <li key={row.keyword}>
              <span>{row.keyword}</span>
              <button
                aria-label={`Stop tracking ${row.keyword}`}
                disabled={state.busy}
                onClick={() => change({ remove: [row.keyword] })}
                type="button"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="tracked-keyword-form" onSubmit={add}>
        <label className="visually-hidden" htmlFor="tracked-keyword-input">
          Keywords to track
        </label>
        <textarea
          id="tracked-keyword-input"
          onChange={(event) => setDraft(event.target.value)}
          placeholder="One per line, or separated by commas"
          rows={2}
          value={draft}
        />
        <button className="app-button-secondary" disabled={state.busy || !draft.trim()} type="submit">
          {state.busy ? "Saving…" : "Track"}
        </button>
      </form>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.saved && !state.error && (
        <StatusMessage tone="success">Saved. Checked from your next audit.</StatusMessage>
      )}
    </div>
  );
}
