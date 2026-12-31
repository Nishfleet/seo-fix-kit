import { listOwnerText } from "../../../shared/list-page-owner.js";
import { Revealed } from "../../components/Revealed.jsx";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, useRef } from "react";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { formatDate } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import {
  fetchAiConsensus,
  fetchAiPromptVolumes,
  fetchAiVisibilityIdeas,
  fetchAiVisibilityTopics
} from "../../lib/requests.js";
import "./ai-visibility-depth.css";
import { CITATION_SOURCE_LABELS, PROVIDER_LABELS } from "../../../shared/ai-visibility.js";
import { listStanding } from "../../../shared/ai-visibility-depth.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";
import { focusIfLost } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const engineName = (key) => CITATION_SOURCE_LABELS[key] || PROVIDER_LABELS[key] || key;
const engineList = (keys = []) => keys.map(engineName).join(", ");
const times = (count) => `${count} time${count === 1 ? "" : "s"}`;
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
/** @param {any} page */
const leaderText = (page) => {
  const top = page.rivalSpots?.[0];
  if (!top || (page.yourSpot && page.yourSpot < top.spot)) return "";
  return page.spotsNumbered ? ` · #${top.spot} is ${top.name}` : ` · ${top.name} comes first`;
};
const shortUrl = (url) =>
  String(url || "")
    .replace(/^https?:\/\/(www\.)?/i, "")
    .replace(/\/$/, "");
const linkText = (link, label) =>
  link.title && link.title.trim().toLowerCase() !== String(label || "").toLowerCase() ? link.title : shortUrl(link.url);

const TONES = [
  { key: "positive", label: "Positive", tone: "good" },
  { key: "neutral", label: "Neutral", tone: "neutral" },
  { key: "mixed", label: "Mixed", tone: "warn" },
  { key: "negative", label: "Negative", tone: "bad" }
];

export function ModelShifts({ trend }) {
  const shifts = trend.flatMap((point) => point.shifts.map((shift) => ({ ...shift, at: point.at })));
  if (!shifts.length) return null;
  return (
    <ul className="aiv-shifts" aria-label="Model changes">
      {shifts.slice(-4).map((shift) => (
        <li key={`${shift.at}-${shift.provider}`}>
          <Badge tone="neutral">Model change</Badge> {engineName(shift.provider)} moved from {shift.from} to {shift.to}{" "}
          <span>{formatDate(shift.at)}</span>
        </li>
      ))}
    </ul>
  );
}

function ForumThread({ thread }) {
  const draft = thread.draft;
  return (
    <li className="aiv-lost-row">
      <div>
        <a href={thread.url} rel="noopener noreferrer" target="_blank">
          {thread.title || thread.url}
        </a>{" "}
        <span>
          {thread.forum} · cited {times(thread.count)} · {engineList(thread.engines)}
          {thread.brandNamed === 0 ? " · answers citing it never name you" : ""}
        </span>
      </div>
      {thread.prompts.length > 0 && <p>For: {thread.prompts.map((prompt) => `“${prompt}”`).join(", ")}</p>}
      {draft && (
        <details className="aiv-winback">
          <summary>Draft reply</summary>
          <p>{draft.reply}</p>
          {draft.checks.length > 0 && (
            <>
              <h4>Check before you post</h4>
              <ol>
                {draft.checks.map((check) => (
                  <li key={check}>{check}</li>
                ))}
              </ol>
            </>
          )}
          <div className="aiv-winback-actions">
            <CopyButton label="Copy reply" value={draft.reply} />
          </div>
        </details>
      )}
    </li>
  );
}

function LostCitation({ row, host }) {
  const instead = row.replacedPages?.length
    ? row.replacedPages
    : (row.replacedBy || []).map((name) => ({ url: `https://${name}`, title: name }));
  const draft = row.draft;
  return (
    <li className="aiv-lost-row">
      <div>
        {row.withinNoise ? <Badge tone="neutral">Within noise</Badge> : <Badge tone="bad">Lost</Badge>}{" "}
        {engineName(row.source)} stopped citing{" "}
        {row.lostPage ? (
          <a href={row.lostPage.url} rel="noopener noreferrer" target="_blank">
            {row.lostPage.title || host}
          </a>
        ) : (
          host
        )}{" "}
        for “{row.prompt}”
      </div>
      {row.withinNoise &&
        (row.methodChange ? (
          <p>
            This answer came from {row.methodChange.to === "app" ? "the app" : "the API"} instead of{" "}
            {row.methodChange.from === "app" ? "the app" : "the API"} last time, so the change can come from that. No
            alert was sent for it.
          </p>
        ) : (
          <p>It was cited in only some asks before, so this can be chance. No alert was sent for it.</p>
        ))}
      {instead.length > 0 && (
        <p>
          Cites instead:{" "}
          {instead.map((page, index) => (
            <span key={page.url}>
              {index > 0 && " · "}
              <a href={page.url} rel="noopener noreferrer" target="_blank">
                {page.title || page.url}
              </a>
            </span>
          ))}
        </p>
      )}
      {draft && (
        <details className="aiv-winback">
          <summary>Draft to win it back</summary>
          <h4>{draft.heading}</h4>
          <p>{draft.answer}</p>
          {draft.steps.length > 0 && (
            <ol>
              {draft.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
          <div className="aiv-winback-actions">
            <CopyButton label="Copy text" value={`${draft.heading}\n\n${draft.answer}`} />
            <CopyButton
              label="Copy FAQ schema"
              value={`<script type="application/ld+json">\n${draft.schema}\n</script>`}
            />
          </div>
        </details>
      )}
    </li>
  );
}

function Section({ title, children, id = undefined }) {
  return (
    <section className="aiv-depth-block" id={id}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export function DepthSections({ summary, host }) {
  const sentiment = summary.sentiment;
  const wrongFacts = summary.wrongFacts || [];
  const objections = summary.objections || [];
  const lost = summary.lostCitations || [];
  const lists = (summary.listPages || []).filter((page) => typeof page.includesYou === "boolean");
  const standing = listStanding(lists);
  const platforms = summary.platforms || [];
  const threads = summary.forumThreads || [];
  const steady = summary.consistency;
  const variants = summary.variants;
  const formats = (summary.formats || []).filter((row) => row.format !== "other");
  if (
    !sentiment &&
    !wrongFacts.length &&
    !objections.length &&
    !lost.length &&
    !lists.length &&
    !platforms.length &&
    !threads.length &&
    !steady &&
    !variants &&
    !formats.length
  )
    return null;
  return (
    <div className="aiv-depth">
      {sentiment && (
        <Section title="How answers talk about you">
          <p className="aiv-tones">
            {TONES.filter((row) => sentiment[row.key] > 0).map((row) => (
              <Badge key={row.key} tone={row.tone}>
                {row.label} {sentiment[row.key]}
              </Badge>
            ))}
          </p>
          {objections.length > 0 && (
            <ul>
              {objections.map((row) => (
                <li key={row.text}>
                  “{row.text}”{" "}
                  <span>
                    {times(row.count)} · {engineList(row.engines)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
      {wrongFacts.length > 0 && (
        <Section title="What answers get wrong">
          <ul>
            {wrongFacts.map((row) => (
              <li key={row.claim}>
                <strong>“{row.claim}”</strong>
                <p>
                  Your site says: {row.fact}{" "}
                  <span>
                    {times(row.count)} · {engineList(row.engines)}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {lost.length > 0 && (
        <Section id={`aiv-lost-${host}`} title="Citations lost since the last check">
          <ul>
            {lost.map((row) => (
              <LostCitation host={host} key={`${row.source}-${row.prompt}`} row={row} />
            ))}
          </ul>
        </Section>
      )}
      {threads.length > 0 && (
        <Section title="Forum threads AI cites">
          <ul>
            {threads.map((thread) => (
              <ForumThread key={thread.url} thread={thread} />
            ))}
          </ul>
        </Section>
      )}
      {lists.length > 0 && standing && (
        <Section title="Your spot on the lists AI cites">
          <p className="aiv-list-standing">
            On {standing.onLists} of {standing.checked} cited list{standing.checked === 1 ? "" : "s"}
            {standing.averageSpot !== null ? <> · average spot #{standing.averageSpot}</> : ""}. Lists with the most of
            your questions behind them come first.
          </p>
          {standing.firstPick && (
            <p className="aiv-list-standing">
              {standing.firstPick.you
                ? `You are first on ${standing.firstPick.lists} of the ${standing.firstPick.of} lists that name a first pick.`
                : `${standing.firstPick.name} is first on ${standing.firstPick.lists} of the ${standing.firstPick.of} lists that name a first pick. AI answers tend to side with what most lists say, so moving up these lists matters more than any one of them.`}
            </p>
          )}
          <ul>
            {lists.map((page) => (
              <li key={page.url}>
                <a href={page.url} rel="noopener noreferrer" target="_blank">
                  {page.title || page.host}
                </a>{" "}
                <span>
                  {page.includesYou ? (
                    page.yourSpot ? (
                      page.spotsNumbered ? (
                        <>you are #{page.yourSpot}</>
                      ) : (
                        <>you are named {ordinal(page.yourSpot)} of the brands you track</>
                      )
                    ) : (
                      "names you, without a ranked spot"
                    )
                  ) : (
                    "leaves you out · added to your link opportunities"
                  )}
                  {leaderText(page)} · cited for {page.questions || page.prompts?.length || 1} question
                  {(page.questions || page.prompts?.length || 1) === 1 ? "" : "s"}, {times(page.count)} · {page.host}
                  {listOwnerText(page) ? <> · {listOwnerText(page)}</> : ""}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {formats.length > 0 && (
        <Section title="Page types the answers cite">
          <ul>
            {formats.slice(0, 6).map((row) => (
              <li key={row.format}>
                {row.label}{" "}
                <span>
                  {row.share}% of citations · {row.own ? <>{row.own} of yours</> : "none of yours"}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {platforms.length > 0 && (
        <Section title="Community and social sources cited">
          <ul>
            {platforms.slice(0, 6).map((row) => (
              <li key={row.platform}>
                <strong>{row.label}</strong> <span>cited {times(row.count)}</span>
                <p>
                  {row.urls.slice(0, 3).map((link, index) => (
                    <span key={link.url}>
                      {index > 0 && " · "}
                      <a href={link.url} rel="noopener noreferrer" target="_blank">
                        {linkText(link, row.label)}
                      </a>
                    </span>
                  ))}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {steady && (
        <Section title="How steady inclusion is">
          <p>
            Across {steady.pairs} {steady.pairs === 1 ? "question" : "questions"} asked more than once per engine, you
            were named in {steady.inclusionRate}% of answers: every time for {steady.always}, some of the time for{" "}
            {steady.sometimes}, never for {steady.never}.
          </p>
        </Section>
      )}
      {variants && (
        <Section title="By persona and place">
          <ul>
            {[...variants.personas, ...variants.places].map((row) => (
              <li key={row.name}>
                {row.name}{" "}
                <span>
                  named in {row.mentionRate}% of {row.answers} {row.answers === 1 ? "answer" : "answers"}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

const money = (value) => `$${Math.round(value).toLocaleString("en-US")}`;
const mentionedText = (value) => (value === true ? "Yes" : value === false ? "No" : "Not checked");

export function CitedSourceValue({ sources = [] }) {
  if (!sources.length) return null;
  return (
    <section aria-labelledby="aiv-cited-title" className="aiv-local aiv-cited">
      <h3 id="aiv-cited-title">Where to get cited, best value first</h3>
      <TableExport
        filename="ai-cited-sources-value"
        label="cited sources by value"
        rows={[
          [
            "Site",
            "Answers",
            "Questions",
            "Engines",
            "Names you",
            "Placement",
            "Cost (USD)",
            "Cost basis",
            "Sells posts",
            "Citations per $100"
          ],
          ...sources.map((row) => [
            row.domain,
            row.answers,
            row.prompts,
            engineList(row.engines),
            mentionedText(row.youMentioned),
            row.cost.label,
            row.cost.costUsd,
            `${row.cost.costSource}: ${row.cost.basis}`,
            (row.sellsPosts || []).join("; "),
            row.valueScore
          ])
        ]}
      />
      <p className="app-card-subtle">
        Sites the answers cite for your questions, cheapest per citation first. Costs are estimates unless the site
        states a price.
      </p>
      <ol aria-label="Cited sites ranked by value for money" className="aiv-cited-list">
        {sources.map((row) => (
          <li key={row.domain}>
            <div className="aiv-cited-head">
              <strong className="aiv-cited-site" title={row.domain}>
                {row.urls?.[0] ? (
                  <a href={row.urls[0]} rel="noopener noreferrer" target="_blank">
                    {row.domain}
                  </a>
                ) : (
                  row.domain
                )}
              </strong>
              <Badge tone="neutral">{row.cost.label}</Badge>
            </div>
            <dl className="aiv-cited-facts">
              <div>
                <dt>Cited in</dt>
                <dd>{`${row.answers} ${row.answers === 1 ? "answer" : "answers"}, ${row.prompts} ${row.prompts === 1 ? "question" : "questions"} · ${engineList(row.engines)}`}</dd>
              </div>
              <div>
                <dt>Names you</dt>
                <dd>{mentionedText(row.youMentioned)}</dd>
              </div>
              <div>
                <dt>Cost</dt>
                <dd>
                  {row.cost.costUsd
                    ? `${money(row.cost.costUsd)} · ${row.cost.costSource === "their page" ? "their price" : "estimate"}`
                    : "Free"}
                </dd>
              </div>
              <div>
                <dt>Citations per $100</dt>
                <dd>{row.valueScore ?? "–"}</dd>
              </div>
              {row.cost.basis && (
                <div className="aiv-cited-basis">
                  <dt>Placement</dt>
                  <dd>{row.cost.basis}</dd>
                </div>
              )}
            </dl>
          </li>
        ))}
      </ol>
    </section>
  );
}

const SOURCE_LABELS = {
  people_also_ask: "People also ask",
  search: "Search Console",
  fan_out: "AI follow-up search",
  forum: "Forum question"
};

function BrandedIdeas({ ideas, onAdd, actionRef }) {
  if (!ideas.length) return null;
  const open = ideas.filter((idea) => idea.source === "objection" && !idea.answered).length;
  return (
    <section aria-label="Questions about your brand">
      <h4>Questions about your brand</h4>
      <p className="app-card-subtle">
        Doubts AI answers raised about you, and uses where they praised you. Track them to see what AI says when buyers
        ask.
        {open > 0 && ` ${open} ${open === 1 ? "doubt has" : "doubts have"} no page on your site answering it yet.`}
      </p>
      <ul className="aiv-ideas" aria-label="Suggested questions about your brand">
        {ideas.map((idea) => (
          <li key={idea.text}>
            <span>
              {idea.text} <small>{idea.source === "objection" ? "Doubt in AI answers" : "Use case"}</small>
              {idea.detail && <small>{idea.detail}</small>}
              {idea.source === "objection" &&
                (idea.answered ? (
                  <small>
                    Answered on{" "}
                    <a href={idea.page.url} rel="noreferrer" target="_blank">
                      {idea.page.title || idea.page.url}
                    </a>
                  </small>
                ) : (
                  <small>No page answers this yet: write one</small>
                ))}
            </span>
            <button className="text-button" onClick={() => onAdd(idea.text)} ref={actionRef(idea.text)} type="button">
              Add
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PromptIdeas({ id, onAdd, chosen }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="text-button" onClick={() => setOpen(true)} type="button">
        Suggest questions
      </button>
    );
  return (
    <Revealed label="Suggested questions">
      <IdeaList chosen={chosen} id={id} onAdd={onAdd} />
    </Revealed>
  );
}

function IdeaList({ id, onAdd, chosen }) {
  const query = useQuery({
    queryKey: queryKeys.aiVisibilityIdeas(id),
    queryFn: () => fetchAiVisibilityIdeas(id)
  });
  const ideaTexts = (query.data?.ideas || [])
    .filter((idea) => !chosen.has(idea.text.toLowerCase()))
    .slice(0, 10)
    .map((idea) => idea.text);
  const volumes = useMutation({ mutationFn: () => fetchAiPromptVolumes(id, ideaTexts) });
  const volumeOf = new Map((volumes.data?.volumes || []).map((row) => [row.prompt.toLowerCase(), row.aiSearchVolume]));
  const box = useRef(null);
  const removal = useRemovalFocus(
    [...(query.data?.branded || []), ...(query.data?.ideas || [])]
      .map((idea) => idea.text)
      .filter((text) => !chosen.has(text.toLowerCase())),
    box
  );
  if (query.isPending) return <SkeletonRows rows={2} label="Finding questions" />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
  const add = (text) => {
    removal.removing(text);
    onAdd(text);
  };
  const ideas = query.data.ideas.filter((idea) => !chosen.has(idea.text.toLowerCase()));
  const branded = (query.data.branded || []).filter((idea) => !chosen.has(idea.text.toLowerCase())).slice(0, 10);
  if (!ideas.length && !branded.length)
    return (
      <div className="revealed" ref={box} tabIndex={-1}>
        <p className="app-card-subtle">No new questions found. Run an audit with Search Console connected for more.</p>
      </div>
    );
  const shown = ideas.slice(0, 10);
  return (
    <div className="revealed" ref={box} tabIndex={-1}>
      <BrandedIdeas actionRef={removal.actionRef} ideas={branded} onAdd={add} />
      {shown.length > 0 && !volumes.data && (
        <BusyButton className="text-button" disabled={volumes.isPending} onClick={() => volumes.mutate()} type="button">
          {volumes.isPending ? "Loading…" : "Show how often people ask AI (about a cent each)"}
        </BusyButton>
      )}
      {volumes.error && <LoadError error={volumes.error} onRetry={() => volumes.mutateAsync()} />}
      {shown.length > 0 && branded.length > 0 && <h4>Questions people ask</h4>}
      {shown.length > 0 && (
        <ul
          aria-label="Suggested questions"
          className="aiv-ideas"
          ref={volumes.data ? focusIfLost : undefined}
          tabIndex={-1}
        >
          {shown.map((idea) => (
            <li key={idea.text}>
              <span>
                {idea.text} <small>{SOURCE_LABELS[idea.source] || idea.source}</small>
                {volumes.data && (
                  <small>
                    {volumeOf.get(idea.text.toLowerCase()) == null
                      ? "No AI search data"
                      : `${Number(volumeOf.get(idea.text.toLowerCase())).toLocaleString("en")} ${Number(volumeOf.get(idea.text.toLowerCase())) === 1 ? "AI search" : "AI searches"} a month`}
                  </small>
                )}
              </span>
              <button
                className="text-button"
                onClick={() => add(idea.text)}
                ref={removal.actionRef(idea.text)}
                type="button"
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown.some((idea) => idea.source === "search") && (
        <p className="app-card-subtle">
          Questions marked Search Console come from your own searches. Adding one sends it to the AI engines you track,
          including the ChatGPT and Gemini apps, whose terms can let them learn from questions.
        </p>
      )}
    </div>
  );
}

const dayState = (day) => (!day ? "none" : day.cited ? "cited" : day.named ? "named" : "missed");
const dayLabel = (day, at) =>
  `${formatDate(at)}: ${
    !day
      ? "not checked"
      : day.named
        ? `named by ${day.named} of ${day.engines} ${day.engines === 1 ? "engine" : "engines"}${day.cited ? ", your site cited" : ""}`
        : "not named"
  }`;

export function DailyTop({ daily, host }) {
  if (!daily) return null;
  const today = daily.days.at(-1);
  return (
    <section className="aiv-daily" aria-label="Top questions checked daily">
      <h3>Top questions, checked daily</h3>
      <p className="app-card-subtle">
        Last checked {formatDate(daily.lastAt)}. Named in {today.mentionRate}% of answers, your site cited in{" "}
        {today.citationRate}%.
      </p>
      <ul>
        {daily.questions.map((row) => (
          <li key={row.prompt}>
            <span>{row.prompt}</span>
            <span
              className="aiv-days"
              role="img"
              aria-label={row.days.map((day, index) => dayLabel(day, daily.days[index].at)).join("; ")}
            >
              {row.days.map((day, index) => (
                <span
                  className="aiv-day"
                  data-state={dayState(day)}
                  key={daily.days[index].at}
                  title={dayLabel(day, daily.days[index].at)}
                />
              ))}
            </span>
          </li>
        ))}
      </ul>
      {daily.lost.length > 0 && (
        <ul className="aiv-lost" aria-label="Citations lost since the last check">
          {daily.lost.slice(0, 5).map((row) => (
            <LostCitation host={host} key={`${row.source}-${row.prompt}`} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

const VERDICTS = {
  rank_not_ai: { label: "Ranks, but AI skips you", tone: "warn" },
  ai_not_rank: { label: "AI names you, Google doesn't rank you", tone: "warn" },
  both: { label: "Strong in both", tone: "good" },
  neither: { label: "Weak in both", tone: "bad" },
  no_questions: { label: "No AI question yet", tone: "neutral" }
};

export function TopicCompare({ id }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="text-button" onClick={() => setOpen(true)} type="button">
        Compare with Google rank by topic
      </button>
    );
  return (
    <Revealed label="Google rank and AI answers, by topic">
      <TopicResults id={id} />
    </Revealed>
  );
}

function TopicResults({ id }) {
  const query = useQuery({
    queryKey: queryKeys.aiVisibilityTopics(id),
    queryFn: () => fetchAiVisibilityTopics(id)
  });
  if (query.isPending) return <SkeletonRows rows={3} label="Comparing topics" />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
  const data = query.data;
  if (!data.ranked)
    return (
      <p className="app-card-subtle">
        Turn on rank tracking for this site to compare Google rank with AI answers by topic.
      </p>
    );
  if (!data.topics.length)
    return (
      <p className="app-card-subtle">
        Group your tracked keywords (Rank tracking, Groups) to compare them with AI answers by topic.
      </p>
    );
  return (
    <section className="aiv-depth-block aiv-topics">
      <h3>Google rank and AI answers, by topic</h3>
      <p className="app-card-subtle">
        {data.source === "group" ? "Topics are your keyword groups." : "Topics are keywords that share Google results."}{" "}
        AI questions are matched to the topic whose keywords they use.
      </p>
      <div className="aiv-table-wrap">
        <table className="log-bots aiv-grid">
          <thead>
            <tr>
              <th scope="col">Topic</th>
              <th scope="col">Google top 10</th>
              <th scope="col">AI Overviews cite you</th>
              <th scope="col">AI answers name you</th>
              <th scope="col">Read</th>
            </tr>
          </thead>
          <tbody>
            {data.topics.map((row) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td>
                  {row.google.top10} of {row.google.keywords}
                  {row.google.averagePosition && <small> · avg #{row.google.averagePosition}</small>}
                </td>
                <td>
                  {row.google.overviews ? (
                    <>
                      {row.google.overviewCited} of {row.google.overviews}
                    </>
                  ) : (
                    "–"
                  )}
                </td>
                <td title={row.ai?.questions.join("\n")}>
                  {row.ai ? (
                    <>
                      {row.ai.mentionRate}% of {row.ai.answers}
                    </>
                  ) : (
                    "–"
                  )}
                  {row.ai && <small> · cited {row.ai.citationRate}%</small>}
                </td>
                <td>
                  <Badge tone={VERDICTS[row.verdict].tone}>{VERDICTS[row.verdict].label}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.unmatched.length > 0 && (
        <p className="app-card-subtle">
          {data.unmatched.length === 1
            ? "1 tracked question matches no topic."
            : `${data.unmatched.length} tracked questions match no topic.`}
        </p>
      )}
    </section>
  );
}

const CLAIM_TONES = { only_you: "bad", thin: "warn", backed: "good" };
const PITCH_KINDS = { list: "list page", review: "review site", editorial: "article" };

function ConsensusClaim({ claim }) {
  return (
    <li>
      <Badge tone={CLAIM_TONES[claim.status]}>{claim.label}</Badge> “{claim.text}”
      {claim.backers.length > 0 && (
        <p>
          Backed by{" "}
          {claim.backers.map((row, index) => (
            <span key={row.domain}>
              {index > 0 && ", "}
              {row.url ? (
                <a href={row.url} rel="noopener noreferrer" target="_blank">
                  {row.domain}
                </a>
              ) : (
                row.domain
              )}
            </span>
          ))}
        </p>
      )}
      {claim.ai.ownOnly > 0 && (
        <p>
          AI repeats this {times(claim.ai.ownOnly)} but cites only your site ({engineList(claim.ai.engines)}).
        </p>
      )}
      {claim.pitch.length > 0 && (
        <>
          <p>Ask these sites to cover it. AI already cites them for related questions:</p>
          <ul>
            {claim.pitch.map((row) => (
              <li key={row.domain}>
                <a href={row.url} rel="noopener noreferrer" target="_blank">
                  {row.domain}
                </a>{" "}
                <span>
                  {PITCH_KINDS[row.kind]} · cited {times(row.cited)}
                  {row.prompts[0] ? <> · for “{row.prompts[0]}”</> : ""}
                  {row.linksToYou ? " · already links to you" : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

export function ConsensusCheck({ id }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button className="text-button" onClick={() => setOpen(true)} type="button">
        Do other sites back up what you say?
      </button>
    );
  return (
    <Revealed label="Do other sites back up what you say?">
      <ConsensusResults id={id} />
    </Revealed>
  );
}

function ConsensusResults({ id }) {
  const query = useQuery({
    queryKey: queryKeys.aiConsensus(id),
    queryFn: () => fetchAiConsensus(id)
  });
  if (query.isPending) return <SkeletonRows rows={3} label="Checking your claims" />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
  const data = query.data;
  if (!data.hasReport)
    return <p className="app-card-subtle">Run a report on this site first so we can read what it says about itself.</p>;
  if (!data.claims.length)
    return (
      <p className="app-card-subtle">
        We didn’t find clear claims on your main pages, like who you’re for, prices, awards or what you’re best at.
      </p>
    );
  return (
    <section className="aiv-depth aiv-depth-block aiv-consensus">
      <h3>Do other sites back up what you say?</h3>
      <p>
        AI answers repeat what many sites agree on. {data.counts.onlyYou} of {data.counts.claims}{" "}
        {forCount(data.counts.claims, "claim appears", "claims appear")} only on your site.
        {data.checkedAt ? <> Checked against AI answers from {formatDate(data.checkedAt)}.</> : " No AI check yet."}
      </p>
      <ul>
        {data.claims.map((claim) => (
          <ConsensusClaim claim={claim} key={claim.text} />
        ))}
      </ul>
    </section>
  );
}
