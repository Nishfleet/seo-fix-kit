import { useState } from "react";
import { Badge } from "../../components/AppStates.jsx";
import "./ai-chatgpt-verdicts.css";

const VERDICTS = {
  found_not_cited: { tone: "warn", label: "Finds you, doesn't cite" },
  not_found: { tone: "bad", label: "Searches, doesn't find you" },
  no_search: { tone: "neutral", label: "Doesn't search" },
  unknown: { tone: "neutral", label: "Unknown" },
  cites: { tone: "good", label: "Cites you" }
};

const ORDER = ["cites", "found_not_cited", "not_found", "no_search", "unknown"];
const SHOWN = 6;

function NextStep({ row, host }) {
  if (row.verdict === "cites") return <>Keep it: keep the cited page current and watch for drops.</>;
  if (row.verdict === "found_not_cited") {
    const page = row.pages?.[0];
    return (
      <>
        It read{" "}
        {page ? (
          <a href={page.url} rel="noopener noreferrer" target="_blank">
            {page.title || page.url}
          </a>
        ) : (
          "your page"
        )}{" "}
        but cited others. Put a direct, quotable answer near the top.
        {row.winBack && (
          <>
            {" "}
            <a href={`#aiv-lost-${host}`}>Open the win-back draft</a>
          </>
        )}
      </>
    );
  }
  if (row.verdict === "not_found")
    return row.searches?.length ? (
      <>Target the searches it ran with a page that answers them:</>
    ) : (
      <>Publish or retarget a page that answers this question.</>
    );
  if (row.verdict === "no_search")
    return (
      <>
        Answered from training data. Build mentions on the sites and lists it learns from, and keep brand facts
        consistent.
      </>
    );
  return <>No search data yet. It shows after a check where ChatGPT reports what it searched.</>;
}

function VerdictRow({ row, host }) {
  const verdict = VERDICTS[row.verdict] || VERDICTS.unknown;
  return (
    <li className="aiv-gpt-row">
      <div className="aiv-gpt-head">
        <strong>“{row.prompt}”</strong>
        <Badge tone={verdict.tone}>{verdict.label}</Badge>
      </div>
      <p className="aiv-gpt-next">
        <NextStep host={host} row={row} />
      </p>
      {row.verdict === "not_found" && row.searches?.length > 0 && (
        <ul className="aiv-gpt-searches">
          {row.searches.slice(0, 5).map((search) => (
            <li key={search}>{search}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function AiChatgptVerdicts({ verdicts, host }) {
  const [all, setAll] = useState(false);
  const rows = verdicts?.rows || [];
  if (!rows.some((row) => row.verdict !== "unknown")) return null;
  const totals = verdicts.totals || {};
  const visible = all ? rows : rows.slice(0, SHOWN);
  return (
    <section className="aiv-depth-block aiv-gpt">
      <h3>Where ChatGPT stops for each question</h3>
      <p className="app-card-subtle">
        From what ChatGPT searched, read and cited in this check. No extra engine calls.
      </p>
      <dl className="aiv-gpt-totals">
        {ORDER.filter((key) => totals[key] > 0).map((key) => (
          <div key={key}>
            <dt>{VERDICTS[key].label}</dt>
            <dd>{totals[key]}</dd>
          </div>
        ))}
      </dl>
      <ul className="aiv-gpt-list">
        {visible.map((row) => (
          <VerdictRow host={host} key={row.prompt} row={row} />
        ))}
      </ul>
      {rows.length > SHOWN && (
        <button className="text-button" onClick={() => setAll((value) => !value)} type="button">
          {all ? "Show fewer" : `Show all ${rows.length} questions`}
        </button>
      )}
    </section>
  );
}
