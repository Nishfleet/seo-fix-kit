import { Fragment } from "react";
import { SELF_SERVE_MAX_CRAWL_PAGES } from "../../shared/crawl-depth.js";
import { formatCount, viewMetaLine } from "../lib/format.js";
import {
  expectsLockedReport,
  rememberedOpenedOffer,
  rememberedReportShape,
  reportHeightsKey
} from "../lib/report-shape.js";
import { foreseenReport } from "../lib/foreseen-report.js";
import { heldAt, rememberedHeights } from "../lib/remembered-height.js";
import { useNewLook } from "../lib/new-look.js";
import { useLocation } from "../lib/router-hooks.js";
import { settingsSkeletonCards, settingsTabFromPath, settingsTabs } from "../pages/billing/settings-tabs.js";
import { PageHeader } from "./AppShell.jsx";
import { SkeletonRows } from "./AppStates.jsx";
import { TeaserShape } from "./TeaserShape.jsx";
import { Unseen } from "./Unseen.jsx";
import { forCount } from "../../shared/for-count.js";

const bar = (className, key) => <span aria-hidden="true" className={`nl-loading-bar ${className}`} key={key} />;
const bars = (count, className) => Array.from({ length: count }, (_, index) => bar(className, index));

/** @type {import("../lib/report-shape.js").HeroWords} */
const UNSEEN_HERO = {
  title: "Score after the first 3 fixes",
  share: false,
  change: "",
  fixes: "",
  problems: "7",
  rest: "open problems: 1 critical · 3 warnings · 3 notices",
  path: true,
  empty: false,
  why: "The site score counts every problem on every page, so it sits below most page scores (the middle page scores 100)."
};

/** @description The score card's own words, unseen, so on a phone its loading shape wraps as the card does in whatever
 * font and width draw it.
 * @param {{ words: import("../lib/report-shape.js").HeroWords }} props */
const ScoreWords = ({ words }) => (
  <div aria-hidden="true" className="nl-skel-words nl-unseen" inert>
    <div className="nl-skel-score-head">
      <h2 className="nl-card-title">
        <Unseen>{words.title}</Unseen>
      </h2>
      <div className="nl-skel-score-links">
        <button className="text-button nl-skel-score-link" type="button">
          <Unseen>History</Unseen>
        </button>
        {words.share && (
          <button className="text-button nl-skel-score-link" type="button">
            <Unseen>Share this win</Unseen>
          </button>
        )}
      </div>
    </div>
    <p className="nl-skel-score-figure">
      <Unseen>{words.path ? "00 → 00" : "00/100"}</Unseen>
    </p>
    <p className="nl-skel-score-facts">
      {words.change && (
        <span className="nl-skel-score-change">
          <Unseen>{words.change}</Unseen>
        </span>
      )}
      {words.fixes && (
        <button className="text-button nl-skel-score-link nl-skel-score-fixes" type="button">
          <Unseen>{words.fixes}</Unseen>
        </button>
      )}
      <span>
        <Unseen>
          <strong>{words.problems}</strong> {words.rest}
        </Unseen>
      </span>
    </p>
    <div className="nl-loading-bar nl-skel-score-bar" />
    <div className="nl-loading-bar nl-skel-score-steps" />
    {words.empty && (
      <p className="nl-skel-score-empty">
        <Unseen>None of the open problems moves the score on its own. Work down the list below.</Unseen>
      </p>
    )}
    {words.why && (
      <p className="nl-caption nl-skel-score-why">
        <Unseen>{words.why}</Unseen>
      </p>
    )}
  </div>
);

/** @description The report header's words, unseen, in boxes that take the header's own layout rules, so the title, the
 * lines under it and the buttons wrap where the report's do.
 * @param {{ compared?: boolean, pageLimit?: number }} props */
const ReportHeadShape = ({ compared = false, pageLimit = 0 }) => (
  <>
    <div aria-hidden="true" className="nl-skel-report-main nl-unseen">
      <div className="nl-skel-report-title">
        <span className="nl-host">
          <Unseen>example-site.</Unseen>
          <wbr />
          <Unseen>com</Unseen>
        </span>{" "}
        <span className="nl-skel-report-pages">
          <Unseen>00 pages</Unseen>
        </span>
      </div>
      <p className="nl-skel-report-meta">
        <span>
          <Unseen>Checked 26 December 2026</Unseen>
        </span>
        {compared && (
          <span>
            <Unseen>compared with 26 December 2026</Unseen>
          </span>
        )}
        {pageLimit > 0 && (
          <span>
            <Unseen>{`stopped at the ${formatCount(pageLimit)}-page limit`}</Unseen>
          </span>
        )}
      </p>
    </div>
    <div className="nl-skel-report-actions">
      <HeaderActionsShape />
    </div>
  </>
);

const UNSEEN_KEY = ["Critical 00", "Warning 000", "Notices only 00", "No problems 000"];

/** @description The "Pages by section" map while the report loads: its title, key, rows and, past the three a phone
 * shows, the link to the rest, so each wraps as the map's own does. Where the card sits beside the side column its rows
 * draw the map's squares, so they wrap onto more lines as the card narrows.
 * @param {{ squares: number[] }} props */
const MapShape = ({ squares }) => (
  <div aria-hidden="true" className="nl-skel-map nl-unseen" inert>
    <div className="nl-skel-map-head">
      <h3 className="nl-card-title">
        <Unseen>Pages by section</Unseen>
      </h3>
      <div className="nl-map-key">
        <span>
          <Unseen>0 pages a square</Unseen>
        </span>
        <ul className="nl-map-key-list">
          {UNSEEN_KEY.map((words) => (
            <li key={words}>
              <i />
              <Unseen>{words}</Unseen>
            </li>
          ))}
        </ul>
      </div>
    </div>
    <div>
      {squares.map((count, index) => (
        <span className="nl-loading-bar nl-skel-map-row" key={index}>
          <i />
          <span>
            {Array.from({ length: count }, (_, square) => (
              <i key={square} />
            ))}
          </span>
          <i />
        </span>
      ))}
    </div>
    {squares.length > 3 && (
      <span className="nl-skel-map-all">
        <Unseen>
          All {squares.length} {forCount(squares.length, "section", "sections")}
        </Unseen>
      </span>
    )}
  </div>
);

/** @description The report's loading shape. It holds a place for the "Pages by section" map, and for the payment
 * strip when this report showed one before.
 * @param {{ label: string, id?: string }} props */
function ReportSkeleton({ label, id = "" }) {
  const shape = rememberedReportShape(id);
  const { offer = rememberedOpenedOffer(), strip = "", hero = UNSEEN_HERO } = shape;
  const { squares, areas } = foreseenReport(shape);
  const heights = rememberedHeights(reportHeightsKey(id));
  const map = squares.length > 0 && <MapShape squares={squares} />;
  return (
    <div aria-busy="true" aria-label={label} className="nl-skel-report" role="status">
      <div className="nl-skel-report-head" style={heldAt(heights.head)}>
        <ReportHeadShape compared={shape.compared} pageLimit={shape.pageLimit} />
      </div>
      <div className="nl-cols nl-skel-cols">
        <div className="nl-card nl-skel-card nl-skel-hero" data-offer={offer || undefined} style={heldAt(heights.hero)}>
          {bar("nl-skel-head")}
          {bar("nl-skel-big")}
          {bar("nl-skel-meter")}
          {bars(3, "nl-skel-line")}
          <ScoreWords words={hero} />
          {offer && map}
        </div>
        <div className="nl-skel-side">
          <div className="nl-card nl-skel-card nl-skel-areas" style={{ "--areas": areas, ...heldAt(heights.areas) }}>
            {bar("nl-skel-head")}
            {bars(areas, "nl-skel-line")}
          </div>
          {offer && (
            <div className="nl-card nl-skel-card nl-skel-offer" style={heldAt(heights.offer)}>
              {bar("nl-skel-head")}
              {bars(2, "nl-skel-line")}
            </div>
          )}
        </div>
      </div>
      {!offer && map && (
        <div className="nl-card nl-skel-map-card" style={heldAt(heights.map)}>
          {map}
        </div>
      )}
      {strip && <div className="nl-card nl-skel-strip" data-strip={strip} style={heldAt(heights.strip)} />}
      <div className="nl-skel-tabs">{bars(4, "nl-skel-tab")}</div>
      <div className="nl-skel-rows">{bars(6, "nl-skel-row")}</div>
    </div>
  );
}

/** @description The Share view's body while it loads: the send form and its link list, then the "More ways to share"
 * rows, at the heights the view draws them. Given a label it announces itself as loading; inside the page skeleton it
 * stays silent.
 * @param {{ label?: string }} props
 */
export function ShareViewShape({ label = "" }) {
  return (
    <div
      aria-busy={label ? true : undefined}
      aria-hidden={label ? undefined : true}
      aria-label={label || undefined}
      className="nl-skel-share"
      role={label ? "status" : undefined}
    >
      <div className="nl-skel-share-send">
        {bar("nl-skel-share-head")}
        {bar("nl-skel-share-lede")}
        <div className="nl-skel-share-field">
          <div className="nl-skel-share-input">
            {bar("nl-skel-share-label")}
            {bar("nl-skel-share-box")}
          </div>
          {bar("nl-skel-share-button")}
        </div>
        {bar("nl-skel-share-options")}
        <div className="nl-skel-share-list">{bar("nl-skel-share-line")}</div>
      </div>
      <div className="nl-skel-share-more">
        {bar("nl-skel-share-head")}
        <div className="nl-skel-share-rows">{bars(4, "nl-skel-share-row")}</div>
      </div>
    </div>
  );
}

/** @type {string[][][]} */
const UNSEEN_TILES = [
  Array(2).fill(["Content inventory", "Connect Search Console"]),
  [["Competitor playbook", "Upload a Top Pages export"], ...Array(4).fill(["Content score", "Not set up"])]
];

/** @description The Insights view's body while its panels load, in the shape that replaces it: the overview well
 * with a group of tool tiles for this audit and one for the tools to set up, then an open card for a tool that read
 * this audit and the folded rows of the tools to set up. Given a label it announces itself as loading; inside the page
 * skeleton it stays silent.
 * @param {{ label?: string, id?: string }} props
 */
export function InsightsViewShape({ label = "", id = "" }) {
  const [found, toSetUp] = rememberedReportShape(id).tiles || UNSEEN_TILES;
  const tiles = (/** @type {string[][]} */ words = []) => (
    <div className="nl-skel-insights-tiles">
      {bar("nl-skel-insights-name")}
      <div>
        {words.map(([name, state], index) => (
          <span aria-hidden="true" className="nl-skel-insights-tile" key={index}>
            <span>{name}</span>
            <span>{state}</span>
          </span>
        ))}
      </div>
    </div>
  );
  return (
    <div
      aria-busy={label ? true : undefined}
      aria-hidden={label ? undefined : true}
      aria-label={label || undefined}
      className="nl-skel-insights"
      role={label ? "status" : undefined}
    >
      <div className="nl-skel-insights-overview">
        {tiles(found)}
        {tiles(toSetUp)}
      </div>
      <div className="nl-skel-insights-group">
        {bar("nl-skel-insights-name")}
        <div className="nl-skel-insights-card">
          {bar("nl-skel-insights-summary")}
          <div className="nl-skel-insights-body">
            {bar("nl-skel-insight-title")}
            {bars(2, "nl-skel-insight-line")}
            {bar("nl-skel-insight-body")}
          </div>
        </div>
      </div>
      <div className="nl-skel-insights-group">
        {bar("nl-skel-insights-name")}
        {bars(4, "nl-skel-insights-row")}
      </div>
    </div>
  );
}

/** @description The Repair board while it loads: its filters, its counts (or, for a board with nothing moving yet, the
 * two lines it draws in their place), the count line, "Select all" and the rows.
 * @param {{ id?: string }} props */
function RepairViewShape({ id = "" }) {
  const { moving = false } = rememberedReportShape(id);
  return (
    <div aria-hidden="true" className="nl-skel-board">
      <div className="nl-skel-board-filters">{bars(3, "nl-skel-board-filter")}</div>
      <div className="nl-skel-board-counts" data-empty={!moving || undefined}>
        {moving ? bars(5, "nl-skel-board-count") : bars(2, "nl-skel-board-zero-line")}
      </div>
      {bar("nl-skel-board-line")}
      <div className="nl-skel-board-list">
        {bar("nl-skel-board-all")}
        {bars(6, "nl-skel-board-row")}
      </div>
    </div>
  );
}

const VIEW_SHAPES = {
  repair: { Body: RepairViewShape },
  share: { Body: ShareViewShape },
  insights: { Body: InsightsViewShape }
};

const UNSEEN_META = "example-site.com · Checked 26 December 2026";

/** @param {string} view a report view @param {Partial<import("../lib/report-shape.js").ReportShape>} shape
 * @returns {string[]} the labels of the buttons the view's header draws */
function viewActions(view, shape) {
  if (view === "repair") return (shape.files ?? shape.strip === "paid") ? ["Download fix files"] : [];
  if (view !== "share") return [];
  return shape.shareLink ? ["Download PDF", "Copy client link"] : ["Download PDF"];
}

/** @param {{ label: string, title: string, view?: string, id?: string }} props */
function ViewSkeleton({ label, title, view = "", id = "" }) {
  const { Body = null } = VIEW_SHAPES[view] || {};
  const shape = rememberedReportShape(id);
  const actions = viewActions(view, shape);
  const meta = shape.meta || (shape.listed ? viewMetaLine(...shape.listed) : UNSEEN_META);
  return (
    <div aria-busy="true" aria-label={label} className="nl-skel-view" role="status">
      <div className="nl-skel-view-head" data-files={(view === "repair" && actions.length > 0) || undefined}>
        <div className="nl-skel-view-title">
          <h1>{title}</h1>
          <p aria-hidden="true" className="nl-skel-view-meta">
            <span>{meta}</span>
          </p>
        </div>
        {actions.length > 0 && (
          <div aria-hidden="true" className="nl-ghost nl-skel-view-actions" inert>
            {actions.map((name) => (
              <button className="app-button-secondary" key={name} type="button">
                {name}
              </button>
            ))}
          </div>
        )}
      </div>
      {Body ? <Body id={id} /> : <div className="nl-skel-rows">{bars(6, "nl-skel-row")}</div>}
    </div>
  );
}

/** @param {{ labels: string[], current?: string, className?: string, counted?: string[] }} props counted names the
 *   tabs whose count arrives with the data, so the strip is drawn with a counted strip's gap */
export function TabStrip({ labels, current = "", className = "", counted = [] }) {
  return (
    <div aria-hidden="true" className={`report-tabs nl-skel-tabstrip ${className}`.trim()} inert>
      {labels.map((label) => (
        // eslint-disable-next-line jsx-a11y/anchor-is-valid
        <a aria-current={label === current ? "page" : undefined} key={label}>
          {label}
          {counted.includes(label) && <span className="nl-tab-count" />}
        </a>
      ))}
    </div>
  );
}

/** @param {{ label: string }} props */
function SettingsSkeleton({ label }) {
  const tab = settingsTabFromPath(useLocation().pathname);
  const tabs = settingsTabs(true);
  return (
    <div aria-busy="true" aria-label={label} className="app-page nl-page settings-page" role="status">
      <PageHeader title="Settings" />
      <TabStrip
        className="settings-tabs"
        current={(tabs.find(([key]) => key === tab) || tabs[0])[1]}
        labels={tabs.map(([, name]) => name)}
      />
      <div aria-hidden="true" className="settings-panel">
        {settingsSkeletonCards(tab).map((rows, index) => (
          <section className="app-card nl-skel-section" key={index}>
            <div className="app-card-head">{bar("nl-skel-head")}</div>
            <div className="nl-loading">
              {Array.from({ length: rows }, (_, row) => (
                <span className="nl-loading-bar" key={row} style={{ width: `${72 - row * 18}%` }} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** @description Holds the places of a list page's header buttons: a "more" menu and the primary action. */
export function HeaderActionsShape() {
  return (
    <>
      {bar("nl-skel-action-menu", "menu")}
      {bar("nl-skel-action-main", "main")}
    </>
  );
}

/** @description Holds the place of a list's search field. */
export function SearchShape() {
  return <div className="nl-skel-search">{bar("nl-skel-search-box")}</div>;
}

/** @param {{ label: string, title: string, body: "cards" | "table", described?: boolean, tabs?: string[], counted?: string[], tabsClass?: string, tools?: boolean }} props */
function PageSkeleton({
  label,
  title,
  body,
  described = false,
  tabs = [],
  counted = [],
  tabsClass = "",
  tools = false
}) {
  return (
    <div aria-busy="true" aria-label={label} className="app-page nl-page nl-skel-page" role="status">
      <PageHeader
        actions={tools ? <HeaderActionsShape /> : undefined}
        description={described ? bar("nl-skel-lede") : undefined}
        title={title}
      />
      {tabs.length > 0 && <TabStrip className={tabsClass} counted={counted} labels={tabs} />}
      {tools && <SearchShape />}
      {body === "cards" && (
        <div aria-hidden="true" className="nl-cols nl-skel-cols">
          <div className="nl-card nl-skel-card">
            {bar("nl-skel-head")}
            {bar("nl-skel-big")}
            {bars(3, "nl-skel-line")}
          </div>
          <div className="nl-card nl-skel-card">
            {bar("nl-skel-head")}
            {bars(4, "nl-skel-line")}
          </div>
        </div>
      )}
      <div className="nl-skel-rows">{bars(body === "cards" ? 5 : 6, "nl-skel-row")}</div>
    </div>
  );
}

/** @param {{ hidden?: boolean }} props */
export function AuditFormShape({ hidden = false }) {
  return (
    <div aria-busy="true" aria-label="Loading the audit form" hidden={hidden} role="status">
      {/* eslint-disable jsx-a11y/label-has-associated-control */}
      <form aria-hidden="true" className="audit-form audit-form-shape" inert>
        <label>Page or site URL</label>
        <div className="audit-row">
          <input placeholder="https://example.com" readOnly tabIndex={-1} type="text" />
          <button tabIndex={-1} type="button">
            Run an audit
          </button>
        </div>
        <div className="audit-options">
          <div>
            <label>How many pages</label>
            <select tabIndex={-1}>
              <option>Quick check</option>
            </select>
            <p className="field-note">{`Up to ${formatCount(SELF_SERVE_MAX_CRAWL_PAGES)} pages per audit.`}</p>
          </div>
          <div>
            <label>Audit scope</label>
            <select tabIndex={-1}>
              <option>Any site</option>
            </select>
          </div>
        </div>
        <details className="audit-more">
          <summary tabIndex={-1}>More options</summary>
        </details>
      </form>
      {/* eslint-enable jsx-a11y/label-has-associated-control */}
    </div>
  );
}

/** @description The first-use "Track a site" page while its code loads: the drawing, the intro and the form's fields.
 * @param {{ label: string, title: string }} props */
function FirstSiteSkeleton({ label, title }) {
  return (
    <div aria-busy="true" aria-label={label} className="app-page nl-page nl-skel-page nl-skel-first" role="status">
      <PageHeader description={bar("nl-skel-lede")} title={title} />
      <div aria-hidden="true" className="nl-skel-track">
        {bar("nl-skel-track-art")}
        {bar("nl-skel-track-title")}
        {bar("nl-skel-track-text")}
        <div className="nl-skel-track-form">
          {["site", "competitors", "focus"].map((field) => (
            <Fragment key={field}>
              {bar("nl-skel-track-label")}
              {bar("nl-skel-track-input")}
            </Fragment>
          ))}
          {bar("nl-skel-track-hint")}
          {bar("nl-skel-track-button")}
        </div>
      </div>
    </div>
  );
}

/** @typedef {{ shape: "first-site", title: string } | { shape: "report", id?: string } | { shape: "view", title: string, view?: string, id?: string } | { shape: "settings" } | { shape: "cards" | "table", title: string, described?: boolean, tabs?: string[], counted?: string[], tabsClass?: string, tools?: boolean }} PageShape */

/** @param {{ message?: import("react").ReactNode, page?: boolean, shape?: PageShape }} props */
export function LoadingAuditState({ message, page = false, shape }) {
  const newLook = useNewLook();
  const label = String(message || "Loading").replace(/…$/, "");
  if (page && newLook && (shape?.shape === "report" || shape?.shape === "view") && expectsLockedReport(shape.id))
    return <TeaserShape id={shape.id} label={label} view={shape.shape === "view" ? shape.title : ""} />;
  if (page && newLook && shape?.shape === "report") return <ReportSkeleton label={label} id={shape.id} />;
  if (page && newLook && shape?.shape === "first-site") return <FirstSiteSkeleton label={label} title={shape.title} />;
  if (page && newLook && shape?.shape === "view") return <ViewSkeleton label={label} {...shape} />;
  if (page && newLook && shape?.shape === "settings") return <SettingsSkeleton label={label} />;
  if (page && newLook && (shape?.shape === "cards" || shape?.shape === "table"))
    return <PageSkeleton body={shape.shape} label={label} {...shape} />;
  if (page && newLook)
    return (
      <div className="app-page nl-page" aria-busy="true">
        <SkeletonRows label={label} rows={4} />
      </div>
    );
  return (
    <div className="loading-state">
      <div className="scan-orbit" aria-hidden="true" />
      <div>
        {!page && <p className="beta-eyebrow">Running audit</p>}
        <h2>{message || "Loading your pages in a browser…"}</h2>
        {!page && <p>Small sites finish quickly. Large or JavaScript-heavy sites take longer.</p>}
      </div>
    </div>
  );
}

/** @param {{
 *   message: import("react").ReactNode,
 *   title?: import("react").ReactNode,
 *   hint?: import("react").ReactNode,
 *   children?: import("react").ReactNode
 * }} props
 */
export function ErrorAuditState({
  message,
  title = "Audit didn’t finish",
  hint = "Check the URL and run it again. Some sites block automated browsers.",
  children
}) {
  return (
    <div className="empty-state error-state">
      <p className="beta-eyebrow">{title}</p>
      <h2>{message}</h2>
      <p>{hint}</p>
      {children}
    </div>
  );
}
