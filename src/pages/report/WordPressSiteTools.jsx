import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { queryKeys } from "../../lib/queries.js";
import { loadWordPressSite, wordpressSiteAction } from "../../lib/requests.js";
import "./WordPressSiteTools.css";

function NotFoundRow({ item, onSave, busy }) {
  const [to, setTo] = useState(item.suggestion || "");
  return (
    <li className="cms-site-row">
      <div>
        <strong>{item.path}</strong>
        <span className="cms-site-meta">
          {item.reason === "trashed"
            ? "Moved to the trash in WordPress"
            : item.reason === "unpublished"
              ? "Unpublished in WordPress"
              : `${item.hits} visit${item.hits === 1 ? "" : "s"}`}
          {item.referrer ? `, linked from ${item.referrer}` : ""}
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
      <button
        className="app-button-secondary"
        disabled={busy || !to}
        onClick={() => onSave([{ from: item.path, to, code: 301 }])}
        type="button"
      >
        Redirect
      </button>
    </li>
  );
}

export default function WordPressSiteTools({ reportId, connectionId }) {
  const queryClient = useQueryClient();
  const key = [...queryKeys.cmsFixes(reportId), "wordpress-site", connectionId];
  const [message, setMessage] = useState(null);
  const { data, error } = useQuery({ queryKey: key, queryFn: () => loadWordPressSite(reportId, connectionId) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const redirects = useMutation({
    mutationFn: (/** @type {Array<{ from: string, to: string, code?: number }>} */ list) =>
      wordpressSiteAction(reportId, "redirects", { connectionId, redirects: list }),
    onSuccess: () => {
      setMessage({ tone: "good", text: "Redirect saved. It works straight away." });
      refresh();
    },
    onError: (caught) => setMessage({ tone: "error", text: caught.message })
  });
  const schema = useMutation({
    mutationFn: (/** @type {string} */ jsonLd) => wordpressSiteAction(reportId, "schema", { connectionId, jsonLd }),
    onSuccess: () => {
      setMessage({ tone: "good", text: "Site schema saved. Every page now carries it." });
      refresh();
    },
    onError: (caught) => setMessage({ tone: "error", text: caught.message })
  });
  const settings = useMutation({
    mutationFn: (/** @type {boolean} */ autoRedirects) =>
      wordpressSiteAction(reportId, "settings", { connectionId, autoRedirects }),
    onSuccess: (result) => {
      setMessage({
        tone: "good",
        text: result.autoRedirects
          ? "Address changes now redirect automatically."
          : "Address changes no longer redirect automatically."
      });
      refresh();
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
            <button
              className="app-button"
              disabled={redirects.isPending}
              onClick={() =>
                redirects.mutate(withSuggestion.map((item) => ({ from: item.path, to: item.suggestion, code: 301 })))
              }
              type="button"
            >
              Redirect all {withSuggestion.length} to the suggested pages
            </button>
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
            disabled={settings.isPending}
            onChange={(event) => settings.mutate(event.target.checked)}
            type="checkbox"
          />
          <span>Redirect the old address when you change a published page’s address in WordPress</span>
        </label>
      )}
      {data.redirects.length > 0 && (
        <>
          <h3>Your redirects</h3>
          <ul className="cms-site-list">
            {data.redirects.map((rule) => (
              <li className="cms-site-row" key={rule.from}>
                <span>
                  {rule.from} → {rule.to} ({rule.code})
                  {rule.source === "url-change" && <span className="cms-site-meta">Made when the address changed</span>}
                </span>
                <button
                  className="cms-link"
                  disabled={redirects.isPending}
                  onClick={() => redirects.mutate([{ from: rule.from, to: "" }])}
                  type="button"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Site-wide schema</h3>
      <p>
        Organization and WebSite structured data on every page, so search engines and AI answers know who runs the site.
        It uses the same IDs as Yoast and Rank Math, so it adds to their markup instead of duplicating it.
      </p>
      {data.siteSchemaDraft && <CodeBlock code={JSON.stringify(JSON.parse(data.siteSchemaDraft), null, 2)} />}
      <button
        className="app-button"
        disabled={schema.isPending || live || !data.siteSchemaDraft}
        onClick={() => schema.mutate(data.siteSchemaDraft)}
        type="button"
      >
        {live ? "Live on every page" : "Add to every page"}
      </button>
      {data.siteSchema && (
        <button className="cms-link" disabled={schema.isPending} onClick={() => schema.mutate("")} type="button">
          Remove
        </button>
      )}
    </details>
  );
}
