import { useEffect, useState } from "react";
import { fetchReviewThemes, runReviewThemes } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { formatDay } from "../../lib/format.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const pctText = (value) => (value === null || value === undefined ? "—" : `${value}%`);

export default function ReviewThemes({ reportId }) {
  const [state, setState] = useState({ status: "loading", themes: null, error: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetchReviewThemes(reportId).then(
      (payload) => live && setState({ status: payload.locked ? "hidden" : "ready", themes: payload.themes, error: "" }),
      () => live && setState({ status: "hidden", themes: null, error: "" })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  async function run() {
    setBusy(true);
    try {
      const payload = await runReviewThemes(reportId);
      setState({ status: "ready", themes: payload.themes, error: "" });
    } catch (error) {
      setState((current) => ({ ...current, error: error.message }));
    }
    setBusy(false);
  }

  if (state.status !== "ready") return null;
  const themes = state.themes;
  const rows = (themes?.rows || []).filter((row) => row.you?.mentions || row.rivals.praise || row.rivals.complaints);
  const rivals = themes?.rivals || [];
  return (
    <div className="content-score-form">
      <h4>What reviewers say</h4>
      <p className="quiet-note">
        {themes
          ? `Your last ${themes.you?.reviews || 0} Google ${forCount(themes.you?.reviews, "review", "reviews")}${rivals.length ? ` next to ${rivals.map((row) => row.name).join(", ")}` : ""}, read ${formatDay(themes.checkedAt)}.`
          : "Sort your recent Google reviews into themes, such as staff, wait time and price, next to the top rivals from your Maps rank checks."}
      </p>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {(themes?.findings || []).map((finding) => (
        <StatusMessage key={finding.title} tone="info">
          <strong>{finding.title}.</strong> {finding.evidence} {finding.fix}
        </StatusMessage>
      ))}
      {themes?.stale && (
        <p className="quiet-note">These themes are more than a week old. Read them again for new reviews.</p>
      )}
      {rows.length > 0 && (
        <table className="search-performance-table">
          <thead>
            <tr>
              <th>Theme</th>
              <th>Your praise</th>
              <th>Your complaints</th>
              {rivals.length > 0 && <th>Rivals&apos; praise</th>}
              {rivals.length > 0 && <th>Rivals&apos; complaints</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.theme}>
                <td>
                  {row.label}
                  {(row.you?.complaintQuote || row.you?.praiseQuote) && (
                    <small className="quiet-note"> &ldquo;{row.you.complaintQuote || row.you.praiseQuote}&rdquo;</small>
                  )}
                </td>
                <td>{pctText(row.you?.praise)}</td>
                <td>{pctText(row.you?.complaints)}</td>
                {rivals.length > 0 && <td>{pctText(row.rivals.praise)}</td>}
                {rivals.length > 0 && <td>{pctText(row.rivals.complaints)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <BusyButton className="app-button-secondary" disabled={busy} onClick={run} type="button">
        {busy ? "Reading reviews…" : themes ? "Read them again" : "Read my reviews"}
      </BusyButton>
      <p className="quiet-note">Each run uses part of your plan&apos;s monthly AI and data allowance.</p>
    </div>
  );
}
