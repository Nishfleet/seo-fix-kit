import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { shortDate } from "../../lib/look-date.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAiFixVerdicts } from "../../lib/requests.js";

const STATUS = {
  moved_up: { tone: "good", label: "Moved up" },
  moved_down: { tone: "bad", label: "Moved down" },
  no_clear_change: { tone: "neutral", label: "No clear change" },
  too_early: { tone: "neutral", label: "Too early" },
  no_baseline: { tone: "neutral", label: "No baseline" }
};

export function AiFixVerdicts({ host }) {
  const [day, setDay] = useState("");
  const [picked, setPicked] = useState("");
  const query = useQuery({
    queryKey: queryKeys.aiFixVerdicts(host, picked),
    queryFn: () => fetchAiFixVerdicts(host, picked)
  });
  const verdicts = query.data?.verdicts || [];
  return (
    <div className="aiv-verdicts">
      <p className="app-card-subtle">
        Each fix, fix pull request and note, judged on the same questions and engines {query.data?.windowDays || 28}{" "}
        days before and after. Moves smaller than chance read as no clear change.
      </p>
      <form
        className="aiv-verdict-pick"
        onSubmit={(event) => {
          event.preventDefault();
          setPicked(day);
        }}
      >
        <label htmlFor={`aiv-verdict-day-${host}`}>Or judge a day</label>
        <input
          id={`aiv-verdict-day-${host}`}
          onChange={(event) => setDay(event.target.value)}
          type="date"
          value={day}
        />
        {day && <span className="app-card-subtle aiv-verdict-day">{shortDate(day)}</span>}
        <button className="app-button-secondary" type="submit">
          {day ? "Check" : "Show recent changes"}
        </button>
      </form>
      {query.isPending && <SkeletonRows rows={2} label="Comparing answers" />}
      {query.isError && <LoadError message={query.error.message} onRetry={() => query.refetch()} />}
      {query.data && !verdicts.length && (
        <p className="app-card-text">
          No fixes or notes in the last 180 days. Add a note on the day you ship a change.
        </p>
      )}
      {verdicts.length > 0 && (
        <ul className="aiv-verdict-list">
          {verdicts.map((verdict) => {
            const status = STATUS[verdict.status] || STATUS.no_clear_change;
            return (
              <li key={`${verdict.event.id}-${verdict.day}`}>
                <div className="aiv-verdict-head">
                  <Badge tone={status.tone}>{status.label}</Badge>
                  <strong>
                    {verdict.event.url ? (
                      <a href={verdict.event.url} rel="noreferrer" target="_blank">
                        {verdict.event.text || "Change"}
                      </a>
                    ) : (
                      verdict.event.text || "Chosen day"
                    )}
                  </strong>
                  <span className="app-card-subtle">{shortDate(verdict.day)}</span>
                </div>
                <p className="app-card-text">{verdict.sentence}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
