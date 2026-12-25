import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "../../components/AppShell.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { Icon } from "../../components/Icon.jsx";
import { useLocation } from "../../lib/router-hooks.js";
import "./reports-new.css";
import "./agency.css";
import { useNewLook } from "../../lib/new-look.js";
import { get, KEYS, TABS, plural, sortByAttention, sortClients, focusClientRow } from "./agency/helpers.js";
import { LockedCard, PageMenu, Attention } from "./agency/PageChrome.jsx";
import { ClientsTab, ClientsLoading } from "./agency/ClientsTab.jsx";
import { AddClient } from "./agency/Intake.jsx";
import { ClientPanel } from "./agency/ClientPanel.jsx";
import { ProspectsTab, ProspectsNew } from "./agency/Prospects.jsx";
import { ProposalsTab, ProposalsNew } from "./agency/Proposals.jsx";
import { WidgetTab, WidgetNew } from "./agency/Widget.jsx";
import { SettingsTab } from "./agency/SettingsTab.jsx";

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
            emailFailures={data.clientEmailFailures}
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
