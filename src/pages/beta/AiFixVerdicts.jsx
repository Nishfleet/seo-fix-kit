import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { EmptyState } from "../../components/look/Look.jsx";
import { shortDate } from "../../lib/look-date.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAiFixVerdicts } from "../../lib/requests.js";
import { forCount } from "../../../shared/for-count.js";

const STATUS = {
  moved_up: { tone: "good", label: "Moved up" },
  moved_down: { tone: "bad", label: "Moved down" },
  no_clear_change: { tone: "neutral", label: "No clear change" },
  too_early: { tone: "neutral", label: "Too early" },
  no_baseline: { tone: "neutral", label: "No baseline" }
};

const MONTHS = "january february march april may june july august september october november december".split(" ");

const isoDay = (year, month, day) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return date.toISOString().slice(0, 10);
};

const monthOf = (word) => (word.length >= 3 ? MONTHS.findIndex((name) => name.startsWith(word)) + 1 : 0);

/** @param {string} text
 * @param {Date} [now]
 */
function parseDay(text, now = new Date()) {
  const value = String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[,.]+$/, "")
    .replace(/,/g, " ");
  const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return isoDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numeric = value.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?$/);
  const named = value.match(/^(\d{1,2})(?:st|nd|rd|th)?\s*([a-z]+)\.?(?:\s+(\d{4}|\d{2}))?$/);
  const first = value.match(/^([a-z]+)\.?\s*(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}|\d{2}))?$/);
  const parts = numeric || named || (first && [first[0], first[2], first[1], first[3]]);
  if (!parts) return "";
  const month = numeric ? Number(parts[2]) : monthOf(parts[2]);
  if (!month) return "";
  const day = Number(parts[1]);
  if (parts[3]) return isoDay(parts[3].length === 2 ? 2000 + Number(parts[3]) : Number(parts[3]), month, day);
  const year = now.getUTCFullYear();
  const guess = isoDay(year, month, day);
  return guess && guess > now.toISOString().slice(0, 10) ? isoDay(year - 1, month, day) : guess;
}

const exampleDay = (now = new Date()) => {
  const date = new Date(now.getTime() - 86400000);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()].slice(0, 1).toUpperCase()}${MONTHS[date.getUTCMonth()].slice(1, 3)} ${date.getUTCFullYear()}`;
};

export function AiFixVerdicts({ host }) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState("");
  const [wrong, setWrong] = useState(false);
  const dayField = useRef(/** @type {HTMLInputElement | null} */ (null));
  const day = parseDay(text);
  const query = useQuery({
    queryKey: queryKeys.aiFixVerdicts(host, picked),
    queryFn: () => fetchAiFixVerdicts(host, picked)
  });
  const verdicts = query.data?.verdicts || [];
  return (
    <div className="aiv-verdicts">
      <p className="app-card-subtle">
        Each fix, fix pull request and note, judged on the same questions and engines {query.data?.windowDays || 28}{" "}
        {forCount(query.data?.windowDays || 28, "day", "days")} before and after. Moves smaller than chance read as no
        clear change.
      </p>
      <form
        className="aiv-verdict-pick"
        onSubmit={(event) => {
          event.preventDefault();
          setWrong(Boolean(text.trim()) && !day);
          if (day || !text.trim()) setPicked(day);
          else dayField.current?.focus();
        }}
      >
        <label htmlFor={`aiv-verdict-day-${host}`}>Or judge a day</label>
        <input
          aria-describedby={wrong ? `aiv-verdict-help-${host}` : undefined}
          aria-invalid={wrong || undefined}
          autoComplete="off"
          id={`aiv-verdict-day-${host}`}
          inputMode="text"
          onChange={(event) => {
            setText(event.target.value);
            setWrong(false);
          }}
          placeholder={`e.g. ${exampleDay()}`}
          ref={dayField}
          spellCheck={false}
          type="text"
          value={text}
        />
        {day && shortDate(day).toLowerCase() !== text.trim().toLowerCase() && (
          <span className="app-card-subtle aiv-verdict-day">{shortDate(day)}</span>
        )}
        <button className="app-button-secondary" type="submit">
          {text.trim() ? "Check" : "Show recent changes"}
        </button>
        {wrong && (
          <span className="app-card-subtle aiv-verdict-help" id={`aiv-verdict-help-${host}`} role="alert">
            {`Write the day like ${exampleDay()}.`}
          </span>
        )}
      </form>
      {query.isPending && <SkeletonRows rows={2} label="Comparing answers" />}
      {query.isError && <LoadError error={query.error} onRetry={() => query.refetch()} />}
      {query.data && !verdicts.length && (
        <EmptyState art="answers" icon="sparkle">
          No fixes or notes in the last 180 days. Add a note on the day you ship a change.
        </EmptyState>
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
