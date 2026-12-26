import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { BusyButton } from "../../components/BusyButton.jsx";

export const BRIEF_PLANNED_EVENT = "seofixkit:brief-planned";

export function PlanBriefButton({ reportId, keyword, from }) {
  const [state, setState] = useState({ status: "idle", message: "" });
  if (!reportId || !keyword) return null;
  async function plan() {
    setState({ status: "saving", message: "" });
    const { ok, payload } = await apiRequest(`/api/reports/${encodeURIComponent(reportId)}/content-briefs`, {
      method: "POST",
      body: { keyword, from }
    });
    if (!ok || !payload.ok) {
      setState({ status: "error", message: apiErrorMessage(payload, "Didn’t plan. Try again.") });
      return;
    }
    setState({ status: "done", message: payload.existed ? "Already in Your briefs" : "Planned in Your briefs" });
    window.dispatchEvent(new CustomEvent(BRIEF_PLANNED_EVENT));
  }
  if (state.status === "done")
    return (
      <small aria-live="polite" className="plan-brief-done">
        ✓ {state.message}
      </small>
    );
  return (
    <BusyButton
      className="app-button-secondary plan-brief-button"
      disabled={state.status === "saving"}
      onClick={plan}
      title={state.message || `Plan a content brief for “${keyword}”`}
      type="button"
    >
      {state.status === "saving" ? "Planning…" : state.status === "error" ? "Retry plan" : "Plan a brief"}
    </BusyButton>
  );
}
