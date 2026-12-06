import { useEffect, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { DEVICE_LABELS, RANK_DEVICES } from "../../../shared/rank-devices.js";
import StatusMessage from "../../StatusMessage.jsx";

export default function RankDevices({ reportId, current }) {
  const path = `/api/reports/${encodeURIComponent(reportId)}/rank-devices`;
  const [state, setState] = useState({ status: "loading", settings: null, error: "", saved: false });

  useEffect(() => {
    let live = true;
    apiRequest(path).then(({ ok, payload }) => {
      if (!live) return;
      setState(
        ok && payload.ok
          ? { status: "ready", settings: payload.rankDevices, error: "", saved: false }
          : { status: "hidden", settings: null, error: "", saved: false }
      );
    });
    return () => {
      live = false;
    };
  }, [path]);

  async function choose(devices) {
    if (state.status === "saving" || devices === state.settings.devices) return;
    setState((old) => ({ ...old, status: "saving", error: "", saved: false }));
    const { ok, payload } = await apiRequest(path, { method: "PUT", body: { devices } });
    setState((old) =>
      ok && payload.ok
        ? { status: "ready", settings: payload.rankDevices, error: "", saved: true }
        : { ...old, status: "ready", error: apiErrorMessage(payload, "That didn’t save. Try again.") }
    );
  }

  if (state.status === "loading" || state.status === "hidden") return null;
  const { settings } = state;
  const changed = settings.devices !== (current || "desktop");
  return (
    <div className="rank-devices">
      <div className="severity-filter" role="group" aria-label="Device for rank checks">
        {RANK_DEVICES.map((devices) => (
          <button
            aria-pressed={settings.devices === devices}
            data-tone="all"
            disabled={devices !== "desktop" && !settings.mobileReady}
            key={devices}
            onClick={() => choose(devices)}
            type="button"
          >
            {DEVICE_LABELS[devices]}
          </button>
        ))}
      </div>
      <p className="field-note">
        {!settings.mobileReady
          ? "Mobile checks turn on once the DataForSEO results provider is connected."
          : settings.devices === "both"
            ? "Both checks half as many keywords on each device, so your plan’s checks stay the same."
            : "Most searches happen on phones, where positions often differ."}
        {changed && " Applies from your next audit."}
      </p>
      {state.saved && !changed && <StatusMessage tone="success">Saved.</StatusMessage>}
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
    </div>
  );
}
