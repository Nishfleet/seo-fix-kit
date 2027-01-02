import { useId } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatDate } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAiFollowUps, trackAiFollowUp, updateAiVisibilitySite } from "../../lib/requests.js";
import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { toast } from "../../lib/toast.js";

const engineList = (keys) => keys.map((key) => PROVIDER_LABELS[key] || key).join(", ");
const answersText = (count) => `${count} answer${count === 1 ? "" : "s"}`;

/** @param {{ id: string }} props the AI visibility site id */
export function AiFollowUps({ id }) {
  const queryClient = useQueryClient();
  const autoId = useId();
  const query = useQuery({ queryKey: queryKeys.aiFollowUps(id), queryFn: () => fetchAiFollowUps(id) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
  const track = useMutation({
    mutationFn: (/** @type {string} */ question) => trackAiFollowUp(id, question),
    onSuccess: () => {
      toast("Question tracked. It’s asked from the next check.");
      refresh();
    }
  });
  const auto = useMutation({
    mutationFn: (/** @type {boolean} */ on) => updateAiVisibilitySite(id, { followUpAutoTrack: on }),
    onSuccess: refresh
  });
  if (query.isPending) return <SkeletonRows rows={2} label="Loading questions" />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
  const data = query.data;
  return (
    <section className="aiv-depth-block" aria-label="Questions AI suggests next">
      <p className="app-card-subtle">
        After answering your questions, Perplexity, Google AI Mode and Brave suggest these as the next thing to ask.
        Track the ones your buyers would ask.
      </p>
      {!data.questions.length ? (
        <EmptyState art="answers" icon="sparkle">
          No suggested questions yet. They appear after the next check.
        </EmptyState>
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
                <BusyButton
                  ref={handOnFocus}
                  className="text-button"
                  disabled={track.isPending || data.room < 1}
                  onClick={() => track.mutate(row.text)}
                  title={
                    data.room < 1
                      ? forCount(
                          data.limit,
                          "A site can track up to 1 question",
                          `A site can track up to ${data.limit} questions`
                        )
                      : undefined
                  }
                  type="button"
                >
                  Track this prompt
                </BusyButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {track.error && <StatusMessage tone="error">{track.error.message}</StatusMessage>}
      {data.autoTrackLimit > 0 && (
        <div className="aiv-auto-track">
          <span id={autoId}>
            Track the most suggested ones for me (up to {data.autoTrackLimit} after each check, while there is room)
          </span>
          <BusyButton
            aria-checked={Boolean(data.autoTrack)}
            aria-labelledby={autoId}
            className={`app-switch${data.autoTrack ? " on" : ""}`}
            disabled={auto.isPending}
            onClick={() => auto.mutate(!data.autoTrack)}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
        </div>
      )}
      {auto.error && <StatusMessage tone="error">{auto.error.message}</StatusMessage>}
      <p className="app-card-subtle">
        {data.room > 0
          ? forCount(
              data.limit,
              `Room for ${data.room} more of 1 question.`,
              `Room for ${data.room} more of ${data.limit} questions.`
            )
          : forCount(
              data.limit,
              "This site tracks 1 question, the most it can. Remove one to add another.",
              `This site tracks ${data.limit} questions, the most it can. Remove one to add another.`
            )}
      </p>
    </section>
  );
}
