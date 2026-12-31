import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { fetchAiPromptVolumes, lookupAiMentions } from "../../lib/requests.js";
import { countryName } from "../../lib/countries.js";
import { LLM_PLATFORMS } from "../../../shared/ai-prompt-demand.js";
import "./ai-prompt-demand.css";
import { BusyButton } from "../../components/BusyButton.jsx";

const number = (value) => (value == null ? "–" : Number(value).toLocaleString("en"));
const money = (value) => `$${Number(value || 0).toFixed(2)}`;

function PromptVolumes({ siteId }) {
  const load = useMutation({ mutationFn: () => fetchAiPromptVolumes(siteId) });
  const data = load.data;
  return (
    <div className="aiv-demand">
      <h3>How often people ask AI</h3>
      {!data && (
        <>
          <p className="app-card-subtle">
            Monthly AI search volume for each question you track. About a cent from your data allowance, then free for
            30 days.
          </p>
          <BusyButton
            className="app-button-secondary"
            disabled={load.isPending}
            onClick={() => load.mutate()}
            type="button"
          >
            {load.isPending ? "Loading…" : "Show AI search volume"}
          </BusyButton>
        </>
      )}
      {load.error && <StatusMessage tone="error">{load.error.message}</StatusMessage>}
      {data && (
        <table className="app-table">
          <caption>AI searches a month in {countryName(data.market)}</caption>
          <thead>
            <tr>
              <th scope="col">Question</th>
              <th scope="col">AI searches a month</th>
            </tr>
          </thead>
          <tbody>
            {data.volumes.map((row) => (
              <tr key={row.prompt}>
                <th scope="row">{row.prompt}</th>
                <td>{number(row.aiSearchVolume)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function MentionRows({ caption, rows, label, keyName = "key" }) {
  if (!rows?.length) return null;
  return (
    <table className="app-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{label}</th>
          <th scope="col">Mentions</th>
          <th scope="col">AI searches</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row[keyName]}>
            <th scope="row" className="aiv-demand-key">
              {row[keyName]}
            </th>
            <td>{number(row.mentions)}</td>
            <td>{number(row.aiSearchVolume)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MentionResult({ mentions }) {
  return (
    <div className="aiv-demand-result">
      <p className="app-card-text">
        {LLM_PLATFORMS[mentions.platform]} in {countryName(mentions.market)} mention <strong>{mentions.target}</strong>{" "}
        in {number(mentions.total.mentions)} {mentions.total.mentions === 1 ? "answer" : "answers"}, asked about{" "}
        {number(mentions.total.aiSearchVolume)} {mentions.total.aiSearchVolume === 1 ? "time" : "times"} a month.
      </p>
      <MentionRows caption="Sites those answers cite most" label="Site" rows={mentions.topSources} />
      <MentionRows caption="Pages of this domain that get cited" keyName="page" label="Page" rows={mentions.topPages} />
      <MentionRows caption="Brands named alongside" label="Brand" rows={mentions.brands} />
      {mentions.newLost?.length > 0 && (
        <table className="app-table">
          <caption>Mentions won and lost</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">New</th>
              <th scope="col">Lost</th>
            </tr>
          </thead>
          <tbody>
            {mentions.newLost.map((row) => (
              <tr key={row.date}>
                <th scope="row">{row.date.slice(0, 7)}</th>
                <td>{number(row.newMentions)}</td>
                <td>{number(row.lostMentions)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function MentionsLookup({ host }) {
  const [target, setTarget] = useState("");
  const [platform, setPlatform] = useState("google");
  const body = { target: target.trim() || host, platform, host };
  const estimate = useMutation({ mutationFn: () => lookupAiMentions(body) });
  const run = useMutation({ mutationFn: () => lookupAiMentions({ ...body, confirm: true }) });
  const quote = estimate.data?.estimate;
  return (
    <div className="aiv-demand">
      <h3>Look up any brand in AI answers</h3>
      <form
        className="aiv-demand-form"
        onSubmit={(event) => {
          event.preventDefault();
          run.reset();
          estimate.mutate();
        }}
      >
        <label htmlFor={`aiv-mention-target-${host}`}>Brand or domain</label>
        <input
          id={`aiv-mention-target-${host}`}
          onChange={(event) => {
            setTarget(event.target.value);
            estimate.reset();
          }}
          placeholder={host}
          value={target}
        />
        <label htmlFor={`aiv-mention-platform-${host}`}>Where</label>
        <select
          id={`aiv-mention-platform-${host}`}
          onChange={(event) => {
            setPlatform(event.target.value);
            estimate.reset();
          }}
          value={platform}
        >
          <option value="google">Google AI Overviews</option>
          <option value="chat_gpt">ChatGPT (US only)</option>
        </select>
        <BusyButton className="app-button-secondary" disabled={estimate.isPending} type="submit">
          {estimate.isPending ? "Checking…" : "Check the cost"}
        </BusyButton>
      </form>
      {quote && !run.data && (
        <div className="aiv-demand-quote">
          <p className="app-card-subtle">
            About {money(quote.costUsd)} from your data allowance
            {quote.allowanceLeftUsd != null ? ` (${money(quote.allowanceLeftUsd)} left this month)` : ""}, asked from{" "}
            {countryName(quote.askedFrom)}. Repeats are free for 7 days.
          </p>
          <BusyButton className="app-button" disabled={run.isPending} onClick={() => run.mutate()} type="button">
            {run.isPending ? "Looking up…" : "Look it up"}
          </BusyButton>
        </div>
      )}
      {(estimate.error || run.error) && (
        <StatusMessage tone="error">{(estimate.error || run.error).message}</StatusMessage>
      )}
      {run.data?.mentions && <MentionResult mentions={run.data.mentions} />}
    </div>
  );
}

export default function AiPromptDemand({ site }) {
  return (
    <section className="aiv-demand-wrap" aria-label="AI search demand">
      {site.prompts.length > 0 && <PromptVolumes siteId={site.id} />}
      <MentionsLookup host={site.host} />
    </section>
  );
}
