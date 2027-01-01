import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { mergeRepairQueueWithCollaboration } from "../../lib/repair-board.js";
import { queryKeys } from "../../lib/queries.js";
import { loadCmsFixes, loadReportCollaboration, loadRepairQueue, loadTeam } from "../../lib/requests.js";
import { storageGet, storageSet } from "../../storage.js";

/** @param {string} reportId */
export async function fetchRepairBoard(reportId) {
  const [collaborationPayload, queuePayload, teamPayload] = await Promise.all([
    loadReportCollaboration(reportId),
    loadRepairQueue(reportId),
    loadTeam().catch(() => ({ members: [], sites: [] }))
  ]);
  return {
    members: collaborationPayload.members || [],
    team: teamPayload.members || [],
    seatLimit: typeof teamPayload.seatLimit === "number" ? teamPayload.seatLimit : null,
    sites: teamPayload.sites || [],
    viewerEmail: collaborationPayload.viewerEmail || "",
    today: collaborationPayload.today || "",
    issues: mergeRepairQueueWithCollaboration(queuePayload.items || [], collaborationPayload.issues || [])
  };
}

/** @param {string} reportId
 * @returns the Repair board's queue, teammates and collaboration, one cache entry shared by the board and the
 *   proposed fixes beside it */
export function useRepairBoard(reportId) {
  return useQuery({
    queryKey: queryKeys.repairBoard(reportId),
    queryFn: () => fetchRepairBoard(reportId),
    enabled: Boolean(reportId)
  });
}

const NO_EDITS = /** @type {Record<string, Record<string, any>>} */ ({});

/** @param {any[]} issues the saved rows @param {Record<string, Record<string, any>>} edits
 * @returns {any[]} the rows with their unsaved edits drawn over them */
export function withEdits(issues, edits) {
  return issues.map((issue) => {
    const edit = edits[issue.issueId];
    if (!edit) return issue;
    const rerun = edit.status && !["fixed", "regressed"].includes(edit.status) ? { rerunStatus: "not_run" } : {};
    return { ...issue, ...rerun, ...edit };
  });
}

/** @param {string} reportId
 * @description The Repair board's unsaved row edits, cached apart from the saved rows so that no reload of the board
 *   replaces them */
export function useRepairBoardEdits(reportId) {
  const queryClient = useQueryClient();
  const queryKey = ["report", reportId, "repair-board-edits"];
  const { data: edits } = useQuery({ queryKey, queryFn: skipToken, initialData: NO_EDITS, gcTime: Infinity });

  /** @param {(issueId: string, field: string, value: unknown) => boolean} done */
  const drop = (done) =>
    queryClient.setQueryData(queryKey, (/** @type {typeof NO_EDITS} */ current = NO_EDITS) =>
      Object.fromEntries(
        Object.entries(current).map(([issueId, edit]) => [
          issueId,
          Object.fromEntries(Object.entries(edit).filter(([field, value]) => !done(issueId, field, value)))
        ])
      )
    );

  return {
    edits,
    /** @param {string} issueId @param {Record<string, unknown>} patch */
    edit: (issueId, patch) =>
      queryClient.setQueryData(queryKey, (/** @type {typeof NO_EDITS} */ current = NO_EDITS) => ({
        ...current,
        [issueId]: { ...current[issueId], ...patch }
      })),
    /** @param {any} sent the row as its Save sent it; anything changed since stays unsaved */
    saved: (sent) => drop((issueId, field, value) => issueId === sent.issueId && value === sent[field]),
    /** @param {() => Promise<unknown>} work a bulk or draft change, which wins over an unsaved edit of any field it
     *   changes */
    async overwriting(work) {
      const rows = () =>
        new Map(
          /** @type {{ issues?: any[] } | undefined} */ (
            queryClient.getQueryData(queryKeys.repairBoard(reportId))
          )?.issues?.map((issue) => [issue.issueId, issue])
        );
      const before = rows();
      await work();
      const after = rows();
      drop((issueId, field) => before.get(issueId)?.[field] !== after.get(issueId)?.[field]);
    }
  };
}

/** @param {import("@tanstack/react-query").QueryClient} queryClient
 * @param {string} reportId
 * @returns {Promise<unknown>} starts the Repair board's requests, its CMS panel's included, alongside the report's first render, so the board
 *   isn't left loading until that render has finished; a board already in the cache is kept */
export function warmRepairBoard(queryClient, reportId) {
  return Promise.all([
    queryClient.ensureQueryData({
      queryKey: queryKeys.repairBoard(reportId),
      queryFn: () => fetchRepairBoard(reportId)
    }),
    queryClient.ensureQueryData({ queryKey: queryKeys.cmsFixes(reportId), queryFn: () => loadCmsFixes(reportId) })
  ]).catch(() => {});
}

/** @param {import("@tanstack/react-query").QueryClient} queryClient
 * @param {string} reportId
 * @returns {Promise<unknown>} settles once every view of the report's repair work has been fetched again */
export function refreshRepairWork(queryClient, reportId) {
  return Promise.all(
    [queryKeys.repairBoard(reportId), queryKeys.repairQueue(reportId), queryKeys.cmsFixes(reportId)].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey, exact: true })
    )
  );
}

const shapeKey = (/** @type {string} */ reportId, /** @type {string} */ listKey) =>
  `sfk-repair-board-shape:${reportId}:${listKey}`;

/** @param {string} reportId @param {string} listKey the board's filters
 * @returns {{ rows: number, more: boolean } | null} how many rows the board last drew for these filters in this tab, and
 *   whether a Show more followed them, so a reload can hold that space while the queue loads */
export function rememberedBoardShape(reportId, listKey) {
  try {
    const shape = JSON.parse(storageGet(shapeKey(reportId, listKey)) || "null");
    return Number.isInteger(shape?.rows) ? { rows: shape.rows, more: Boolean(shape.more) } : null;
  } catch {
    return null;
  }
}

/** @param {string} reportId @param {string} listKey @param {{ rows: number, more: boolean }} shape the rows the board
 *   drew on its first page and whether more followed */
export function rememberBoardShape(reportId, listKey, shape) {
  storageSet(shapeKey(reportId, listKey), JSON.stringify(shape));
}
