import { useRef } from "react";
import { flushSync } from "react-dom";
import { SearchShape, TabStrip } from "../../../components/AuditStates.jsx";
import { Badge, EmptyState } from "../../../components/AppStates.jsx";
import { ClickRow } from "../../../components/look/ClickRow.jsx";
import EmptyArt from "../../../components/look/EmptyArt.jsx";
import { Icon } from "../../../components/Icon.jsx";
import { formatShortDate } from "../../../lib/format.js";
import { scoreClass } from "../../../lib/score-tone.js";
import { shortDate } from "../../../lib/look-date.js";
import { TrendLine } from "../../../components/look/TrendLine.jsx";
import { NoMatches } from "../../../components/look/Look.jsx";
import { CLIENT_TABS } from "../../../lib/client-tabs.js";
import { TREND_CHECKS, PAGE_SIZE, plural, firstOnPage, signed } from "./helpers.js";
import { ProspectsNew } from "./Prospects.jsx";
import { ProposalsNew } from "./Proposals.jsx";
import { WidgetNew } from "./Widget.jsx";
import { ListSearch, ListPager } from "./ListControls.jsx";

export function ClientsTab({
  active,
  activeTotal,
  archived,
  archivedTotal,
  look,
  query,
  onQuery,
  page,
  onPage,
  onOpen,
  openHost,
  onAdd,
  onProspects,
  showArchived,
  setShowArchived,
  sort,
  onSort
}) {
  const searchBox = useRef(/** @type {HTMLInputElement | null} */ (null));
  const archiveToggle = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const listStart = useRef(/** @type {HTMLDivElement | null} */ (null));
  const searchRow = useRef(/** @type {HTMLLabelElement | null} */ (null));
  const list = (props) =>
    look ? (
      <ClientTable {...props} openHost={openHost} />
    ) : (
      <ClientList clients={props.clients} label={props.label} onOpen={props.onOpen} />
    );
  if (!activeTotal && !archivedTotal) {
    return (
      <div className="agency-empty">
        {look && (
          <span aria-hidden="true" className="agency-empty-visual">
            <EmptyArt kind="client" />
          </span>
        )}
        <h2>No clients yet</h2>
        <p>
          Audit a client’s site, or send them the new client form. Each one shows up here with their score, portal
          logins and work log.
        </p>
        <button className="app-button" onClick={onAdd} type="button">
          <Icon name="plus" size={14} />
          Add a client
        </button>
        <p className="agency-empty-more">
          Looking for new clients?{" "}
          <button className="text-button" onClick={onProspects} type="button">
            Check a list of prospects
          </button>
        </p>
      </div>
    );
  }
  const first = look ? firstOnPage(page, active.length) : 0;
  const toggleArchived = () => {
    flushSync(() => setShowArchived(!showArchived));
    archiveToggle.current?.focus();
  };
  const nothingActive = Boolean(look) && !activeTotal && !query.trim() && !showArchived;
  return (
    <>
      {look && activeTotal > 0 && (
        <ListSearch
          rowRef={searchRow}
          ref={searchBox}
          label="Search clients"
          onChange={onQuery}
          placeholder="Search by name or domain"
          value={query}
        />
      )}
      {look && query.trim() && !active.length && !archived.length ? (
        <NoMatches
          actions={
            <button
              className="rl-text-link"
              onClick={() => {
                onQuery("");
                searchBox.current?.focus();
              }}
              type="button"
            >
              Clear search
            </button>
          }
          title={`No clients match “${query.trim()}”.`}
        />
      ) : active.length > 0 ? (
        <div ref={listStart} role="group" aria-label="Current page" data-paged-list="" tabIndex={-1}>
          {list({
            clients: look ? active.slice(first, first + PAGE_SIZE) : active,
            label: sort ? "Clients" : "Clients, needing attention first",
            onOpen,
            onSort,
            sort
          })}
        </div>
      ) : nothingActive ? (
        <EmptyState
          action={
            <button className="app-button" onClick={toggleArchived} type="button">
              See archived clients
            </button>
          }
          art="client"
          size="page"
          text={"Open one to restore it, and it comes back to this list."}
          title="Every client is archived"
        />
      ) : (
        !activeTotal && <p className="agency-note">Every client is archived.</p>
      )}
      {look && (
        <ListPager
          blockStart={searchRow}
          first={first}
          listStart={listStart}
          noun="clients"
          onPage={onPage}
          shown={Math.min(PAGE_SIZE, active.length - first)}
          total={active.length}
        />
      )}
      {archived.length > 0 && !nothingActive && (
        <div className="agency-list-foot">
          <span>{active.length > 1 ? "Reports waiting and falling scores come first." : ""}</span>
          <button className="text-button" onClick={toggleArchived} ref={archiveToggle} type="button">
            {showArchived ? "Hide archived" : `${archived.length} archived. See them`}
          </button>
        </div>
      )}
      {showArchived && archived.length > 0 && list({ clients: archived, label: "Archived clients", onOpen })}
    </>
  );
}

function ClientList({ clients, label, onOpen }) {
  return (
    <div className="agency-table">
      <div aria-hidden="true" className="agency-table-head">
        <span>Client</span>
        <span>Score</span>
        <span>Last audit</span>
        <span>Portal</span>
      </div>
      <ul aria-label={label}>
        {clients.map((client) => (
          <li key={client.host}>
            <button className="agency-client-row" onClick={() => onOpen(client.host)} type="button">
              <span className="agency-client-name">
                <strong>{client.name || client.host}</strong>
                {client.name && <span>{client.host}</span>}
              </span>
              <span className="agency-client-score">
                {client.lastNotScored ? (
                  <span className="agency-muted">Not scored</span>
                ) : (
                  <span className={scoreClass(client.lastScore, "agency-score")}>{client.lastScore ?? "–"}</span>
                )}
                {client.scoreChange < 0 && <span className="agency-drop">−{Math.abs(client.scoreChange)}</span>}
              </span>
              <span className="agency-muted">{formatShortDate(client.lastAuditAt)}</span>
              <span className="agency-muted">
                {client.portalUsers.length ? plural(client.portalUsers.length, "login") : "Not invited"}
              </span>
              <span className="agency-client-flag">
                {client.awaitingApproval && <Badge tone="warn">Awaiting approval</Badge>}
                {client.archived && <Badge>Archived</Badge>}
              </span>
              <span aria-hidden="true" className="agency-chevron">
                ›
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SortHead({ label, field, sort, onSort, className }) {
  const on = sort?.key === field;
  if (!onSort) {
    return (
      <th className={className} scope="col">
        {label}
      </th>
    );
  }
  return (
    <th aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={className} scope="col">
      <button className="agency-nl-sort" onClick={() => onSort(field)} type="button">
        {label}
        <span aria-hidden="true" className={on ? "agency-nl-sort-mark agency-nl-sort-on" : "agency-nl-sort-mark"}>
          {on && sort.dir === "asc" ? "↑" : "↓"}
        </span>
      </button>
    </th>
  );
}

const TAB_LABELS = Object.fromEntries(CLIENT_TABS);
const COUNTED_TABS = [TAB_LABELS.clients];
const TAB_VIEWS = { prospects: ProspectsNew, proposals: ProposalsNew, widget: WidgetNew };

/** @param {{ tab?: string }} props the Clients tab the address asks for, so its own shape loads */
export function ClientsLoading({ tab = "clients" }) {
  const bar = (className = "") => <span className={`nl-loading-bar agency-nl-bar ${className}`} />;
  const Tab = TAB_VIEWS[tab];
  if (Tab)
    return (
      <div className="agency-nl-loading">
        <TabStrip
          className="agency-tabs"
          counted={COUNTED_TABS}
          current={TAB_LABELS[tab]}
          labels={Object.values(TAB_LABELS)}
        />
        <Tab ghost />
      </div>
    );
  return (
    <div aria-busy="true" aria-label="Loading clients" className="agency-nl-loading" role="status">
      <TabStrip className="agency-tabs" counted={COUNTED_TABS} current="Clients" labels={Object.values(TAB_LABELS)} />
      <SearchShape />
      <table aria-hidden="true" className="nl-table agency-nl-table agency-nl-clients">
        <thead>
          <tr>
            <th className="agency-nl-client">Client</th>
            <th className="nl-num agency-nl-score">Score</th>
            <th className="nl-num agency-nl-change">Change</th>
            <th className="agency-nl-trend">Trend</th>
            <th className="agency-nl-date">Last audit</th>
            <th className="agency-nl-portal">Portal</th>
          </tr>
        </thead>
        <tbody>
          {[44, 32, 50, 38].map((width) => (
            <tr key={width}>
              <td className="agency-nl-client">
                <span className="nl-loading-bar agency-nl-bar" style={{ width: `${width}%` }} />
              </td>
              <td className="nl-num agency-nl-score">{bar("agency-nl-bar-short")}</td>
              <td className="nl-num agency-nl-change">{bar("agency-nl-bar-short")}</td>
              <td className="agency-nl-trend">{bar("agency-nl-bar-trend")}</td>
              <td className="agency-nl-date">{bar("agency-nl-bar-date")}</td>
              <td className="agency-nl-portal">{bar("agency-nl-bar-date")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function moveFocus(event) {
  const step = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[event.key];
  if (!step || event.metaKey || event.ctrlKey || event.altKey) return;
  const links = [...event.currentTarget.querySelectorAll("tbody [data-row-link]")];
  const index = links.indexOf(/** @type {Element} */ (document.activeElement));
  if (index < 0) return;
  event.preventDefault();
  /** @type {HTMLElement} */ (links[Math.min(links.length - 1, Math.max(0, index + step))]).focus();
}

function ClientTable({ clients, label, onOpen, openHost, sort = null, onSort = null }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="agency-nl-scroll" onKeyDown={moveFocus}>
      <table aria-label={label} className="nl-table agency-nl-table agency-nl-clients">
        <thead>
          <tr>
            <th className="agency-nl-client" scope="col">
              Client
              {onSort && !sort && <span className="agency-nl-order"> · needing attention first</span>}
            </th>
            <SortHead className="nl-num agency-nl-score" field="score" label="Score" onSort={onSort} sort={sort} />
            <SortHead className="nl-num agency-nl-change" field="change" label="Change" onSort={onSort} sort={sort} />
            <th className="agency-nl-trend" scope="col">
              Trend
            </th>
            <SortHead className="agency-nl-date" field="date" label="Last audit" onSort={onSort} sort={sort} />
            <th className="agency-nl-portal" scope="col">
              Portal
            </th>
          </tr>
        </thead>
        <tbody>
          {clients.map((client) => {
            const history = (client.scoreHistory || []).map((point) => point.score);
            const change = typeof client.scoreChange === "number" ? client.scoreChange : null;
            return (
              <ClickRow
                aria-current={client.host === openHost ? "true" : undefined}
                className="agency-nl-row"
                key={client.host}
                onOpen={() => onOpen(client.host)}
              >
                <td className="agency-nl-client">
                  <button
                    className="agency-nl-open nl-host-line"
                    data-row-host={client.host}
                    data-row-link=""
                    onClick={() => onOpen(client.host)}
                    type="button"
                  >
                    <span className="agency-nl-name nl-host-cell" title={client.name || client.host}>
                      {client.name || client.host}
                    </span>
                    {client.name && (
                      <span className="agency-nl-host nl-host-meta" title={client.host}>
                        {client.host}
                      </span>
                    )}
                  </button>
                  {client.awaitingApproval && <span className="agency-nl-flag">Report waiting</span>}
                  {client.archived && <span className="agency-nl-flag agency-nl-flag-plain">Archived</span>}
                </td>
                <td className="nl-num agency-nl-score">
                  {client.lastNotScored ? <span className="agency-nl-muted">–</span> : (client.lastScore ?? "–")}
                </td>
                <td className={`nl-num agency-nl-change${change < 0 ? " nl-bad" : ""}`}>
                  {change === null ? "–" : signed(change)}
                </td>
                <td className="agency-nl-trend">
                  {history.length >= TREND_CHECKS ? (
                    <TrendLine label={`Score over 12 weeks: ${history.join(", ")}`} values={history} />
                  ) : (
                    <span className="agency-nl-muted">–</span>
                  )}
                </td>
                <td className="agency-nl-date">{shortDate(client.lastAuditAt) || "–"}</td>
                <td className="agency-nl-portal">
                  {client.portalUsers.length ? plural(client.portalUsers.length, "login") : "Not invited"}
                </td>
              </ClickRow>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
