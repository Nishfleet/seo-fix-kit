import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { loadAutopilot, saveAutopilot } from "../../lib/requests.js";

const RUN_LABELS = {
  kept: "Every change checked live",
  partly_kept: "Some changes undone",
  nothing: "Nothing to change",
  failed: "Didn’t run",
  rate_limited: "CMS busy, trying again next run",
  left_changed: "Couldn’t finish, some pages changed",
  waiting: "Waiting for the next audit",
  publish_held: "Held back: your site has unpublished changes"
};

const when = (value) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

export default function AutopilotSettings({ reportId, connectionId }) {
  const queryClient = useQueryClient();
  const queryKey = ["report", reportId, "autopilot"];
  const autopilot = useQuery({ queryKey, queryFn: () => loadAutopilot(reportId), enabled: Boolean(reportId) });
  const { data } = autopilot;
  const settings = data?.settings || {};
  const current = {
    enabled: Boolean(settings.enabled),
    kinds: settings.kinds || ["titles", "descriptions", "alt"],
    publish: settings.publish !== false,
    maxChanges: settings.maxChanges || 20
  };
  const save = useMutation({
    mutationFn: (/** @type {Record<string, unknown>} */ changes) =>
      saveAutopilot(reportId, { ...current, connectionId, ...changes }),
    onSuccess: (result) => queryClient.setQueryData(queryKey, result)
  });
  if (autopilot.isError) return <LoadError message={autopilot.error?.message} onRetry={() => autopilot.refetch()} />;
  if (!data) return reportId ? <SkeletonRows label="Loading Autopilot" rows={2} /> : null;
  if (data.included === false && !current.enabled)
    return (
      <details className="cms-edge">
        <summary>Autopilot</summary>
        <p>
          {data.planMessage} <a href="/beta/billing">See plans</a>
        </p>
      </details>
    );
  const toggleKind = (id) =>
    save.mutate({
      kinds: current.kinds.includes(id) ? current.kinds.filter((kind) => kind !== id) : [...current.kinds, id]
    });
  return (
    <details className="cms-edge" open={current.enabled || undefined}>
      <summary>Autopilot {current.enabled ? "is on" : "is off"}</summary>
      <p>
        After each audit, Autopilot applies up to {current.maxChanges} safe fixes, at most 3 a page. It then checks
        every change on the live page and undoes any that didn’t show. You get an email listing what changed, and
        anything can be undone below.
      </p>
      {settings.pausedReason && (
        <p className="cms-note cms-error" role="status">
          {settings.pausedReason}
        </p>
      )}
      <fieldset className="cms-site-meta" disabled={save.isPending}>
        <legend>What Autopilot may change</legend>
        {data.kinds.map((kind) => (
          <label key={kind.id}>
            <input checked={current.kinds.includes(kind.id)} onChange={() => toggleKind(kind.id)} type="checkbox" />{" "}
            {kind.label}
          </label>
        ))}
      </fieldset>
      <button
        className="app-button"
        disabled={save.isPending}
        onClick={() => save.mutate({ enabled: !current.enabled })}
        type="button"
      >
        {save.isPending ? "Saving…" : current.enabled ? "Turn Autopilot off" : "Turn Autopilot on"}
      </button>
      {save.error && (
        <p className="cms-note cms-error" role="alert">
          {save.error.message}
        </p>
      )}
      {data.runs.length > 0 && (
        <ul className="cms-applications">
          {data.runs.map((run) => (
            <li key={run.id}>
              <strong>{when(run.createdAt)}</strong>: {RUN_LABELS[run.status] || run.status}
              {run.applied > 0 && (
                <>
                  . Kept {run.kept} of {run.applied}
                </>
              )}
              {run.rolledBack > 0 && <>, undid {run.rolledBack} that didn’t show on the live page</>}
              {run.detail?.leftChanged?.length > 0 && (
                <>, {run.detail.leftChanged.length} still changed in your CMS (use Try undo again on that change)</>
              )}
              {run.status === "publish_held" && run.detail?.error && <>. {run.detail.error}</>}
              {run.detail?.publishHeld && <>. {run.detail.publishHeld}</>}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
