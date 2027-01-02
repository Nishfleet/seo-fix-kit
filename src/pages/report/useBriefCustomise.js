import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { toast } from "../../lib/toast.js";

export function useBriefCustomise(base, brief, onBrief) {
  const [state, setState] = useState({ status: "idle" });
  async function save(patch) {
    setState({ status: "saving" });
    const { ok, payload } = await apiRequest(`${base}/${brief.id}`, { method: "PATCH", body: patch });
    if (!ok || !payload.ok || !payload.content) {
      setState({ status: "idle" });
      toast(apiErrorMessage(payload, "That change didn’t save. Try again."), { tone: "error", topic: "brief" });
      return false;
    }
    onBrief(payload.content);
    setState({ status: "idle" });
    toast("Saved.", { topic: "brief" });
    return true;
  }
  return { state, save };
}
