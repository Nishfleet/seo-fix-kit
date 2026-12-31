import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { TableExport } from "../../components/TableExport.jsx";
import { contentPolicyQuery } from "./report-view-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { forCount } from "../../../shared/for-count.js";

const EXAMPLE = `ban: guaranteed results
require /blog/: This post contains affiliate links
brand: SEO Fix Kit`;

export default function ContentPolicyPanel({ reportId, lastRun }) {
  const queryClient = useQueryClient();
  const query = contentPolicyQuery(reportId);
  const loaded = useQuery(query);
  const saved = loaded.data ?? "";
  const [typed, setTyped] = useState(/** @type {string | null} */ (null));
  const rules = typed ?? saved;
  const [state, setState] = useState({ busy: false, error: "", note: "" });
  const path = `/api/reports/${encodeURIComponent(reportId)}/content-policy`;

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
    queryClient.setQueryData(query.queryKey, payload.rules || "");
    setTyped(null);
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
              {lastRun.broken} of {lastRun.rules} {forCount(lastRun.rules, "rule", "rules")} broken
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
            {...busyControl(loaded.isPending)}
            onChange={(event) => setTyped(event.target.value)}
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
        <BusyButton className="app-button-secondary" disabled={state.busy || rules === saved} type="submit">
          {state.busy ? "Saving…" : "Save rules"}
        </BusyButton>
        {state.note && <p role="status">{state.note}</p>}
        {state.error && <p role="alert">{state.error}</p>}
      </form>
    </section>
  );
}
