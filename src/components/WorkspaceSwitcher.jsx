import { useEffect, useState } from "react";
import { fetchWorkspaces, switchWorkspace } from "../lib/requests.js";
import { busyControl } from "../lib/busy-control.js";

const ROLE_LABELS = { admin: "Admin", editor: "Editor", viewer: "Viewer" };

export function WorkspaceSwitcher() {
  const [data, setData] = useState(
    /** @type {{ current: string, blockedWorkspace?: string, workspaces: Array<{ owner: string, role: string, own: boolean, blocked?: boolean, needsPasskey?: boolean }> } | null} */ (
      null
    )
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetchWorkspaces()
      .then((payload) => live && setData(payload))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!data || data.workspaces.length < 2) return null;

  async function choose(owner) {
    setBusy(true);
    try {
      await switchWorkspace(owner);
      window.location.assign("/beta");
    } catch {
      setBusy(false);
    }
  }

  return (
    <label className="app-workspace">
      <span className="app-workspace-label">Workspace</span>
      <select {...busyControl(busy)} onChange={(event) => choose(event.target.value)} value={data.current}>
        {data.workspaces.map((item) => (
          <option disabled={item.blocked || item.needsPasskey} key={item.owner || "own"} value={item.owner}>
            {item.own ? "My workspace" : `${item.owner} · ${ROLE_LABELS[item.role] || "Editor"}`}
            {item.blocked ? " (not from this network)" : ""}
            {item.needsPasskey && !item.blocked ? " (sign in with a passkey)" : ""}
          </option>
        ))}
      </select>
      {data.blockedWorkspace && (
        <span className="field-note" role="status">
          {data.blockedWorkspace} only allows approved networks, so you're in your own workspace for now.
        </span>
      )}
    </label>
  );
}
