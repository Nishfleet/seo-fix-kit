import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { postAdminModelCompare } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";

const MODELS = [
  ["claude-opus-5-5", "Claude Opus 5.5"],
  ["claude-sonnet-5-6", "Claude Sonnet 5.6"],
  ["claude-haiku-5-5", "Claude Haiku 5.5"]
];
const MAX_PROMPTS = 5;

const pct = (value) => (value === null || value === undefined ? "–" : `${value}%`);
const money = (value) => (value === null || value === undefined ? "–" : `$${Number(value).toFixed(4)}`);
const seconds = (ms) => (ms === null || ms === undefined ? "–" : `${(ms / 1000).toFixed(1)}s`);
const modelName = (id) => MODELS.find(([key]) => key === id)?.[1] || id;

function Table({ caption, head, children }) {
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {head.map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function AnswerCells({ answer }) {
  if (answer.status !== "answered") {
    return (
      <>
        <td colSpan={4}>{answer.status === "skipped" ? "Not asked (cap)" : `Failed: ${answer.error}`}</td>
        <td>{seconds(answer.latencyMs)}</td>
        <td>–</td>
        <td>{money(answer.costUsd)}</td>
      </>
    );
  }
  return (
    <>
      <td>{answer.mentioned ? `Yes (#${answer.position})` : "No"}</td>
      <td>{answer.ownDomainCited ? "Yes" : "No"}</td>
      <td title={answer.citedDomains.join(", ")}>{answer.citedDomains.length}</td>
      <td>{answer.answerLength.toLocaleString("en-US")}</td>
      <td>{seconds(answer.latencyMs)}</td>
      <td>
        {answer.tokens.input.toLocaleString("en-US")} / {answer.tokens.output.toLocaleString("en-US")}
      </td>
      <td>{money(answer.costUsd)}</td>
    </>
  );
}

export function AnswerModelCompare() {
  const [brand, setBrand] = useState("");
  const [domain, setDomain] = useState("");
  const [promptText, setPromptText] = useState("");
  const [models, setModels] = useState(MODELS.map(([id]) => id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const prompts = promptText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  function toggle(id) {
    setModels((current) =>
      current.includes(id)
        ? current.filter((model) => model !== id)
        : MODELS.map(([key]) => key).filter((key) => key === id || current.includes(key))
    );
  }

  async function run(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResult(await postAdminModelCompare({ brand, domain, prompts, models }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="quiet-note">
        Asks each prompt on each model the way a real AI visibility run does, with web search on. Up to {MAX_PROMPTS}{" "}
        prompts, $1 cap per comparison, 5 comparisons a day. The first ticked model is the baseline for agreement.
      </p>
      <form className="invite-form" onSubmit={run}>
        <label htmlFor="compare-brand">Brand</label>
        <input id="compare-brand" maxLength={60} onChange={(e) => setBrand(e.target.value)} required value={brand} />
        <label htmlFor="compare-domain">Domain</label>
        <input
          id="compare-domain"
          onChange={(e) => setDomain(e.target.value)}
          placeholder="example.com"
          required
          value={domain}
        />
        <label htmlFor="compare-prompts">Prompts, one per line</label>
        <textarea
          id="compare-prompts"
          onChange={(e) => setPromptText(e.target.value)}
          placeholder="What is the best tool for…"
          required
          rows={5}
          value={promptText}
        />
        {prompts.length > MAX_PROMPTS && (
          <StatusMessage tone="error">{`Keep it to ${MAX_PROMPTS} prompts.`}</StatusMessage>
        )}
        <fieldset>
          <legend>Models</legend>
          {MODELS.map(([id, label]) => (
            <label className="checkbox-row" key={id}>
              <input checked={models.includes(id)} onChange={() => toggle(id)} type="checkbox" />
              {label}
            </label>
          ))}
        </fieldset>
        <BusyButton
          className="action-link paid-action"
          disabled={busy || !models.length || !prompts.length || prompts.length > MAX_PROMPTS}
          type="submit"
        >
          {busy ? "Asking the models…" : "Run comparison"}
        </BusyButton>
      </form>
      <StatusMessage tone="error">{error}</StatusMessage>
      {result && (
        <>
          <p className="quiet-note">
            {`Spent ${money(result.spentUsd)} of the $${result.capUsd} cap.`}
            {result.stopped ? " The cap stopped the comparison before every answer was asked." : ""}
          </p>
          <Table
            caption="Per-model summary"
            head={[
              "Model",
              "Answers",
              "Brand mentioned",
              "Own domain cited",
              "Avg cited domains",
              `Agrees with ${modelName(result.models[0])}`,
              "Avg latency",
              "Cost per answer"
            ]}
          >
            {result.summary.map((row) => (
              <tr key={row.model}>
                <th scope="row">{modelName(row.model)}</th>
                <td>
                  {row.answered}
                  {row.failed ? ` (${row.failed} failed)` : ""}
                </td>
                <td>{pct(row.mentionRate)}</td>
                <td>{pct(row.ownCitationRate)}</td>
                <td>{row.avgCitedDomains ?? "–"}</td>
                <td>{pct(row.mentionAgreement)}</td>
                <td>{seconds(row.avgLatencyMs)}</td>
                <td>{money(row.costPerAnswerUsd)}</td>
              </tr>
            ))}
          </Table>
          <Table
            caption="Answers per prompt and model"
            head={[
              "Prompt",
              "Model",
              "Brand mentioned",
              "Own domain cited",
              "Cited domains",
              "Answer length",
              "Latency",
              "Tokens in / out",
              "Cost"
            ]}
          >
            {result.results.flatMap((row, rowIndex) =>
              row.answers.map((answer, index) => (
                <tr key={`${rowIndex}:${answer.model}`}>
                  {index === 0 && (
                    <th rowSpan={row.answers.length} scope="rowgroup">
                      {row.prompt}
                    </th>
                  )}
                  <td>{modelName(answer.model)}</td>
                  <AnswerCells answer={answer} />
                </tr>
              ))
            )}
          </Table>
        </>
      )}
    </div>
  );
}
