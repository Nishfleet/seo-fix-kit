import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { PageHeader } from "../../components/AppShell.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { Icon } from "../../components/Icon.jsx";
import { SidePanel } from "../../components/SidePanel.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { TimeZoneSelect } from "../../components/TimeZoneSelect.jsx";
import { prospectRows } from "../../../shared/agency-prospects.js";
import { LEAD_CATEGORIES, leadRows } from "../../../shared/agency-leads.js";
import { formatDate, formatDay, formatShortDate } from "../../lib/format.js";
import { disableAuditWidget, enableAuditWidget, pollAuditJob } from "../../lib/requests.js";
import { queryKeys } from "../../lib/queries.js";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import { UI_LANGUAGES } from "../../../shared/ui-language.js";
import "./reports-new.css";
import "./agency.css";
import { scoreClass } from "../../lib/score-tone.js";
import { useNewLook } from "../../lib/new-look.js";
import { shortDate } from "../../lib/look-date.js";
import { TrendLine } from "../../components/look/TrendLine.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { LoadingState, NoMatches } from "../../components/look/Look.jsx";
import { shownNextStepOn } from "../../../shared/proposal-shown-day.js";
import { useRestoreFocus } from "../../lib/use-restore-focus.js";

import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { SENDER_DOMAINS_ENABLED } from "../../../shared/feature-switches.js";

/** @description A trend needs three checks: two only draw a straight line between them (the rule Sites follows). */
const TREND_CHECKS = 3;

const enc = encodeURIComponent;
const get = (path) => apiFetch(path, { fallbackError: "This didn’t load. Try again." });
const send = (method, path, body) => apiFetch(path, { method, body, fallbackError: "That didn’t save. Try again." });
const KEYS = {
  clients: ["agency", "clients"],
  prospects: ["agency", "prospects"],
  proposals: ["agency", "proposals"],
  widget: ["agency", "widget"],
  sender: ["agency", "sender"]
};
const TABS = [
  ["clients", "Clients"],
  ["prospects", "Prospects"],
  ["proposals", "Proposals"],
  ["widget", "Lead widget"]
];
const PAGE_SIZE = 25;
const ACCESS_STATUS = [
  ["", "Not asked"],
  ["requested", "Requested"],
  ["granted", "Granted"],
  ["not-needed", "Not needed"]
];

export default function AgencyPage() {
  const look = useNewLook();
  const clients = useQuery({ queryKey: KEYS.clients, queryFn: () => get("/api/agency/clients") });
  const [tab, setTab] = useState("clients");
  const { search } = useLocation();
  const [openHost, setOpenHost] = useState("");
  const [seenSearch, setSeenSearch] = useState("");
  const followUps =
    useQuery({
      queryKey: KEYS.proposals,
      queryFn: () => get("/api/agency/proposals"),
      enabled: Boolean(clients.data?.unlocked)
    }).data?.followUps || 0;
  if (search !== seenSearch) {
    setSeenSearch(search);
    const wanted = new URLSearchParams(search).get("tab");
    if (TABS.some(([key]) => key === wanted)) setTab(wanted);
    const host = new URLSearchParams(search).get("client");
    if (host) {
      setTab("clients");
      setOpenHost(host);
    }
  }
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [clientSort, setClientSort] = useState(/** @type {{ key: string, dir: string } | null} */ (null));
  const [clientQuery, setClientQuery] = useState("");
  const [clientPage, setClientPage] = useState(0);
  const data = clients.data?.unlocked ? clients.data : null;
  const active = data ? sortByAttention(data.clients.filter((client) => !client.archived)) : [];
  const archived = data ? data.clients.filter((client) => client.archived) : [];
  const scored = active.filter((client) => typeof client.lastScore === "number");
  const average = scored.length
    ? Math.round(scored.reduce((sum, client) => sum + client.lastScore, 0) / scored.length)
    : null;
  const words = look ? clientQuery.trim().toLowerCase() : "";
  const found = (client) =>
    !words ||
    [client.name, client.host].some((text) =>
      String(text || "")
        .toLowerCase()
        .includes(words)
    );
  const shown = (look && clientSort ? sortClients(active, clientSort) : active).filter(found);
  const archivedShown = archived.filter(found);
  const openClient = data?.clients.find((client) => client.host === openHost) || null;
  const order = [...shown, ...(showArchived ? archivedShown : [])].map((client) => client.host);
  const openIndex = order.indexOf(openHost);
  const onSort = (key) =>
    setClientSort((current) =>
      current?.key === key ? { key, dir: current.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }
    );
  const addButton = data?.clients.length > 0 && (
    <button className="app-button" onClick={() => setAdding(true)} type="button">
      {!look && <Icon name="plus" size={14} />}
      Add a client
    </button>
  );
  const showClients = () => {
    setTab("clients");
    setShowArchived(true);
  };
  return (
    <div className={`app-page agency-page${look ? " nl-page" : ""}`}>
      <PageHeader
        title="Clients"
        description={
          active.length
            ? `${plural(active.length, "client")}${average === null ? "" : ` · average score ${average}`}`
            : "Reports, a portal and a work log for every client site."
        }
        actions={
          data && (
            <>
              <PageMenu
                archivedCount={archived.length}
                data={data}
                onArchived={showClients}
                onSettings={() => setTab("settings")}
              />
              {addButton}
            </>
          )
        }
      />
      {clients.isPending && (look ? <ClientsLoading /> : <SkeletonRows rows={3} label="Loading clients" />)}
      {clients.isError && <LoadError error={clients.error} onRetry={() => clients.refetch()} what="your clients" />}
      {clients.data && !clients.data.unlocked && <LockedCard />}
      {data && (
        <>
          <Attention
            awaiting={active.filter((client) => client.awaitingApproval)}
            newIntake={data.newIntake}
            onAdd={() => setAdding(true)}
            onOpen={setOpenHost}
          />
          {tab === "settings" ? (
            <button className="text-button agency-back" onClick={() => setTab("clients")} type="button">
              ‹ Clients
            </button>
          ) : (
            <div aria-label="Agency tools" className="report-tabs agency-tabs" role="tablist">
              {TABS.map(([key, label]) => (
                <button aria-selected={tab === key} key={key} onClick={() => setTab(key)} role="tab" type="button">
                  {label}
                  {key === "clients" && active.length > 0 && <span className="agency-tab-count">{active.length}</span>}
                  {key === "proposals" && followUps > 0 && (
                    <span aria-label={`${followUps} to follow up`} className="agency-tab-count agency-tab-due">
                      {followUps}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {tab === "clients" && (
            <ClientsTab
              active={shown}
              activeTotal={active.length}
              onSort={onSort}
              sort={clientSort}
              archived={archivedShown}
              archivedTotal={archived.length}
              onPage={setClientPage}
              onQuery={(value) => {
                setClientQuery(value);
                setClientPage(0);
              }}
              page={clientPage}
              query={clientQuery}
              look={look}
              onAdd={() => setAdding(true)}
              onOpen={setOpenHost}
              openHost={openClient ? openHost : ""}
              onProspects={() => setTab("prospects")}
              setShowArchived={setShowArchived}
              showArchived={showArchived}
            />
          )}
          {tab === "prospects" && (look ? <ProspectsNew /> : <ProspectsTab />)}
          {tab === "proposals" && (look ? <ProposalsNew /> : <ProposalsTab />)}
          {tab === "widget" && (look ? <WidgetNew /> : <WidgetTab />)}
          {tab === "settings" && <SettingsTab />}
          {openClient && (
            <ClientPanel
              client={openClient}
              key={openClient.host}
              look={look}
              onClose={() => {
                setOpenHost((host) => (host === openClient.host ? "" : host));
                focusClientRow(openClient.host);
              }}
              onNext={openIndex >= 0 && openIndex < order.length - 1 ? () => setOpenHost(order[openIndex + 1]) : null}
              onPrevious={openIndex > 0 ? () => setOpenHost(order[openIndex - 1]) : null}
              position={openIndex >= 0 ? `${openIndex + 1} of ${order.length}` : ""}
              workspace={data.workspace}
            />
          )}
          {adding && <AddClient data={data} onClose={() => setAdding(false)} />}
        </>
      )}
    </div>
  );
}

const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

function sortByAttention(list) {
  const rank = (client) => (client.awaitingApproval ? 0 : client.scoreChange < 0 ? 1 : 2);
  const score = (client) => (typeof client.lastScore === "number" ? client.lastScore : -1);
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 1 ? a.scoreChange - b.scoreChange : score(a) - score(b)) ||
      String(b.lastAuditAt).localeCompare(String(a.lastAuditAt))
  );
}

const LockedCard = () => (
  <section className="app-card agency-locked" aria-labelledby="agency-locked">
    <div className="app-card-head">
      <h2 id="agency-locked">Run your agency from one place</h2>
    </div>
    <p className="app-card-text">
      Check a list of prospects at once and see who needs you most, turn an audit into a proposal with a price and a
      booking link, give clients their own portal on your domain, and keep a dated log of every fix. Included with
      Agency Workspace.
    </p>
    <a className="app-button" href="/beta/billing">
      See Agency Workspace
    </a>
  </section>
);

function Dialog({ label, className = "", onClose, children, onKeyDown = undefined }) {
  useRestoreFocus();
  const ref = useRef(/** @type {HTMLDialogElement | null} */ (null));
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      aria-label={label}
      className={`agency-dialog ${className}`}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      ref={ref}
    >
      <div className="agency-dialog-body">
        <button aria-label="Close" className="agency-dialog-close" onClick={onClose} type="button">
          <Icon name="x" size={16} />
        </button>
        {children}
      </div>
    </dialog>
  );
}

function PageMenu({ data, archivedCount, onArchived, onSettings }) {
  const ref = useRef(/** @type {HTMLDetailsElement | null} */ (null));
  const close = () => ref.current?.removeAttribute("open");
  return (
    <details className="agency-menu" ref={ref}>
      <summary aria-label="More client options" className="app-button-secondary">
        <Icon name="more" size={16} />
      </summary>
      <div className="agency-menu-list">
        <CopyButton className="agency-menu-item" label="Copy client portal link" value={data.portalUrl} />
        <IntakeLink url={data.intakeUrl} variant="menu" />
        <hr />
        <button
          className="agency-menu-item"
          onClick={() => {
            close();
            onSettings();
          }}
          type="button"
        >
          {SENDER_DOMAINS_ENABLED ? "Client emails and sending domain" : "Client emails and intake form"}
        </button>
        {archivedCount > 0 && (
          <button
            className="agency-menu-item"
            onClick={() => {
              close();
              onArchived();
            }}
            type="button"
          >{`Archived clients (${archivedCount})`}</button>
        )}
        <a className="agency-menu-item" href="/docs/client-reporting" rel="noopener" target="_blank">
          How client reporting works
        </a>
      </div>
    </details>
  );
}

function Attention({ awaiting, newIntake, onOpen, onAdd }) {
  if (!awaiting.length && !newIntake.length) return null;
  return (
    <div className="agency-attention">
      {awaiting.length > 0 && (
        <p>
          <span aria-hidden="true" className="agency-dot" />
          <span>
            <strong>{plural(awaiting.length, "client report")}</strong> {awaiting.length === 1 ? "waits" : "wait"} for
            your approval before {awaiting.length === 1 ? "it emails" : "they email"} out.
          </span>
          {awaiting.length === 1 ? (
            <a href={`/beta/reports/${enc(awaiting[0].awaitingApproval.reportId)}#client-summary`}>Review</a>
          ) : (
            <button className="text-button" onClick={() => onOpen(awaiting[0].host)} type="button">
              Review
            </button>
          )}
        </p>
      )}
      {newIntake.length > 0 && (
        <p>
          <span aria-hidden="true" className="agency-dot agency-dot-new" />
          <span>
            <strong>{plural(newIntake.length, "new client")}</strong> filled in your form.
          </span>
          <button className="text-button" onClick={onAdd} type="button">
            See answers
          </button>
        </p>
      )}
    </div>
  );
}

function ListSearch({ label, placeholder, value, onChange }) {
  return (
    <label className="rl-search">
      <Icon name="search" size={16} />
      <span className="nl-visually-hidden">{label}</span>
      <input onChange={(event) => onChange(event.target.value)} placeholder={placeholder} type="search" value={value} />
    </label>
  );
}

const firstOnPage = (page, total) => Math.min(page, Math.max(0, Math.ceil(total / PAGE_SIZE) - 1)) * PAGE_SIZE;

function ListPager({ first, shown, total, noun, onPage }) {
  if (total <= PAGE_SIZE) return null;
  const count = (value) => value.toLocaleString("en-US");
  return (
    <footer className="rl-foot">
      <span aria-live="polite" className="rl-range">
        {`${count(first + 1)} – ${count(first + shown)} of ${count(total)} ${noun}`}
      </span>
      <span className="agency-nl-pager">
        <button
          className="app-button-secondary"
          disabled={first === 0}
          onClick={() => onPage(first / PAGE_SIZE - 1)}
          type="button"
        >
          Previous
        </button>
        <button
          className="app-button-secondary"
          disabled={first + PAGE_SIZE >= total}
          onClick={() => onPage(first / PAGE_SIZE + 1)}
          type="button"
        >
          Next
        </button>
      </span>
    </footer>
  );
}

function ClientsTab({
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
  const list = (props) =>
    look ? (
      <ClientTable {...props} openHost={openHost} />
    ) : (
      <ClientList clients={props.clients} label={props.label} onOpen={props.onOpen} />
    );
  if (!activeTotal && !archivedTotal) {
    return (
      <div className="agency-empty">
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
  return (
    <>
      {look && activeTotal > 0 && (
        <ListSearch label="Search clients" onChange={onQuery} placeholder="Search by name or domain" value={query} />
      )}
      {look && query.trim() && !active.length && !archived.length ? (
        <NoMatches
          actions={
            <button className="rl-text-link" onClick={() => onQuery("")} type="button">
              Clear search
            </button>
          }
          title={`No clients match “${query.trim()}”.`}
        />
      ) : active.length > 0 ? (
        list({
          clients: look ? active.slice(first, first + PAGE_SIZE) : active,
          label: sort ? "Clients" : "Clients, needing attention first",
          onOpen,
          onSort,
          sort
        })
      ) : (
        !activeTotal && <p className="agency-note">Every client is archived.</p>
      )}
      {look && (
        <ListPager
          first={first}
          noun="clients"
          onPage={onPage}
          shown={Math.min(PAGE_SIZE, active.length - first)}
          total={active.length}
        />
      )}
      {archived.length > 0 && (
        <div className="agency-list-foot">
          <span>{active.length > 1 ? "Reports waiting and falling scores come first." : ""}</span>
          <button className="text-button" onClick={() => setShowArchived(!showArchived)} type="button">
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

const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : "0");

const CLIENT_SORTS = {
  score: (client) => (typeof client.lastScore === "number" ? client.lastScore : -1),
  change: (client) => (typeof client.scoreChange === "number" ? client.scoreChange : -999),
  date: (client) => Date.parse(client.lastAuditAt || "") || 0
};

function sortClients(list, sort) {
  const value = CLIENT_SORTS[sort.key];
  return [...list].sort((a, b) => (sort.dir === "desc" ? value(b) - value(a) : value(a) - value(b)));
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

function ClientsLoading() {
  const bar = (className = "") => <span className={`nl-loading-bar agency-nl-bar ${className}`} />;
  return (
    <div aria-busy="true" aria-label="Loading clients" className="agency-nl-loading" role="status">
      <div aria-hidden="true" className="agency-nl-loading-tabs">
        {["Clients", "Prospects", "Proposals", "Lead widget"].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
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

function focusClientRow(host) {
  window.requestAnimationFrame(() =>
    /** @type {HTMLElement | null} */ (document.querySelector(`[data-row-host="${CSS.escape(host)}"]`))?.focus()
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
              <tr
                aria-current={client.host === openHost ? "true" : undefined}
                className="agency-nl-row nl-click-row"
                key={client.host}
                onClick={() => onOpen(client.host)}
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
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AddClient({ data, onClose }) {
  return (
    <Dialog className="agency-add" label="Add a client" onClose={onClose}>
      <h2>Add a client</h2>
      <p className="agency-muted">A client shows up here after the first audit of their site.</p>
      <div className="agency-add-options">
        <div>
          <strong>Audit their site now</strong>
          <span className="agency-muted">Run an audit from Home. The report becomes their first one.</span>
          <a className="app-button" href="/beta#new-audit">
            Start an audit
          </a>
        </div>
        <div>
          <strong>Send them the new client form</strong>
          <span className="agency-muted">
            Their goals, competitors, keywords and location land here, ready to start the first audit.
          </span>
          <IntakeLink url={data.intakeUrl} />
        </div>
      </div>
      {data.newIntake.map((submission) => (
        <IntakeAnswers key={submission.id} submission={submission} />
      ))}
    </Dialog>
  );
}

function ClientPanel({ client, look, workspace, onClose, onNext = null, onPrevious = null, position = "" }) {
  const queryClient = useQueryClient();
  const accessDone = client.access.filter((row) => row.status === "granted" || row.status === "not-needed").length;
  const [portalEmail, setPortalEmail] = useState("");
  const [regional, setRegional] = useState({ language: client.language || "", timeZone: client.timeZone || "" });
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEYS.clients });
  const update = useMutation({
    mutationFn: (/** @type {Record<string, unknown>} */ body) =>
      send("PATCH", `/api/agency/clients/${enc(client.host)}`, body),
    onSuccess: refresh
  });
  const setRegionalField = (field, value) => {
    setRegional((current) => ({ ...current, [field]: value }));
    update.mutate({ [field]: value });
  };
  const addUser = useMutation({
    mutationFn: () => send("POST", `/api/agency/clients/${enc(client.host)}/portal-users`, { email: portalEmail }),
    onSuccess: () => {
      setPortalEmail("");
      refresh();
    }
  });
  const removeUser = useMutation({
    mutationFn: (/** @type {string} */ id) => send("DELETE", `/api/agency/portal-users/${enc(id)}`),
    onSuccess: refresh
  });
  const error = update.error || addUser.error || removeUser.error;
  const implementation = client.implementation;
  const languageName = UI_LANGUAGES[regional.language] || `Default (${UI_LANGUAGES[workspace?.language] || "English"})`;
  const latest = `/beta/reports/${enc(client.lastReportId)}`;
  const name = client.name || client.host;
  const body = (
    <>
      <p className="agency-muted">
        {client.name ? <>{client.host} · </> : ""}
        {plural(client.reports, "audit")} · last {look ? shortDate(client.lastAuditAt) : formatDay(client.lastAuditAt)}
      </p>
      {look ? (
        <PanelScore client={client} />
      ) : (
        <div className="agency-panel-score">
          {client.lastNotScored ? (
            <Badge tone="warn">Not scored: error page</Badge>
          ) : (
            <strong className={scoreClass(client.lastScore, "agency-score")}>{client.lastScore ?? "–"}</strong>
          )}
          {typeof client.scoreChange === "number" && client.scoreChange !== 0 && (
            <span className={client.scoreChange > 0 ? "agency-rise" : "agency-drop"}>
              {client.scoreChange > 0 ? "+" : "−"}
              {Math.abs(client.scoreChange)} since the last check
            </span>
          )}
        </div>
      )}
      {look ? (
        <>
          {client.awaitingApproval && (
            <p className="agency-panel-line">{`The report from ${shortDate(client.awaitingApproval.since || client.lastAuditAt)} waits for your approval before it emails out.`}</p>
          )}
          {typeof client.toFix === "number" && (
            <p className="agency-panel-line">
              {`${plural(client.toFix, "problem")} to fix${typeof client.fixedSinceLast === "number" ? ` · ${client.fixedSinceLast} fixed since the last check` : ""}.`}
            </p>
          )}
        </>
      ) : (
        (client.awaitingApproval || typeof implementation?.rate === "number") && (
          <p className="agency-panel-line">
            {client.awaitingApproval &&
              `The report from ${formatDay(client.awaitingApproval.since || client.lastAuditAt)} waits for your approval before it emails out. `}
            {typeof implementation?.rate === "number" &&
              `${implementation.shipped} of ${implementation.recommended} recommended fixes shipped since ${formatDay(implementation.from)}.`}
          </p>
        )
      )}
      <div className="agency-panel-actions">
        {client.awaitingApproval ? (
          <>
            <a className="app-button" href={`/beta/reports/${enc(client.awaitingApproval.reportId)}#client-summary`}>
              Review and send report
            </a>
            <a className="app-button-secondary" href={latest}>
              Latest report
            </a>
          </>
        ) : (
          <a className="app-button" href={latest}>
            Latest report
          </a>
        )}
      </div>
      {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
      {addUser.data?.invited === false && (
        <StatusMessage tone="info">
          Login added, but the invite email didn’t send. Copy the portal link and send it to them yourself.
        </StatusMessage>
      )}
      <div className="agency-sections">
        {!client.archived && (
          <Section label="Portal logins" value={client.portalUsers.length || "None"}>
            {client.portalUsers.length > 0 && (
              <ul className="agency-list" aria-label="Portal logins">
                {client.portalUsers.map((user) => (
                  <li key={user.id}>
                    <span>{user.email}</span>
                    <span className="app-card-subtle">
                      {user.lastLoginAt ? <>{`Signed in ${formatShortDate(user.lastLoginAt)}`}</> : "Not signed in yet"}
                    </span>
                    <ConfirmButton
                      confirmLabel={`Remove ${user.email}`}
                      label="Remove"
                      onConfirm={() => removeUser.mutate(user.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
            <form
              className="agency-inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                addUser.mutate();
              }}
            >
              <label htmlFor={`portal-${client.host}`}>Give a client portal login</label>
              <div className="agency-row">
                <input
                  autoComplete="off"
                  id={`portal-${client.host}`}
                  onChange={(event) => setPortalEmail(event.target.value)}
                  placeholder="name@client.com"
                  required
                  type="email"
                  value={portalEmail}
                />
                <button className="app-button-secondary" disabled={addUser.isPending} type="submit">
                  {addUser.isPending ? "Adding…" : "Add login"}
                </button>
              </div>
            </form>
          </Section>
        )}
        <Section label="Work log">
          <WorkLog host={client.host} />
        </Section>
        <Section label="Access" value={`${accessDone} of ${client.access.length}`}>
          <AccessChecklist host={client.host} items={client.access} />
        </Section>
        {client.intake.length > 0 && (
          <Section label="Intake answers" value={formatDay(client.intake[0].createdAt)}>
            {client.intake.map((submission) => (
              <IntakeAnswers key={submission.id} submission={submission} />
            ))}
          </Section>
        )}
        {!client.archived && (
          <Section label="Language and time zone" value={languageName}>
            <div className="client-regional">
              <div className="regional-field">
                <label htmlFor={`client-language-${client.host}`}>Report and email language</label>
                <select
                  disabled={update.isPending}
                  id={`client-language-${client.host}`}
                  onChange={(event) => setRegionalField("language", event.target.value)}
                  value={regional.language}
                >
                  <option value="">Workspace default ({UI_LANGUAGES[workspace?.language] || "English"})</option>
                  {Object.entries(UI_LANGUAGES).map(([code, name]) => (
                    <option key={code} lang={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="regional-field">
                <label htmlFor={`client-zone-${client.host}`}>Time zone for report emails</label>
                <TimeZoneSelect
                  defaultLabel={`Workspace default (${workspace?.timeZone || "UTC"})`}
                  disabled={update.isPending}
                  id={`client-zone-${client.host}`}
                  onChange={(timeZone) => setRegionalField("timeZone", timeZone)}
                  value={regional.timeZone}
                />
              </div>
            </div>
          </Section>
        )}
        <Section label="More" value={client.archived ? "Restore client" : "Intake link, archive"}>
          <div className="agency-actions">
            {!client.archived && <IntakeLink host={client.host} manage url={client.intakeUrl} />}
            <button
              className="text-button"
              disabled={update.isPending}
              onClick={() => update.mutate({ archived: !client.archived })}
              type="button"
            >
              {client.archived ? "Restore client" : "Archive client"}
            </button>
          </div>
        </Section>
      </div>
    </>
  );
  if (!look)
    return (
      <Dialog className="agency-panel" label={name} onClose={onClose}>
        <h2>{name}</h2>
        {body}
      </Dialog>
    );
  const stepping = Boolean(onNext || onPrevious);
  return (
    <SidePanel
      bodyClassName="agency-dialog-body"
      className="agency-nl-panel"
      onClose={onClose}
      step={stepping ? { noun: "client", position, onPrevious: onPrevious || null, onNext: onNext || null } : null}
      title={name}
    >
      {body}
    </SidePanel>
  );
}

function PanelScore({ client }) {
  const history = client.scoreHistory || [];
  const change = typeof client.scoreChange === "number" ? client.scoreChange : null;
  return (
    <div className="agency-nl-score-block">
      <div className="agency-nl-figure">
        <span className="agency-nl-caption">Score</span>
        <span className="agency-nl-value">
          {client.lastNotScored ? "Not scored" : (client.lastScore ?? "–")}
          {change !== null && change !== 0 && (
            <span
              className={`agency-nl-delta${change < 0 ? " nl-bad" : ""}`}
            >{`${signed(change)} since the last check`}</span>
          )}
        </span>
        {client.lastNotScored && <span className="agency-nl-caption">The last audit reached an error page.</span>}
      </div>
      {history.length >= TREND_CHECKS && (
        <div className="agency-nl-history">
          <ScoreChart
            height={140}
            label="Score over the last 12 weeks"
            points={history.map((point) => ({ label: shortDate(point.at), value: point.score }))}
            scale
          />
        </div>
      )}
    </div>
  );
}

function Section({ label, value = "", children }) {
  return (
    <details className="agency-section">
      <summary>
        <span>{label}</span>
        {value !== "" && <span className="agency-muted">{value}</span>}
      </summary>
      <div className="agency-section-body">{children}</div>
    </details>
  );
}

function WorkLog({ host }) {
  const key = ["agency", "log", host];
  const queryClient = useQueryClient();
  const log = useQuery({ queryKey: key, queryFn: () => get(`/api/agency/clients/${enc(host)}/log`) });
  const [note, setNote] = useState("");
  const add = useMutation({
    mutationFn: () => send("POST", `/api/agency/clients/${enc(host)}/log`, { note }),
    onSuccess: (data) => {
      setNote("");
      queryClient.setQueryData(key, data);
    }
  });
  return (
    <div className="agency-log">
      <form
        className="agency-row"
        onSubmit={(event) => {
          event.preventDefault();
          add.mutate();
        }}
      >
        <input
          aria-label="Add a note"
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Add a note, like “Sent the monthly report”"
          required
          value={note}
        />
        <button className="app-button-secondary" disabled={add.isPending} type="submit">
          Add note
        </button>
      </form>
      {log.isPending && <SkeletonRows rows={2} label="Loading the work log" />}
      {log.isError && <LoadError error={log.error} onRetry={() => log.refetch()} what="the work log" />}
      {log.data && (
        <ol className="agency-timeline" aria-label="Work log">
          {log.data.entries.map((entry, index) => (
            <li key={`${entry.at}-${index}`}>
              <time dateTime={entry.at}>{formatDate(entry.at)}</time>
              <span>
                {entry.reportId ? <a href={`/beta/reports/${enc(entry.reportId)}`}>{entry.text}</a> : entry.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function LeadFinder({ onUse, quiet = false }) {
  const [category, setCategory] = useState(LEAD_CATEGORIES[0].key);
  const [city, setCity] = useState("");
  const [picked, setPicked] = useState(/** @type {Set<string>} */ (new Set()));
  const search = useMutation({
    mutationFn: () => send("POST", "/api/agency/leads", { category, city }),
    onSuccess: (data) => setPicked(new Set(data.leads.filter((lead) => lead.website).map((lead) => lead.website)))
  });
  const leads = search.data?.leads || [];
  const withSite = leads.filter((lead) => lead.website).length;
  const toggle = (website) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(website)) next.delete(website);
      else next.add(website);
      return next;
    });
  return (
    <section className={quiet ? "agency-nl-leads" : "app-card"} aria-labelledby="agency-leads">
      <div className="app-card-head">
        <h2 id="agency-leads">Find businesses to pitch</h2>
      </div>
      <p className="app-card-text">
        Pick a type of business and a city. We list the ones on OpenStreetMap, then you check their sites in one go.{" "}
        <a href="/docs/win-clients" rel="noopener" target="_blank">
          How to win clients
        </a>
      </p>
      <form
        className="agency-row agency-lead-form"
        onSubmit={(event) => {
          event.preventDefault();
          search.mutate();
        }}
      >
        <label className="visually-hidden" htmlFor="lead-category">
          Type of business
        </label>
        <select id="lead-category" onChange={(event) => setCategory(event.target.value)} value={category}>
          {LEAD_CATEGORIES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
        <label className="visually-hidden" htmlFor="lead-city">
          City or town
        </label>
        <input
          id="lead-city"
          onChange={(event) => setCity(event.target.value)}
          placeholder="City or town, like Leeds, UK"
          value={city}
        />
        <button
          className={quiet ? "app-button-secondary" : "app-button"}
          disabled={search.isPending || city.trim().length < 2}
          type="submit"
        >
          {search.isPending ? "Searching…" : "Find businesses"}
        </button>
      </form>
      {search.error && <StatusMessage tone="error">{search.error.message}</StatusMessage>}
      {search.data && (
        <>
          <p className="app-card-subtle">
            {leads.length
              ? `${leads.length} ${search.data.label.toLowerCase()} in ${search.data.area || search.data.city}. ${withSite} have a website${leads.length > withSite ? `, ${leads.length - withSite} don’t, which makes them leads for a new site` : ""}.`
              : `No ${search.data.label.toLowerCase()} found in ${search.data.area || search.data.city} yet. Try a nearby city.`}
          </p>
          {leads.length > 0 && (
            <>
              <div className="agency-lead-actions">
                <button
                  className={quiet ? "app-button-secondary" : "app-button"}
                  disabled={!picked.size}
                  onClick={() => onUse([...picked].slice(0, 100))}
                  type="button"
                >
                  {picked.size === 1 ? "Check 1 site" : `Check ${Math.min(picked.size, 100)} sites`}
                </button>
                <TableExport filename={`leads-${search.data.category}`} label="leads" rows={leadRows(leads)} />
              </div>
              <ul className="agency-list agency-leads" aria-label="Businesses found">
                {leads.map((lead) => (
                  <li key={lead.osmUrl}>
                    <label aria-label={lead.name} className="agency-lead">
                      <input
                        checked={Boolean(lead.website) && picked.has(lead.website)}
                        disabled={!lead.website}
                        onChange={() => toggle(lead.website)}
                        type="checkbox"
                      />
                      <span>
                        <strong>{lead.name}</strong>
                        <span className="app-card-subtle">
                          {[lead.website ? new URL(lead.website).hostname : "No website", lead.phone, lead.address]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="app-card-subtle agency-lead-credit">{search.data.attribution}</p>
        </>
      )}
    </section>
  );
}

function ProspectsTab() {
  const queryClient = useQueryClient();
  const prospects = useQuery({
    queryKey: KEYS.prospects,
    queryFn: () => get("/api/agency/prospects"),
    refetchInterval: (query) =>
      (query.state.data?.prospects || []).some((row) => row.status === "queued" || row.status === "running")
        ? 5000
        : false
  });
  const [list, setList] = useState("");
  const start = useMutation({
    mutationFn: () => send("POST", "/api/agency/prospects", { list }),
    onSuccess: (data) => {
      setList("");
      queryClient.setQueryData(KEYS.prospects, data);
    }
  });
  const rows = prospects.data?.prospects || [];
  const done = rows.filter((row) => row.status === "done").length;
  return (
    <>
      <LeadFinder
        onUse={(sites) => {
          setList(sites.join("\n"));
          document.getElementById("prospect-list")?.focus();
        }}
      />
      <section className="app-card" aria-labelledby="agency-prospects">
        <div className="app-card-head">
          <h2 id="agency-prospects">Check a list of prospects</h2>
        </div>
        <p className="app-card-text">
          Paste sites or upload a CSV. Each homepage gets a one-page check, then the list is ranked by how much each
          site needs help. Up to 100 at a time.
        </p>
        <form
          className="aiv-form agency-wide"
          onSubmit={(event) => {
            event.preventDefault();
            start.mutate();
          }}
        >
          <label htmlFor="prospect-list">Websites, one per line</label>
          <textarea
            id="prospect-list"
            onChange={(event) => setList(event.target.value)}
            placeholder={"acme.com\nhttps://shop.example.org"}
            rows={5}
            value={list}
          />
          <label htmlFor="prospect-file">Or upload a CSV</label>
          <input
            accept=".csv,.txt,text/csv,text/plain"
            id="prospect-file"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (file) setList(await file.text());
            }}
            type="file"
          />
          <button className="app-button" disabled={start.isPending || !list.trim()} type="submit">
            {start.isPending ? "Starting…" : "Check these sites"}
          </button>
        </form>
        {start.error && <StatusMessage tone="error">{start.error.message}</StatusMessage>}
        {start.data && (
          <StatusMessage tone="success">
            {start.data.queued === 1 ? "Checking 1 site." : `Checking ${start.data.queued} sites.`}
            {start.data.overLimit ? <> {`${start.data.overLimit} over the limit were left out.`}</> : ""}
          </StatusMessage>
        )}
      </section>
      {prospects.isError && (
        <LoadError error={prospects.error} onRetry={() => prospects.refetch()} what="your prospects" />
      )}
      {rows.length > 0 && (
        <section className="app-card" aria-labelledby="agency-ranked">
          <div className="app-card-head">
            <h2 id="agency-ranked">Who needs you most</h2>
            <span className="app-progress-label">{`${done} of ${rows.length} checked`}</span>
          </div>
          <TableExport filename="prospects" label="prospects" rows={prospectRows(rows)} />
          <ol className="agency-list agency-prospects" aria-label="Prospects ranked by need">
            {rows.map((row) => (
              <li key={row.id}>
                <span className="agency-need">
                  {row.status === "done" ? (
                    <Badge tone={row.need >= 60 ? "bad" : row.need >= 30 ? "warn" : "good"}>{`Need ${row.need}`}</Badge>
                  ) : (
                    <Badge>{row.status === "failed" ? "Failed" : "Checking…"}</Badge>
                  )}
                </span>
                <span>
                  <strong>{row.host}</strong>
                  <span className="app-card-subtle">
                    {row.status === "done" ? (
                      <>
                        {`Score ${row.score}/100 · ${row.critical} critical · ${row.top[0]?.title || "No big problems"}`}
                      </>
                    ) : (
                      row.error || "Waiting for a browser"
                    )}
                  </span>
                </span>
                {row.reportId && (
                  <a className="text-button" href={`/beta/reports/${enc(row.reportId)}`}>
                    Open report
                  </a>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

const NEED_LABEL = (need) => (need >= 60 ? "High" : need >= 30 ? "Medium" : "Low");

function ProspectsNew() {
  const queryClient = useQueryClient();
  const prospects = useQuery({
    queryKey: KEYS.prospects,
    queryFn: () => get("/api/agency/prospects"),
    refetchInterval: (query) =>
      (query.state.data?.prospects || []).some((row) => row.status === "queued" || row.status === "running")
        ? 5000
        : false
  });
  const [checking, setChecking] = useState(false);
  const [finding, setFinding] = useState(false);
  const [fileName, setFileName] = useState("");
  const [list, setList] = useState("");
  const start = useMutation({
    mutationFn: () => send("POST", "/api/agency/prospects", { list }),
    onSuccess: (data) => {
      setList("");
      setChecking(false);
      queryClient.setQueryData(KEYS.prospects, data);
    }
  });
  const rows = prospects.data?.prospects || [];
  const done = rows.filter((row) => row.status === "done").length;
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const words = query.trim().toLowerCase();
  const found = rows.filter(
    (row) =>
      !words ||
      String(row.host || "")
        .toLowerCase()
        .includes(words)
  );
  const first = firstOnPage(page, found.length);
  const onQuery = (value) => {
    setQuery(value);
    setPage(0);
  };
  const checkButton = (
    <button className="app-button-secondary" onClick={() => setChecking(true)} type="button">
      Check a list
    </button>
  );
  return (
    <>
      {prospects.isError && (
        <LoadError error={prospects.error} onRetry={() => prospects.refetch()} what="your prospects" />
      )}
      {prospects.isPending ? (
        <LoadingState label="Loading prospects" rows={4} />
      ) : rows.length ? (
        <>
          <div className="agency-nl-toolbar">
            <span className="agency-nl-muted">
              {done === rows.length ? plural(rows.length, "site") : `${done} of ${rows.length} checked`}, most in need
              first
            </span>
            <span className="agency-nl-toolbar-actions">
              {rows.length > 1 && (
                <details className="agency-nl-more agency-nl-export">
                  <summary className="app-button-secondary">Export</summary>
                  <div className="agency-nl-menu">
                    <TableExport filename="prospects" label="prospects" rows={prospectRows(rows)} />
                  </div>
                </details>
              )}
              {checkButton}
            </span>
          </div>
          {start.data?.overLimit > 0 && (
            <StatusMessage tone="info">{`${start.data.overLimit} sites over the limit of 100 were left out.`}</StatusMessage>
          )}
          <ListSearch label="Search prospects" onChange={onQuery} placeholder="Search by site" value={query} />
          {words && !found.length && (
            <NoMatches
              actions={
                <button className="rl-text-link" onClick={() => onQuery("")} type="button">
                  Clear search
                </button>
              }
              title={`No prospects match “${query.trim()}”.`}
            />
          )}
          <div className="agency-nl-scroll" hidden={!found.length}>
            <table aria-label="Prospects ranked by need" className="nl-table agency-nl-table agency-nl-prospects">
              <thead>
                <tr>
                  <th className="agency-nl-client" scope="col">
                    Site
                  </th>
                  <th className="agency-nl-wide" scope="col">
                    Need
                  </th>
                  <th className="nl-num" scope="col">
                    Score
                  </th>
                  <th className="nl-num agency-nl-wide" scope="col">
                    Critical
                  </th>
                  <th className="agency-nl-top" scope="col">
                    Biggest problem
                  </th>
                </tr>
              </thead>
              <tbody>
                {found.slice(first, first + PAGE_SIZE).map((row) => (
                  <tr key={row.id}>
                    <td className="agency-nl-client">
                      {row.reportId ? (
                        <a className="agency-nl-link" href={`/beta/reports/${enc(row.reportId)}`}>
                          {row.host}
                        </a>
                      ) : (
                        <span className="agency-nl-name">{row.host}</span>
                      )}
                      {row.status === "done" && (
                        <span
                          className={row.need >= 60 ? "agency-nl-need-sub nl-bad" : "agency-nl-need-sub"}
                        >{`${NEED_LABEL(row.need)} need · ${row.need}`}</span>
                      )}
                    </td>
                    {row.status === "done" ? (
                      <>
                        <td className={row.need >= 60 ? "agency-nl-wide nl-bad" : "agency-nl-wide"}>
                          {NEED_LABEL(row.need)} <span className="agency-nl-muted">{row.need}</span>
                        </td>
                        <td className="nl-num">{row.score}</td>
                        <td className="nl-num agency-nl-wide">{row.critical}</td>
                        <td className="agency-nl-top">{row.top[0]?.title || "No big problems"}</td>
                      </>
                    ) : (
                      <td className="agency-nl-muted" colSpan={4}>
                        {row.status === "failed" ? row.error || "The check didn’t finish." : "Checking…"}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ListPager
            first={first}
            noun="prospects"
            onPage={setPage}
            shown={Math.min(PAGE_SIZE, found.length - first)}
            total={found.length}
          />
        </>
      ) : (
        <p className="agency-nl-empty">
          No prospects yet. Paste their sites and each homepage gets a quick check, ranked by need.{" "}
          <button className="agency-nl-text-link" onClick={() => setChecking(true)} type="button">
            Check a list
          </button>
        </p>
      )}
      {checking && (
        <SidePanel
          bodyClassName="agency-dialog-body"
          className="agency-nl-panel"
          onClose={() => setChecking(false)}
          title="Check a list"
        >
          <p className="agency-muted">Up to 100 sites at a time. Each homepage gets a one-page check.</p>
          <form
            className="aiv-form agency-wide agency-nl-form"
            onSubmit={(event) => {
              event.preventDefault();
              start.mutate();
            }}
          >
            <label htmlFor="prospect-list">Websites, one per line</label>
            <textarea
              id="prospect-list"
              onChange={(event) => setList(event.target.value)}
              placeholder={"acme.com\nhttps://shop.example.org"}
              rows={6}
              value={list}
            />
            <div className="agency-nl-file">
              <input
                accept=".csv,.txt,text/csv,text/plain"
                className="nl-visually-hidden"
                id="prospect-file"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    setFileName(file.name);
                    setList(await file.text());
                  }
                }}
                type="file"
              />
              <label className="app-button-secondary" htmlFor="prospect-file">
                Upload a CSV
              </label>
              <span className="agency-nl-muted">{fileName || "or paste above"}</span>
            </div>
            {start.error && <StatusMessage tone="error">{start.error.message}</StatusMessage>}
            <div className="agency-nl-panel-foot">
              <button className="app-button-secondary" onClick={() => setChecking(false)} type="button">
                Cancel
              </button>
              <button className="app-button" disabled={start.isPending || !list.trim()} type="submit">
                {start.isPending ? "Starting…" : "Check these sites"}
              </button>
            </div>
          </form>
          {finding ? (
            <LeadFinder
              onUse={(sites) => {
                setList(sites.join("\n"));
                setFinding(false);
                document.getElementById("prospect-list")?.focus();
              }}
              quiet
            />
          ) : (
            <p className="agency-nl-finder-link">
              No list yet?{" "}
              <button className="agency-nl-text-link" onClick={() => setFinding(true)} type="button">
                Find local businesses to pitch
              </button>
            </p>
          )}
        </SidePanel>
      )}
    </>
  );
}

function nextStepLine(row) {
  if (row.answer === "yes") return "Client said yes";
  if (row.answer === "no") return "Client said no";
  if (!row.nextStepOn) return "";
  return row.followUpDue
    ? `Follow up: no answer by ${shortDate(row.nextStepOn)}`
    : `Next step by ${shortDate(row.nextStepOn)}`;
}

function proposalStep(row) {
  const day = shownNextStepOn(row);
  return row.answer === "yes"
    ? "Client said yes"
    : row.answer === "no"
      ? "Client said no"
      : day
        ? `${row.followUpDue ? "No answer by" : "Next step by"} ${shortDate(day)}`
        : "";
}

function ProposalStatus({ row, phone = false }) {
  const step = proposalStep(row);
  const due = row.followUpDue && <span className="agency-nl-pill-due">Follow up</span>;
  if (phone) {
    return (
      <span className="agency-nl-due">
        {due}
        {[proposalSent(row), step].filter(Boolean).join(" · ")}
      </span>
    );
  }
  return (
    <>
      <span className="agency-nl-status">
        {due}
        {proposalSent(row)}
      </span>
      {step && <span className="agency-nl-due">{step}</span>}
    </>
  );
}

function proposalSent(row) {
  return row.firstViewedAt ? `Opened ${shortDate(row.firstViewedAt)}` : `Sent ${shortDate(row.createdAt)}`;
}

function FollowUpNote({ count }) {
  if (!count) return null;
  return (
    <StatusMessage tone="warning">
      {count === 1
        ? "1 proposal passed its next-step date with no answer. Follow up with the client, or mark their answer."
        : `${count} proposals passed their next-step date with no answer. Follow up with each client, or mark their answers.`}
    </StatusMessage>
  );
}

function useProposalActions() {
  const queryClient = useQueryClient();
  const done = () => queryClient.invalidateQueries({ queryKey: KEYS.proposals });
  const revoke = useMutation({
    mutationFn: (/** @type {string} */ id) => send("DELETE", `/api/agency/proposals/${enc(id)}`),
    onSuccess: done
  });
  const answer = useMutation({
    mutationFn: (/** @type {{id: string, answer: string}} */ input) =>
      send("PUT", `/api/agency/proposals/${enc(input.id)}/answer`, { answer: input.answer }),
    onSuccess: done
  });
  return { revoke, answer };
}

function AnswerButtons({ row, answer, className = undefined }) {
  if (row.answer) {
    return (
      <button
        className={className}
        disabled={answer.isPending}
        onClick={() => answer.mutate({ id: row.id, answer: "" })}
        type="button"
      >
        Clear answer
      </button>
    );
  }
  return (
    <>
      <button
        className={className}
        disabled={answer.isPending}
        onClick={() => answer.mutate({ id: row.id, answer: "yes" })}
        type="button"
      >
        Client said yes
      </button>
      <button
        className={className}
        disabled={answer.isPending}
        onClick={() => answer.mutate({ id: row.id, answer: "no" })}
        type="button"
      >
        Client said no
      </button>
    </>
  );
}

function ProposalsTab() {
  const proposals = useQuery({ queryKey: KEYS.proposals, queryFn: () => get("/api/agency/proposals") });
  const { revoke, answer } = useProposalActions();
  const rows = proposals.data?.proposals || [];
  if (proposals.isPending) return <SkeletonRows rows={2} label="Loading proposals" />;
  if (proposals.isError) return <LoadError error={proposals.error} onRetry={() => proposals.refetch()} />;
  if (!rows.length) {
    return (
      <EmptyState icon="file">
        No proposals yet. Open a report and use “Make a proposal” to turn its fixes into a priced plan with a booking
        link.
      </EmptyState>
    );
  }
  return (
    <section className="app-card" aria-labelledby="agency-proposals">
      <div className="app-card-head">
        <h2 id="agency-proposals">Proposals</h2>
      </div>
      <FollowUpNote count={proposals.data?.followUps || 0} />
      {answer.error && <StatusMessage tone="error">{answer.error.message}</StatusMessage>}
      <ul className="agency-list" aria-label="Proposals">
        {rows.map((row) => (
          <li key={row.id}>
            <span>
              <strong>{row.title}</strong>
              <span className="app-card-subtle">
                {row.clientName || row.host} · {row.price} {row.billing} · {row.items} fixes
              </span>
            </span>
            <span className="app-card-subtle">
              {row.firstViewedAt ? (
                <>{`Opened ${formatDate(row.firstViewedAt)}`}</>
              ) : (
                <>{`Sent ${formatDate(row.createdAt)}`}</>
              )}
              {nextStepLine(row) && (
                <span className={row.followUpDue ? "agency-follow-up" : undefined}>{` · ${nextStepLine(row)}`}</span>
              )}
            </span>
            <span className="agency-actions">
              <CopyButton className="text-button" label="Copy link" value={row.url} />
              <a className="text-button" href={`${row.url}?preview=1`} rel="noreferrer" target="_blank">
                Open
              </a>
              <AnswerButtons answer={answer} className="text-button" row={row} />
              <ConfirmButton
                confirmLabel="Withdraw proposal"
                label="Withdraw"
                onConfirm={() => revoke.mutate(row.id)}
              />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProposalsNew() {
  const proposals = useQuery({ queryKey: KEYS.proposals, queryFn: () => get("/api/agency/proposals") });
  const { revoke, answer } = useProposalActions();
  const rows = proposals.data?.proposals || [];
  if (proposals.isPending) return <LoadingState label="Loading proposals" rows={3} />;
  if (proposals.isError) return <LoadError error={proposals.error} onRetry={() => proposals.refetch()} />;
  if (!rows.length) {
    return (
      <p className="agency-nl-empty">
        No proposals yet. Use Make a proposal on a report to price its fixes.{" "}
        <a className="agency-nl-text-link" href="/beta/reports">
          Open a report
        </a>
      </p>
    );
  }
  return (
    <div className="agency-nl-scroll">
      <FollowUpNote count={proposals.data?.followUps || 0} />
      {revoke.error && <StatusMessage tone="error">{revoke.error.message}</StatusMessage>}
      {answer.error && <StatusMessage tone="error">{answer.error.message}</StatusMessage>}
      <table aria-label="Proposals" className="nl-table agency-nl-table agency-nl-proposals">
        <thead>
          <tr>
            <th className="agency-nl-client" scope="col">
              Proposal
            </th>
            <th scope="col">Client</th>
            <th className="nl-num" scope="col">
              Price
            </th>
            <th className="agency-nl-date" scope="col">
              Status
            </th>
            <th className="agency-nl-actions" scope="col">
              <span className="nl-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className="agency-nl-hoverrow" key={row.id}>
              <td className="agency-nl-client">
                <a className="agency-nl-link" href={`${row.url}?preview=1`} rel="noreferrer" target="_blank">
                  {row.title}
                </a>
                <span className="agency-nl-host">{`${plural(row.items, "fix", "fixes")} priced`}</span>
                <span className="agency-nl-phone-sub">
                  {`${row.clientName || row.host} · ${row.price} ${row.billing}`}
                  <ProposalStatus phone row={row} />
                </span>
              </td>
              <td className="agency-nl-cell-cut">{row.clientName || row.host}</td>
              <td className="nl-num">
                {row.price} <span className="agency-nl-muted">{row.billing}</span>
              </td>
              <td className="agency-nl-date">
                <ProposalStatus row={row} />
              </td>
              <td className="agency-nl-actions">
                <span className="agency-nl-rowactions">
                  <CopyButton className="text-button" label="Copy link" value={row.url} />
                  <details className="agency-nl-more">
                    <summary aria-label={`More for ${row.title}`}>
                      <Icon name="more" size={16} />
                    </summary>
                    <div className="agency-nl-menu">
                      <AnswerButtons answer={answer} row={row} />
                      <ConfirmButton
                        className=""
                        confirmLabel="Withdraw proposal"
                        disabled={revoke.isPending}
                        label="Withdraw"
                        onConfirm={() => revoke.mutate(row.id)}
                      />
                    </div>
                  </details>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WidgetTab() {
  const queryClient = useQueryClient();
  const widget = useQuery({ queryKey: KEYS.widget, queryFn: () => get("/api/agency/widget") });
  const save = useMutation({
    mutationFn: (/** @type {string[]} */ areas) => send("PUT", "/api/agency/widget", { areas }),
    onSuccess: (data) =>
      queryClient.setQueryData(KEYS.widget, (/** @type {Record<string, unknown>} */ old) => ({
        ...old,
        areas: data.areas
      }))
  });
  if (widget.isPending) return <SkeletonRows rows={2} label="Loading the lead widget" />;
  if (widget.isError) return <LoadError error={widget.error} onRetry={() => widget.refetch()} />;
  const chosen = new Set(widget.data.areas);
  const toggle = (area) => {
    const next = new Set(chosen);
    if (next.has(area)) next.delete(area);
    else next.add(area);
    save.mutate([...next]);
  };
  return (
    <>
      <section className="app-card" aria-labelledby="agency-widget-checks">
        <div className="app-card-head">
          <h2 id="agency-widget-checks">Problems your widget shows</h2>
        </div>
        <p className="app-card-text">
          Pick the areas you sell. Visitors see their top problems from these areas only. Leave all off to show the
          biggest problems from any area.
        </p>
        {!widget.data.active && (
          <StatusMessage tone="info">
            Turn the widget on under <a href="/beta/developers/widget">Developers, Audit widget</a> first.
          </StatusMessage>
        )}
        <fieldset className="agency-areas">
          <legend className="sr-only">Areas</legend>
          {widget.data.allAreas.map((area) => (
            <label key={area}>
              <input checked={chosen.has(area)} onChange={() => toggle(area)} type="checkbox" />
              {area}
            </label>
          ))}
        </fieldset>
        {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
      </section>
      <section className="app-card" aria-labelledby="agency-widget-crm">
        <div className="app-card-head">
          <h2 id="agency-widget-crm">Send leads to your CRM</h2>
        </div>
        <p className="app-card-text">
          Every lead is emailed to you. To send it to HubSpot, Pipedrive, a Google Sheet or anything else, add a webhook
          under <a href="/beta/developers/widget">Developers, Audit widget</a>. It gets a signed lead.created event with
          the email, site, score and top problems. In Zapier, paste a “Catch Hook” URL there. A Slack or Teams webhook
          posts the lead to your channel.
        </p>
      </section>
    </>
  );
}

function WidgetNew() {
  const queryClient = useQueryClient();
  const widget = useQuery({ queryKey: KEYS.widget, queryFn: () => get("/api/agency/widget") });
  const save = useMutation({
    mutationFn: (/** @type {string[]} */ areas) => send("PUT", "/api/agency/widget", { areas }),
    onSuccess: (data) =>
      queryClient.setQueryData(KEYS.widget, (/** @type {Record<string, unknown>} */ old) => ({
        ...old,
        areas: data.areas
      }))
  });
  const power = useMutation({
    mutationFn: (/** @type {boolean} */ on) => (on ? enableAuditWidget() : disableAuditWidget()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEYS.widget });
      queryClient.invalidateQueries({ queryKey: queryKeys.auditWidget });
    }
  });
  if (widget.isPending) return <LoadingState label="Loading the lead widget" rows={4} />;
  if (widget.isError) return <LoadError error={widget.error} onRetry={() => widget.refetch()} />;
  const chosen = new Set(widget.data.areas);
  const toggle = (area) => {
    const next = new Set(chosen);
    if (next.has(area)) next.delete(area);
    else next.add(area);
    save.mutate([...next]);
  };
  return (
    <div className="agency-nl-rows">
      <div className="agency-nl-setting">
        <div>
          <h3 id="agency-widget-title">Widget</h3>
          <p>An audit box on your site that turns visitors into leads.</p>
          <p className="agency-nl-switch-state">
            {widget.data.active
              ? "On. Visitors can run an audit from the box on your site."
              : "Off. Visitors can't run an audit from the box."}
          </p>
        </div>
        <div className="agency-nl-setting-control">
          <button
            aria-checked={widget.data.active}
            aria-labelledby="agency-widget-title"
            className={`app-switch${widget.data.active ? " on" : ""}`}
            disabled={power.isPending}
            onClick={() => power.mutate(!widget.data.active)}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
          {widget.data.active && (
            <a className="agency-nl-text-link" href="/beta/developers/widget">
              Embed code and style
            </a>
          )}
          {power.error && <StatusMessage tone="error">{power.error.message}</StatusMessage>}
        </div>
      </div>
      <div className="agency-nl-setting">
        <div>
          <h3>Problems it shows</h3>
          <p>Pick the areas you sell. With none picked, visitors see their biggest problems from any area.</p>
        </div>
        <div className="agency-nl-setting-control">
          <div className="agency-nl-area-groups">
            {areaGroups(widget.data.allAreas).map(({ title, areas }) => (
              <fieldset className="agency-nl-areas" disabled={save.isPending} key={title}>
                <legend>{title}</legend>
                {areas.map((area) => (
                  <label key={area}>
                    <input checked={chosen.has(area)} onChange={() => toggle(area)} type="checkbox" />
                    {area}
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
          {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
        </div>
      </div>
      <div className="agency-nl-setting">
        <div>
          <h3>Where leads go</h3>
          <p>Every lead is emailed to you with their site, score and top problems.</p>
        </div>
        <div className="agency-nl-setting-control agency-nl-setting-stack">
          <a className="agency-nl-text-link" href="/beta/developers/widget">
            Send them to a CRM with a webhook
          </a>
          <span className="agency-nl-muted">
            HubSpot, Pipedrive, a Google Sheet, Zapier’s Catch Hook, Slack or Teams. Each gets a signed lead.created
            event.
          </span>
        </div>
      </div>
    </div>
  );
}

const AREA_GROUPS = [
  { title: "Getting found", areas: ["Indexing", "Search snippets", "Google listings", "Structured data", "Links"] },
  { title: "Site health", areas: ["Speed", "Security", "Page structure", "Content quality"] },
  { title: "AI and ads", areas: ["AI crawler access", "AI answers", "Paid ads"] }
];

function areaGroups(all) {
  const known = new Set(AREA_GROUPS.flatMap((group) => group.areas));
  const groups = AREA_GROUPS.map((group) => ({ ...group, areas: group.areas.filter((area) => all.includes(area)) }));
  const rest = all.filter((area) => !known.has(area));
  return [...groups, { title: "Other", areas: rest }].filter((group) => group.areas.length);
}

function AccessChecklist({ host, items }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (/** @type {{ item: string, status: string }} */ body) =>
      send("PUT", `/api/agency/clients/${enc(host)}/access`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.clients })
  });
  return (
    <div className="agency-log">
      <ul className="agency-list agency-access" aria-label="Access checklist">
        {items.map((row) => (
          <li key={row.item}>
            <span>
              <strong>{row.label}</strong>
              {row.updatedAt && <span className="app-card-subtle">{`Updated ${formatDate(row.updatedAt)}`}</span>}
            </span>
            <select
              aria-label={`${row.label} access`}
              disabled={save.isPending}
              onChange={(event) => save.mutate({ item: row.item, status: event.target.value })}
              value={row.status}
            >
              {ACCESS_STATUS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </div>
  );
}

function IntakeLink({ host = "", url = "", variant = "", manage = false }) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEYS.clients });
  const create = useMutation({
    mutationFn: (/** @type {boolean} */ rotate) =>
      send("POST", "/api/agency/intake-links", { host, ...(rotate ? { rotate } : {}) }),
    onSuccess: refresh
  });
  const revoke = useMutation({
    mutationFn: (/** @type {string} */ id) => send("DELETE", `/api/agency/intake-links/${enc(id)}`),
    onSuccess: () => {
      create.reset();
      return refresh();
    }
  });
  const link = revoke.isSuccess && !create.data ? "" : create.data?.url || url;
  const linkId = link.split("/intake/")[1] || "";
  const className = variant === "menu" ? "agency-menu-item" : host ? "text-button" : "app-button-secondary";
  const noun = host ? "intake form link" : "new client form link";
  const busy = create.isPending || revoke.isPending;
  const sending = useRef(false);
  const start = (rotate = false) => {
    if (sending.current) return;
    sending.current = true;
    revoke.reset();
    create.mutate(rotate, {
      onSettled: () => {
        sending.current = false;
      }
    });
  };
  const error = create.error || revoke.error;
  if (!link) {
    return (
      <>
        <button className={className} disabled={busy} onClick={() => start(false)} type="button">
          {create.isPending ? "Creating…" : `Get ${noun}`}
        </button>
        {revoke.isSuccess && (
          <StatusMessage>Link turned off. Anyone who has it now sees that it is gone.</StatusMessage>
        )}
        {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
      </>
    );
  }
  if (!manage) return <CopyButton className={className} label={`Copy ${noun}`} value={link} />;
  return (
    <>
      <CopyButton className={className} label={`Copy ${noun}`} value={link} />
      <ConfirmButton
        confirmLabel="Turn off the old link and make a new one"
        disabled={busy}
        label={create.isPending ? "Making a new link…" : "New link"}
        onConfirm={() => start(true)}
      />
      <ConfirmButton
        confirmLabel="Turn this link off"
        disabled={busy || !linkId}
        label={revoke.isPending ? "Turning off…" : "Turn off link"}
        onConfirm={() => revoke.mutate(linkId)}
      />
      {create.data?.rotated && <StatusMessage>New link made. The old one no longer takes answers.</StatusMessage>}
      {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
    </>
  );
}

function IntakeAnswers({ submission }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [progress, setProgress] = useState("");
  const answers = submission.answers;
  const start = useMutation({
    mutationFn: async () => {
      setProgress("Starting the audit…");
      const payload = await apiFetch("/api/audit", {
        method: "POST",
        body: submission.auditBody,
        requireOkFlag: false,
        fallbackError: "The audit didn’t start. Try again."
      });
      if (payload.mode === "queued" && (payload.jobId || payload.job?.id)) {
        const job = await pollAuditJob(payload.jobId || payload.job.id, setProgress);
        return job.reportPath || `/beta/reports/${enc(job.reportId)}`;
      }
      return payload.reportPath || (payload.id ? `/beta/reports/${enc(payload.id)}` : "");
    },
    onSuccess: (path) => {
      setProgress("");
      queryClient.invalidateQueries({ queryKey: KEYS.clients });
      if (path) navigate(path);
    },
    onError: () => setProgress("")
  });
  const dismiss = useMutation({
    mutationFn: () => send("DELETE", `/api/agency/intake/${enc(submission.id)}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS.clients })
  });
  const rows = [
    ["Site", answers.site],
    ["Goals", answers.goals],
    ["Competitors", (answers.competitors || []).join(", ")],
    ["Keywords", (answers.keywords || []).join(", ")],
    ["Location", answers.location],
    ["Platform", answers.cms],
    ["Contact", [answers.contactName, answers.contactEmail].filter(Boolean).join(" · ")]
  ].filter(([, value]) => value);
  const failure = start.error || dismiss.error;
  return (
    <div className="agency-intake">
      <div className="agency-intake-head">
        <strong>{answers.businessName}</strong>
        <span className="app-card-subtle">{`Intake answers · ${formatDate(submission.createdAt)}`}</span>
      </div>
      <dl className="agency-answers">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="agency-actions">
        <button className="app-button" disabled={start.isPending} onClick={() => start.mutate()} type="button">
          {start.isPending ? "Auditing…" : "Start first audit with these answers"}
        </button>
        <button className="text-button" disabled={dismiss.isPending} onClick={() => dismiss.mutate()} type="button">
          Dismiss
        </button>
      </div>
      {progress && (
        <p className="app-card-subtle" role="status">
          {progress}
        </p>
      )}
      {failure && <StatusMessage tone="error">{failure.message}</StatusMessage>}
    </div>
  );
}

function SettingsTab() {
  const queryClient = useQueryClient();
  const sender = useQuery({ queryKey: KEYS.sender, queryFn: () => get("/api/agency/sender") });
  const clients = useQuery({ queryKey: KEYS.clients, queryFn: () => get("/api/agency/clients") });
  const [form, setForm] = useState(/** @type {Record<string, string> | null} */ (null));
  const save = useMutation({
    mutationFn: () => send("PUT", "/api/agency/sender", form),
    onSuccess: (data) => {
      setForm(null);
      queryClient.setQueryData(KEYS.sender, data);
    }
  });
  const verify = useMutation({
    mutationFn: () => send("POST", "/api/agency/sender/verify"),
    onSuccess: (data) => queryClient.setQueryData(KEYS.sender, { ok: true, sender: data.sender })
  });
  if (sender.isPending) return <SkeletonRows rows={2} label="Loading settings" />;
  if (sender.isError) return <LoadError error={sender.error} onRetry={() => sender.refetch()} />;
  const current = sender.data.sender;
  const values = form || {
    senderName: current.senderName,
    replyTo: current.replyTo,
    senderAddress: current.senderAddress
  };
  const field = (name) => ({
    value: values[name] || "",
    onChange: (event) => setForm({ ...values, [name]: event.target.value })
  });
  const dnsError = !current.verified && (verify.data?.error || current.lastError);
  return (
    <>
      {clients.data?.unlocked && (
        <section className="app-card" aria-labelledby="agency-intake-link">
          <div className="app-card-head">
            <div>
              <h2 id="agency-intake-link">New client form</h2>
              <p className="app-card-subtle">
                If the link was shared too widely or brings in junk answers, turn it off or make a new one.
              </p>
            </div>
          </div>
          <div className="agency-actions">
            <IntakeLink manage url={clients.data.intakeUrl} />
          </div>
        </section>
      )}
      <section className="app-card" aria-labelledby="agency-sender">
        <div className="app-card-head">
          <div>
            <h2 id="agency-sender">Client emails</h2>
            <p className="app-card-subtle">Portal invites and sign-in links go out in your name.</p>
          </div>
        </div>
        <form
          className="agency-form"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <div className="agency-fields">
            <div>
              <label htmlFor="sender-name">Sender name</label>
              <input id="sender-name" maxLength={80} placeholder={current.agencyName} {...field("senderName")} />
            </div>
            <div>
              <label htmlFor="sender-reply">Replies go to</label>
              <input id="sender-reply" placeholder="you@youragency.com" type="email" {...field("replyTo")} />
            </div>
            {SENDER_DOMAINS_ENABLED && (
              <div>
                <label htmlFor="sender-address">Send from your domain (optional)</label>
                <input
                  id="sender-address"
                  placeholder="reports@youragency.com"
                  type="email"
                  {...field("senderAddress")}
                />
              </div>
            )}
          </div>
          <div className="agency-actions">
            <button className="app-button" disabled={save.isPending || !form} type="submit">
              {save.isPending ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
        {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
        <dl className="agency-answers">
          <div>
            <dt>From</dt>
            <dd className="agency-mono">{current.from}</dd>
          </div>
          {current.replyToShown && (
            <div>
              <dt>Reply-To</dt>
              <dd className="agency-mono">{current.replyToShown}</dd>
            </div>
          )}
        </dl>
        {!SENDER_DOMAINS_ENABLED && !current.active && (
          <p className="app-card-subtle">
            Want client emails to come from your own domain? Email{" "}
            <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> and we will tell you when it is ready.
          </p>
        )}
      </section>
      {SENDER_DOMAINS_ENABLED && current.senderAddress && (
        <section className="app-card" aria-labelledby="agency-sender-domain">
          <div className="app-card-head">
            <h2 id="agency-sender-domain">Your sending domain</h2>
            <Badge tone={current.active ? "good" : current.verified ? "warn" : "neutral"}>
              {current.active ? "Sending from your domain" : current.verified ? "Waiting for setup" : "Not verified"}
            </Badge>
          </div>
          {!current.verified && (
            <>
              <p className="app-card-text">Add this TXT record at your DNS provider, then check it.</p>
              <dl className="agency-answers">
                <div>
                  <dt>Name</dt>
                  <dd className="agency-mono">{current.dnsName}</dd>
                </div>
                <div>
                  <dt>Value</dt>
                  <dd className="agency-mono">
                    {current.dnsValue} <CopyButton className="text-button" label="Copy" value={current.dnsValue} />
                  </dd>
                </div>
              </dl>
              <div className="agency-actions">
                <button
                  className="app-button-secondary"
                  disabled={verify.isPending}
                  onClick={() => verify.mutate()}
                  type="button"
                >
                  {verify.isPending ? "Checking…" : "Check DNS"}
                </button>
              </div>
            </>
          )}
          {current.verified && !current.onboarded && (
            <p className="app-card-text">
              Verified. Sending from this domain still has to be switched on at our end, so email support with the
              domain. Until then, emails go from our address with your sender name.
            </p>
          )}
          {dnsError && <StatusMessage tone="error">{dnsError}</StatusMessage>}
          {verify.error && <StatusMessage tone="error">{verify.error.message}</StatusMessage>}
        </section>
      )}
    </>
  );
}
