import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { loadUninstallCheck, revertAllCmsFixes } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import UndoLimits from "./UndoLimits.jsx";

export default function UninstallCheck({ connectionId, onReverted }) {
  const [open, setOpen] = useState(false);
  const check = useQuery({
    queryKey: ["fix-connection", connectionId, "uninstall-check"],
    queryFn: () => loadUninstallCheck(connectionId),
    enabled: open
  });
  const revert = useMutation({
    mutationFn: () => revertAllCmsFixes(connectionId),
    onSuccess: () => {
      check.refetch();
      onReverted();
    }
  });
  const data = check.data;
  return (
    <details className="cms-edge" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Before you uninstall</summary>
      {data && (
        <>
          <p>{data.note}</p>
          {data.changes.length ? (
            <>
              <p>
                We changed {data.changes.length} field{data.changes.length === 1 ? "" : "s"} on {data.siteHost}. Undo
                puts each one back the way it was.
              </p>
              <ul className="cms-applications">
                {data.changes.slice(0, 20).map((change) => (
                  <li key={`${change.pageUrl}-${change.key}-${change.appliedAt}`}>
                    <strong>{change.key}</strong> on {change.pageUrl}: back to “{change.before || "empty"}”
                  </li>
                ))}
              </ul>
              {data.limits?.length > 0 && <UndoLimits limits={data.limits} />}
              <BusyButton
                className="app-button"
                disabled={revert.isPending}
                onClick={() => revert.mutate()}
                type="button"
              >
                {revert.isPending ? "Undoing…" : "Undo every change"}
              </BusyButton>
            </>
          ) : (
            <p>Nothing to undo. You can uninstall cleanly.</p>
          )}
          {revert.data && (
            <p className="cms-note" role="status">
              Restored {revert.data.restored} field{revert.data.restored === 1 ? "" : "s"}.
              {revert.data.changedSince > 0 && (
                <> {revert.data.changedSince} were edited in your CMS since, so we left them.</>
              )}
              {revert.data.held > 0 && (
                <>
                  {" "}
                  {revert.data.held} older change{revert.data.held === 1 ? " is" : "s are"} still in place.{" "}
                  {revert.data.newerFirst}
                </>
              )}
              {revert.data.publishHeld && <> {revert.data.publishHeld}</>}
              {revert.data.stillLive && <> {revert.data.stillLive}</>}
            </p>
          )}
          {revert.error && (
            <p className="cms-note cms-error" role="alert">
              {revert.error.message}
            </p>
          )}
        </>
      )}
    </details>
  );
}
