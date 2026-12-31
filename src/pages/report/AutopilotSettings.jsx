import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { fieldLabel } from "../../../shared/fix-apply/ops.js";
import { decideAutopilotRun, loadAutopilot, saveAutopilot } from "../../lib/requests.js";
import { Link } from "../../lib/router.jsx";
import { longDate } from "../../lib/look-date.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const RUN_LABELS = {
  kept: "Every change checked live",
  partly_kept: "Some changes undone",
  nothing: "Nothing to change",
  failed: "Didn’t run",
  rate_limited: "CMS busy, trying again next run",
  left_changed: "Couldn’t finish, some pages changed",
  waiting: "Waiting for the next audit",
  publish_held: "Held back: your site has unpublished changes",
  paused: "Paused: site changes are on hold, trying again next run",
  awaiting_approval: "Fixes ready for your approval",
  approved: "You approved these fixes",
  dismissed: "You dismissed these fixes",
  expired: "Replaced by a newer audit’s fixes"
};

const pathOf = (url) => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};
const capitalized = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const shown = (value) => (value === null || value === undefined || value === "" ? "Not set" : String(value));

const when = (value) => (value ? longDate(value, new Intl.DateTimeFormat().resolvedOptions().timeZone) : "");

/** @param {string} reportId */
const autopilotQuery = (reportId) => ({
  queryKey: ["report", reportId, "autopilot"],
  queryFn: () => loadAutopilot(reportId)
});

/** @param {import("@tanstack/react-query").QueryClient} queryClient @param {{ reportId: string }} props
 * @returns {Promise<unknown>} settles once the Autopilot settings are loaded */
export const warm = (queryClient, { reportId }) => queryClient.ensureQueryData(autopilotQuery(reportId));

export default function AutopilotSettings({ reportId, connectionId }) {
  const queryClient = useQueryClient();
  const query = autopilotQuery(reportId);
  const queryKey = query.queryKey;
  const autopilot = useQuery({ ...query, enabled: Boolean(reportId) });
  const { data } = autopilot;
  const settings = data?.settings || {};
  const current = {
    enabled: Boolean(settings.enabled),
    kinds: settings.kinds || ["titles", "descriptions", "alt"],
    publish: settings.publish !== false,
    maxChanges: settings.maxChanges || 20,
    askFirst: typeof settings.askFirst === "boolean" ? settings.askFirst : !data?.settings
  };
  const save = useMutation({
    mutationFn: (/** @type {Record<string, unknown>} */ changes) =>
      saveAutopilot(reportId, { ...current, connectionId, ...changes }),
    onSuccess: (result) => queryClient.setQueryData(queryKey, result)
  });
  const decide = useMutation({
    mutationFn: (/** @type {{ runId: string, decision: string }} */ { runId, decision }) =>
      decideAutopilotRun(reportId, runId, decision),
    onSuccess: (result) => queryClient.setQueryData(queryKey, result),
    onError: () => queryClient.invalidateQueries({ queryKey })
  });
  if (autopilot.isError) return <LoadError error={autopilot.error} onRetry={() => autopilot.refetch()} />;
  if (!data) return reportId ? <SkeletonRows label="Loading Autopilot" rows={2} /> : null;
  if (data.included === false && !current.enabled)
    return (
      <details className="cms-edge cms-autopilot">
        <summary>Autopilot</summary>
        <p>
          {data.planMessage} <Link to="/beta/billing">See plans</Link>
        </p>
      </details>
    );
  const staged = data.runs.find((run) => run.status === "awaiting_approval" && run.detail?.staged?.length);
  const toggleKind = (id) =>
    save.mutate({
      kinds: current.kinds.includes(id) ? current.kinds.filter((kind) => kind !== id) : [...current.kinds, id]
    });
  return (
    <details className="cms-edge cms-autopilot" open={current.enabled || undefined}>
      <summary>Autopilot {current.enabled ? "is on" : "is off"}</summary>
      {current.askFirst ? (
        <p>
          After each audit, Autopilot picks up to {current.maxChanges} safe{" "}
          {forCount(current.maxChanges, "fix", "fixes")}, at most 3 a page, and emails you how many are ready. Nothing
          on your site changes until you approve them here. Approved changes are checked on the live page, any that
          didn’t show are undone, and anything can be undone below.
        </p>
      ) : (
        <p>
          After each audit, Autopilot applies up to {current.maxChanges} safe{" "}
          {forCount(current.maxChanges, "fix", "fixes")}, at most 3 a page. It then checks every change on the live page
          and undoes any that didn’t show. You get an email listing what changed, and anything can be undone below.
        </p>
      )}
      {staged && (
        <section ref={handOnFocus} aria-label="Fixes waiting for your approval" className="cms-preview">
          <p className="cms-note" role="status">
            <strong>
              {staged.detail.staged.length === 1
                ? "1 fix is ready to approve."
                : `${staged.detail.staged.length} fixes are ready to approve.`}
            </strong>{" "}
            Nothing has changed on your site yet.
          </p>
          <ul className="cms-rows">
            {staged.detail.staged.map((row) => (
              <li key={`${row.pageUrl}\u0000${row.key}`}>
                <span>
                  <strong>{capitalized(fieldLabel(row.key))}</strong> on {pathOf(row.pageUrl)}
                </span>
                <p className="cms-before">
                  <span>Now</span> {shown(row.before)}
                </p>
                <p className="cms-before">
                  <span>New</span> {shown(row.after)}
                </p>
              </li>
            ))}
          </ul>
          {staged.detail.lastTry && (
            <p className="cms-note" role="status">
              {staged.detail.lastTry}
            </p>
          )}
          {data.canDecide === false ? (
            <p className="cms-note">A workspace editor, admin or owner can approve these.</p>
          ) : (
            <div className="cms-apply-row">
              <BusyButton
                className="app-button"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ runId: staged.id, decision: "approve" })}
                type="button"
              >
                {decide.isPending && decide.variables?.decision === "approve"
                  ? "Applying…"
                  : staged.detail.staged.length === 1
                    ? "Approve 1 fix"
                    : `Approve ${staged.detail.staged.length} fixes`}
              </BusyButton>
              <BusyButton
                className="action-link"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ runId: staged.id, decision: "dismiss" })}
                type="button"
              >
                Dismiss
              </BusyButton>
            </div>
          )}
          {decide.error && (
            <p className="cms-note cms-error" role="alert">
              {decide.error.message}
            </p>
          )}
        </section>
      )}
      {settings.pausedReason && (
        <p className="cms-note cms-error" role="status">
          {settings.pausedReason}
        </p>
      )}
      <fieldset className="cms-autopilot-kinds" {...busyControl(save.isPending || data.canDecide === false)}>
        <legend>What Autopilot may change</legend>
        {data.kinds.map((kind) => (
          <label className="cms-row-check" key={kind.id}>
            <input checked={current.kinds.includes(kind.id)} onChange={() => toggleKind(kind.id)} type="checkbox" />{" "}
            {kind.label}
          </label>
        ))}
      </fieldset>
      <label className="cms-row-check">
        <input
          checked={current.askFirst}
          {...busyControl(save.isPending || data.canDecide === false)}
          onChange={() => save.mutate({ askFirst: !current.askFirst })}
          type="checkbox"
        />{" "}
        Ask me before changing the site
      </label>
      <BusyButton
        className="app-button"
        disabled={save.isPending || data.canDecide === false}
        onClick={() => save.mutate({ enabled: !current.enabled })}
        type="button"
      >
        {save.isPending ? "Saving…" : current.enabled ? "Turn Autopilot off" : "Turn Autopilot on"}
      </BusyButton>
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
              {run.detail?.approvedBy && <> by {run.detail.approvedBy}</>}
              {run.detail?.dismissedBy && <> by {run.detail.dismissedBy}</>}
              {run.detail?.publishHeld && <>. {run.detail.publishHeld}</>}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
