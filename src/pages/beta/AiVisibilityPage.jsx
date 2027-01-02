import { Unseen } from "../../components/Unseen.jsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MenuButton } from "../../components/MenuButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { sitePrompts } from "../../../shared/ai-visibility-local.js";
import { Fragment, lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { Icon } from "../../components/Icon.jsx";
import { SidePanel } from "../../components/SidePanel.jsx";
import { queryKeys } from "../../lib/queries.js";
import { storageGet, storageSet } from "../../storage.js";
import { Link } from "../../lib/router.jsx";
import { useArrivalHeading } from "../../lib/use-arrival-heading.js";
import { useUrlState } from "../../lib/use-url-state.js";
import {
  addAiVisibilitySite,
  fetchAiVisibility,
  fetchAiVisibilitySite,
  removeAiVisibilitySite,
  runAiVisibilitySite,
  updateAiVisibilitySite
} from "../../lib/requests.js";
import { PROVIDER_LABELS, enginesForSite } from "../../../shared/ai-visibility.js";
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
import { GhostView } from "../../components/GhostView.jsx";
import DataAllowanceMeter from "../../components/DataAllowanceMeter.jsx";
import { PromptTags, QuestionTypes, SegmentedMetrics } from "./AiPromptSegments.jsx";
import { savedTagChoices, withTagChoices } from "../../../shared/ai-prompt-tags.js";
import { brandNameRisk } from "../../../shared/brand-name-risk.js";
import { TableExport } from "../../components/TableExport.jsx";
import { countryName } from "../../lib/countries.js";
import { CodingAgentPanel } from "./CodingAgentPanel.jsx";
import { AiFollowUps } from "./AiFollowUps.jsx";
import { Card, Columns, EmptyState, EmptyVisual, Panel, SectionHead } from "../../components/look/Look.jsx";
import { TrendLine } from "../../components/look/TrendLine.jsx";
import { InlineNotice, StaleNotice } from "../../components/look/RefreshStateNew.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { longDate, shortDate as lookDate } from "../../lib/look-date.js";
import {
  silentEngines,
  answerCounts,
  cellCounts,
  dotState,
  rowMissed,
  trimmedRunText
} from "../../lib/ai-visibility-counts.js";
import "./ai-visibility-page.css";
import Sentence from "../../components/Sentence.jsx";
import { HostName } from "../../components/look/HostName.jsx";
import { NotesToQuestions, QuestionMix } from "./AiQuestionMix.jsx";
import { allowanceCoverage, siteMonthlyCost } from "../../../shared/ai-visibility-allowance.js";
import { useSelectedTabFocus } from "../../lib/use-selected-tab-focus.js";
import { useFocusRequest } from "../../lib/use-focus-result.js";
import { focusInPlace } from "../../lib/focus-in-place.js";
import { afterOverlayLeaves } from "../../lib/overlay-history.js";
import { toast } from "../../lib/toast.js";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { heldAt, rememberedHeights, useRememberedHeight } from "../../lib/remembered-height.js";
import { forCount } from "../../../shared/for-count.js";
import { settleField } from "../../lib/settle-field.js";
import { aiShape, aiShapeKey } from "../../lib/ai-visibility-shape.js";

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

const listText = (items) => new Intl.ListFormat("en", { type: "conjunction" }).format(items);
const shortDate = (value) => new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(new Date(value));
const ROWS_SHOWN = 8;
const CHECK_POLL_MS = 5000;
const SITE_TOPIC = "ai-visibility-site";
const mentionTotal = (rows) => (rows || []).reduce((sum, row) => sum + (Number(row.mentions) || 0), 0);
const shareText = (row, total) => (total ? `${row.share}%` : "–");

const INSIGHTS = {
  scores: "Branded and unbranded scores, the trend over time and what moved",
  competitors: "Share of voice and how strongly answers recommend each brand",
  sources: "The sites answers quote, which are worth pitching, and who backs your claims",
  next: "The pages to publish and the listings to win",
  followups: "Questions engines suggest after answering, to track next",
  changes: "Whether a change on your site moved the answers",
  demand: "How often people ask AI about your topics",
  answers: "Read every answer in full and download them"
};

const VIEWS = {
  insights: "Insights",
  scores: "Scores and trend",
  competitors: "Competitors",
  sources: "Sources AI cites",
  next: "What to do next",
  followups: "Questions AI suggests next",
  changes: "Did a change move AI answers?",
  demand: "AI search demand",
  answers: "Every answer",
  settings: "Questions and settings",
  add: "Track another site"
};

const DRAWER_FILTERS = ["branding", "intent", "trend"];
const SITE_PARAMS = ["view", "questions", ...DRAWER_FILTERS];

/** @returns the asks the single-run note offered when this page was last drawn here: 0 for no note; before the first
 *   look, the note with its button, as most plans draw it */
const rememberedAsk = () => Number(storageGet(`${aiShapeKey()}:ask`, "local") || 2);

const heightsKey = () => `${aiShapeKey()}:heights`;

const bar = (width, className = "") => (
  <span className={`nl-loading-bar ${className}`.trim()} style={width ? { width } : undefined} />
);

/** @typedef {{ host: string, count: number, asked: string, every: string, status: string, lastAsked: string, paused: boolean }} Lede */

/** @param {{ line: Lede }} props */
const SiteLede = ({ line }) => (
  <>
    {line.host && (
      <>
        <span className="aiv-lede-host" title={line.host}>
          {line.host}
        </span>
        <span className="aiv-lede-sep">{" · "}</span>
      </>
    )}
    {line.count === 1
      ? `1 question asked to ${line.asked} ${line.every}`
      : `${line.count} questions asked to ${line.asked} ${line.every}`}
    <span className="aiv-lede-sep">{" · "}</span>
    <span className="aiv-lede-status">
      {line.status}
      {line.lastAsked && ` · The last check asked ${line.lastAsked}`}
      {line.paused && " · Paused"}
    </span>
  </>
);

/** @type {Lede} */
const UNSEEN_LEDE = {
  host: "your-site.example",
  count: 20,
  asked: "ChatGPT and Perplexity",
  every: "every week",
  status: "Last checked 26 December 2026",
  lastAsked: "",
  paused: false
};

/** @returns {Lede} the header line as it was last drawn here, so its stand-in wraps onto the same number of lines */
const rememberedLede = () => {
  try {
    return JSON.parse(storageGet(`${aiShapeKey()}:lede`, "local")) || UNSEEN_LEDE;
  } catch {
    return UNSEEN_LEDE;
  }
};

const headLoading = (shape) =>
  shape === "sites" ? (
    <span aria-hidden="true" className="aiv-nl-loading-lede">
      <SiteLede line={rememberedLede()} />
    </span>
  ) : (
    <span aria-hidden="true" className="aiv-nl-loading-lede">
      {firstSiteLede([])}
    </span>
  );

/** @description Holds the places of the header's "more" menu and primary button. */
const HeadActionsLoading = () => (
  <>
    {bar("", "aiv-nl-loading-menu")}
    {bar("", "aiv-nl-loading-primary")}
  </>
);

/** @description The cold-load placeholder while it isn't known whether the account tracks a site: it claims neither the first-use page nor the dashboard. */
const AiUnknownLoading = () => (
  <div aria-busy="true" aria-label="Loading AI visibility" className="aiv-nl-loading" role="status">
    <div aria-hidden="true" className="aiv-nl-loading-unknown">
      {bar("", "aiv-nl-loading-art")}
      {bar("220px", "aiv-nl-loading-title")}
      {bar("min(100%, 440px)")}
      {bar("min(100%, 440px)", "aiv-nl-loading-field")}
    </div>
  </div>
);

const LOADING_SHAPES = { sites: AiLoading, first: AiFirstLoading, locked: AiLockedLoading };

/** @returns {keyof typeof LOADING_SHAPES | ""} what this browser last drew here, else what the session says the account
 *   tracks; "" while neither is known */
function useLoadingShape() {
  const [remembered] = useState(() => storageGet(aiShapeKey(), "local"));
  const session = useQuery({ queryKey: queryKeys.session, enabled: false });
  return aiShape(remembered, session.data);
}

/** @description The cold-load placeholder for the first-use page: the page's own drawing and form, unseen. */
function AiFirstLoading() {
  return (
    <div className="aiv-nl-loading">
      <GhostView label="Loading AI visibility">
        <TrackFirstSite limit={10} ready />
      </GhostView>
    </div>
  );
}

/** @description The cold-load placeholder for a plan without AI visibility: the upsell card itself, unseen. */
function AiLockedLoading() {
  return (
    <div className="aiv-nl-loading">
      <GhostView label="Loading AI visibility">
        <LockedUpsell />
      </GhostView>
    </div>
  );
}

/** @description The "Named in AI answers" figure, one layout for the loaded card and its placeholder. The line about
 * the engines' answers is always there, so the card is as tall whether or not one stayed silent.
 * @param {{ label: import("react").ReactNode, rate: import("react").ReactNode, trend?: import("react").ReactNode, detail: import("react").ReactNode, coverage: import("react").ReactNode }} props */
const NamedFigure = ({ label, rate, trend = null, detail, coverage }) => (
  <div className="aiv-nl-figure">
    <span className="nl-figure-label">{label}</span>
    <span className="aiv-nl-rate">
      <strong>{rate}</strong>
      {trend}
      <span>{detail}</span>
    </span>
    <span className="nl-caption">{coverage}</span>
  </div>
);

/** @description The "Who gets named" section, one layout for the loaded card and its placeholder. On a phone room, the
 * body not drawn, is laid unseen under the drawn one, so the section is as tall whichever of the two arrives.
 * @param {{ title: import("react").ReactNode, action: import("react").ReactNode, room: import("react").ReactNode, children: import("react").ReactNode }} props */
const NamedSection = ({ title, action, room, children }) => (
  <div className="aiv-nl-named">
    <div className="nl-card-head">
      {title}
      {action}
    </div>
    <div className="aiv-nl-named-body">
      {children}
      <div aria-hidden="true" className="aiv-nl-named-room" inert>
        {room}
      </div>
    </div>
  </div>
);

const SHARES_NOTE = "Each brand’s share of all brand mentions in these answers.";
const NO_BRAND_TITLE = "No brand named yet";
const NO_BRAND_TEXT = "When an answer names you or a competitor, each brand’s share of the mentions shows here.";
const SEE_NEXT = "See what to do";
const TYPICAL_BRANDS = ["Your brand (you)", "Rival one", "Rival two"];

/** @description The typical words of a placeholder.
 * @param {string} words */
const unseen = (words) => <Unseen>{words}</Unseen>;

const TypicalShares = () => (
  <>
    <p className="nl-caption">{unseen(SHARES_NOTE)}</p>
    <ul>
      {TYPICAL_BRANDS.map((name) => (
        <li key={name}>
          <span className="aiv-nl-brand">{unseen(name)}</span>
          <span />
          <span className="aiv-nl-share">{unseen("00%")}</span>
        </li>
      ))}
    </ul>
  </>
);

/** @param {{ word?: (words: string) => import("react").ReactNode, action?: import("react").ReactNode }} props */
const NoBrand = ({ word = (words) => words, action = null }) => (
  <EmptyState
    action={action}
    text={word(NO_BRAND_TEXT)}
    title={word(NO_BRAND_TITLE)}
    visual={<EmptyVisual kind="bars" />}
  />
);

/** @description The empty state's words in its own layout, unseen. */
const UnnamedRoom = () => (
  <NoBrand action={<span className="text-button aiv-nl-link">{unseen(SEE_NEXT)}</span>} word={unseen} />
);

/** @description "Who gets named" for a site whose latest answers name no one but its own brand: what is missing, and for
 * a site with no competitors the way to add them.
 * @param {{ tracked: boolean, onAdd: () => void }} props */
const NoRivals = ({ tracked, onAdd }) => (
  <EmptyState
    action={
      tracked ? null : (
        <button className="text-button aiv-nl-link" onClick={onAdd} type="button">
          Add competitors
        </button>
      )
    }
    text={
      tracked
        ? "Their share of the mentions shows here next to yours."
        : "Add them to see each brand’s share of the mentions."
    }
    title={tracked ? "Competitors show after the next check" : "No competitors yet"}
    visual={<EmptyVisual kind="bars" />}
  />
);

/** @description The two summary cards with typical words unseen, in the drawn cards' own boxes, so they are as tall as
 * those cards at any width before this browser has measured them.
 * @param {{ heights: Record<string, number> }} props */
const SummaryLoading = ({ heights }) => (
  <div className="nl-cols nl-unseen" inert>
    <div className="nl-cols-main">
      <div className="nl-card aiv-nl-loading-card" style={heldAt(heights.named)}>
        <NamedFigure
          coverage={<Unseen>Every engine answered this check.</Unseen>}
          detail={<Unseen>00 of 00 answers</Unseen>}
          label={<Unseen>Named in AI answers</Unseen>}
          rate={<Unseen>00%</Unseen>}
        />
        <NamedSection
          action={
            <span className="text-button aiv-nl-link">
              <Unseen>Competitors</Unseen>
            </span>
          }
          room={storageGet(`${aiShapeKey()}:named`, "local") === "none" ? <TypicalShares /> : <UnnamedRoom />}
          title={
            <div className="nl-card-title">
              <Unseen>Who gets named</Unseen>
            </div>
          }
        >
          {storageGet(`${aiShapeKey()}:named`, "local") === "none" ? <UnnamedRoom /> : <TypicalShares />}
        </NamedSection>
      </div>
    </div>
    <div className="nl-side">
      <div className="nl-card aiv-nl-side-card aiv-nl-loading-card" style={heldAt(heights.side)}>
        <div className="aiv-nl-side-part">
          <div className="nl-card-title">
            <Unseen>Cited as a source</Unseen>
          </div>
          <p className="aiv-nl-side-text">
            <Unseen>00 of 00 answers link to your-site.example.</Unseen>
          </p>
        </div>
        <div className="aiv-nl-side-part">
          <div className="nl-card-title">
            <Unseen>Next step</Unseen>
          </div>
          <p className="aiv-nl-side-text">
            <Unseen>Answer “Which company makes the best product for a small business?” on your site</Unseen>
          </p>
          <span className="text-button aiv-nl-link">
            <Unseen>See what to do</Unseen>
          </span>
        </div>
      </div>
    </div>
  </div>
);

/** @description The cold-load placeholder in the new look: the summary cards and the Questions table in the places the loaded page puts them, so nothing jumps when the data lands. */
function AiLoading() {
  const ask = rememberedAsk();
  const heights = rememberedHeights(heightsKey());
  return (
    <div aria-busy="true" aria-label="Loading AI visibility" className="aiv-nl-loading" role="status">
      <div aria-hidden="true">
        {ask > 0 && (
          <div className="nl-ghost-block" inert>
            <SingleRunNote onOpen={() => {}} repeatLimit={ask} site={{ repeats: 1 }} />
          </div>
        )}
        <SummaryLoading heights={heights} />
        <div className="aiv-nl-loading-questions">
          {bar("120px", "aiv-nl-loading-title")}
          {[62, 54, 70, 48, 58].map((width) => (
            <div className="aiv-nl-loading-row" key={width}>
              {bar(`${width}%`)}
              {bar("10px", "aiv-nl-loading-dot")}
              {bar("10px", "aiv-nl-loading-dot")}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AiVisibilityPage() {
  const query = useQuery({
    queryKey: queryKeys.aiVisibility,
    queryFn: fetchAiVisibility,
    refetchInterval: (state) =>
      state.state.data?.sites.some((row) => row.queued || row.running || row.dailyRunning) ? CHECK_POLL_MS : false
  });
  const newLook = useNewLook();
  const data = query.data;
  const hosts = data?.sites.map((row) => row.host) || [];
  const [siteHost, setSite] = useUrlState("site", hosts[0] || "", { push: true, resets: SITE_PARAMS, values: hosts });
  const [view, setView] = useUrlState("view", "", {
    resets: DRAWER_FILTERS,
    values: Object.keys(VIEWS)
  });
  const [askedSite, replaceSite] = useUrlState("site", "", { resets: SITE_PARAMS });
  const gone = Boolean(data) && !query.isFetching && Boolean(askedSite) && !hosts.includes(askedSite);
  useEffect(() => {
    if (gone) replaceSite("");
  });
  const shape = useLoadingShape();
  const Loading = LOADING_SHAPES[shape] || AiUnknownLoading;
  useEffect(() => {
    if (!data) return;
    const found = data.sites.length ? "sites" : "first";
    storageSet(aiShapeKey(), data.plan.included ? found : "locked", "local");
  }, [data]);
  const engines = (data?.engines || []).filter((engine) => engine.on);
  const shownSite = data?.sites.find((row) => row.host === siteHost) || data?.sites[0];
  const ask = shownSite?.latest?.summary && (shownSite.repeats || 1) <= 1 ? data.plan?.repeatLimit || 1 : 0;
  const checked = Boolean(shownSite?.latest?.summary);
  const shownId = data?.plan.included ? shownSite?.id || "" : undefined;
  const [shown, setShown] = useState({ id: shownId, changes: 0 });
  if (shownId !== undefined && shown.id !== shownId)
    setShown({ id: shownId, changes: shown.id === undefined ? 0 : shown.changes + 1 });
  const shownShares = shownSite?.latest?.summary?.shareOfVoice;
  const named = (shownShares?.length || 0) > 1 && mentionTotal(shownShares) ? "shares" : "none";
  useEffect(() => {
    if (!checked) return;
    storageSet(`${aiShapeKey()}:ask`, String(ask), "local");
    storageSet(`${aiShapeKey()}:named`, named, "local");
  }, [checked, ask, named]);
  if (!data)
    return (
      <div className={`app-page nl-page aiv-page aiv-nl${shape === "first" || !shape ? " aiv-first" : ""}`}>
        <Head
          actions={newLook && query.isPending && shape === "sites" ? <HeadActionsLoading /> : null}
          description={newLook && query.isPending && shape !== "locked" ? headLoading(shape) : null}
          title="AI visibility"
        />
        {query.isPending && (newLook ? <Loading /> : <SkeletonRows rows={3} label="Loading AI visibility" />)}
        {query.isError && <LoadError error={query.error} onRetry={() => query.refetch()} what="AI visibility" />}
      </div>
    );
  if (!data.plan.included) return <Locked newLook={newLook} />;
  if (!data.sites.length)
    return <FirstSite engines={engines} focusRequest={shown.changes} limit={data.plan.siteLimit} ready={data.ready} />;
  const site = data.sites.find((row) => row.host === siteHost) || data.sites[0];
  return (
    <SiteView
      data={data}
      engines={engines}
      focusRequest={shown.changes}
      key={site.id}
      onSite={setSite}
      onRetry={() => query.refetch()}
      onView={setView}
      site={site}
      sites={data.sites}
      staleAt={query.isRefetchError ? query.dataUpdatedAt : 0}
      view={view}
    />
  );
}

/** @param {{ title: import("react").ReactNode, description?: import("react").ReactNode, actions?: import("react").ReactNode, children?: import("react").ReactNode, focusRequest?: number, current?: { current: HTMLElement | null } }} props
 *   focusRequest counts the times the shown site changed; each one focuses current, else the heading */
function Head({ title, description = null, actions = null, children = null, focusRequest = 0, current = undefined }) {
  const heading = useArrivalHeading();
  useFocusRequest(focusRequest, () => focusInPlace(current?.current || heading.current, { reveal: false }));
  return (
    <header className="aiv-head">
      <div className="aiv-head-text">
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {description && <p>{description}</p>}
        {children}
      </div>
      {actions && <div className="aiv-head-actions">{actions}</div>}
    </header>
  );
}

/** @param {{ newLook: boolean }} props */
const Locked = ({ newLook }) => (
  <div className="app-page nl-page aiv-page aiv-nl">
    <Head title="AI visibility" />
    {newLook ? (
      <LockedUpsell />
    ) : (
      <section className="aiv-blank aiv-locked" aria-labelledby="aiv-locked">
        <h2 id="aiv-locked">See what AI answers say about you</h2>
        <p>
          Every week we ask the answer engines the questions your buyers ask, then show how often you are named, how
          often a competitor is named instead, and which sites they quote. Included with the Pro and Agency Workspace
          plans.
        </p>
        <Link className="app-button" to="/beta/billing">
          See plans
        </Link>
      </section>
    )}
  </div>
);

const LockedUpsell = () => (
  <EmptyState
    action={
      <Link className="app-button" to="/beta/billing">
        See plans
      </Link>
    }
    art="answers"
    size="page"
    text="Every week we ask the answer engines your buyers’ questions and show how often you, or a competitor instead, are named, on the Pro and Agency Workspace plans."
    title="See what AI answers say about you"
  />
);

const engineNames = (engines) =>
  listText(
    engines
      .filter((engine) => !engine.optIn)
      .map((engine) => PROVIDER_LABELS[engine.key])
      .filter(Boolean)
  );

const firstSiteTitle = (
  <>
    Track a site <HelpLink article="ai-visibility" label="AI visibility" />
  </>
);
const firstSiteAbout = (limit) =>
  `We write the questions from your latest audit, and your plan tracks up to ${limit} ${forCount(limit, "site", "sites")}.`;
const CHECKS_WAITING = "Checks are not switched on yet. The first one runs as soon as they are.";

/** @param {{ limit: number, ready: boolean }} props */
function TrackFirstSite({ limit, ready }) {
  const about = firstSiteAbout(limit);
  return (
    <EmptyState
      action={<AddSiteForm />}
      art="answers"
      size="page"
      text={ready ? about : `${about} ${CHECKS_WAITING}`}
      title={firstSiteTitle}
    />
  );
}

const firstSiteLede = (engines) =>
  `See how often ${engineNames(engines) || "AI answer engines"} name your brand when buyers ask about what you sell.`;

function FirstSite({ engines, limit, ready, focusRequest }) {
  const newLook = useNewLook();
  return (
    <div className="app-page nl-page aiv-page aiv-nl aiv-first">
      <Head title="AI visibility" description={firstSiteLede(engines)} focusRequest={focusRequest} />
      {newLook ? (
        <TrackFirstSite limit={limit} ready={ready} />
      ) : (
        <section className="aiv-blank aiv-start" aria-labelledby="aiv-add">
          <h2 id="aiv-add">{firstSiteTitle}</h2>
          <p>{firstSiteAbout(limit)}</p>
          {!ready && <p className="app-card-subtle">{CHECKS_WAITING}</p>}
          <AddSiteForm />
        </section>
      )}
    </div>
  );
}

/** @param {{ full?: boolean, onAdded?: (host: string) => void }} props */
function AddSiteForm({ full = false, onAdded = () => {} }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [competitors, setCompetitors] = useState("");
  const [focus, setFocus] = useState("");
  const add = useMutation({
    mutationFn: addAiVisibilitySite,
    onMutate: () => ({ url, competitors, focus }),
    onSuccess: async (result, _variables, sent) => {
      settleField(setUrl, sent.url, "");
      settleField(setCompetitors, sent.competitors, "");
      settleField(setFocus, sent.focus, "");
      await queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
      const { host, queued } = /** @type {{ site: { host: string, queued?: boolean } }} */ (result).site;
      toast(queued ? `${host} added. The first check is queued.` : `${host} added.`, { topic: SITE_TOPIC });
      onAdded(host);
    },
    onError: (error) => {
      if (isFieldError(error)) checks.setError("aiv-url", error.message);
    }
  });
  const checks = useFieldErrors();
  const submit = (event) => {
    event.preventDefault();
    add.mutate({
      url,
      ...(competitors.trim() ? { competitors: competitorsFromText(competitors) } : {}),
      ...(focus.trim() ? { focus: focus.trim() } : {})
    });
  };
  return (
    <form {...checks.formProps} className="aiv-form" onSubmit={checks.guard(submit)}>
      <label htmlFor="aiv-url">Your site</label>
      <input
        {...checks.fieldProps("aiv-url", "Your site")}
        autoCapitalize="none"
        inputMode="url"
        onChange={(event) => setUrl(event.target.value)}
        placeholder="example.com"
        required
        spellCheck={false}
        value={url}
      />
      {checks.errorFor("aiv-url")}
      <label htmlFor="aiv-competitors">Competitors (optional, comma separated)</label>
      <input
        autoCapitalize="none"
        id="aiv-competitors"
        onChange={(event) => setCompetitors(event.target.value)}
        placeholder="rival.com, other.io"
        spellCheck={false}
        value={competitors}
      />
      <label htmlFor="aiv-focus">Focus topic (optional)</label>
      <input
        aria-describedby="aiv-focus-hint"
        id="aiv-focus"
        maxLength={60}
        onChange={(event) => setFocus(event.target.value)}
        placeholder="standing desks"
        value={focus}
      />
      <p className="aiv-form-hint" id="aiv-focus-hint">
        Questions about one product or service tell you more than questions about everything. Leave empty to cover the
        whole site.
      </p>
      <BusyButton className="app-button" disabled={add.isPending || full} type="submit">
        {full ? "Site limit reached" : add.isPending ? "Adding…" : "Start tracking"}
      </BusyButton>
      {add.error && !isFieldError(add.error) && <StatusMessage tone="error">{add.error.message}</StatusMessage>}
    </form>
  );
}

/** @param {number} questions @param {number} rivals @returns {string} what a site with no check yet tracks */
function trackingText(questions, rivals) {
  if (questions === 1) {
    if (!rivals) return "Tracking 1 question, with no competitors yet.";
    return rivals === 1
      ? "Tracking 1 question against 1 competitor."
      : `Tracking 1 question against ${rivals} competitors.`;
  }
  if (!rivals) return `Tracking ${questions} ${forCount(questions, "question", "questions")}, with no competitors yet.`;
  return rivals === 1
    ? `Tracking ${questions} ${forCount(questions, "question", "questions")} against 1 competitor.`
    : `Tracking ${questions} ${forCount(questions, "question", "questions")} against ${rivals} competitors.`;
}

/** @param {any} site @param {boolean} ready @returns {{ title: import("react").ReactNode, text: string }} why a site has no results yet */
function waitingWords(site, ready) {
  const name = [<HostName host={site.host} key="host" />];
  const tracking = trackingText(sitePrompts(site).prompts.length, site.competitors.length);
  const later = "Who gets named shows here after the first check.";
  if (site.running || site.dailyRunning)
    return {
      title: <Sentence text="Checking {0} now" values={name} />,
      text: "Who gets named shows here when the check finishes."
    };
  if (!ready)
    return {
      title: <Sentence text="Waiting for the first check of {0}" values={name} />,
      text: `${tracking} ${CHECKS_WAITING}`
    };
  if (site.status === "paused")
    return {
      title: <Sentence text="Weekly checks are paused for {0}" values={name} />,
      text: `${tracking} Resume them to run the first check.`
    };
  return { title: <Sentence text="Waiting for the first check of {0}" values={name} />, text: `${tracking} ${later}` };
}

/** @description A site with no results yet, in the new look: what it is waiting for, then the questions and engines the
 * first check asks, in the table the results arrive in.
 * @param {{ site: any, ready: boolean, engines: string[], onEdit: () => void, onResume: () => void,
 *   failure: import("react").ReactNode }} props */
function WaitingForCheck({ site, ready, engines, onEdit, onResume, failure }) {
  const { title, text } = waitingWords(site, ready);
  const { prompts } = sitePrompts(site);
  const editButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const resume = () => {
    editButton.current?.focus();
    onResume();
  };
  const paused = ready && site.status === "paused" && !site.running;
  const state = site.running || site.dailyRunning ? "Checking" : paused ? "Paused" : "Waiting";
  return (
    <div className="aiv-waiting-view" ref={handOnFocus}>
      <EmptyState
        action={
          <>
            {paused && (
              <button className="app-button-secondary" key="resume" onClick={resume} type="button">
                Resume weekly checks
              </button>
            )}
            <button className="app-button-secondary" key="edit" onClick={onEdit} ref={editButton} type="button">
              Edit questions
            </button>
            {failure}
          </>
        }
        art="answers"
        size="page"
        text={text}
        title={title}
      />
      <div className="aiv-nl-questions">
        <SectionHead title="Questions in the first check" />
        <table className="nl-table aiv-nl-table">
          <caption className="aiv-sr">Questions waiting for the first check</caption>
          <thead>
            <tr>
              <th scope="col">Question</th>
              {engines.map((key) => (
                <th className="aiv-dot-col" key={key} scope="col">
                  {PROVIDER_LABELS[key] || key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {prompts.slice(0, ROWS_SHOWN).map((prompt) => (
              <tr key={prompt}>
                <th scope="row">{prompt}</th>
                {engines.map((key) => (
                  <td className="aiv-dot-col" data-engine={PROVIDER_LABELS[key] || key} key={key}>
                    <span className="aiv-waiting-state">{state}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {prompts.length > ROWS_SHOWN && <p className="aiv-more-rows">{`And ${prompts.length - ROWS_SHOWN} more.`}</p>}
      </div>
    </div>
  );
}

const answered = (row) => Object.values(row.providers || {}).filter((cell) => cell && !cell.error);

function mostNamed(cells) {
  const counts = new Map();
  for (const cell of cells)
    if (!cell.mentioned) for (const name of cell.competitors || []) counts.set(name, (counts.get(name) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}

function questionRows(summary) {
  const lost = new Set((summary.lostCitations || []).filter((row) => !row.withinNoise).map((row) => row.prompt));
  return (summary.prompts || []).map((row) => {
    const cells = answered(row);
    const named = cells.some((cell) => cell.mentioned);
    return { ...row, named, lost: lost.has(row.prompt), instead: named ? "" : mostNamed(cells) };
  });
}

function SiteView({ data, site, sites, engines, view, staleAt, focusRequest, onSite, onView, onRetry }) {
  const currentSite = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const added = useRef("");
  useEffect(() => {
    const host = added.current;
    if (!host || view) return;
    added.current = "";
    const show = () => onSite(host);
    queueMicrotask(() => afterOverlayLeaves(show) || show());
  }, [view, onSite]);
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.aiVisibility });
  const [, dropQuestionFilter] = useUrlState("questions", "");
  const run = useMutation({
    mutationFn: () => runAiVisibilitySite(site.id),
    onMutate: () => ({ resumes: site.status === "paused" }),
    onSuccess: async (_result, _variables, context) => {
      await refresh();
      toast(
        context?.resumes
          ? `Check queued for ${site.host}. It starts within 15 minutes. Weekly checks are on again.`
          : `Check queued for ${site.host}. It starts within 15 minutes.`,
        { topic: SITE_TOPIC }
      );
    },
    onError: refresh
  });
  const toggle = useMutation({
    mutationFn: (/** @type {"active" | "paused"} */ status) => updateAiVisibilitySite(site.id, { status }),
    onSuccess: async (_result, status) => {
      await refresh();
      toast(`Weekly checks ${status === "paused" ? "paused" : "resumed"} for ${site.host}.`, { topic: SITE_TOPIC });
    }
  });
  const remove = useMutation({
    mutationFn: () => removeAiVisibilitySite(site.id),
    onSuccess: async () => {
      dropQuestionFilter("");
      await refresh();
      toast(`${site.host} removed.`, { topic: SITE_TOPIC });
    }
  });
  /** @param {() => void} start */
  const act = (start) => {
    run.reset();
    toggle.reset();
    remove.reset();
    start();
  };
  const paused = site.status === "paused";
  const checking = Boolean(site.running || site.dailyRunning);
  const queued = Boolean(site.queued) && !checking;
  const flip = () => act(() => toggle.mutate(paused ? "active" : "paused"));
  const summary = site.latest?.summary;
  const newLook = useNewLook();
  const dateText = newLook ? lookDate : shortDate;
  const resumeRefused = newLook && !summary && site.status === "paused" && toggle.error;
  const error = run.error || (resumeRefused ? null : toggle.error) || remove.error;
  const label = (key) => PROVIDER_LABELS[key] || key;
  const askedKeys = enginesForSite(engines, site.engines || []).map((engine) => engine.key);
  const lastKeys = summary?.engines || [];
  const asked = (askedKeys.length ? askedKeys : lastKeys).map(label);
  const lastDiffers =
    askedKeys.length > 0 &&
    lastKeys.length > 0 &&
    (lastKeys.length !== askedKeys.length || lastKeys.some((key) => !askedKeys.includes(key)));
  const cadence = Number(site.cadenceDays) || 7;
  const every = cadence === 7 ? "every week" : cadence === 1 ? "every day" : `every ${cadence} days`;
  const count = site.prompts.length + (site.local?.areas?.length || 0) * 2;
  const status = site.running
    ? `Checking now: ${site.running.progress.done} of ${site.running.progress.total} ${site.running.progress.total === 1 ? "answer" : "answers"}`
    : site.dailyRunning
      ? "Checking your top questions now"
      : site.latest?.finishedAt
        ? `Last checked ${newLook ? longDate(site.latest.finishedAt) : dateText(site.latest.finishedAt)}`
        : !data.ready
          ? "Waiting for checks to be switched on."
          : queued
            ? "First check starts within 15 minutes."
            : !paused && site.nextRunAt
              ? `First check ${newLook ? longDate(site.nextRunAt) : dateText(site.nextRunAt)}`
              : "Not checked yet";
  const lede = {
    host: site.host,
    count,
    asked: listText(asked),
    every,
    status,
    lastAsked: lastDiffers ? listText(lastKeys.map(label)) : "",
    paused
  };
  const remembered = JSON.stringify(lede);
  useEffect(() => {
    storageSet(`${aiShapeKey()}:lede`, remembered, "local");
  }, [remembered]);
  const [focusField, setFocusField] = useState("");
  const open = (key, field = "") => {
    setFocusField(field);
    onView(key);
  };
  const close = () => onView((current) => (current === view ? "" : current));
  const showAdded = (host) => {
    added.current = host;
    close();
  };
  const canRun = data.ready && site.canRunNow && !queued && !run.isPending;
  const runHint = !data.ready
    ? "Checks are not switched on yet"
    : checking
      ? "A check is running now"
      : queued
        ? "A check is queued"
        : site.canRunNow
          ? ""
          : "Already checked in the last 24 hours";
  /** @type {import("../../components/MenuButton.jsx").MenuItem[]} */
  const items = [
    ...(summary
      ? [
          {
            key: "insights",
            label: "Insights",
            hint: "Trend, competitors, sources and more",
            onSelect: () => open("insights")
          }
        ]
      : []),
    {
      key: "run",
      label: run.isPending ? "Starting…" : "Check now",
      hint: runHint,
      disabled: !canRun,
      separated: Boolean(summary),
      onSelect: () => act(() => run.mutate())
    },
    { key: "add", label: "Track another site", onSelect: () => open("add") },
    {
      key: "pause",
      label: paused ? "Resume weekly checks" : "Pause weekly checks",
      disabled: toggle.isPending,
      onSelect: flip
    },
    {
      key: "remove",
      label: "Stop tracking this site",
      confirm: `Stop tracking ${site.host} and delete its history`,
      danger: true,
      disabled: remove.isPending,
      onSelect: () => act(() => remove.mutate())
    }
  ];
  const queuedNotice = "Check queued. It starts within 15 minutes, and its results replace these when it finishes.";
  return (
    <div className={newLook ? "app-page nl-page aiv-page aiv-nl" : "app-page aiv-page"}>
      <Head
        current={currentSite}
        focusRequest={focusRequest}
        actions={
          <>
            <MenuButton items={items} label="More actions" />
            <button className="app-button aiv-primary" onClick={() => open("settings")} type="button">
              Add questions
            </button>
          </>
        }
        description={<SiteLede line={lede} />}
        title="AI visibility"
      >
        {sites.length > 1 && (
          <nav aria-label="Tracked sites" className="aiv-site-switch">
            {sites.map((row) => (
              <button
                aria-current={row.id === site.id ? "page" : undefined}
                key={row.id}
                onClick={() => onSite(row.host)}
                ref={row.id === site.id ? currentSite : undefined}
                type="button"
              >
                {row.host}
              </button>
            ))}
          </nav>
        )}
      </Head>
      {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
      {newLook && staleAt > 0 && <StaleNotice at={staleAt} onRetry={onRetry} />}
      {summary &&
        queued &&
        (newLook ? (
          <InlineNotice>{queuedNotice}</InlineNotice>
        ) : (
          <p className="form-message info" role="status">
            {queuedNotice}
          </p>
        ))}
      <StatusMessage tone="info">{trimmedRunText(summary?.trimmed, dateText)}</StatusMessage>
      {brandNameRisk(site.brand) && (
        <p className="form-message info aiv-brand-risk" role="note">
          {brandNameRisk(site.brand)}{" "}
          <button className="text-button" onClick={() => open("settings")} type="button">
            Edit names
          </button>
        </p>
      )}
      <section aria-label={`AI visibility for ${site.host}`} className="aiv-body">
        {summary && <SingleRunNote onOpen={open} repeatLimit={data.plan?.repeatLimit || 1} site={site} />}
        {newLook ? (
          summary ? (
            <>
              <NewOverview onOpen={open} site={site} summary={summary} />
              <NewQuestions
                engines={summary.engines || Object.keys(summary.byProvider || {})}
                onOpen={setQuestion}
                open={question?.prompt}
                summary={summary}
              />
            </>
          ) : (
            <WaitingForCheck
              engines={askedKeys}
              onEdit={() => open("settings")}
              onResume={flip}
              failure={resumeRefused && <StatusMessage tone="error">{resumeRefused.message}</StatusMessage>}
              ready={data.ready}
              site={site}
            />
          )
        ) : summary ? (
          <>
            <Hero site={site} summary={summary} />
            <Questions
              engines={summary.engines || Object.keys(summary.byProvider || {})}
              onOpen={setQuestion}
              summary={summary}
            />
          </>
        ) : (
          <p className="aiv-waiting">
            {trackingText(count, site.competitors.length)}
            {" Results show here after the first check."}
          </p>
        )}
      </section>
      {view && (
        <Drawer onClose={close} title={VIEWS[view]}>
          <ViewBody
            data={data}
            engines={engines}
            focusField={focusField}
            onAdded={showAdded}
            onDone={() => {
              toast("Questions and settings saved.");
              close();
            }}
            onOpen={open}
            site={site}
            sites={sites}
            view={view}
          />
        </Drawer>
      )}
      {question && (
        <Drawer onClose={() => setQuestion((shown) => (shown === question ? null : shown))} title={question.prompt}>
          <QuestionDetail row={question} site={site} />
        </Drawer>
      )}
    </div>
  );
}

function Sparkline({ values }) {
  const width = 120;
  const height = 28;
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const points = values
    .map(
      (value, index) => `${(index / (values.length - 1)) * width},${height - 2 - ((value - low) / span) * (height - 4)}`
    )
    .join(" ");
  const last = points.split(" ").at(-1).split(",");
  return (
    <svg aria-hidden="true" className="aiv-spark" height={height} viewBox={`0 0 ${width} ${height}`} width={width}>
      <polyline fill="none" points={points} stroke="currentColor" strokeWidth="1.5" />
      <circle cx={last[0]} cy={last[1]} fill="currentColor" r="2.5" />
    </svg>
  );
}

const LONGEST_ASK = 3;

/** @param {number} times @returns {string} */
const askLabel = (times) => `Ask each question ${times === 2 ? "twice" : `up to ${times} times`}`;

/** @description Says plainly when a result rests on asking each question once, because AI answers change from one
 * ask to the next, and opens the settings at the field that asks 2 or 3 times where the plan has it.
 * @param {{ site: any, repeatLimit: number, onOpen: (tab: string, field?: string) => void }} props */
function SingleRunNote({ site, repeatLimit, onOpen }) {
  const newLook = useNewLook();
  if ((site.repeats || 1) > 1) return null;
  const text =
    "Single run: each question was asked once per engine in this check. AI answers change from one ask to the next, so read these numbers as a rough guide.";
  const upsell = "Pro asks each question twice per check, and Agency Workspace up to 3 times.";
  const label = askLabel(repeatLimit);
  const ask = () => onOpen("settings", "repeats");
  if (newLook)
    return (
      <InlineNotice
        action={
          repeatLimit > 1 && (
            <button className="app-button-secondary aiv-ask" onClick={ask} type="button">
              <span>{label}</span>
              <span aria-hidden="true" className="aiv-ask-room" data-words={askLabel(LONGEST_ASK)} />
            </button>
          )
        }
        className="aiv-single-run"
        role="note"
      >
        {text}
        {repeatLimit > 1 ? null : ` ${upsell}`}
      </InlineNotice>
    );
  return (
    <p className="form-message info aiv-single-run" role="note">
      {text}{" "}
      {repeatLimit > 1 ? (
        <button className="text-button" onClick={ask} type="button">
          {label}
        </button>
      ) : (
        upsell
      )}
    </p>
  );
}

function Hero({ site, summary }) {
  const rate = summary.mentionRate ?? 0;
  const trend = (site.trend || []).filter((point) => typeof point.mentionRate === "number");
  const change = trend.length > 1 ? trend.at(-1).mentionRate - trend[0].mentionRate : null;
  const rival = mostNamed(questionRows(summary).flatMap(answered));
  return (
    <div className="aiv-hero">
      <div className="aiv-hero-figure">
        <strong>{rate}%</strong>
        {change !== null && (
          <span className="aiv-hero-trend">
            <span data-direction={change > 0 ? "up" : change < 0 ? "down" : "flat"}>
              {change > 0 ? "+" : ""}
              {change} since {shortDate(trend[0].at)}
            </span>
            <Sparkline values={trend.map((point) => point.mentionRate)} />
          </span>
        )}
      </div>
      <p>
        {rate ? (
          <Sentence
            text="AI assistants mention you in {0}."
            values={[<strong key="s">{`${rate}% of answers`}</strong>]}
          />
        ) : (
          <>AI assistants don&apos;t mention you in any answers yet.</>
        )}
        {rival && (
          <>
            {" "}
            <Sentence
              text="When they don't, they most often name {0} instead."
              values={[<strong key="s">{rival}</strong>]}
            />
          </>
        )}
      </p>
    </div>
  );
}

function Questions({ summary, engines, onOpen }) {
  const rows = questionRows(summary);
  const tabs = [
    { key: "all", label: "All", rows },
    { key: "missing", label: "Not mentioned", rows: rows.filter((row) => !row.named) },
    { key: "lost", label: "Lost a citation", rows: rows.filter((row) => row.lost) }
  ].filter((tab) => tab.key !== "lost" || tab.rows.length);
  const [tab, setTab] = useUrlState("questions", "all", { push: true });
  const [all, setAll] = useState(false);
  const current = tabs.find((entry) => entry.key === tab) || tabs[0];
  const tabList = useSelectedTabFocus(current.key);
  const shown = all ? current.rows : current.rows.slice(0, ROWS_SHOWN);
  const tableId = useId();
  return (
    <div className="aiv-questions">
      <div aria-label="Filter questions" className="aiv-tabs" ref={tabList} role="tablist">
        {tabs.map((entry) => (
          <button
            aria-controls={tableId}
            aria-selected={entry.key === current.key}
            key={entry.key}
            onClick={() => {
              setTab(entry.key);
              setAll(false);
            }}
            role="tab"
            type="button"
          >
            {entry.label} <span>{entry.rows.length}</span>
          </button>
        ))}
      </div>
      {current.rows.length ? (
        <table className="aiv-qtable" id={tableId}>
          <caption className="aiv-sr">Each question, per engine</caption>
          <thead>
            <tr>
              <th scope="col">Question</th>
              {engines.map((key) => (
                <th className="aiv-dot-col" key={key} scope="col">
                  {PROVIDER_LABELS[key] || key}
                </th>
              ))}
              <th scope="col">Named instead</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.prompt}>
                <th scope="row">
                  <button className="aiv-question" onClick={() => onOpen(row)} type="button">
                    {row.prompt}
                  </button>
                </th>
                {engines.map((key) => (
                  <Dot cell={row.providers[key]} engine={PROVIDER_LABELS[key] || key} key={key} />
                ))}
                <td className="aiv-instead" data-label="Named instead">
                  {row.instead}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="aiv-waiting">Every question names you. Nothing to show here.</p>
      )}
      {current.rows.length > 0 && (
        <p aria-hidden="true" className="aiv-key">
          <span className="aiv-dot" data-state="named" /> Mentioned <span className="aiv-dot" data-state="missing" />{" "}
          Not mentioned <span className="aiv-dot" data-state="error" /> Not checked
        </p>
      )}
      {current.rows.length > ROWS_SHOWN && (
        <p className="aiv-more-rows">
          {`Showing ${shown.length} of ${current.rows.length}.`}{" "}
          <button className="text-button" onClick={() => setAll((value) => !value)} type="button">
            {all ? "Show fewer" : "Show all"}
          </button>
        </p>
      )}
    </div>
  );
}

function missingAnswersText(counts, summary, cadenceDays) {
  const { silent, silentCells } = silentEngines(summary);
  const when = !cadenceDays || Number(cadenceDays) === 7 ? "this week" : "in the last check";
  const names = listText(silent.map((key) => PROVIDER_LABELS[key] || key));
  const rest = Math.max(0, counts.noAnswer - silentCells);
  const restText = rest
    ? `${rest} ${rest === 1 ? "answer" : "answers"} didn't come back, so ${rest === 1 ? "it isn't" : "they aren't"} counted.`
    : "";
  if (!silent.length) return restText;
  const lead = `${names} didn't answer ${when}, so ${silent.length === 1 ? "it isn't" : "they aren't"} counted.`;
  return rest ? `${lead} ${rest} other ${rest === 1 ? "answer" : "answers"} didn't come back.` : lead;
}

function NewOverview({ site, summary, onOpen }) {
  const namedRef = useRememberedHeight(heightsKey(), "named");
  const sideRef = useRememberedHeight(heightsKey(), "side");
  const counts = answerCounts(summary);
  const missingText = counts.noAnswer > 0 ? missingAnswersText(counts, summary, site.cadenceDays) : "";
  const trend = (site.trend || []).filter((point) => typeof point.mentionRate === "number");
  const change = trend.length > 1 ? trend.at(-1).mentionRate - trend[0].mentionRate : null;
  const brands = [...(summary.shareOfVoice || [])].sort((a, b) => b.share - a.share || (a.isBrand ? -1 : 1));
  const brand = brands.find((row) => row.isBrand);
  const voices = mentionTotal(brands);
  const alone = brands.length <= 1;
  const next = (summary.recommendations || [])[0];
  return (
    <Columns
      main={
        <Panel label="How often AI answers name you">
          <Card ref={namedRef}>
            <NamedFigure
              coverage={missingText || "Every engine answered this check."}
              detail={
                <>
                  {`${counts.named} of ${counts.answers} ${counts.answers === 1 ? "answer" : "answers"}`}
                  {change !== null &&
                    change !== 0 &&
                    (change > 0
                      ? ` · up ${change} ${change === 1 ? "point" : "points"} since ${lookDate(trend[0].at)}`
                      : ` · down ${Math.abs(change)} ${change === -1 ? "point" : "points"} since ${lookDate(trend[0].at)}`)}
                </>
              }
              label="Named in AI answers"
              rate={`${counts.rate}%`}
              trend={
                trend.length >= 3 && (
                  <TrendLine
                    bad={change !== null && change < 0}
                    height={28}
                    label={forCount(
                      trend.length,
                      "Named in answers over the last 1 check",
                      `Named in answers over the last ${trend.length} checks`
                    )}
                    values={trend.map((point) => point.mentionRate)}
                    width={96}
                  />
                )
              }
            />
            <NamedSection
              action={
                alone ? null : (
                  <button className="text-button aiv-nl-link" onClick={() => onOpen("competitors")} type="button">
                    Competitors
                  </button>
                )
              }
              room={<div className="nl-unseen">{voices && !alone ? <UnnamedRoom /> : <TypicalShares />}</div>}
              title={<h2 className="nl-card-title">Who gets named</h2>}
            >
              {alone ? (
                <NoRivals onAdd={() => onOpen("settings", "competitors")} tracked={site.competitors.length > 0} />
              ) : voices ? (
                <>
                  <p className="nl-caption">{SHARES_NOTE}</p>
                  <ul aria-label="Who gets named">
                    {brands.map((row) => (
                      <li data-brand={row.isBrand || undefined} key={row.name}>
                        <span className="aiv-nl-brand">
                          {row.name}
                          {row.isBrand ? " (you)" : ""}
                        </span>
                        <span aria-hidden="true" className="aiv-nl-bar">
                          <span style={{ width: `${row.share}%` }} />
                        </span>
                        <span className="aiv-nl-share">{shareText(row, voices)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <NoBrand
                  action={
                    next ? (
                      <button className="text-button aiv-nl-link" onClick={() => onOpen("next")} type="button">
                        {SEE_NEXT}
                      </button>
                    ) : null
                  }
                />
              )}
            </NamedSection>
          </Card>
        </Panel>
      }
      side={
        <Card className="aiv-nl-side-card" ref={sideRef}>
          <div className="aiv-nl-side-part">
            <h2 className="nl-card-title">Cited as a source</h2>
            <p className="aiv-nl-side-text">
              {counts.answers === 1
                ? `${brand?.citations ?? 0} of 1 answer links to ${site.host}.`
                : `${brand?.citations ?? 0} of ${counts.answers} answers link to ${site.host}.`}
            </p>
          </div>
          {next && (
            <div className="aiv-nl-side-part">
              <h2 className="nl-card-title">Next step</h2>
              <p className="aiv-nl-side-text">{next.title}</p>
              <button className="text-button aiv-nl-link" onClick={() => onOpen("next")} type="button">
                See what to do
              </button>
            </div>
          )}
        </Card>
      }
      sideLabel="Citations and next step"
    />
  );
}

const STATUS_KEY = [
  ["named", "Named in every answer"],
  ["some", "In some"],
  ["missing", "In none"],
  ["error", "Not checked"]
];

function NewQuestions({ summary, engines, onOpen, open }) {
  const rows = questionRows(summary);
  const tabs = [
    { key: "all", label: "All", rows },
    { key: "missed", label: "Not named in every answer", rows: rows.filter(rowMissed) },
    { key: "lost", label: "Lost a citation", rows: rows.filter((row) => row.lost) }
  ].filter((tab) => tab.key !== "lost" || tab.rows.length);
  const [tab, setTab] = useUrlState("questions", "all", { push: true });
  const [all, setAll] = useState(false);
  const current = tabs.find((entry) => entry.key === tab) || tabs[0];
  const tabList = useSelectedTabFocus(current.key);
  const shown = all ? current.rows : current.rows.slice(0, ROWS_SHOWN);
  const tableId = useId();
  return (
    <div className="aiv-nl-questions">
      <SectionHead
        actions={
          <p aria-hidden="true" className="aiv-nl-key">
            {STATUS_KEY.map(([state, label]) => (
              <span key={state}>
                <span className="aiv-dot" data-state={state} /> {label}
              </span>
            ))}
          </p>
        }
        title="Questions"
      />
      <div aria-label="Filter questions" className="nl-tabs" ref={tabList} role="tablist">
        {tabs.map((entry) => (
          <button
            aria-controls={tableId}
            aria-selected={entry.key === current.key}
            key={entry.key}
            onClick={() => {
              setTab(entry.key);
              setAll(false);
            }}
            role="tab"
            type="button"
          >
            {entry.label} <span className="aiv-nl-count">{entry.rows.length}</span>
          </button>
        ))}
      </div>
      {current.rows.length ? (
        <table className="nl-table aiv-nl-table" id={tableId}>
          <caption className="aiv-sr">Each question, per engine</caption>
          <thead>
            <tr>
              <th scope="col">Question</th>
              {engines.map((key) => (
                <th className="aiv-dot-col" key={key} scope="col">
                  {PROVIDER_LABELS[key] || key}
                </th>
              ))}
              <th scope="col">Named instead</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr aria-current={open === row.prompt ? "true" : undefined} key={row.prompt}>
                <th scope="row">
                  <button className="aiv-question" onClick={() => onOpen(row)} type="button">
                    {row.prompt}
                  </button>
                </th>
                {engines.map((key) => (
                  <CountDot cell={row.providers[key]} engine={PROVIDER_LABELS[key] || key} key={key} />
                ))}
                <td className="aiv-instead" data-empty={row.instead ? undefined : true} data-label="Named instead">
                  {row.instead || "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState minHeight={120} tone="good" title="Every engine named you in every answer to these questions." />
      )}
      {current.rows.length > ROWS_SHOWN && (
        <p className="aiv-more-rows">
          {`Showing ${shown.length} of ${current.rows.length}.`}{" "}
          <button className="text-button aiv-nl-link" onClick={() => setAll((value) => !value)} type="button">
            {all ? "Show fewer" : `Show all ${current.rows.length}`}
          </button>
        </p>
      )}
    </div>
  );
}

function CountDot({ cell, engine }) {
  const state = dotState(cell);
  const counts = cellCounts(cell);
  const text =
    state === "none"
      ? "Not asked"
      : state === "error"
        ? "Not checked"
        : counts && counts.answers > 1
          ? `Named in ${counts.named} of ${counts.answers} answers`
          : counts?.named
            ? "Named"
            : "Not named";
  return (
    <td className="aiv-dot-col" data-engine={engine}>
      <span aria-hidden="true" className="aiv-dot" data-state={state} title={text} />
      <span className="aiv-sr">{text}</span>
    </td>
  );
}

function Dot({ cell, engine }) {
  const state = !cell ? "none" : cell.error ? "error" : cell.mentioned ? "named" : "missing";
  const text = {
    none: "Not asked",
    error: "Not checked",
    named: cell?.cited ? "Named and cited" : `Named #${cell?.position}`,
    missing: "Not named"
  }[state];
  return (
    <td className="aiv-dot-col" data-engine={engine}>
      <span aria-hidden="true" className="aiv-dot" data-state={state} title={text} />
      <span className="aiv-sr">{text}</span>
    </td>
  );
}

function Drawer({ title, onClose, children }) {
  if (useNewLook())
    return (
      <SidePanel bodyClassName="aiv-drawer-body" className="aiv-nl-drawer" focusSelf onClose={onClose} title={title}>
        {children}
      </SidePanel>
    );
  return (
    <OldDrawer onClose={onClose} title={title}>
      {children}
    </OldDrawer>
  );
}

function OldDrawer({ title, onClose, children }) {
  const ref = useRef(null);
  const titleId = useId();
  const titleRef = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    (dialog.querySelector("[data-autofocus]") || dialog).focus();
    const outside = (event) => event.target === dialog && dialog.close();
    dialog.addEventListener("click", outside);
    return () => dialog.removeEventListener("click", outside);
  }, []);
  useEffect(() => {
    if (ref.current?.open && !ref.current.contains(document.activeElement)) titleRef.current?.focus();
  }, [title]);
  return (
    <dialog aria-labelledby={titleId} className="aiv-drawer" onClose={onClose} ref={ref} tabIndex={-1}>
      <div className="aiv-drawer-head">
        <h2 id={titleId} ref={titleRef} tabIndex={-1}>
          {title}
        </h2>
        <button aria-label="Close" className="aiv-icon-button" onClick={() => ref.current?.close()} type="button">
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="aiv-drawer-body">{children}</div>
    </dialog>
  );
}

const Loading = ({ children }) => <Suspense fallback={<SkeletonRows rows={2} label="Loading" />}>{children}</Suspense>;

function ViewBody({ view, site, sites, data, engines, onAdded, onDone, onOpen, focusField = "" }) {
  const summary = site.latest?.summary;
  const brand = summary?.shareOfVoice?.find((row) => row.isBrand);
  if (view === "add")
    return (
      <>
        <p className="app-card-subtle">{`Up to ${data.plan.siteLimit} ${forCount(data.plan.siteLimit, "site", "sites")} on your plan.`}</p>
        <AddSiteForm full={sites.length >= data.plan.siteLimit} onAdded={onAdded} />
      </>
    );
  if (view === "settings")
    return (
      <>
        {site.market && <p className="app-card-subtle">{`Questions are asked from ${countryName(site.market)}.`}</p>}
        {data.ready && engines.length > 0 && (
          <Sentence
            as="p"
            className="app-card-subtle"
            text={
              engines.includes("anthropic")
                ? "We ask {0} with live web search on. Yahoo Scout isn't asked directly, because no data source offers it per question. It answers with Claude and Bing's index, so your Claude results are the closest guide, and you can check it yourself at {1}."
                : "We ask {0} with live web search on. Yahoo Scout isn't asked directly, because no data source offers it per question. You can check it yourself at {1}."
            }
            values={[
              engineNames(engines),
              <a href="https://scout.yahoo.com/" key="a" rel="noreferrer" target="_blank">
                scout.yahoo.com
              </a>
            ]}
          />
        )}
        <EditForm
          allowanceUsd={data.allowanceUsd ?? null}
          costPerSite={data.costPerSite}
          runCap={data.runCap ?? null}
          dailyTopLimit={data.plan.dailyTopLimit || 0}
          engines={engines}
          focusField={focusField || "questions"}
          onSaved={onDone}
          repeatLimit={data.plan.repeatLimit || 1}
          site={site}
        />
        <DataAllowanceMeter />
      </>
    );
  if (!summary) return <p className="app-card-text">Results show here after the first check.</p>;
  if (view === "insights") {
    /** @type {Record<string, string>} */
    const figures = {
      scores: summary.mentionRate == null ? "" : `${summary.mentionRate}%`,
      competitors: brand && mentionTotal(summary.shareOfVoice) ? `${brand.share}%` : "",
      sources: summary.citedSources?.length ? String(summary.citedSources.length) : "",
      answers: site.answers?.length ? String(site.answers.length) : ""
    };
    return (
      <ul className="aiv-insights">
        {Object.entries(INSIGHTS)
          .filter(([key]) => key !== "demand" || data.demandOn)
          .map(([key, text]) => (
            <li key={key}>
              <button onClick={() => onOpen(key)} type="button">
                <strong>{VIEWS[key]}</strong>
                <span>{text}</span>
                <span aria-hidden="true" className="aiv-insight-end">
                  {figures[key]}
                  <Icon name="chevron" size={16} />
                </span>
              </button>
            </li>
          ))}
      </ul>
    );
  }
  if (view === "scores")
    return (
      <>
        <SegmentedMetrics brandShare={mentionTotal(summary.shareOfVoice) ? brand?.share : null} summary={summary} />
        {site.trend.length > 1 && (
          <Loading>
            <AiVisibilityTrendChart site={site} trend={site.trend} />
          </Loading>
        )}
        <Moves moves={site.moves} />
        <ModelShifts trend={site.trend} />
        <DailyTop daily={site.daily} host={site.host} />
        <LocalAreas areas={summary.areas} directories={summary.directories} />
      </>
    );
  if (view === "competitors")
    return (
      <>
        <ShareOfVoice rows={summary.shareOfVoice} />
        <RecommendationStrength rows={summary.recommendation} />
        <SourcePosition rows={summary.sourcePosition} />
        <TopicCompare id={site.id} />
      </>
    );
  if (view === "sources")
    return (
      <>
        {summary.lookalikes?.length > 0 && (
          <StatusMessage tone="info">
            {`Look-alike sites cited in AI answers: ${summary.lookalikes
              .map((row) => `${row.host} (${row.reason}, ${row.answers} answer${row.answers === 1 ? "" : "s"})`)
              .join(", ")}. Check who owns them.`}
          </StatusMessage>
        )}
        <TopSources sources={summary.topSources} />
        <CitedSourceValue sources={summary.citedSources} />
        <ConsensusCheck id={site.id} />
        {(summary.appSearches?.length > 0 || summary.retrievedNotCited || summary.appBrands) && (
          <Loading>
            <AiAppSearches
              brands={summary.appBrands}
              retrieved={summary.retrievedNotCited}
              searches={summary.appSearches}
            />
          </Loading>
        )}
        {summary.chatgptVerdicts?.rows?.length > 0 && (
          <Loading>
            <AiChatgptVerdicts host={site.host} verdicts={summary.chatgptVerdicts} />
          </Loading>
        )}
      </>
    );
  if (view === "next")
    return (
      <>
        <Recommendations items={summary.recommendations || []} />
        <ProductMentions products={summary.products} />
        <CodingAgentPanel site={site} summary={summary.codingAgent} />
        <DepthSections host={site.host} summary={summary} />
        {(summary.aspects || Object.keys(summary.sentiment?.byEngine || {}).length > 1) && (
          <Loading>
            <AiSentimentAspects
              aspects={summary.aspects}
              brand={site.brand?.name || site.host}
              sentiment={summary.sentiment}
            />
          </Loading>
        )}
      </>
    );
  if (view === "followups") return <AiFollowUps id={site.id} />;
  if (view === "changes")
    return (
      <Loading>
        <AiFixVerdicts host={site.host} />
      </Loading>
    );
  if (view === "demand" && !data.demandOn)
    return (
      <>
        <p className="app-card-subtle">
          AI search demand isn&apos;t switched on for this workspace yet, so there is nothing to show here.
        </p>
        <button className="text-button" onClick={() => onOpen("insights")} type="button">
          See the other insights
        </button>
      </>
    );
  if (view === "demand")
    return (
      <Loading>
        <AiPromptDemand site={site} />
      </Loading>
    );
  return <SiteDetail id={site.id} />;
}

function TopSources({ sources = [] }) {
  if (!sources.length) return null;
  return (
    <div className="aiv-local">
      <h3>Sites the answers cite most</h3>
      <TableExport
        filename="ai-cited-sources"
        label="cited sources"
        rows={[
          ["Source", "Citations", "Your site"],
          ...sources.map((source) => [source.host, source.count, source.own ? "Yes" : ""])
        ]}
      />
      <ul className="aiv-sources">
        {sources.map((source) => (
          <li key={source.host}>
            {source.host} <span>{source.count}</span>
            {source.own && <Badge tone="good">Your site</Badge>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function QuestionDetail({ row, site }) {
  const query = useQuery({
    queryKey: queryKeys.aiVisibilitySite(site.id),
    queryFn: () => fetchAiVisibilitySite(site.id)
  });
  const answers = (query.data?.site.answers || []).filter((answer) => answer.prompt === row.prompt);
  return (
    <>
      <ul className="aiv-engine-list">
        {Object.entries(row.providers).map(([key, cell]) => (
          <li key={key}>
            <strong>{PROVIDER_LABELS[key] || key}</strong>
            <Cell cell={cell} plain />
          </li>
        ))}
      </ul>
      {query.isPending && <SkeletonRows rows={2} label="Loading answers" />}
      {query.isError && <LoadError error={query.error} onRetry={() => query.refetch()} />}
      {answers.length > 0 && <h3 className="aiv-answers-title">What each engine answered</h3>}
      {answers.map((answer) => (
        <div className="aiv-answer-text" key={answer.index}>
          <strong>
            {PROVIDER_LABELS[answer.provider] || answer.provider}
            {answer.repeat > 0 && <> {`(ask ${answer.repeat + 1})`}</>}
          </strong>
          <p>{answer.error ? <>{`Not checked: ${answer.error}`}</> : answer.excerpt}</p>
        </div>
      ))}
    </>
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
              <td>{row.aiMode.answers ? `Named in ${row.aiMode.named} of ${row.aiMode.answers}` : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {directories?.length > 0 && (
        <p className="app-card-subtle">{`Directories the answers cite: ${directories.map((row) => `${row.name} (${row.answers} answer${row.answers === 1 ? "" : "s"})`).join(", ")}. Keep your listing on each one complete and matching your site.`}</p>
      )}
    </div>
  );
}

const MOVE_LABELS = { mentionRate: "Named", citationRate: "Cited", share: "Share of voice" };

const moveText = (label, move) =>
  `${label} ${move.change > 0 ? "+" : ""}${move.change} ${forCount(Math.abs(move.change), "pt", "pts")} (${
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
  const shifts = Object.values(moves || {}).find((move) => move?.modelChanged?.length)?.modelChanged || [];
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
      {shifts.map((shift) => (
        <Fragment key={shift.provider}>
          {" "}
          {PROVIDER_LABELS[shift.provider] || shift.provider} answered with a different model this time ({shift.from} to{" "}
          {shift.to}), so part of this change may come from the new model, not from your site.
        </Fragment>
      ))}
    </p>
  );
}

function ShareOfVoice({ rows }) {
  const total = mentionTotal(rows);
  return (
    <div className="aiv-local">
      <h3>Share of voice</h3>
      <TableExport
        filename="ai-share-of-voice"
        label="AI share of voice"
        rows={[
          ["Brand", "Your brand", "Share (%)", "Named", "Cited"],
          ...rows.map((row) => [
            row.name,
            row.isBrand ? "Yes" : "",
            total ? row.share : "",
            row.mentions,
            row.citations
          ])
        ]}
      />
      <ul className="aiv-sov" aria-label="Share of voice">
        {rows.map((row) => (
          <li key={row.name} data-brand={row.isBrand || undefined} data-empty={total ? undefined : true}>
            <span>{row.name}</span>
            {total > 0 && (
              <span className="aiv-bar" aria-hidden="true">
                <span style={{ width: `${row.share}%` }} />
              </span>
            )}
            {total ? (
              <span>
                <span className="aiv-figure">
                  {shareText(row, total)}
                  {row.shareRange ? ` (likely ${rangeText(row.shareRange)})` : ""}
                </span>
                {` · named ${row.mentions}, cited ${row.citations}`}
              </span>
            ) : (
              <span>{row.citations ? `Not named yet, cited ${row.citations}` : "Not named or cited yet"}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RecommendationStrength({ rows }) {
  if (!rows?.length) return null;
  return (
    <div className="aiv-local">
      <h3>How strongly answers recommend each brand</h3>
      <table className="app-table aiv-stack-table">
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
              <td className="aiv-figure" data-label="Top pick">
                {row.topPick}%
                {row.topPickRange && <span className="aiv-range">{` (${rangeText(row.topPickRange)})`}</span>}
              </td>
              <td className="aiv-figure" data-label="Recommended">
                {row.recommended}%
                {row.recommendedRange && <span className="aiv-range">{` (${rangeText(row.recommendedRange)})`}</span>}
              </td>
              <td data-label="Strength when named (of 3)">{row.strengthWhenNamed || "–"}</td>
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
      <table className="app-table aiv-stack-table">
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
              <td data-label="First source">{row.firstSource}%</td>
              <td data-label="In the top 3">{row.topThree}%</td>
              <td data-label="Average place when cited">{row.averageRank ? `#${row.averageRank}` : "–"}</td>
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
    amount == null ? "–" : currency === "$" ? `$${amount}` : `${amount}${currency ? ` ${currency}` : ""}`;
  return (
    <div className="aiv-local">
      <h3>Your products in AI answers</h3>
      <p className="quiet-note">
        {products.wrongPrices
          ? `${products.named} of ${products.tracked} ${forCount(products.tracked, "product", "products")} from your last audit ${forCount(products.named, "was", "were")} named, ${products.wrongPrices} with a different price than your page.`
          : `${products.named} of ${products.tracked} ${forCount(products.tracked, "product", "products")} from your last audit ${forCount(products.named, "was", "were")} named.`}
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

function Cell({ cell, plain = false }) {
  const Wrap = plain ? "span" : "td";
  if (!cell) return <Wrap>–</Wrap>;
  if (cell.error)
    return (
      <Wrap>
        <Badge tone="neutral">Not checked</Badge>
      </Wrap>
    );
  return (
    <Wrap>
      {cell.mentioned ? (
        <Badge tone="good">{cell.cited ? "Named + cited" : <>{`Named #${cell.position}`}</>}</Badge>
      ) : (
        <Badge tone="bad">Not named</Badge>
      )}
      {cell.competitors?.length > 0 && <small>{cell.competitors.join(", ")}</small>}
    </Wrap>
  );
}

function SiteDetail({ id }) {
  const query = useQuery({ queryKey: queryKeys.aiVisibilitySite(id), queryFn: () => fetchAiVisibilitySite(id) });
  if (query.isPending) return <SkeletonRows rows={3} label="Loading answers" />;
  if (query.isError) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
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
              if (cell.error) return "Not checked";
              return cell.mentioned ? (cell.cited ? "Named and cited" : `Named #${cell.position}`) : "Not named";
            }),
            ...engines.map((key) => (row.providers[key]?.competitors || []).join("; "))
          ])
        ]}
      />
      <p className="quiet-note">
        <a
          className="inline-link sentence-link"
          download
          href={`/api/ai-visibility/sites/${encodeURIComponent(id)}/answers.csv`}
        >
          Download every answer from the last 90 days (CSV)
        </a>{" "}
        One dated row per answer: engine, question, named or not, your position, rivals named and the links cited.
      </p>
      <ul className="aiv-tag-list">
        {summary.prompts.map((row) => (
          <li key={row.prompt}>
            {row.prompt}
            <PromptTags tag={tags[row.prompt]} />
          </li>
        ))}
      </ul>
      <h3>Answers</h3>
      {site.answers.map((answer) => (
        <details className="aiv-answer" key={answer.index}>
          <summary>
            {PROVIDER_LABELS[answer.provider] || answer.provider}: {answer.prompt}
            {answer.repeat > 0 && <> {`(ask ${answer.repeat + 1})`}</>}
          </summary>
          <p className="app-card-subtle">
            {[answer.model, answer.persona, answer.place, answer.depth?.sentiment && `${answer.depth.sentiment} tone`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>{answer.error ? <>{`Not checked: ${answer.error}`}</> : answer.excerpt}</p>
        </details>
      ))}
    </div>
  );
}

/** @param {{ allowanceUsd: number | null, cap: number | null, costPerSite: any, engines: string[], prompts: number, repeats: number }} props */
function AllowanceLine({ allowanceUsd, cap, costPerSite, engines, prompts, repeats }) {
  if (!costPerSite?.perAnswer || !engines.length || !prompts) return null;
  const { usd, answersPerRun } = siteMonthlyCost({
    prompts,
    engines,
    repeats,
    perAnswer: costPerSite.perAnswer,
    runsPerMonth: costPerSite.runsPerMonth,
    cap: cap || Infinity
  });
  if (!(usd > 0)) return null;
  const coverage = allowanceCoverage(usd, allowanceUsd);
  const lead = `These settings ask about ${answersPerRun} ${answersPerRun === 1 ? "answer" : "answers"} a check, about $${usd.toFixed(2)} a month from your data allowance.`;
  if (!coverage) return <p className="app-card-subtle">{lead}</p>;
  if (coverage.over)
    return (
      <StatusMessage tone="error">
        {`${lead} That is more than your plan's $${allowanceUsd} a month, so checks would stop partway through the month. Ask fewer questions, fewer times, or on fewer engines.`}
      </StatusMessage>
    );
  return (
    <p className="app-card-subtle" data-testid="allowance-line">
      {`${lead} That is ${coverage.share}% of your $${allowanceUsd} monthly allowance, which covers about ${coverage.sitesThatFit} site${coverage.sitesThatFit === 1 ? "" : "s"} set up like this, before keyword and rank data.`}
    </p>
  );
}

function EditForm({
  site,
  onSaved,
  repeatLimit,
  dailyTopLimit,
  engines = [],
  focusField = "",
  costPerSite = null,
  allowanceUsd = null,
  runCap = null
}) {
  const queryClient = useQueryClient();
  const [brand, setBrand] = useState(site.brand.name);
  const [aliases, setAliases] = useState(site.brand.aliases.join(", "));
  const nameRisk = brandNameRisk({ name: brand, aliases: lines(aliases.replaceAll(",", "\n")) });
  const [competitors, setCompetitors] = useState(
    site.competitors.map((entity) => entity.host || entity.name).join("\n")
  );
  const [prompts, setPrompts] = useState(site.prompts.map((prompt) => prompt.text).join("\n"));
  const focusQuestions = focusField === "questions";
  const [resting, setResting] = useState(focusQuestions);
  const wake = () => setResting(false);
  const [tagChoices, setTagChoices] = useState(() => savedTagChoices(site.prompts));
  const [personas, setPersonas] = useState((site.personas || []).join("\n"));
  const [places, setPlaces] = useState((site.places || []).join("\n"));
  const [facts, setFacts] = useState(site.facts || "");
  const [repeats, setRepeats] = useState(Math.min(site.repeats || 1, repeatLimit));
  const [dailyTop, setDailyTop] = useState(Math.min(site.dailyTop || 0, dailyTopLimit));
  const [category, setCategory] = useState(site.local?.category || "");
  const [business, setBusiness] = useState(site.local?.business || "");
  const [areas, setAreas] = useState((site.local?.areas || []).join("\n"));
  const standard = engines.filter((engine) => !engine.optIn && !engine.unpaid).map((engine) => engine.key);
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
  const held = busyControl(save.isPending);
  const addPrompt = (text) => {
    if (!save.isPending) setPrompts((value) => `${value.trim()}\n${text}`.trim());
  };
  return (
    <form
      className="aiv-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label htmlFor={`aiv-brand-${site.id}`}>Brand name</label>
      <input
        aria-describedby={nameRisk ? `aiv-brand-risk-${site.id}` : undefined}
        id={`aiv-brand-${site.id}`}
        onChange={(event) => setBrand(event.target.value)}
        value={brand}
        {...held}
      />
      {nameRisk && (
        <p className="aiv-field-note" id={`aiv-brand-risk-${site.id}`}>
          {nameRisk}
        </p>
      )}
      <label htmlFor={`aiv-aliases-${site.id}`}>Other names for it (comma separated)</label>
      <input
        id={`aiv-aliases-${site.id}`}
        onChange={(event) => setAliases(event.target.value)}
        value={aliases}
        {...held}
      />
      <label htmlFor={`aiv-rivals-${site.id}`}>Competitors (one per line, up to 5)</label>
      <textarea
        data-autofocus={focusField === "competitors" || undefined}
        id={`aiv-rivals-${site.id}`}
        onChange={(event) => setCompetitors(event.target.value)}
        rows={4}
        value={competitors}
        {...held}
      />
      <label htmlFor={`aiv-prompts-${site.id}`}>Questions to ask (one per line, up to 25)</label>
      <textarea
        data-autofocus={focusQuestions || undefined}
        data-resting={resting || undefined}
        id={`aiv-prompts-${site.id}`}
        onBlur={wake}
        onChange={(event) => setPrompts(event.target.value)}
        onKeyDown={wake}
        onPointerDown={wake}
        rows={10}
        value={prompts}
        {...held}
      />
      <QuestionMix
        brand={{ name: brand, aliases: lines(aliases.replaceAll(",", "\n")), host: site.host }}
        rivals={lines(competitors).map((value) => value.replace(/^(https?:\/\/)?(www\.)?/i, "").split(/[./]/)[0])}
        texts={[...new Map(lines(prompts).map((text) => [text.toLowerCase(), text])).values()].slice(0, 25)}
      />
      <PromptIdeas chosen={chosen} id={site.id} onAdd={addPrompt} />
      <NotesToQuestions chosen={chosen} id={site.id} onAdd={addPrompt} />
      {chosen.size > 25 && (
        <StatusMessage tone="error">{`${chosen.size} questions: a site can track up to 25. Remove ${chosen.size - 25} to save.`}</StatusMessage>
      )}
      <QuestionTypes
        brand={{ name: brand, aliases: lines(aliases.replaceAll(",", "\n")), host: site.host }}
        busy={save.isPending}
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
        {...held}
      />
      <label htmlFor={`aiv-places-${site.id}`}>Ask from (one city or country per line, up to 3, optional)</label>
      <textarea
        id={`aiv-places-${site.id}`}
        onChange={(event) => setPlaces(event.target.value)}
        placeholder="Austin, Texas"
        rows={2}
        value={places}
        {...held}
      />
      <label htmlFor={`aiv-facts-${site.id}`}>Facts answers should get right (optional)</label>
      <textarea
        id={`aiv-facts-${site.id}`}
        onChange={(event) => setFacts(event.target.value)}
        placeholder="Plans start at $49 a month. Founded in 2021. Works with Shopify and WordPress."
        rows={3}
        value={facts}
        {...held}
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
          {...held}
        />
        <label htmlFor={`aiv-business-${site.id}`}>Business name on your listings, if different</label>
        <input
          id={`aiv-business-${site.id}`}
          maxLength={60}
          onChange={(event) => setBusiness(event.target.value)}
          value={business}
          {...held}
        />
        <label htmlFor={`aiv-areas-${site.id}`}>Areas you serve (one per line, up to 9)</label>
        <textarea
          id={`aiv-areas-${site.id}`}
          onChange={(event) => setAreas(event.target.value)}
          placeholder={"Leeds,England,United Kingdom\nBradford,England,United Kingdom"}
          rows={3}
          value={areas}
          {...held}
        />
      </fieldset>
      {engines.length > 1 && (
        <fieldset className="aiv-engine-pick">
          <legend>AI engines to ask</legend>
          {engines.map((engine) => (
            <label key={engine.key}>
              <input
                checked={picked.has(engine.key)}
                onChange={() => togglePicked(engine.key)}
                type="checkbox"
                {...held}
              />
              {PROVIDER_LABELS[engine.key] || engine.key}
              {engine.unpaid && (
                <span className="app-card-subtle">
                  {" "}
                  · paused on our side, asked one question a check until it's back
                </span>
              )}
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
            data-autofocus={focusField === "repeats" || undefined}
            id={`aiv-repeats-${site.id}`}
            onChange={(event) => setRepeats(Number(event.target.value))}
            value={repeats}
            {...held}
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
            {...held}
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
      <AllowanceLine
        allowanceUsd={allowanceUsd}
        cap={runCap}
        costPerSite={costPerSite}
        engines={[...picked]}
        prompts={Math.min(chosen.size + (category.trim() ? lines(areas).length * 2 : 0), 25)}
        repeats={repeats}
      />
      <BusyButton className="app-button" disabled={save.isPending || chosen.size > 25} type="submit">
        {save.isPending ? "Saving…" : "Save"}
      </BusyButton>
      {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </form>
  );
}
