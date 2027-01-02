import { HeaderActionsShape } from "../../components/AuditStates.jsx";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { PageHeader } from "../../components/AppShell.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { Icon } from "../../components/Icon.jsx";
import "./reports-new.css";
import "./agency.css";
import { useNewLook } from "../../lib/new-look.js";
import { get, KEYS, CLIENT_SORTS, plural, sortByAttention, sortClients, focusClientRow } from "./agency/helpers.js";
import { CLIENT_TABS } from "../../lib/client-tabs.js";
import { useUrlState } from "../../lib/use-url-state.js";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import { useSelectedTabFocus } from "../../lib/use-selected-tab-focus.js";
import { useUrlPage, useUrlSort } from "../../lib/use-url-list.js";
import { LockedCard, PageMenu, Attention } from "./agency/PageChrome.jsx";
import { ClientsTab, ClientsLoading } from "./agency/ClientsTab.jsx";
import { AddClient } from "./agency/Intake.jsx";
import { ClientPanel } from "./agency/ClientPanel.jsx";
import { ProspectsTab, ProspectsNew } from "./agency/Prospects.jsx";
import { ProposalsTab, ProposalsNew } from "./agency/Proposals.jsx";
import { WidgetTab, WidgetNew } from "./agency/Widget.jsx";
import { SettingsTab } from "./agency/SettingsTab.jsx";
import { holdsTerm, searchTerm } from "../../../shared/quoted-value.js";

const TAB_KEYS = [...CLIENT_TABS.map(([key]) => key), "settings"];
const CLIENT_SORT_KEYS = Object.keys(CLIENT_SORTS);

export default function AgencyPage() {
  const look = useNewLook();
  const clients = useQuery({ queryKey: KEYS.clients, queryFn: () => get("/api/agency/clients") });
  const [tab, setTab] = useUrlState("tab", "clients", {
    push: true,
    resets: ["q", "sort", "page"],
    values: TAB_KEYS
  });
  const tabList = useSelectedTabFocus(tab);
  const [openHost, setOpenHost] = useUrlState("client");
  const followUps =
    useQuery({
      queryKey: KEYS.proposals,
      queryFn: () => get("/api/agency/proposals"),
      enabled: Boolean(clients.data?.unlocked)
    }).data?.followUps || 0;
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [clientSort, setClientSort] = useUrlSort(
    /** @type {{ key: string, dir: "asc" | "desc" } | null} */ (null),
    CLIENT_SORT_KEYS
  );
  const [clientQuery, setClientQuery] = useUrlState("q", "", { resets: ["page"] });
  const [clientPage, setClientPage] = useUrlPage();
  const data = clients.data?.unlocked ? clients.data : null;
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const wantsAdd = hash === "#add-client" && Boolean(data);
  const [took, setTook] = useState(false);
  if (wantsAdd !== took) {
    setTook(wantsAdd);
    if (wantsAdd) setAdding(true);
  }
  useEffect(() => {
    if (wantsAdd) navigate(pathname + search, { replace: true });
  }, [wantsAdd, pathname, search, navigate]);
  const active = data ? sortByAttention(data.clients.filter((client) => !client.archived)) : [];
  const archived = data ? data.clients.filter((client) => client.archived) : [];
  const scored = active.filter((client) => typeof client.lastScore === "number");
  const average = scored.length
    ? Math.round(scored.reduce((sum, client) => sum + client.lastScore, 0) / scored.length)
    : null;
  const words = look ? searchTerm(clientQuery).toLowerCase() : "";
  const found = (client) =>
    !words || [client.name, client.host].some((text) => holdsTerm(String(text || "").toLowerCase(), words));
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
  const attention = data && (
    <Attention
      awaiting={active.filter((client) => client.awaitingApproval)}
      emailFailures={data.clientEmailFailures}
      newIntake={data.newIntake}
      onAdd={() => setAdding(true)}
      onOpen={setOpenHost}
    />
  );
  return (
    <div className={`app-page agency-page${look ? " nl-page" : ""}`}>
      <PageHeader
        title="Clients"
        description={
          look && clients.isPending ? (
            <span aria-hidden="true" className="nl-loading-bar nl-skel-lede" />
          ) : active.length ? (
            `${plural(active.length, "client")}${average === null ? "" : ` · average score ${average}`}`
          ) : (
            "Reports, a portal and a work log for every client site."
          )
        }
        actions={
          look && clients.isPending ? (
            <HeaderActionsShape />
          ) : (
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
          )
        }
      />
      {clients.isPending && (look ? <ClientsLoading tab={tab} /> : <SkeletonRows rows={3} label="Loading clients" />)}
      {clients.isError && <LoadError error={clients.error} onRetry={() => clients.refetch()} what="your clients" />}
      {clients.data && !clients.data.unlocked && <LockedCard />}
      {data && (
        <>
          {!look && attention}
          {tab === "settings" ? (
            <button className="text-button agency-back" onClick={() => setTab("clients")} type="button">
              ‹ Clients
            </button>
          ) : (
            <div aria-label="Agency tools" className="report-tabs agency-tabs" ref={tabList} role="tablist">
              {CLIENT_TABS.map(([key, label]) => (
                <button aria-selected={tab === key} key={key} onClick={() => setTab(key)} role="tab" type="button">
                  {label}
                  {key === "clients" && (look || active.length > 0) && (
                    <span className={`agency-tab-count${look ? " nl-tab-count" : ""}`}>{active.length || null}</span>
                  )}
                  {key === "proposals" && followUps > 0 && (
                    <span
                      aria-label={`${followUps} to follow up`}
                      className={`agency-tab-count agency-tab-due${look ? " nl-tab-count" : ""}`}
                    >
                      {followUps}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {look && attention}
          {tab === "clients" && (
            <ClientsTab
              active={shown}
              activeTotal={active.length}
              onSort={onSort}
              sort={clientSort}
              archived={archivedShown}
              archivedTotal={archived.length}
              onPage={setClientPage}
              onQuery={setClientQuery}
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
