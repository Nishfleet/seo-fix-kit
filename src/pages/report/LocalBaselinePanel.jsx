import { useEffect, useState } from "react";
import { fetchLocalBaseline, saveLocalBaseline } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const day = (value) => (value ? DAY.format(new Date(`${String(value).slice(0, 10)}T00:00:00Z`)) : "");
const changeLabel = (value) => (value === null || value === undefined ? "" : `${value > 0 ? "+" : ""}${value}%`);

export default function LocalBaselinePanel({ reportId }) {
  const [state, setState] = useState({ status: "loading", data: null, error: "", busy: false });

  useEffect(() => {
    let live = true;
    fetchLocalBaseline(reportId).then(
      (data) => live && setState({ status: data.locked ? "locked" : "ready", data, error: "", busy: false }),
      () => live && setState({ status: "locked", data: null, error: "", busy: false })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  async function save() {
    setState((current) => ({ ...current, busy: true, error: "" }));
    try {
      const data = await saveLocalBaseline(reportId);
      setState({ status: "ready", data, error: "", busy: false });
    } catch (error) {
      setState((current) => ({ ...current, busy: false, error: error.message }));
    }
  }

  const { data } = state;
  if (state.status !== "ready" || !data || (!data.baseline && !data.canSave)) return null;
  const comparison = data.comparison;
  return (
    <div className="local-baseline">
      <h3>Baseline and week 12</h3>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {comparison ? (
        <>
          <p className="quiet-note">
            Saved {day(comparison.savedAt)}. This is week {comparison.week}.{" "}
            {comparison.due ? "Time to compare." : `The 12-week comparison is due on ${day(comparison.dueOn)}.`}
          </p>
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col">Baseline</th>
                  <th scope="col">Now</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    <td>{row.before}</td>
                    <td>{row.after ?? "–"}</td>
                    <td>{changeLabel(row.change)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="quiet-note">
          Save today&apos;s profile calls and clicks, Search Console clicks, map grid and AI answers. In 12 weeks you
          see every number against today.
        </p>
      )}
      {data.canSave && (
        <button className="app-button-secondary" disabled={state.busy} onClick={save} type="button">
          {state.busy ? "Saving…" : comparison ? "Save a new baseline" : "Save baseline"}
        </button>
      )}
    </div>
  );
}
