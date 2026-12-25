import { useQuery } from "@tanstack/react-query";
import { mergeRepairQueueWithCollaboration } from "../../lib/repair-board.js";
import { queryKeys } from "../../lib/queries.js";
import { loadCmsFixes, loadReportCollaboration, loadRepairQueue, loadTeam } from "../../lib/requests.js";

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
