import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatCount, formatLoadMs } from "../../lib/format.js";
import { scoreClass } from "../../lib/score-tone.js";
import { TableExportMenu } from "./TableExportMenu.jsx";
import { newLookOn } from "../../lib/new-look.js";
import { fitColumns } from "./fit-columns.js";
import { useUrlState } from "../../lib/use-url-state.js";
import { useUrlSort } from "../../lib/use-url-list.js";
import { PagerButtons } from "../../components/look/PagerButtons.jsx";

const redirects = (page) => Number(page.status) >= 300 && Number(page.status) < 400;
/** @param {{ status?: number | string }} page
 * @param {boolean} [newLook]
 */
const scored = (page, newLook = newLookOn()) => !(newLook && redirects(page));

function inlinksLabel(page) {
  if (page.inlinks == null) return "–";
  return page.contentInlinks == null ? `${page.inlinks}` : `${page.inlinks} · ${page.contentInlinks} in text`;
}

function inlinksTitle(page) {
  if (page.inlinks == null) return "";
  const linking = page.inlinks === 1 ? "1 page links here" : `${page.inlinks} pages link here`;
  return page.contentInlinks == null
    ? linking
    : `${linking}, ${page.contentInlinks} from their main text rather than menus or footers`;
}

function indexableLabel(page) {
  if (page.indexable === true) return "Yes";
  if (page.indexable === false) return `No: ${page.indexabilityReasons?.[0] || "blocked"}`;
  return "–";
}

function pageLoadLabel(page) {
  if (page.rendered === false)
    return `HTML only${page.responseTimeMs ? ` · ${formatLoadMs(page.responseTimeMs)}` : ""}`;
  return `${formatLoadMs(page.loadDurationMs)}${page.loadSettled === false ? " · timed out" : ""}`;
}

const pathOf = (page) => {
  try {
    return page.path || new URL(page.url).pathname || "/";
  } catch {
    return page.url;
  }
};

const COLUMNS = [
  { key: "page", label: "Page", width: "minmax(160px, 1.4fr)", always: true },
  { key: "score", label: "Score", width: "60px", always: true },
  { key: "problems", label: "Problems", width: "76px", always: true },
  {
    key: "indexable",
    label: "Indexable",
    width: "minmax(96px, 0.7fr)",
    shown: true,
    value: (page) => (page.indexable == null ? "" : "set")
  },
  { key: "h1", label: "H1", width: "minmax(160px, 1.2fr)", shown: true, value: (page) => page.h1 },
  { key: "words", label: "Words", width: "64px", shown: true, value: (page) => page.wordCount },
  { key: "linkScore", label: "Link score", width: "76px", value: (page) => page.linkScore },
  { key: "inlinks", label: "Inlinks", width: "96px", value: (page) => page.inlinks },
  { key: "links", label: "Links", width: "60px", value: (page) => page.internalLinks },
  {
    key: "broken",
    label: "Broken",
    width: "64px",
    value: (page) => (page.brokenLinks || 0) + (page.brokenImages || 0)
  },
  { key: "load", label: "Load", width: "88px", value: (page) => page.loadDurationMs ?? page.responseTimeMs },
  { key: "schema", label: "Schema", width: "minmax(120px, 0.8fr)", value: (page) => page.schemaTypes?.length }
];

const PAGE_SIZE = 25;

/** @param {boolean} ready whether the table is on the page
 * @returns {[{ room: number, gap: number }, import("react").RefObject<HTMLDivElement>]} the width a row's tracks may use and the gap between them, kept up to date as the table resizes */
function useRowRoom(ready) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [room, setRoom] = useState({ room: 0, gap: 0 });
  useLayoutEffect(() => {
    const table = ref.current;
    if (!table || !newLookOn()) return undefined;
    const measure = () => {
      const row = table.querySelector(".page-table-row");
      if (!row) return;
      const style = getComputedStyle(row);
      const next = {
        room: row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        gap: parseFloat(style.columnGap) || 0
      };
      setRoom((current) => (current.room === next.room && current.gap === next.gap ? current : next));
    };
    measure();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    return () => observer.disconnect();
  }, [ready]);
  return [room, ref];
}

function linkedPagePath() {
  try {
    return new URLSearchParams(window.location.search).get("page") || "";
  } catch {
    return "";
  }
}

function pagePathOf(page) {
  try {
    const url = new URL(page.url);
    return `${url.pathname}${url.search}`;
  } catch {
    return "";
  }
}
const SORTABLE = new Set(["score", "problems"]);
const SORT_KEYS = [...SORTABLE];
const FIRST_SORT = /** @type {{ key: string, dir: "asc" | "desc" }} */ ({ key: "score", dir: "asc" });
const SORT_RESETS = ["pp"];
const FIRST_DIR = { score: "asc", problems: "desc" };
const ORDER_NOTE = {
  "score-asc": "Lowest score first.",
  "score-desc": "Highest score first.",
  "problems-desc": "Most problems first.",
  "problems-asc": "Fewest problems first."
};

const NUMERIC = new Set(["score", "problems", "words", "linkScore", "inlinks", "links", "broken", "load"]);

function sortPages(pages, sort, problemsOf, newLook) {
  const scoreOf = (page) => (scored(page, newLook) && Number.isFinite(Number(page.score)) ? Number(page.score) : null);
  const sign = sort.dir === "asc" ? 1 : -1;
  const byScore = (a, b) => {
    const left = scoreOf(a);
    const right = scoreOf(b);
    if (left === null || right === null) return (left === null ? 1 : 0) - (right === null ? 1 : 0);
    return sign * (left - right);
  };
  const byProblems = (a, b) => sign * (problemsOf(a) - problemsOf(b));
  const [first, second] = sort.key === "problems" ? [byProblems, byScore] : [byScore, byProblems];
  return [...pages].sort((a, b) => first(a, b) || second(a, b) || pathOf(a).localeCompare(pathOf(b)));
}

const filled = (value) => value !== null && value !== undefined && value !== "" && value !== 0 && value !== false;

function cell(key, page, problems) {
  switch (key) {
    case "page":
      return <span title={page.url}>{pathOf(page)}</span>;
    case "score":
      return scored(page) ? (
        <strong className={scoreClass(page.score)}>{page.score}</strong>
      ) : (
        <span title={`Redirects with ${page.status}, so it has no score of its own`}>—</span>
      );
    case "problems":
      return <span>{problems}</span>;
    case "indexable":
      return <span className="page-indexable">{indexableLabel(page)}</span>;
    case "h1":
      return <span>{page.h1 || "missing"}</span>;
    case "words":
      return <span>{Number.isFinite(page.wordCount) ? formatCount(page.wordCount) : page.wordCount}</span>;
    case "linkScore":
      return <span>{page.linkScore ?? "–"}</span>;
    case "inlinks":
      return <span title={inlinksTitle(page)}>{inlinksLabel(page)}</span>;
    case "links":
      return <span>{page.internalLinks}</span>;
    case "broken":
      return <span>{(page.brokenLinks || 0) + (page.brokenImages || 0)}</span>;
    case "load":
      return <span>{pageLoadLabel(page)}</span>;
    default:
      return <span>{page.schemaTypes?.join(", ") || "none"}</span>;
  }
}

export function PageSummaryTable({ pages, problemsByPage = null }) {
  const [picked, setPicked] = useState(() => new Set(COLUMNS.filter((column) => column.shown).map((c) => c.key)));
  const [batch, setBatch] = useUrlState("pp", "", { push: true, keepScroll: true });
  const [sort, setSort] = useUrlSort(FIRST_SORT, SORT_KEYS, { resets: SORT_RESETS });
  const [linked] = useState(linkedPagePath);
  const listStart = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [space, tableRef] = useRowRoom(Boolean(pages?.length));
  useEffect(() => {
    if (!linked) return;
    const shown = [...document.querySelectorAll("[data-linked-page]")].find((node) => node.getClientRects().length);
    shown?.scrollIntoView({ block: "center" });
  }, [linked]);
  if (!pages?.length) return <p className="quiet-note">No page details were saved for this audit.</p>;
  const problemsOf = (page) =>
    problemsByPage ? problemsByPage.get(page.url) || 0 : page.critical + page.warnings + page.notices;
  const available = COLUMNS.filter((column) => column.always || pages.some((page) => filled(column.value(page))));
  const visible = available.filter((column) => column.always || picked.has(column.key));
  const toggle = (key) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const { shown: fitted, hidden: squeezed } = fitColumns(visible, space.room, space.gap);
  const template = { gridTemplateColumns: fitted.map((column) => column.width).join(" ") };
  const paged = newLookOn() && pages.length > PAGE_SIZE;
  const sortable = newLookOn();
  const sorted = sortable ? sortPages(pages, sort, problemsOf, sortable) : pages;
  const linkedIndex = linked ? sorted.findIndex((page) => pagePathOf(page) === linked) : -1;
  const asked = Math.floor(Number(batch) || 0);
  const begin =
    asked > 0 ? (asked - 1) * PAGE_SIZE : linkedIndex > 0 ? Math.floor(linkedIndex / PAGE_SIZE) * PAGE_SIZE : 0;
  const first = paged ? Math.min(begin, Math.floor((pages.length - 1) / PAGE_SIZE) * PAGE_SIZE) : 0;
  const isLinked = (page) => linkedIndex >= 0 && pagePathOf(page) === linked;
  const sortBy = (key) =>
    setSort((current) =>
      current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: FIRST_DIR[key] }
    );
  const turnTo = (start) => setBatch(String(start / PAGE_SIZE + 1));
  const rows = paged ? sorted.slice(first, first + PAGE_SIZE) : sorted;
  return (
    <>
      <div
        aria-label={paged ? "Current page" : undefined}
        data-paged-list={paged ? "" : undefined}
        ref={listStart}
        role={paged ? "group" : undefined}
        tabIndex={-1}
      >
        <TableExportMenu
          filename="crawled-pages"
          label="crawled pages"
          rows={[
            [
              "Page",
              "Score",
              "Indexable",
              "Link score",
              "Inlinks",
              "Inlinks from page text",
              "Critical",
              "Warnings",
              "Notices",
              "H1",
              "Words",
              "Internal links",
              "Broken links",
              "Broken images",
              "Load (ms)",
              "Rendered",
              "Schema"
            ],
            ...pages.map((page) => [
              page.url,
              page.score,
              indexableLabel(page),
              page.linkScore,
              page.inlinks ?? "",
              page.contentInlinks ?? "",
              page.critical,
              page.warnings,
              page.notices,
              page.h1,
              page.wordCount,
              page.internalLinks,
              page.brokenLinks || 0,
              page.brokenImages || 0,
              page.rendered === false ? page.responseTimeMs : page.loadDurationMs,
              page.rendered === false ? "No" : "Yes",
              (page.schemaTypes || []).join("; ")
            ])
          ]}
        >
          {available.some((column) => !column.always) && (
            <fieldset className="report-menu-field page-table-columns">
              <legend>Columns</legend>
              {available
                .filter((column) => !column.always)
                .map((column) => (
                  <label key={column.key}>
                    <input checked={picked.has(column.key)} onChange={() => toggle(column.key)} type="checkbox" />
                    {column.label}
                  </label>
                ))}
            </fieldset>
          )}
        </TableExportMenu>
        {sortable && (
          <p className="page-table-caption" id="page-table-order">
            {ORDER_NOTE[`${sort.key}-${sort.dir}`]}
            {squeezed.length > 0 && (
              <span className="page-table-squeezed">{` Hidden to fit this width: ${squeezed.map((column) => column.label).join(", ")}.`}</span>
            )}
          </p>
        )}
        <div
          aria-describedby={sortable ? "page-table-order" : undefined}
          aria-label="Crawled pages"
          className="page-table page-table-fit"
          ref={tableRef}
          role="table"
        >
          <div className="page-table-row page-table-head" role="row" style={template}>
            {fitted.map((column) => {
              const canSort = sortable && SORTABLE.has(column.key);
              const on = canSort && sort.key === column.key;
              return (
                <span
                  aria-sort={canSort ? (on ? (sort.dir === "asc" ? "ascending" : "descending") : "none") : undefined}
                  className={NUMERIC.has(column.key) ? "page-table-num" : undefined}
                  key={column.key}
                  role="columnheader"
                >
                  {canSort ? (
                    <button className="rr5-sort" onClick={() => sortBy(column.key)} type="button">
                      {column.label}
                      <span aria-hidden="true" className={on ? "rr5-sort-mark rr5-sort-on" : "rr5-sort-mark"}>
                        {on && sort.dir === "asc" ? "↑" : "↓"}
                      </span>
                    </button>
                  ) : (
                    column.label
                  )}
                </span>
              );
            })}
          </div>
          {rows.map((page) => (
            <div
              aria-current={isLinked(page) ? "true" : undefined}
              className="page-table-row"
              data-linked-page={isLinked(page) ? "" : undefined}
              key={page.url}
              role="row"
              style={template}
            >
              {fitted.map((column) => (
                <span
                  className={NUMERIC.has(column.key) ? "page-table-cell page-table-num" : "page-table-cell"}
                  key={column.key}
                  role="cell"
                >
                  {cell(column.key, page, problemsOf(page))}
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className="page-card-list" aria-label="Crawled pages mobile summary">
          {rows.map((page) => (
            <article
              aria-current={isLinked(page) ? "true" : undefined}
              className="page-summary-card"
              data-linked-page={isLinked(page) ? "" : undefined}
              key={`card-${page.url}`}
            >
              <div>
                <span>{pathOf(page)}</span>
                {scored(page) ? (
                  <strong className={scoreClass(page.score)}>{newLookOn() ? page.score : `${page.score}/100`}</strong>
                ) : (
                  <span>{`Redirects (${page.status})`}</span>
                )}
              </div>
              <dl>
                {visible
                  .filter((column) => !["page", "score"].includes(column.key))
                  .map((column) => (
                    <div key={column.key}>
                      <dt>{column.label}</dt>
                      <dd>{cell(column.key, page, problemsOf(page))}</dd>
                    </div>
                  ))}
              </dl>
            </article>
          ))}
        </div>
      </div>
      {paged && (
        <div className="page-table-footer">
          <span aria-live="polite">{`${formatCount(first + 1)}–${formatCount(first + rows.length)} of ${formatCount(pages.length)} ${pages.length === 1 ? "page" : "pages"}`}</span>
          <PagerButtons
            canNext={first + PAGE_SIZE < pages.length}
            canPrevious={first > 0}
            className="page-table-pager"
            drawn={first}
            listStart={listStart}
            onNext={() => turnTo(first + PAGE_SIZE)}
            onPrevious={() => turnTo(Math.max(0, first - PAGE_SIZE))}
          />
        </div>
      )}
    </>
  );
}
