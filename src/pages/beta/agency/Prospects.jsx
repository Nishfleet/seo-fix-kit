import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { rememberEmptyList, rememberedEmptyList } from "../../../lib/report-shape.js";
import StatusMessage from "../../../StatusMessage.jsx";
import { Badge, EmptyState, LoadError } from "../../../components/AppStates.jsx";
import { SidePanel } from "../../../components/SidePanel.jsx";
import { TableExport } from "../../../components/TableExport.jsx";
import { prospectRows } from "../../../../shared/agency-prospects.js";
import { LEAD_CATEGORIES, leadRows } from "../../../../shared/agency-leads.js";
import { NoMatches } from "../../../components/look/Look.jsx";
import { enc, get, send, KEYS, PAGE_SIZE, plural, firstOnPage } from "./helpers.js";
import { GhostView } from "../../../components/GhostView.jsx";
import { ListSearch, ListPager } from "./ListControls.jsx";
import { useUrlState } from "../../../lib/use-url-state.js";
import { useUrlPage } from "../../../lib/use-url-list.js";
import { isFieldError, useFieldErrors } from "../../../lib/use-field-errors.jsx";
import { Link } from "../../../lib/router.jsx";
import { Revealed } from "../../../components/Revealed.jsx";
import { focusIfLost } from "../../../lib/focus-revealed.js";
import { BusyButton } from "../../../components/BusyButton.jsx";
import { forCount } from "../../../../shared/for-count.js";
import { settleText } from "../../../lib/settle-field.js";
import { holdsTerm, searchTerm } from "../../../../shared/quoted-value.js";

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
        <BusyButton
          className={quiet ? "app-button-secondary" : "app-button"}
          disabled={search.isPending || city.trim().length < 2}
          type="submit"
        >
          {search.isPending ? "Searching…" : "Find businesses"}
        </BusyButton>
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
                <BusyButton
                  className={quiet ? "app-button-secondary" : "app-button"}
                  disabled={!picked.size}
                  onClick={() => onUse([...picked].slice(0, 100))}
                  type="button"
                >
                  {picked.size === 1 ? "Check 1 site" : `Check ${Math.min(picked.size, 100)} sites`}
                </BusyButton>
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

export function ProspectsTab() {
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
  const checks = useFieldErrors();
  const start = useMutation({
    mutationFn: (/** @type {string} */ sites) => send("POST", "/api/agency/prospects", { list: sites }),
    onSuccess: (data, sent) => {
      settleText(setList, sent);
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
          {...checks.formProps}
          className="aiv-form agency-wide"
          onSubmit={checks.guard(
            (event) => {
              event.preventDefault();
              start.mutate(list);
            },
            () => start.reset()
          )}
        >
          <label htmlFor="prospect-list">Websites, one per line</label>
          <textarea
            {...checks.fieldProps("prospect-list")}
            data-error-missing="Add at least one website."
            onChange={(event) => setList(event.target.value)}
            placeholder={"acme.com\nhttps://shop.example.org"}
            required
            rows={5}
            value={list}
          />
          {checks.errorFor("prospect-list")}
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
          <BusyButton className="app-button" disabled={start.isPending} type="submit">
            {start.isPending ? "Starting…" : "Check these sites"}
          </BusyButton>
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
                  <Link className="text-button" to={`/beta/reports/${enc(row.reportId)}`}>
                    Open report
                  </Link>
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

/** @param {{ ghost?: boolean }} props ghost draws the loading shape without asking for the prospects */
export function ProspectsNew({ ghost = false }) {
  const queryClient = useQueryClient();
  const prospects = useQuery({
    queryKey: KEYS.prospects,
    queryFn: () => get("/api/agency/prospects"),
    enabled: !ghost,
    refetchInterval: (query) =>
      (query.state.data?.prospects || []).some((row) => row.status === "queued" || row.status === "running")
        ? 5000
        : false
  });
  const [checking, setChecking] = useState(false);
  const [finding, setFinding] = useState(false);
  const [fileName, setFileName] = useState("");
  const [list, setList] = useState("");
  const checks = useFieldErrors();
  const start = useMutation({
    mutationFn: (/** @type {string} */ sites) => send("POST", "/api/agency/prospects", { list: sites }),
    onSuccess: (data, sent) => {
      settleText(setList, sent);
      setChecking(false);
      queryClient.setQueryData(KEYS.prospects, data);
    },
    onError: (error) => {
      if (isFieldError(error)) checks.setError("prospect-list", error.message);
    }
  });
  const pending = ghost || prospects.isPending;
  const [wasEmpty] = useState(() => rememberedEmptyList("prospects"));
  const loaded = prospects.data?.prospects;
  useEffect(() => {
    if (loaded) rememberEmptyList("prospects", !loaded.length);
  }, [loaded]);
  const rows = pending ? (wasEmpty ? [] : GHOST_PROSPECTS) : loaded || [];
  const done = rows.filter((row) => row.status === "done").length;
  const [query, onQuery] = useUrlState("q", "", { resets: ["page"] });
  const searchBox = useRef(/** @type {HTMLInputElement | null} */ (null));
  const listStart = useRef(/** @type {HTMLDivElement | null} */ (null));
  const searchRow = useRef(/** @type {HTMLLabelElement | null} */ (null));
  const [page, setPage] = useUrlPage();
  const words = searchTerm(query).toLowerCase();
  const found = rows.filter((row) => !words || holdsTerm(String(row.host || "").toLowerCase(), words));
  const first = firstOnPage(page, found.length);
  const checkButton = (
    <button
      className="app-button-secondary"
      onClick={() => setChecking(true)}
      ref={start.isSuccess ? focusIfLost : undefined}
      type="button"
    >
      Check a list
    </button>
  );
  const view = (
    <>
      {prospects.isError && (
        <LoadError error={prospects.error} onRetry={() => prospects.refetch()} what="your prospects" />
      )}
      {rows.length ? (
        <>
          <div className="agency-nl-toolbar">
            <span className="agency-nl-muted">
              {done === rows.length ? plural(rows.length, "site") : `${done} of ${rows.length} checked`}, most in need
              first
            </span>
            <span className="agency-nl-toolbar-actions">
              {rows.length > 1 && <TableExport filename="prospects" label="prospects" rows={prospectRows(rows)} />}
              {checkButton}
            </span>
          </div>
          {start.data?.overLimit > 0 && (
            <StatusMessage tone="info">
              {forCount(
                start.data.overLimit,
                "1 site over the limit of 100 was left out.",
                `${start.data.overLimit} sites over the limit of 100 were left out.`
              )}
            </StatusMessage>
          )}
          <ListSearch
            rowRef={searchRow}
            ref={searchBox}
            label="Search prospects"
            onChange={onQuery}
            placeholder="Search by site"
            value={query}
          />
          {words && !found.length && (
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
              title={`No prospects match “${query.trim()}”.`}
            />
          )}
          <div
            className="agency-nl-scroll"
            hidden={!found.length}
            ref={listStart}
            role="group"
            aria-label="Current page"
            data-paged-list=""
            tabIndex={-1}
          >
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
                        <Link className="agency-nl-link" to={`/beta/reports/${enc(row.reportId)}`}>
                          {row.host}
                        </Link>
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
            blockStart={searchRow}
            first={first}
            listStart={listStart}
            noun="prospects"
            onPage={setPage}
            shown={Math.min(PAGE_SIZE, found.length - first)}
            total={found.length}
          />
        </>
      ) : pending || prospects.data ? (
        <EmptyState
          action={checkButton}
          art="client"
          size="page"
          text="Paste their sites and each homepage gets a quick check, ranked by need."
          title="No prospects yet"
        />
      ) : null}
      {checking && (
        <SidePanel
          bodyClassName="agency-dialog-body"
          className="agency-nl-panel"
          onClose={() => setChecking(false)}
          title="Check a list"
        >
          <p className="agency-muted">Up to 100 sites at a time. Each homepage gets a one-page check.</p>
          <form
            {...checks.formProps}
            className="aiv-form agency-wide agency-nl-form"
            onSubmit={checks.guard(
              (event) => {
                event.preventDefault();
                start.mutate(list);
              },
              () => start.reset()
            )}
          >
            <label htmlFor="prospect-list">Websites, one per line</label>
            <textarea
              {...checks.fieldProps("prospect-list")}
              data-error-missing="Add at least one website."
              onChange={(event) => setList(event.target.value)}
              placeholder={"acme.com\nhttps://shop.example.org"}
              required
              rows={6}
              value={list}
            />
            {checks.errorFor("prospect-list")}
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
            {start.error && !isFieldError(start.error) && (
              <StatusMessage tone="error">{start.error.message}</StatusMessage>
            )}
            <div className="agency-nl-panel-foot">
              <button className="app-button-secondary" onClick={() => setChecking(false)} type="button">
                Cancel
              </button>
              <BusyButton className="app-button" disabled={start.isPending} type="submit">
                {start.isPending ? "Starting…" : "Check these sites"}
              </BusyButton>
            </div>
          </form>
          {finding ? (
            <Revealed label="Find businesses to pitch">
              <LeadFinder
                onUse={(sites) => {
                  setList(sites.join("\n"));
                  setFinding(false);
                  document.getElementById("prospect-list")?.focus();
                }}
                quiet
              />
            </Revealed>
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
  return pending && !prospects.isError ? <GhostView label="Loading prospects">{view}</GhostView> : view;
}

const GHOST_PROSPECTS = [1, 2, 3, 4].map((id) => ({
  id: `ghost-${id}`,
  host: "prospect.example",
  status: "done",
  need: 40,
  score: 70,
  critical: 1,
  top: [{ title: "Biggest problem" }]
}));
