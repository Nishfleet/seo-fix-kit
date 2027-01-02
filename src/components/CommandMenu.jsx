import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { apiFetch } from "../api.js";
import { APP_SECTIONS } from "../lib/app-sections.js";
import { deepJumpItems, tabJumpItems } from "../lib/tab-jump-items.js";
import { formatDate, safeHostnameLabel } from "../lib/format.js";
import { queryKeys } from "../lib/queries.js";
import { fetchAccountSummary } from "../lib/requests.js";
import { useLocation, useNavigate } from "../lib/router-hooks.js";
import { filterJumpItems, shortcutGroups, showReportTab } from "../lib/shortcuts.js";
import { groupJumpResults } from "../lib/command-groups.js";
import { openReportTabs, subscribeReportTabs } from "../lib/report-tabs.js";
import { useNewLook } from "../lib/new-look.js";
import { shortDate } from "../lib/look-date.js";
import { fillAuditUrl } from "../lib/audit-prefill.js";
import "./command-menu-new.css";
import { useRestoreFocus } from "../lib/use-restore-focus.js";
import { searchTerm } from "../../shared/quoted-value.js";

const RECENT_KEY = "seofixkit-jump-recent";

function readRecent() {
  try {
    const list = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list.filter((entry) => typeof entry?.id === "string") : [];
  } catch {
    return [];
  }
}

function rememberRecent(item) {
  if (!item?.id || item.mode || item.tab || item.run || String(item.id).startsWith("audit-")) return;
  try {
    const next = [{ id: item.id }, ...readRecent().filter((entry) => entry.id !== item.id)].slice(0, 6);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    return;
  }
}

const isMac = () => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || globalThis.navigator?.userAgent || "");

function keyLabel(key) {
  if (key === "Mod") return isMac() ? "⌘" : "Ctrl";
  return key;
}

const GROUP_SAYS_IT = new Set(["Go to", "Action"]);

function clientItems(data) {
  if (!data?.unlocked) return [];
  return data.clients
    .filter((client) => !client.archived)
    .map((client) => ({
      id: `client-${client.host}`,
      label: client.name || client.host,
      hint: [
        "Client",
        typeof client.lastScore === "number" ? `score ${client.lastScore}` : "",
        client.awaitingApproval ? "awaiting approval" : ""
      ]
        .filter(Boolean)
        .join(" · "),
      keywords: `${client.host} client`,
      host: client.host,
      path: `/beta/agency?client=${encodeURIComponent(client.host)}`
    }));
}

function jumpItems(account, tabs, clients, look, onSignOut) {
  const items = tabs.map(({ key, label }) => ({
    id: `tab-${key}`,
    label,
    hint: "This report",
    keywords: key,
    tab: key
  }));
  items.push({ id: "new-audit", label: "New audit", hint: "Action", path: "/beta#new-audit", keywords: "run check" });
  for (const section of APP_SECTIONS)
    items.push({
      id: `section-${section.key}`,
      label: section.label,
      hint: "Go to",
      keywords: section.keywords,
      path: section.path
    });
  items.push(...clientItems(clients));
  const reports = account?.recentReports || [];
  const latestByHost = new Map();
  for (const report of reports) {
    const host = report.targetHost || safeHostnameLabel(report.url);
    if (!latestByHost.has(host)) latestByHost.set(host, report);
    items.push({
      id: `report-${report.id}`,
      label: host,
      hint: `Report · ${Number.isFinite(Number(report.score)) ? `score ${report.score} · ` : ""}${look ? shortDate(report.createdAt) : formatDate(report.createdAt)}`,
      keywords: report.url,
      host,
      path: report.reportPath || `/beta/reports/${report.id}`
    });
  }
  if (look) {
    const hosts = new Set([...(account?.sites || []).map((site) => site.host).filter(Boolean), ...latestByHost.keys()]);
    for (const host of hosts) {
      if (!host) continue;
      const latest = latestByHost.get(host);
      const score = Number.isFinite(Number(latest?.score)) ? ` · score ${latest.score}` : "";
      items.push({
        id: `site-${host}`,
        label: host,
        hint: `Site${score}`,
        keywords: "site domain",
        host,
        path: `/beta/sites/${encodeURIComponent(host)}`
      });
    }
  }
  for (const site of look ? [] : account?.sites || []) {
    if (!site.host) continue;
    const latest = latestByHost.get(site.host);
    items.push({
      id: `site-${site.id || site.host}`,
      label: site.host,
      hint: latest ? "Site · latest report" : "Site",
      keywords: "site domain",
      path: latest ? latest.reportPath || `/beta/reports/${latest.id}` : "/beta/sites"
    });
  }
  const agency = Boolean(clients?.unlocked);
  items.push(...tabJumpItems({ look, agency }));
  items.push(...deepJumpItems({ look, agency, sites: account?.sites, reports, onSignOut }));
  items.push({ id: "shortcuts", label: "Keyboard shortcuts", hint: "Help", mode: "help", keywords: "keys hotkeys" });
  items.push({ id: "docs", label: "Help centre", hint: "Help", href: "/docs", keywords: "docs support center" });
  return items;
}

const SEARCH_KEYS = {
  title: "In search",
  items: [
    { keys: ["↑", "↓"], label: "Move through results" },
    { keys: ["Enter"], label: "Open the result" }
  ]
};

/** @param {{ onReport: boolean }} props */
function ShortcutSheet({ onReport }) {
  const groups = shortcutGroups(onReport);
  return (
    <div className="command-sheet">
      {(useNewLook() ? [...groups, SEARCH_KEYS] : groups).map((group) => (
        <section key={group.title}>
          <h3>{group.title}</h3>
          <dl>
            {group.items.map(({ keys, label }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {keys.map((key) => (
                    <kbd key={key}>{keyLabel(key)}</kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

function searchTrigger() {
  const trigger = document.querySelector(".nl-search");
  return trigger instanceof HTMLElement && trigger.getClientRects().length ? trigger : null;
}

function placeUnderSearch(dialog) {
  const trigger = searchTrigger();
  if (!trigger) return;
  const box = trigger.getBoundingClientRect();
  const width = Math.min(Math.max(box.width, 600), window.innerWidth - 32);
  dialog.style.margin = "0";
  dialog.style.inset = "auto";
  dialog.style.top = `${Math.round(box.top)}px`;
  dialog.style.left = `${Math.round(Math.min(box.left, window.innerWidth - width - 16))}px`;
  dialog.style.width = `${Math.round(width)}px`;
  dialog.classList.add("command-nl-anchored");
}

function backToSearch() {
  window.requestAnimationFrame(() => {
    const now = document.activeElement;
    if (now && now !== document.body && now.isConnected) return;
    searchTrigger()?.focus();
  });
}

export default function CommandMenu({ mode, early, onClose, onMode, onSignOut }) {
  const dialogRef = useRef(null);
  useRestoreFocus();
  const inputRef = useRef(null);
  const listId = useId();
  const navigate = useNavigate();
  const location = useLocation();
  const [edited, setQuery] = useState(/** @type {string | null} */ (null));
  const query = edited ?? early;
  const [active, setActive] = useState(0);
  const account = useQuery({ queryKey: queryKeys.account, queryFn: fetchAccountSummary });
  const clients = useQuery({
    queryKey: ["agency", "clients"],
    queryFn: () => apiFetch("/api/agency/clients"),
    enabled: mode === "jump",
    retry: false,
    staleTime: 60_000
  });
  const onReport = location.pathname.startsWith("/beta/reports/");
  const look = useNewLook();
  const tabs = useSyncExternalStore(subscribeReportTabs, openReportTabs);
  const all = useMemo(
    () => jumpItems(account.data, tabs, clients.data, look, onSignOut),
    [account.data, tabs, clients.data, look, onSignOut]
  );
  const [recent] = useState(readRecent);
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setTyped(searchTerm(query).toLowerCase()), 150);
    return () => window.clearTimeout(timer);
  }, [query]);
  const pageSearch = useQuery({
    queryKey: ["search-pages", typed],
    queryFn: () => apiFetch(`/api/search/pages?q=${encodeURIComponent(typed)}`),
    enabled: look && mode === "jump" && typed.length >= 2,
    retry: false,
    staleTime: 60_000
  });
  const pages = look && typed && typed === searchTerm(query).toLowerCase() ? pageSearch.data?.pages : undefined;
  const groups = useMemo(
    () => (look ? groupJumpResults(all, query, recent, pages) : []),
    [look, all, query, recent, pages]
  );
  const results = useMemo(
    () => (look ? groups.flatMap((group) => group.items) : filterJumpItems(all, query, 12 + (query ? 0 : tabs.length))),
    [look, groups, all, query, tabs]
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (look && dialog) placeUnderSearch(dialog);
    if (dialog && !dialog.open) dialog.showModal();
    if (mode === "jump") inputRef.current?.focus();
  }, [mode, look]);

  useEffect(() => {
    dialogRef.current?.querySelector(`[id="${listId}-option-${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  const dismiss = () => {
    onClose();
    if (look) backToSearch();
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    const onBackdrop = (event) => event.target === dialog && dismiss();
    dialog?.addEventListener("click", onBackdrop);
    return () => dialog?.removeEventListener("click", onBackdrop);
  });

  function choose(item) {
    if (!item) return;
    if (item.mode) return onMode(item.mode);
    rememberRecent(item);
    onClose();
    if (item.run) item.run();
    else if (item.tab) showReportTab(item.tab);
    else if (item.href) window.location.assign(item.href);
    else navigate(item.path);
    if (item.fill) fillAuditUrl(item.fill);
  }

  function onKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (results.length ? (index + step + results.length) % results.length : 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(results[active]);
    }
  }

  const optionId = (index) => `${listId}-option-${index}`;

  return (
    <dialog
      aria-label={mode === "help" ? "Keyboard shortcuts" : "Jump to"}
      className={`${mode === "help" ? "command-menu is-help" : "command-menu"}${look ? " command-nl" : ""}`}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onKeyDown={(event) => {
        if (!look || event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        dismiss();
      }}
      ref={dialogRef}
      tabIndex={-1}
    >
      {mode === "help" ? (
        <>
          <div className="command-menu-head">
            <h2>Keyboard shortcuts</h2>
            <button className="text-button" onClick={onClose} type="button">
              Close
            </button>
          </div>
          <ShortcutSheet onReport={onReport} />
        </>
      ) : (
        <>
          <input
            aria-activedescendant={results.length ? optionId(active) : undefined}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded="true"
            aria-label="Jump to a client, site, report or page"
            className="command-menu-input"
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={look ? "Find a client, site or report" : "Jump to a client, site, report or page"}
            ref={inputRef}
            role="combobox"
            value={query}
          />
          {look ? (
            <div className="command-menu-list command-nl-list" id={listId} role="listbox" tabIndex={-1}>
              {groups.map((group) => (
                <div aria-labelledby={`${listId}-${group.kind}`} key={group.kind} role="group">
                  <div className="command-nl-group" id={`${listId}-${group.kind}`} role="presentation">
                    {group.title}
                  </div>
                  {group.items.map((item) => {
                    const index = results.indexOf(item);
                    return (
                      <div
                        aria-label={item.ariaLabel}
                        aria-selected={index === active}
                        className={
                          item.sub ? "command-nl-option nl-host-line command-nl-sub" : "command-nl-option nl-host-line"
                        }
                        id={optionId(index)}
                        key={item.id}
                        onClick={() => choose(item)}
                        onKeyDown={onKeyDown}
                        onMouseMove={() => setActive(index)}
                        role="option"
                        tabIndex={-1}
                      >
                        <span className="command-nl-label nl-host-cell" title={item.label}>
                          {item.label}
                        </span>
                        {item.hint && !GROUP_SAYS_IT.has(item.hint) && (
                          <small className="nl-host-meta">{item.hint}</small>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            <ul className="command-menu-list" id={listId} role="listbox" tabIndex={-1}>
              {results.map((item, index) => (
                <li
                  aria-selected={index === active}
                  id={optionId(index)}
                  key={item.id}
                  onClick={() => choose(item)}
                  onKeyDown={onKeyDown}
                  onMouseMove={() => setActive(index)}
                  role="option"
                >
                  <span>{item.label}</span>
                  <small>{item.hint}</small>
                </li>
              ))}
            </ul>
          )}
          {!results.length &&
            (look ? (
              <p className="command-menu-empty command-nl-empty">
                {`No results for “${query.trim()}”.`}{" "}
                <button
                  className="text-button"
                  onClick={() => {
                    setQuery("");
                    setActive(0);
                    inputRef.current?.focus();
                  }}
                  type="button"
                >
                  Clear
                </button>
              </p>
            ) : (
              <p className="command-menu-empty">{`Nothing matches “${query}”.`}</p>
            ))}
          <p className="command-menu-foot">
            <span className="key-hint">
              <kbd>↑</kbd>
              <kbd>↓</kbd> to move, <kbd>Enter</kbd> to open
            </span>
            <button className="text-button" onClick={() => onMode("help")} type="button">
              All shortcuts <kbd>?</kbd>
            </button>
          </p>
        </>
      )}
    </dialog>
  );
}
