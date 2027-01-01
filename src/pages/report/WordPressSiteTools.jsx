import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { queryKeys } from "../../lib/queries.js";
import { loadWordPressSite, wordpressSiteAction } from "../../lib/requests.js";
import "./WordPressSiteTools.css";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { handOnFocus } from "../../lib/focus-revealed.js";

function NotFoundRow({ item, onSave, busy }) {
  const [to, setTo] = useState(item.suggestion || "");
  return (
    <li className="cms-site-row">
      <div>
        <strong>{item.path}</strong>
        <span className="cms-site-meta">
          {item.reason === "trashed" ? (
            "Moved to the trash in WordPress"
          ) : item.reason === "unpublished" ? (
            "Unpublished in WordPress"
          ) : (
            <>
              {item.hits} visit{item.hits === 1 ? "" : "s"}
            </>
          )}
          {item.referrer ? <>, linked from {item.referrer}</> : ""}
        </span>
      </div>
      <label className="visually-hidden" htmlFor={`redirect-${item.path}`}>
        Send {item.path} to
      </label>
      <input
        id={`redirect-${item.path}`}
        onChange={(event) => setTo(event.target.value)}
        placeholder="https://… page to send visitors to"
        value={to}
      />
      <BusyButton
        className="app-button-secondary"
        disabled={busy || !to}
        onClick={() => onSave([{ from: item.path, to, code: 301 }])}
        type="button"
      >
        Redirect
      </BusyButton>
    </li>
  );
}

function DashboardAndAnalytics({ data, busy, onSave }) {
  const [ga4Id, setGa4Id] = useState(data.ga4Id || "");
  return (
    <>
      <h3>WordPress dashboard and Google Analytics</h3>
      <label className="cms-row-check">
        <input
          checked={data.dashboard}
          onChange={(event) => onSave({ dashboard: event.target.checked })}
          type="checkbox"
          {...busyControl(busy)}
        />
        <span>Show Google search clicks, top searches and top pages on the WordPress dashboard</span>
      </label>
      {data.ga4Elsewhere ? (
        <p className="cms-site-meta">Another plugin already adds Google Analytics, so we leave the tag to it.</p>
      ) : (
        <form
          className="cms-site-row"
          onSubmit={(event) => {
            event.preventDefault();
            onSave({ ga4Id: ga4Id.trim() });
          }}
        >
          <label htmlFor="wp-ga4-id">Google Analytics 4 measurement ID</label>
          <input
            id="wp-ga4-id"
            maxLength={20}
            onChange={(event) => setGa4Id(event.target.value)}
            placeholder="G-ABC123XYZ"
            value={ga4Id}
          />
          <BusyButton
            className="app-button-secondary"
            disabled={busy || ga4Id.trim() === (data.ga4Id || "")}
            type="submit"
          >
            {ga4Id.trim() ? "Add the tag" : "Remove the tag"}
          </BusyButton>
        </form>
      )}
    </>
  );
}

/** @param {string} reportId @param {string} connectionId */
const wordPressSiteQuery = (reportId, connectionId) => ({
  queryKey: [...queryKeys.cmsFixes(reportId), "wordpress-site", connectionId],
  queryFn: () => loadWordPressSite(reportId, connectionId)
});

/** @param {import("@tanstack/react-query").QueryClient} queryClient
 * @param {{ reportId: string, connectionId: string }} props
 * @returns {Promise<unknown>} settles once the site's broken addresses and schema are loaded */
export const warm = (queryClient, { reportId, connectionId }) =>
  queryClient.ensureQueryData(wordPressSiteQuery(reportId, connectionId));

export default function WordPressSiteTools({ reportId, connectionId }) {
  const queryClient = useQueryClient();
  const query = wordPressSiteQuery(reportId, connectionId);
  const key = query.queryKey;
  const [message, setMessage] = useState(null);
  const { data, error } = useQuery(query);
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const redirects = useMutation({
    mutationFn: (/** @type {Array<{ from: string, to: string, code?: number }>} */ list) =>
      wordpressSiteAction(reportId, "redirects", {
        connectionId,
        redirects: list.map((item) => ({
          ...item,
          expect: data?.redirects.find((rule) => rule.from === item.from)?.to ?? null
        }))
      }),
    onSuccess: () => {
      setMessage({ tone: "good", text: "Redirect saved. It works straight away." });
      return refresh();
    },
    onError: (caught) => {
      setMessage({ tone: "error", text: caught.message });
      return refresh();
    }
  });
  const schema = useMutation({
    mutationFn: (/** @type {string} */ jsonLd) =>
      wordpressSiteAction(reportId, "schema", { connectionId, jsonLd, expected: data?.siteSchema }),
    onSuccess: () => {
      setMessage({ tone: "good", text: "Site schema saved. Every page now carries it." });
      return refresh();
    },
    onError: (caught) => {
      setMessage({ tone: "error", text: caught.message });
      return refresh();
    }
  });
  const settings = useMutation({
    mutationFn: (/** @type {{ autoRedirects?: boolean, dashboard?: boolean, ga4Id?: string }} */ change) =>
      wordpressSiteAction(reportId, "settings", { connectionId, ...change }).then((result) => ({ result, change })),
    onSuccess: ({ result, change }) => {
      const text =
        change.autoRedirects !== undefined
          ? result.autoRedirects
            ? "Address changes now redirect automatically."
            : "Address changes no longer redirect automatically."
          : change.dashboard !== undefined
            ? result.dashboard
              ? "Search data now shows on your WordPress dashboard."
              : "Search data is off your WordPress dashboard."
            : result.ga4Id
              ? `Google Analytics tag ${result.ga4Id} is on every page.`
              : "Google Analytics tag removed.";
      setMessage({ tone: "good", text });
      return refresh();
    },
    onError: (caught) => setMessage({ tone: "error", text: caught.message })
  });
  if (error) return <p className="cms-note cms-error">{error.message}</p>;
  if (!data) return null;
  const withSuggestion = data.notFound.filter((item) => item.suggestion);
  const live = data.siteSchema && data.siteSchema === data.siteSchemaDraft;
  return (
    <details className="cms-edge" open={data.notFound.length > 0}>
      <summary>
        Broken addresses and site schema ({data.notFound.length} address{data.notFound.length === 1 ? "" : "es"}{" "}
        returning 404)
      </summary>
      {message && (
        <p className={`cms-note ${message.tone === "error" ? "cms-error" : ""}`} role="status">
          {message.text}
        </p>
      )}
      <h3>Addresses visitors hit that don’t exist</h3>
      {data.notFound.length ? (
        <>
          {withSuggestion.length > 1 && (
            <BusyButton
              className="app-button"
              disabled={redirects.isPending}
              onClick={() =>
                redirects.mutate(withSuggestion.map((item) => ({ from: item.path, to: item.suggestion, code: 301 })))
              }
              type="button"
            >
              Redirect all {withSuggestion.length} to the suggested pages
            </BusyButton>
          )}
          <ul className="cms-site-list">
            {data.notFound.slice(0, 50).map((item) => (
              <NotFoundRow
                busy={redirects.isPending}
                item={item}
                key={item.path}
                onSave={(list) => redirects.mutate(list)}
              />
            ))}
          </ul>
        </>
      ) : (
        <p>No 404s logged yet. The plugin records them as visitors arrive.</p>
      )}
      {data.autoRedirects !== null && data.autoRedirects !== undefined && (
        <label className="cms-row-check">
          <input
            checked={data.autoRedirects}
            onChange={(event) => settings.mutate({ autoRedirects: event.target.checked })}
            type="checkbox"
            {...busyControl(settings.isPending)}
          />
          <span>Redirect the old address when you change a published page’s address in WordPress</span>
        </label>
      )}
      {data.redirects.length > 0 && (
        <>
          <h3>Your redirects</h3>
          <ul className="cms-site-list">
            {data.redirects.map((rule) => (
              <li ref={handOnFocus} className="cms-site-row" key={rule.from}>
                <span>
                  {rule.from} → {rule.to} ({rule.code})
                  {rule.source === "url-change" && <span className="cms-site-meta">Made when the address changed</span>}
                </span>
                <BusyButton
                  className="cms-link"
                  disabled={redirects.isPending}
                  onClick={() => redirects.mutate([{ from: rule.from, to: "" }])}
                  type="button"
                >
                  Remove
                </BusyButton>
              </li>
            ))}
          </ul>
        </>
      )}
      {data.dashboard !== null && data.dashboard !== undefined && (
        <DashboardAndAnalytics busy={settings.isPending} data={data} onSave={(change) => settings.mutate(change)} />
      )}
      <h3>Site-wide schema</h3>
      <p>
        Organization and WebSite structured data on every page, so search engines and AI answers know who runs the site.
        It uses the same IDs as Yoast and Rank Math, so it adds to their markup instead of duplicating it.
      </p>
      {data.siteSchemaDraft && <CodeBlock code={JSON.stringify(JSON.parse(data.siteSchemaDraft), null, 2)} />}
      <BusyButton
        className="app-button"
        disabled={schema.isPending || live || !data.siteSchemaDraft}
        onClick={() => schema.mutate(data.siteSchemaDraft)}
        type="button"
      >
        {live ? "Live on every page" : "Add to every page"}
      </BusyButton>
      {data.siteSchema && (
        <BusyButton
          ref={handOnFocus}
          className="cms-link"
          disabled={schema.isPending}
          onClick={() => schema.mutate("")}
          type="button"
        >
          Remove
        </BusyButton>
      )}
    </details>
  );
}
