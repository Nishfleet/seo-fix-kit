import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "../../api.js";

export function useRankKeywords(reportId) {
  const path = `/api/reports/${encodeURIComponent(reportId)}/rank-keywords`;
  const queryKey = ["rank-keywords", reportId];
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const { ok, payload } = await apiRequest(path);
      return ok && payload.ok ? payload.rankKeywords : null;
    }
  });
  async function save(body) {
    const { ok, payload } = await apiRequest(path, { method: "PUT", body });
    if (ok && payload.ok) queryClient.setQueryData(queryKey, payload.rankKeywords);
    return { ok: Boolean(ok && payload.ok), payload };
  }
  return { list: query.data ?? null, save };
}
