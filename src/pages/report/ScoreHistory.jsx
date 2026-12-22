import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../api.js";
import { Card, EmptyState, LoadingState } from "../../components/look/Look.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { shortDate } from "../../lib/look-date.js";

/** @param {{ reportId: string, score: number, scannedAt?: string }} props
 */
export function ScoreHistory({ reportId, score, scannedAt }) {
  const options = useQuery({
    queryKey: ["report", reportId, "compare"],
    queryFn: () => apiFetch(`/api/reports/${encodeURIComponent(reportId)}/compare`),
    enabled: Boolean(reportId),
    retry: false
  });
  if (options.isPending && reportId) return <LoadingState label="Loading score history" minHeight={260} />;
  const earlier = (options.data?.options || [])
    .filter((option) => Number.isFinite(option.score) && String(option.createdAt) < String(scannedAt || "9999"))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const points = [
    ...earlier.map((option) => ({ label: shortDate(option.createdAt), value: Number(option.score) })),
    ...(Number.isFinite(score) ? [{ label: scannedAt ? shortDate(scannedAt) : "Now", value: score }] : [])
  ];
  if (points.length < 2)
    return (
      <EmptyState
        minHeight={200}
        text="This is the first check of this site. Check again later to see the score over time."
        title="No history yet"
      />
    );
  const first = points[0].value;
  const change = score - first;
  return (
    <Card
      className="rnl-history"
      title={
        <>
          Score over {points.length} checks{" "}
          <span className="rnl-history-change">
            {change === 0 ? "no change" : `${change > 0 ? "+" : "−"}${Math.abs(change)} since ${points[0].label}`}
          </span>
        </>
      }
    >
      <ScoreChart height={220} label="Score at each check" points={points} />
    </Card>
  );
}
