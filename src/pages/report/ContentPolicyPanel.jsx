import { useEffect, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { TableExport } from "../../components/TableExport.jsx";

const EXAMPLE = `ban: guaranteed results
require /blog/: This post contains affiliate links
brand: SEO Fix Kit`;

export default function ContentPolicyPanel({ reportId, lastRun }) {
  const [rules, setRules] = useState("");
  const [saved, setSaved] = useState("");
  const [state, setState] = useState({ loading: true, busy: false, error: "", note: "" });
  const path = `/api/reports/${encodeURIComponent(reportId)}/content-policy`;

  useEffect(() => {
    let live = true;
    apiRequest(path)
      .then(({ ok, payload }) => {
        if (!live) return;
        const text = ok && payload.ok ? payload.rules || "" : "";
        setRules(text);
        setSaved(text);
        setState((current) => ({ ...current, loading: false }));
      })
      .catch(() => live && setState((current) => ({ ...current, loading: false })));
    return () => {
      live = false;
    };
  }, [path]);

  async function save(event) {
    event.preventDefault();
    setState((current) => ({ ...current, busy: true, error: "", note: "" }));
    const { ok, payload } = await apiRequest(path, { method: "PUT", body: { rules } }).catch(() => ({
      ok: false,
      payload: {}
    }));
    if (!ok || !payload.ok) {
      setState((current) => ({
        ...current,
        busy: false,
        error: apiErrorMessage(payload, "That didn’t save. Try again.")
      }));
      return;
    }
    setRules(payload.rules);
    setSaved(payload.rules);
    setState((current) => ({
      ...current,
      busy: false,
      note: payload.count ? "Saved. Every audit of this site checks these rules from the next run." : "Rules cleared."
    }));
  }

  const results = lastRun?.results || [];
  return (
    <section className="content-policy-panel" aria-labelledby="content-policy-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Content policy</p>
        <h2 id="content-policy-title">
          {lastRun?.broken ? (
            <>
              {lastRun.broken} of {lastRun.rules} rules broken
            </>
          ) : (
            "Your own content rules"
          )}
        </h2>
        <p>
          Ban wording, require disclaimers on a section, and catch your brand name written wrong. One rule per line,
          checked on every page of every audit of this site.
        </p>
      </div>
      <TableExport
        filename="content-policy"
        label="content policy results"
        rows={[["Rule", "Pages breaking it"], ...results.map((item) => [item.rule, item.pages])]}
      />
      {results.length > 0 && (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Rule</th>
                <th scope="col">Pages breaking it</th>
              </tr>
            </thead>
            <tbody>
              {results.map((item) => (
                <tr key={item.rule}>
                  <th scope="row">{item.rule}</th>
                  <td>{item.pages}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form className="content-score-form" onSubmit={save}>
        <label>
          Rules
          <textarea
            disabled={state.loading}
            onChange={(event) => setRules(event.target.value)}
            placeholder={EXAMPLE}
            rows={5}
            spellCheck={false}
            value={rules}
          />
        </label>
        <p className="quiet-note">
          Start each line with ban:, require: or brand:. Add a path after require to limit it to a section, like require
          /blog/:. Wrap a phrase in slashes for a pattern, like ban: /free\s+forever/i.
        </p>
        <button className="app-button-secondary" disabled={state.busy || rules === saved} type="submit">
          {state.busy ? "Saving…" : "Save rules"}
        </button>
        {state.note && <p role="status">{state.note}</p>}
        {state.error && <p role="alert">{state.error}</p>}
      </form>
    </section>
  );
}
