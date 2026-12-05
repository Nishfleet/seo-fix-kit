import { useEffect, useState } from "react";
import { fetchWorkspaces, switchWorkspace } from "../lib/requests.js";

const ROLE_LABELS = { admin: "Admin", editor: "Editor", viewer: "Viewer" };

export function WorkspaceSwitcher() {
  const [data, setData] = useState(
    /** @type {{ current: string, workspaces: Array<{ owner: string, role: string, own: boolean }> } | null} */ (null)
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
      <select disabled={busy} onChange={(event) => choose(event.target.value)} value={data.current}>
        {data.workspaces.map((item) => (
          <option key={item.owner || "own"} value={item.owner}>
            {item.own ? "My workspace" : `${item.owner} · ${ROLE_LABELS[item.role] || "Editor"}`}
          </option>
        ))}
      </select>
    </label>
  );
}
