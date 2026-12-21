import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatDate } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAiFollowUps, trackAiFollowUp, updateAiVisibilitySite } from "../../lib/requests.js";
import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";

const engineList = (keys) => keys.map((key) => PROVIDER_LABELS[key] || key).join(", ");
const answersText = (count) => `${count} answer${count === 1 ? "" : "s"}`;

/** @param {{ id: string }} props the AI visibility site id */
export function AiFollowUps({ id }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const query = useQuery({ queryKey: queryKeys.aiFollowUps(id), queryFn: () => fetchAiFollowUps(id), enabled: open });
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
  const track = useMutation({
    mutationFn: (/** @type {string} */ question) => trackAiFollowUp(id, question),
    onSuccess: refresh
  });
  const auto = useMutation({
    mutationFn: (/** @type {boolean} */ on) => updateAiVisibilitySite(id, { followUpAutoTrack: on }),
    onSuccess: refresh
  });
  if (!open)
    return (
      <button className="text-button" onClick={() => setOpen(true)} type="button">
        Questions AI suggests next
      </button>
    );
  if (query.isPending) return <SkeletonRows rows={2} label="Loading questions" />;
  if (query.isError) return <LoadError message={query.error.message} onRetry={() => query.refetch()} />;
  const data = query.data;
  return (
    <section className="aiv-depth-block" aria-label="Questions AI suggests next">
      <h3>Questions AI suggests next</h3>
      <p className="app-card-subtle">
        After answering your questions, Perplexity, Google AI Mode and Brave suggest these as the next thing to ask.
        Track the ones your buyers would ask.
      </p>
      {!data.questions.length ? (
        <p className="app-card-subtle">None yet. They show here after the next check.</p>
      ) : (
        <ul className="aiv-ideas" aria-label="Suggested follow-up questions">
          {data.questions.map((row) => (
            <li key={row.text}>
              <span>
                {row.text}{" "}
                <small>
                  {answersText(row.answers)} · {engineList(row.engines)} · last seen {formatDate(row.lastSeenAt)}
                  {row.prompt ? ` · after “${row.prompt}”` : ""}
                </small>
              </span>
              {row.tracked ? (
                <Badge tone="good">{row.trackedBy === "auto" ? "Tracked automatically" : "Tracked"}</Badge>
              ) : (
                <button
                  className="text-button"
                  disabled={track.isPending || data.room < 1}
                  onClick={() => track.mutate(row.text)}
                  title={data.room < 1 ? `A site can track up to ${data.limit} questions` : undefined}
                  type="button"
                >
                  Track this prompt
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {track.error && <StatusMessage tone="error">{track.error.message}</StatusMessage>}
      {data.autoTrackLimit > 0 && (
        <label>
          <input
            checked={data.autoTrack}
            disabled={auto.isPending}
            onChange={(event) => auto.mutate(event.target.checked)}
            type="checkbox"
          />{" "}
          Track the most suggested ones for me (up to {data.autoTrackLimit} after each check, while there is room)
        </label>
      )}
      {auto.error && <StatusMessage tone="error">{auto.error.message}</StatusMessage>}
      <p className="app-card-subtle">
        {data.room > 0
          ? `Room for ${data.room} more of ${data.limit} questions.`
          : `This site tracks ${data.limit} questions, the most it can. Remove one to add another.`}
      </p>
    </section>
  );
}
