import { useState } from "react";
import { Badge } from "../../components/AppStates.jsx";
import {
  BRANDING_LABELS,
  INTENT_LABELS,
  PROMPT_INTENTS,
  promptKeyOf as keyOf,
  segmentRow,
  tagPrompt
} from "../../../shared/ai-prompt-tags.js";
import { rangeText } from "../../../shared/rate-range.js";
import "./ai-prompt-segments.css";
import "./ai-visibility-feel.css";

const BRANDINGS = ["all", "nonbranded", "branded"];
const INTENTS = ["all", ...PROMPT_INTENTS];
const pct = (value) => (value === null || value === undefined ? "–" : `${value}%`);

const namedLine = (kind, rate) =>
  rate === null || rate === undefined
    ? `${kind} questions: none asked yet.`
    : rate === 0
      ? `${kind} questions: no answer names you yet.`
      : `${kind} questions: you're named in ${rate}% of answers.`;

const Stat = ({ label, value, range = null }) => (
  <div>
    <strong>{value}</strong>
    <span>{label}</span>
    {range && <span>{`Likely ${rangeText(range)}`}</span>}
  </div>
);

const PHONE_CUTS = { informational: 4 };

const phoneCut = (text, at) => (
  <span>
    {text.slice(0, at)}
    <span className="aiv-seg-cut">{text.slice(at)}</span>
  </span>
);

function Toggle({ label, keys, labels, value, onChange }) {
  return (
    <div className="severity-filter" role="group" aria-label={label}>
      {keys.map((key) => (
        <button
          aria-label={PHONE_CUTS[key] ? labels[key] : undefined}
          aria-pressed={value === key}
          data-tone="all"
          key={key}
          onClick={() => onChange(key)}
          type="button"
        >
          {(labels[key] && PHONE_CUTS[key] ? phoneCut(labels[key], PHONE_CUTS[key]) : labels[key]) || "All intents"}
        </button>
      ))}
    </div>
  );
}

export function SegmentedMetrics({ summary, brandShare }) {
  const [branding, setBranding] = useState("all");
  const [intent, setIntent] = useState("all");
  const segments = summary.segments;
  const cell = segments ? segmentRow(segments, branding, intent) : null;
  const whole = branding === "all" && intent === "all";
  const nonBranded = segmentRow(segments, "nonbranded", "all");
  const branded = segmentRow(segments, "branded", "all");
  return (
    <div className="aiv-segments">
      {segments && (
        <div className="aiv-segment-controls">
          <Toggle
            keys={BRANDINGS}
            label="Branded or not"
            labels={BRANDING_LABELS}
            onChange={setBranding}
            value={branding}
          />
          <Toggle keys={INTENTS} label="Intent" labels={INTENT_LABELS} onChange={setIntent} value={intent} />
        </div>
      )}
      <div className="aiv-metrics">
        <Stat
          label="Answers that name you"
          range={whole ? summary.mentionRange : null}
          value={whole ? `${summary.mentionRate}%` : pct(cell?.mentionRate)}
        />
        <Stat
          label="Answers that cite your site"
          range={whole ? summary.citationRange : null}
          value={whole ? `${summary.citationRate}%` : pct(cell?.citationRate)}
        />
        <Stat
          label="Share of voice"
          range={whole ? summary.shareOfVoice?.find((row) => row.isBrand)?.shareRange : null}
          value={whole ? pct(brandShare) : pct(cell?.share)}
        />
        {whole ? (
          <Stat label="Average rank when named" value={summary.averagePosition ? `#${summary.averagePosition}` : "–"} />
        ) : (
          <Stat label="Questions in this view" value={cell?.prompts ?? 0} />
        )}
      </div>
      {whole && nonBranded && branded && (
        <p className="app-card-subtle">
          {`${namedLine("Non-branded", nonBranded.mentionRate)} ${namedLine(
            "Branded",
            branded.mentionRate
          )} The first is the number to grow.`}
        </p>
      )}
    </div>
  );
}

export function PromptTags({ tag }) {
  if (!tag) return null;
  return (
    <span className="aiv-prompt-tags">
      <Badge tone="neutral">{tag.branded ? "Branded" : "Non-branded"}</Badge>
      <Badge>{INTENT_LABELS[tag.intent] || tag.intent}</Badge>
    </span>
  );
}

export function QuestionTypes({ id, texts, brand, choices, onChange }) {
  if (!texts.length) return null;
  const set = (text, field, value) => {
    const next = { ...(choices[keyOf(text)] || {}) };
    if (value === "auto") delete next[field];
    else next[field] = field === "branded" ? value === "yes" : value;
    onChange({ ...choices, [keyOf(text)]: next });
  };
  return (
    <details className="aiv-question-types">
      <summary>Question types (branded or not, and intent)</summary>
      <p className="app-card-subtle">
        Worked out from each question. Change one if it's wrong: results are split this way from the next check.
      </p>
      <ul>
        {texts.map((text, index) => {
          const choice = choices[keyOf(text)] || {};
          const auto = tagPrompt(text, brand);
          return (
            <li key={keyOf(text)}>
              <span>{text}</span>
              <label className="visually-hidden" htmlFor={`aiv-branded-${id}-${index}`}>
                Branded
              </label>
              <select
                id={`aiv-branded-${id}-${index}`}
                onChange={(event) => set(text, "branded", event.target.value)}
                value={choice.branded === undefined ? "auto" : choice.branded ? "yes" : "no"}
              >
                <option value="auto">Auto: {auto.branded ? "branded" : "non-branded"}</option>
                <option value="yes">Branded</option>
                <option value="no">Non-branded</option>
              </select>
              <label className="visually-hidden" htmlFor={`aiv-intent-${id}-${index}`}>
                Intent
              </label>
              <select
                id={`aiv-intent-${id}-${index}`}
                onChange={(event) => set(text, "intent", event.target.value)}
                value={choice.intent || "auto"}
              >
                <option value="auto">Auto: {INTENT_LABELS[auto.intent].toLowerCase()}</option>
                {PROMPT_INTENTS.map((key) => (
                  <option key={key} value={key}>
                    {INTENT_LABELS[key]}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
