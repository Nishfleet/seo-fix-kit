import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../lib/queries.js";
import { fetchLocalBaseline, saveLocalBaseline } from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { toast } from "../../lib/toast.js";

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const day = (value) => (value ? DAY.format(new Date(`${String(value).slice(0, 10)}T00:00:00Z`)) : "");
const changeLabel = (value) => (value === null || value === undefined ? "" : `${value > 0 ? "+" : ""}${value}%`);

export default function LocalBaselinePanel({ reportId }) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.localBaseline(reportId);
  const { data } = useQuery({ queryKey, queryFn: () => fetchLocalBaseline(reportId), retry: false });
  const save = useMutation({
    mutationFn: () => saveLocalBaseline(reportId),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved);
      toast("Baseline saved.");
    }
  });

  if (!data || data.locked || (!data.baseline && !data.canSave)) return null;
  const comparison = data.comparison;
  return (
    <div className="local-baseline">
      <h3>Baseline and week 12</h3>
      {comparison ? (
        <>
          <p className="quiet-note">
            Saved {day(comparison.savedAt)}. This is week {comparison.week}.{" "}
            {comparison.due ? "Time to compare." : `The 12-week comparison is due on ${day(comparison.dueOn)}.`}
          </p>
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col">Baseline</th>
                  <th scope="col">Now</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    <td>{row.before}</td>
                    <td>{row.after ?? "–"}</td>
                    <td>{changeLabel(row.change)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="quiet-note">
          Save today&apos;s profile calls and clicks, Search Console clicks, map grid and AI answers. In 12 weeks you
          see every number against today.
        </p>
      )}
      {data.canSave && (
        <BusyButton
          className="app-button-secondary"
          disabled={save.isPending}
          onClick={() => save.mutate()}
          type="button"
        >
          {save.isPending ? "Saving…" : comparison ? "Save a new baseline" : "Save baseline"}
        </BusyButton>
      )}
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </div>
  );
}
