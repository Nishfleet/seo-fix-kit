import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { decodeCsvBytes } from "../../../shared/competitor-playbook.js";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { forCount } from "../../../shared/for-count.js";

export default function RankImport({ reportId }) {
  const [state, setState] = useState({ status: "idle", error: "", result: null });

  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 8_000_000) {
      setState({ status: "error", error: "That file is over 8 MB. Export a shorter date range.", result: null });
      return;
    }
    setState({ status: "loading", error: "", result: null });
    const csv = decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
    const { ok, payload } = await apiRequest(`/api/reports/${encodeURIComponent(reportId)}/rank-history`, {
      method: "POST",
      body: { csv }
    });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That file couldn’t be read."), result: null });
      return;
    }
    setState({ status: "idle", error: "", result: payload.import });
  }

  const result = state.result;
  return (
    <div className="rank-import">
      <h3>Bring your history</h3>
      <p className="field-note">
        Switching from Semrush, SE Ranking, AccuRanker, AgencyAnalytics or Wincher? Upload its rank export and past
        positions join these charts.
      </p>
      <label className="app-button-secondary rank-import-button">
        {state.status === "loading" ? "Importing…" : "Upload a CSV export"}
        <input
          accept=".csv,.tsv,.txt,text/csv"
          {...busyControl(state.status === "loading")}
          onChange={upload}
          type="file"
        />
      </label>
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {result && (
        <StatusMessage tone="success">
          Imported {formatCount(result.saved)} {forCount(result.saved, "position", "positions")} for{" "}
          {formatCount(result.keywords)} {forCount(result.keywords, "keyword", "keywords")}, {result.from} to{" "}
          {result.to}.{result.alreadyThere > 0 && <> {formatCount(result.alreadyThere)} were already there.</>}
          {result.skipped > 0 && (
            <>
              {" "}
              {formatCount(result.skipped)} {forCount(result.skipped, "row", "rows")} had no readable date or position.
            </>
          )}{" "}
          They show on the charts after the next check.
        </StatusMessage>
      )}
    </div>
  );
}
