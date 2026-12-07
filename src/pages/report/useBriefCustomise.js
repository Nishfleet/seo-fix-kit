import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";

export function useBriefCustomise(base, brief, onBrief) {
  const [state, setState] = useState({ status: "idle", error: "" });
  async function save(patch) {
    setState({ status: "saving", error: "" });
    const { ok, payload } = await apiRequest(`${base}/${brief.id}`, { method: "PATCH", body: patch });
    if (!ok || !payload.ok || !payload.content) {
      setState({ status: "error", error: apiErrorMessage(payload, "That change didn’t save. Try again.") });
      return false;
    }
    onBrief(payload.content);
    setState({ status: "saved", error: "" });
    return true;
  }
  return { state, save };
}
