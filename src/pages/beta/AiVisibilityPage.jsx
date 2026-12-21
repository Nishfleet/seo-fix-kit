import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, lazy, Suspense, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { PageHeader } from "../../components/AppShell.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { formatDate } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import {
  addAiVisibilitySite,
  fetchAiVisibility,
  fetchAiVisibilitySite,
  removeAiVisibilitySite,
  runAiVisibilitySite,
  updateAiVisibilitySite
} from "../../lib/requests.js";
import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";
import { rangeText } from "../../../shared/rate-range.js";
import {
  CitedSourceValue,
  ConsensusCheck,
  DailyTop,
  DepthSections,
  ModelShifts,
  PromptIdeas,
  TopicCompare
} from "./AiVisibilityDepth.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import DataAllowanceMeter from "../../components/DataAllowanceMeter.jsx";
import { PromptTags, QuestionTypes, SegmentedMetrics } from "./AiPromptSegments.jsx";
import { savedTagChoices, withTagChoices } from "../../../shared/ai-prompt-tags.js";
import { TableExport } from "../../components/TableExport.jsx";
import { countryName } from "../../lib/countries.js";
import { CodingAgentPanel } from "./CodingAgentPanel.jsx";
import { AiFollowUps } from "./AiFollowUps.jsx";

const AiVisibilityTrendChart = lazy(() => import("./AiVisibilityTrendChart.jsx"));
const AiSentimentAspects = lazy(() => import("./AiSentimentAspects.jsx"));
const AiPromptDemand = lazy(() => import("./AiPromptDemand.jsx"));
const AiAppSearches = lazy(() => import("./AiAppSearches.jsx"));
const AiChatgptVerdicts = lazy(() => import("./AiChatgptVerdicts.jsx"));
const AiFixVerdicts = lazy(() => import("./AiFixVerdicts.jsx").then((module) => ({ default: module.AiFixVerdicts })));

const lines = (value) =>
  String(value || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const competitorsFromText = (value) =>
  lines(value.replaceAll(",", "\n")).map((entry) => (entry.includes(".") ? { url: entry } : { name: entry }));

export function AiVisibilityPage() {
  const query = useQuery({ queryKey: queryKeys.aiVisibility, queryFn: fetchAiVisibility });
  const data = query.data;
  const engines = (data?.engines || []).filter((engine) => engine.on);
  return (
    <div className="app-page">
      <PageHeader
        title="AI visibility"
        description="Which buyer questions AI answer engines answer with your brand, which with a competitor, what they get wrong and which sources they cite. Checked every week, with your top questions checked daily if you choose."
      />
      {query.isPending && <SkeletonRows rows={3} label="Loading AI visibility" />}
      {query.isError && <LoadError message={query.error.message} onRetry={() => query.refetch()} />}
      {data && !data.plan.included && <LockedCard />}
      {data?.plan.included && (
        <>
          <DataAllowanceMeter />
          {!data.ready && (
            <StatusMessage tone="info">
              Checks are not switched on yet. Add your sites now: the first check runs as soon as they are.
            </StatusMessage>
          )}
          {data.ready && (
            <p className="app-card-subtle aiv-engines">
              We ask{" "}
              {new Intl.ListFormat("en", { type: "conjunction" }).format(
                engines
                  .filter((engine) => !engine.optIn)
                  .map((engine) => PROVIDER_LABELS[engine.key])
                  .filter(Boolean)
              )}{" "}
              with live web search on. Yahoo Scout isn&apos;t asked directly, because no data source offers it per
              question. It answers with Claude and Bing&apos;s index, so your Claude results are the closest guide, and
              you can check it yourself at{" "}
              <a href="https://scout.yahoo.com/" target="_blank" rel="noreferrer">
                scout.yahoo.com
              </a>
              .
            </p>
          )}
          <AddSiteCard full={data.sites.length >= data.plan.siteLimit} limit={data.plan.siteLimit} />
          {data.sites.length ? (
            data.sites.map((site) => (
              <SiteCard
                dailyTopLimit={data.plan.dailyTopLimit || 0}
                demandOn={Boolean(data.demandOn)}
                engines={engines}
                key={site.id}
                ready={data.ready}
                repeatLimit={data.plan.repeatLimit || 1}
                site={site}
              />
            ))
          ) : (
            <EmptyState icon="sparkle">No sites tracked yet. Add one above.</EmptyState>
          )}
        </>
      )}
    </div>
  );
}

const LockedCard = () => (
  <section className="app-card" aria-labelledby="aiv-locked">
    <div className="app-card-head">
      <h2 id="aiv-locked">See what AI answers say about you</h2>
    </div>
    <p className="app-card-text">
      Every week we ask the answer engines the questions your buyers ask, then show how often you are named, how often a
      competitor is named instead, and which sites they quote, with the pages to publish and the listings to win.
      Included with the Pro and Agency Workspace plans.
    </p>
    <a className="app-button" href="/beta/billing">
      See plans
    </a>
  </section>
);

function AddSiteCard({ full, limit }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [competitors, setCompetitors] = useState("");
  const add = useMutation({
    mutationFn: addAiVisibilitySite,
    onSuccess: () => {
      setUrl("");
      setCompetitors("");
      queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
    }
  });
  const submit = (event) => {
    event.preventDefault();
    add.mutate({ url, ...(competitors.trim() ? { competitors: competitorsFromText(competitors) } : {}) });
  };
  return (
    <section className="app-card" aria-labelledby="aiv-add">
      <div className="app-card-head">
        <h2 id="aiv-add">
          Track a site <HelpLink article="ai-visibility" label="AI visibility" />
        </h2>
        <span className="app-progress-label">Up to {limit} sites on your plan</span>
      </div>
      <p className="app-card-text">
        We write the questions from your latest audit and your Search Console queries, and take competitors from your
        benchmark. You can edit both after.
      </p>
      <form className="aiv-form" onSubmit={submit}>
        <label htmlFor="aiv-url">Your site</label>
        <input
          autoCapitalize="none"
          id="aiv-url"
          inputMode="url"
          onChange={(event) => setUrl(event.target.value)}
          placeholder="example.com"
          required
          spellCheck={false}
          value={url}
        />
        <label htmlFor="aiv-competitors">Competitors (optional, comma separated)</label>
        <input
          autoCapitalize="none"
          id="aiv-competitors"
          onChange={(event) => setCompetitors(event.target.value)}
          placeholder="rival.com, other.io"
          spellCheck={false}
          value={competitors}
        />
        <button className="app-button" disabled={add.isPending || full} type="submit">
          {full ? "Site limit reached" : add.isPending ? "Adding…" : "Start tracking"}
        </button>
        {add.error && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
      </form>
    </section>
  );
}

function SiteCard({ site, ready, repeatLimit, dailyTopLimit, demandOn = false, engines = [] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [verdicts, setVerdicts] = useState(false);
  const [demand, setDemand] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
  const run = useMutation({ mutationFn: () => runAiVisibilitySite(site.id), onSuccess: refresh });
  const toggle = useMutation({
    mutationFn: () => updateAiVisibilitySite(site.id, { status: site.status === "paused" ? "active" : "paused" }),
    onSuccess: refresh
  });
  const remove = useMutation({ mutationFn: () => removeAiVisibilitySite(site.id), onSuccess: refresh });
  const summary = site.latest?.summary;
  const brand = summary?.shareOfVoice?.find((row) => row.isBrand);
  const error = run.error || toggle.error || remove.error;
  return (
    <section className="app-card aiv-site" aria-label={`AI visibility for ${site.host}`}>
      <div className="app-card-head">
        <div>
          <h2>
            {site.brand.name} <span className="aiv-host">{site.host}</span>
          </h2>
          <p className="app-card-subtle">
            {site.running ? (
              <>
                Checking now: {site.running.progress.done} of {site.running.progress.total} answers
              </>
            ) : site.dailyRunning ? (
              "Checking your top questions now"
            ) : site.latest ? (
              <>Last checked {formatDate(site.latest.finishedAt)}</>
            ) : ready ? (
              "First check starts within 15 minutes."
            ) : (
              "Waiting for checks to be switched on."
            )}
            {site.status === "paused" && " · Paused"}
            {site.market && ` · Asked from: ${countryName(site.market)}`}
          </p>
        </div>
        <div className="site-row-actions">
          {ready && (
            <button
              className="app-button-secondary"
              disabled={run.isPending || !site.canRunNow}
              onClick={() => run.mutate()}
              title={site.canRunNow ? undefined : "Checked in the last 24 hours"}
              type="button"
            >
              {site.running || site.dailyRunning ? "Checking…" : site.canRunNow ? "Check now" : "Checked today"}
            </button>
          )}
          <button className="app-button-secondary" onClick={() => setEditing((value) => !value)} type="button">
            {editing ? "Close" : "Edit"}
          </button>
          <button className="text-button" disabled={toggle.isPending} onClick={() => toggle.mutate()} type="button">
            {site.status === "paused" ? "Resume" : "Pause"}
          </button>
          <button
            className="text-button"
            disabled={remove.isPending}
            onClick={() => window.confirm(`Stop tracking ${site.host} and delete its history?`) && remove.mutate()}
            type="button"
          >
            Remove
          </button>
        </div>
      </div>
      {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
      {editing && (
        <EditForm
          dailyTopLimit={dailyTopLimit}
          engines={engines}
          onSaved={() => setEditing(false)}
          repeatLimit={repeatLimit}
          site={site}
        />
      )}
      {summary ? (
        <>
          <SegmentedMetrics brandShare={brand?.share} summary={summary} />
          {site.trend.length > 1 && (
            <Suspense fallback={<SkeletonRows rows={3} />}>
              <AiVisibilityTrendChart site={site} trend={site.trend} />
            </Suspense>
          )}
          <Moves moves={site.moves} />
          <ModelShifts trend={site.trend} />
          <DailyTop daily={site.daily} host={site.host} />
          <LocalAreas areas={summary.areas} directories={summary.directories} />
          {summary.lookalikes?.length > 0 && (
            <StatusMessage tone="info">
              {`Look-alike sites cited in AI answers: ${summary.lookalikes
                .map((row) => `${row.host} (${row.reason}, ${row.answers} answer${row.answers === 1 ? "" : "s"})`)
                .join(", ")}. Check who owns them.`}
            </StatusMessage>
          )}
          <ShareOfVoice rows={summary.shareOfVoice} />
          <RecommendationStrength rows={summary.recommendation} />
          <SourcePosition rows={summary.sourcePosition} />
          <ProductMentions products={summary.products} />
          <CodingAgentPanel site={site} summary={summary.codingAgent} />
          <Recommendations items={summary.recommendations || []} />
          <DepthSections host={site.host} summary={summary} />
          {summary.chatgptVerdicts?.rows?.length > 0 && (
            <Suspense fallback={<SkeletonRows rows={2} label="Loading" />}>
              <AiChatgptVerdicts host={site.host} verdicts={summary.chatgptVerdicts} />
            </Suspense>
          )}
          {(summary.appSearches?.length > 0 || summary.retrievedNotCited || summary.appBrands) && (
            <Suspense fallback={<SkeletonRows rows={2} label="Loading" />}>
              <AiAppSearches
                brands={summary.appBrands}
                retrieved={summary.retrievedNotCited}
                searches={summary.appSearches}
              />
            </Suspense>
          )}
          {(summary.aspects || Object.keys(summary.sentiment?.byEngine || {}).length > 1) && (
            <Suspense fallback={<SkeletonRows rows={3} label="Loading" />}>
              <AiSentimentAspects
                aspects={summary.aspects}
                brand={site.brand?.name || site.host}
                sentiment={summary.sentiment}
              />
            </Suspense>
          )}
          <AiFollowUps id={site.id} />
          <TopicCompare id={site.id} />
          <ConsensusCheck id={site.id} />
          <button className="text-button" onClick={() => setVerdicts((value) => !value)} type="button">
            {verdicts ? "Hide before and after" : "Did a change move AI answers?"}
          </button>
          {verdicts && (
            <Suspense fallback={<SkeletonRows rows={2} label="Loading" />}>
              <AiFixVerdicts host={site.host} />
            </Suspense>
          )}
          {demandOn && (
            <button className="text-button" onClick={() => setDemand((value) => !value)} type="button">
              {demand ? "Hide AI search demand" : "AI search demand and any brand's mentions"}
            </button>
          )}
          {demandOn && demand && (
            <Suspense fallback={<SkeletonRows rows={2} label="Loading" />}>
              <AiPromptDemand site={site} />
            </Suspense>
          )}
          <button className="text-button" onClick={() => setOpen((value) => !value)} type="button">
            {open ? "Hide questions and answers" : "Show every question and answer"}
          </button>
          {open && <SiteDetail id={site.id} />}
        </>
      ) : (
        <p className="app-card-text">
          Tracking {site.prompts.length + (site.local?.areas?.length || 0) * 2} questions against{" "}
          {site.competitors.length} competitors. Results show here after the first check.
        </p>
      )}
    </section>
  );
}

function LocalAreas({ areas, directories }) {
  if (!areas?.length) return null;
  return (
    <div className="aiv-local">
      <h3>By area</h3>
      <table className="app-table">
        <thead>
          <tr>
            <th scope="col">Area</th>
            <th scope="col">Named</th>
            <th scope="col">Cited</th>
            <th scope="col">Google AI Mode</th>
          </tr>
        </thead>
        <tbody>
          {areas.map((row) => (
            <tr key={row.area}>
              <th scope="row">{row.area}</th>
              <td>{row.mentionRate}%</td>
              <td>{row.citationRate}%</td>
              <td>{row.aiMode.answers ? `Named in ${row.aiMode.named} of ${row.aiMode.answers}` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {directories?.length > 0 && (
        <p className="app-card-subtle">
          Directories the answers cite:{" "}
          {directories.map((row) => `${row.name} (${row.answers} answer${row.answers === 1 ? "" : "s"})`).join(", ")}.
          Keep your listing on each one complete and matching your site.
        </p>
      )}
    </div>
  );
}

const MOVE_LABELS = { mentionRate: "Named", citationRate: "Cited", share: "Share of voice" };

const moveText = (label, move) =>
  `${label} ${move.change > 0 ? "+" : ""}${move.change} pts (${
    move.withinNoise ? "within normal variation" : "beyond normal variation"
  }${move.before && move.now ? `: likely ${rangeText(move.before)}, now ${rangeText(move.now)}` : ""})`;

function Moves({ moves }) {
  const rows = Object.entries(moves || {}).filter(([metric, move]) => MOVE_LABELS[metric] && move && move.change !== 0);
  const engineRows = Object.entries(moves?.byEngine || {}).flatMap(([engine, pair]) =>
    ["mentionRate", "citationRate"]
      .filter((metric) => pair?.[metric] && pair[metric].change !== 0 && !pair[metric].withinNoise)
      .map((metric) =>
        moveText(`${PROVIDER_LABELS[engine] || engine} ${MOVE_LABELS[metric].toLowerCase()}`, pair[metric])
      )
  );
  if (!rows.length && !engineRows.length) return null;
  return (
    <p className="app-card-subtle">
      Since the last check:{" "}
      {[...rows.map(([metric, move]) => moveText(MOVE_LABELS[metric], move)), ...engineRows].map((text, index) => (
        <Fragment key={text}>
          {index ? " · " : ""}
          {text}
        </Fragment>
      ))}
      . AI answers vary from run to run, so a change inside both checks’ likely ranges is normal variation.
    </p>
  );
}

const ShareOfVoice = ({ rows }) => (
  <>
    <TableExport
      filename="ai-share-of-voice"
      label="AI share of voice"
      rows={[
        ["Brand", "Your brand", "Share (%)", "Named", "Cited"],
        ...rows.map((row) => [row.name, row.isBrand ? "Yes" : "", row.share, row.mentions, row.citations])
      ]}
    />
    <ul className="aiv-sov" aria-label="Share of voice">
      {rows.map((row) => (
        <li key={row.name} data-brand={row.isBrand || undefined}>
          <span>{row.name}</span>
          <span className="aiv-bar" aria-hidden="true">
            <span style={{ width: `${row.share}%` }} />
          </span>
          <span>
            {row.share}%{row.shareRange ? ` (likely ${rangeText(row.shareRange)})` : ""} · named {row.mentions}, cited{" "}
            {row.citations}
          </span>
        </li>
      ))}
    </ul>
  </>
);

function RecommendationStrength({ rows }) {
  if (!rows?.length) return null;
  return (
    <div className="aiv-local">
      <h3>How strongly answers recommend each brand</h3>
      <table className="app-table">
        <thead>
          <tr>
            <th scope="col">Brand</th>
            <th scope="col">Top pick</th>
            <th scope="col">Recommended</th>
            <th scope="col">Strength when named (of 3)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} data-brand={row.isBrand || undefined}>
              <th scope="row">{row.isBrand ? <strong>{row.name}</strong> : row.name}</th>
              <td>
                {row.topPick}%{row.topPickRange ? ` (${rangeText(row.topPickRange)})` : ""}
              </td>
              <td>
                {row.recommended}%{row.recommendedRange ? ` (${rangeText(row.recommendedRange)})` : ""}
              </td>
              <td>{row.strengthWhenNamed || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="app-card-subtle">
        Top pick: named first and called the best or recommended. Recommended: praised or listed as an option.
      </p>
    </div>
  );
}

function SourcePosition({ rows }) {
  if (!rows?.some((row) => row.cited)) return null;
  return (
    <div className="aiv-local">
      <h3>Where each site sits in the answers’ source lists</h3>
      <table className="app-table">
        <thead>
          <tr>
            <th scope="col">Site</th>
            <th scope="col">First source</th>
            <th scope="col">In the top 3</th>
            <th scope="col">Average place when cited</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.isBrand ? <strong>{row.name}</strong> : row.name}</th>
              <td>{row.firstSource}%</td>
              <td>{row.topThree}%</td>
              <td>{row.averageRank ? `#${row.averageRank}` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProductMentions({ products }) {
  if (!products?.tracked) return null;
  const money = (amount, currency) =>
    amount == null ? "—" : currency === "$" ? `$${amount}` : `${amount}${currency ? ` ${currency}` : ""}`;
  return (
    <div className="aiv-local">
      <h3>Your products in AI answers</h3>
      <p className="quiet-note">
        {products.named} of {products.tracked} products from your last audit were named
        {products.wrongPrices ? `, ${products.wrongPrices} with a different price than your page` : ""}.
      </p>
      {products.rows.length > 0 && (
        <table className="app-table">
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col">Answers</th>
              <th scope="col">Engines</th>
              <th scope="col">Price in answers</th>
              <th scope="col">Your price</th>
            </tr>
          </thead>
          <tbody>
            {products.rows.map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td>{row.answers}</td>
                <td>{row.engines.map((key) => PROVIDER_LABELS[key] || key).join(", ")}</td>
                <td>
                  {money(row.statedPrice, row.statedCurrency)}
                  {row.wrongPrice > 0 && " "}
                  {row.wrongPrice > 0 && <Badge tone="warn">Wrong price</Badge>}
                </td>
                <td>{money(row.yourPrice, row.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Recommendations({ items }) {
  if (!items.length) return null;
  return (
    <div className="aiv-recs">
      <h3>What to do next</h3>
      <ol>
        {items.map((item) => (
          <li key={item.title}>
            <strong>{item.title}</strong>
            <p>
              {item.detail}
              {item.url && (
                <>
                  {" "}
                  <a href={item.url} rel="noopener noreferrer" target="_blank">
                    Open it
                  </a>
                </>
              )}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Cell({ cell }) {
  if (!cell) return <td>—</td>;
  if (cell.error)
    return (
      <td>
        <Badge tone="neutral">No answer</Badge>
      </td>
    );
  return (
    <td>
      {cell.mentioned ? (
        <Badge tone="good">{cell.cited ? "Named + cited" : <>Named #{cell.position}</>}</Badge>
      ) : (
        <Badge tone="bad">Not named</Badge>
      )}
      {cell.competitors?.length > 0 && <small>{cell.competitors.join(", ")}</small>}
    </td>
  );
}

function SiteDetail({ id }) {
  const query = useQuery({ queryKey: queryKeys.aiVisibilitySite(id), queryFn: () => fetchAiVisibilitySite(id) });
  if (query.isPending) return <SkeletonRows rows={3} label="Loading answers" />;
  if (query.isError) return <LoadError message={query.error.message} onRetry={() => query.refetch()} />;
  const site = query.data.site;
  const summary = site.latest.summary;
  const engines = summary.engines || Object.keys(summary.byProvider);
  const tags = summary.segments?.prompts || {};
  return (
    <div className="aiv-detail">
      <TableExport
        filename="ai-answers-by-question"
        label="answers by question"
        rows={[
          [
            "Question",
            "Branded",
            "Intent",
            ...engines.map((key) => PROVIDER_LABELS[key] || key),
            ...engines.map((key) => `${PROVIDER_LABELS[key] || key} competitors`)
          ],
          ...summary.prompts.map((row) => [
            row.prompt,
            tags[row.prompt] ? (tags[row.prompt].branded ? "Yes" : "No") : "",
            tags[row.prompt]?.intent || "",
            ...engines.map((key) => {
              const cell = row.providers[key];
              if (!cell) return "";
              if (cell.error) return "No answer";
              return cell.mentioned ? (cell.cited ? "Named and cited" : `Named #${cell.position}`) : "Not named";
            }),
            ...engines.map((key) => (row.providers[key]?.competitors || []).join("; "))
          ])
        ]}
      />
      <div className="aiv-table-wrap">
        <table className="log-bots aiv-grid">
          <caption>Each question, per engine</caption>
          <thead>
            <tr>
              <th scope="col">Question</th>
              {engines.map((key) => (
                <th key={key} scope="col">
                  {PROVIDER_LABELS[key] || key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.prompts.map((row) => (
              <tr key={row.prompt}>
                <th scope="row">
                  {row.prompt}
                  <PromptTags tag={tags[row.prompt]} />
                </th>
                {engines.map((key) => (
                  <Cell cell={row.providers[key]} key={key} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {summary.topSources.length > 0 && (
        <>
          <h3>Sources the answers cite</h3>
          <TableExport
            filename="ai-cited-sources"
            label="cited sources"
            rows={[
              ["Source", "Citations", "Your site"],
              ...summary.topSources.map((source) => [source.host, source.count, source.own ? "Yes" : ""])
            ]}
          />
          <ul className="aiv-sources">
            {summary.topSources.map((source) => (
              <li key={source.host}>
                {source.host} <span>{source.count}</span>
                {source.own && <Badge tone="good">Your site</Badge>}
              </li>
            ))}
          </ul>
        </>
      )}
      <CitedSourceValue sources={summary.citedSources} />
      <h3>Answers</h3>
      {site.answers.map((answer) => (
        <details className="aiv-answer" key={answer.index}>
          <summary>
            {PROVIDER_LABELS[answer.provider] || answer.provider}: {answer.prompt}
            {answer.repeat > 0 && <> (ask {answer.repeat + 1})</>}
          </summary>
          <p className="app-card-subtle">
            {[answer.model, answer.persona, answer.place, answer.depth?.sentiment && `${answer.depth.sentiment} tone`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>{answer.error ? <>No answer: {answer.error}</> : answer.excerpt}</p>
        </details>
      ))}
    </div>
  );
}

function EditForm({ site, onSaved, repeatLimit, dailyTopLimit, engines = [] }) {
  const queryClient = useQueryClient();
  const [brand, setBrand] = useState(site.brand.name);
  const [aliases, setAliases] = useState(site.brand.aliases.join(", "));
  const [competitors, setCompetitors] = useState(
    site.competitors.map((entity) => entity.host || entity.name).join("\n")
  );
  const [prompts, setPrompts] = useState(site.prompts.map((prompt) => prompt.text).join("\n"));
  const [tagChoices, setTagChoices] = useState(() => savedTagChoices(site.prompts));
  const [personas, setPersonas] = useState((site.personas || []).join("\n"));
  const [places, setPlaces] = useState((site.places || []).join("\n"));
  const [facts, setFacts] = useState(site.facts || "");
  const [repeats, setRepeats] = useState(Math.min(site.repeats || 1, repeatLimit));
  const [dailyTop, setDailyTop] = useState(Math.min(site.dailyTop || 0, dailyTopLimit));
  const [category, setCategory] = useState(site.local?.category || "");
  const [business, setBusiness] = useState(site.local?.business || "");
  const [areas, setAreas] = useState((site.local?.areas || []).join("\n"));
  const standard = engines.filter((engine) => !engine.optIn).map((engine) => engine.key);
  const [picked, setPicked] = useState(() => {
    const saved = (site.engines || []).filter((key) => engines.some((engine) => engine.key === key));
    return new Set(saved.length ? saved : standard);
  });
  const isStandard = picked.size === standard.length && standard.every((key) => picked.has(key));
  const togglePicked = (key) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        if (next.size > 1) next.delete(key);
      } else next.add(key);
      return next;
    });
  const chosen = new Set(lines(prompts).map((line) => line.toLowerCase()));
  const save = useMutation({
    mutationFn: () =>
      updateAiVisibilitySite(site.id, {
        brand,
        aliases: lines(aliases.replaceAll(",", "\n")),
        competitors: competitorsFromText(competitors),
        prompts: withTagChoices(lines(prompts), tagChoices),
        personas: lines(personas),
        places: lines(places),
        facts,
        repeats,
        dailyTop,
        engines: isStandard ? [] : [...picked],
        local: category.trim() && lines(areas).length ? { category, business, areas: lines(areas) } : null
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
      onSaved();
    }
  });
  return (
    <form
      className="aiv-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label htmlFor={`aiv-brand-${site.id}`}>Brand name</label>
      <input id={`aiv-brand-${site.id}`} onChange={(event) => setBrand(event.target.value)} value={brand} />
      <label htmlFor={`aiv-aliases-${site.id}`}>Other names for it (comma separated)</label>
      <input id={`aiv-aliases-${site.id}`} onChange={(event) => setAliases(event.target.value)} value={aliases} />
      <label htmlFor={`aiv-rivals-${site.id}`}>Competitors (one per line, up to 5)</label>
      <textarea
        id={`aiv-rivals-${site.id}`}
        onChange={(event) => setCompetitors(event.target.value)}
        rows={4}
        value={competitors}
      />
      <label htmlFor={`aiv-prompts-${site.id}`}>Questions to ask (one per line, up to 25)</label>
      <textarea
        id={`aiv-prompts-${site.id}`}
        onChange={(event) => setPrompts(event.target.value)}
        rows={10}
        value={prompts}
      />
      <PromptIdeas
        chosen={chosen}
        id={site.id}
        onAdd={(text) => setPrompts((value) => `${value.trim()}\n${text}`.trim())}
      />
      {chosen.size > 25 && (
        <StatusMessage tone="error">{`${chosen.size} questions: a site can track up to 25. Remove ${chosen.size - 25} to save.`}</StatusMessage>
      )}
      <QuestionTypes
        brand={{ name: brand, aliases: lines(aliases.replaceAll(",", "\n")), host: site.host }}
        choices={tagChoices}
        id={site.id}
        onChange={setTagChoices}
        texts={[...new Map(lines(prompts).map((text) => [text.toLowerCase(), text])).values()].slice(0, 25)}
      />
      <label htmlFor={`aiv-personas-${site.id}`}>Ask as (one buyer type per line, up to 3, optional)</label>
      <textarea
        id={`aiv-personas-${site.id}`}
        onChange={(event) => setPersonas(event.target.value)}
        placeholder="small agency owner"
        rows={2}
        value={personas}
      />
      <label htmlFor={`aiv-places-${site.id}`}>Ask from (one city or country per line, up to 3, optional)</label>
      <textarea
        id={`aiv-places-${site.id}`}
        onChange={(event) => setPlaces(event.target.value)}
        placeholder="Austin, Texas"
        rows={2}
        value={places}
      />
      <label htmlFor={`aiv-facts-${site.id}`}>Facts answers should get right (optional)</label>
      <textarea
        id={`aiv-facts-${site.id}`}
        onChange={(event) => setFacts(event.target.value)}
        placeholder="Plans start at $49 a month. Founded in 2021. Works with Shopify and WordPress."
        rows={3}
        value={facts}
      />
      <fieldset className="aiv-local-form">
        <legend>Local business (optional)</legend>
        <p className="app-card-subtle">
          Adds two questions per area, such as “What is the best plumber in Leeds?”, and shows how often each area’s
          answers name you and which directories they cite.
        </p>
        <label htmlFor={`aiv-category-${site.id}`}>What you are</label>
        <input
          id={`aiv-category-${site.id}`}
          maxLength={60}
          onChange={(event) => setCategory(event.target.value)}
          placeholder="emergency plumber"
          value={category}
        />
        <label htmlFor={`aiv-business-${site.id}`}>Business name on your listings, if different</label>
        <input
          id={`aiv-business-${site.id}`}
          maxLength={60}
          onChange={(event) => setBusiness(event.target.value)}
          value={business}
        />
        <label htmlFor={`aiv-areas-${site.id}`}>Areas you serve (one per line, up to 9)</label>
        <textarea
          id={`aiv-areas-${site.id}`}
          onChange={(event) => setAreas(event.target.value)}
          placeholder={"Leeds,England,United Kingdom\nBradford,England,United Kingdom"}
          rows={3}
          value={areas}
        />
      </fieldset>
      {engines.length > 1 && (
        <fieldset className="aiv-engine-pick">
          <legend>AI engines to ask</legend>
          {engines.map((engine) => (
            <label key={engine.key}>
              <input checked={picked.has(engine.key)} onChange={() => togglePicked(engine.key)} type="checkbox" />
              {PROVIDER_LABELS[engine.key] || engine.key}
              {engine.optIn && <span className="app-card-subtle"> · pay per check, from your data allowance</span>}
              {engine.scraped && (
                <span className="app-card-subtle">
                  {" "}
                  · from the app, about $0.001 an answer from your data allowance
                </span>
              )}
              {engine.relayed && (
                <span className="app-card-subtle">
                  {" "}
                  · through DataForSEO, about $0.01 an answer from your data allowance
                </span>
              )}
            </label>
          ))}
        </fieldset>
      )}
      {repeatLimit > 1 && (
        <>
          <label htmlFor={`aiv-repeats-${site.id}`}>Times to ask each question per check</label>
          <select
            id={`aiv-repeats-${site.id}`}
            onChange={(event) => setRepeats(Number(event.target.value))}
            value={repeats}
          >
            {Array.from({ length: repeatLimit }, (_, index) => index + 1).map((count) => (
              <option key={count} value={count}>
                {count === 1 ? "Once" : `${count} times, to measure how steady answers are`}
              </option>
            ))}
          </select>
        </>
      )}
      {dailyTopLimit > 0 && (
        <>
          <label htmlFor={`aiv-daily-${site.id}`}>Check your top questions every day</label>
          <select
            id={`aiv-daily-${site.id}`}
            onChange={(event) => setDailyTop(Number(event.target.value))}
            value={dailyTop}
          >
            <option value={0}>Off, weekly checks only</option>
            {Array.from({ length: dailyTopLimit }, (_, index) => index + 1).map((count) => (
              <option key={count} value={count}>
                {count === 1 ? "Your first question, daily" : `Your first ${count} questions, daily`}
              </option>
            ))}
          </select>
        </>
      )}
      <button className="app-button" disabled={save.isPending || chosen.size > 25} type="submit">
        {save.isPending ? "Saving…" : "Save"}
      </button>
      {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </form>
  );
}
