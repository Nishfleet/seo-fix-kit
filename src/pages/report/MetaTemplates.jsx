import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { queryKeys } from "../../lib/queries.js";
import { loadMetaTemplates, saveMetaTemplates } from "../../lib/requests.js";
import "./MetaTemplates.css";

const FIELDS = [
  ["title", "Title"],
  ["description", "Meta description"],
  ["alt", "Image alt text"]
];
const EXAMPLES = {
  product: {
    title: "{product} – {brand} | {shop}",
    description: "{excerpt} Shop {category} at {shop}.",
    alt: "{product} by {brand} {n}"
  },
  category: { title: "{name} | {shop}", description: "Browse {name} at {shop}. {excerpt}", alt: "{name} {n}" },
  article: { title: "{name} | {shop} blog", description: "{excerpt}", alt: "{name} {n}" }
};
const fallback = { title: "{name} | {shop}", description: "{excerpt}", alt: "{name} {n}" };

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

const keyOf = (pageType, field) => `${pageType}:${field}`;

/** @param {string} reportId */
const metaTemplatesQuery = (reportId) => ({
  queryKey: [...queryKeys.cmsFixes(reportId), "templates"],
  queryFn: () => loadMetaTemplates(reportId)
});

/** @param {import("@tanstack/react-query").QueryClient} queryClient @param {{ reportId: string }} props
 * @returns {Promise<unknown>} settles once the page-type templates are loaded */
export const warm = (queryClient, { reportId }) => queryClient.ensureQueryData(metaTemplatesQuery(reportId));

export default function MetaTemplates({ reportId, connectionId }) {
  const query = metaTemplatesQuery(reportId);
  const key = query.queryKey;
  const { data } = useQuery({ ...query, enabled: Boolean(reportId) });
  if (!data?.pageTypes?.length) return null;
  return <TemplateForm connectionId={connectionId} data={data} queryKey={key} reportId={reportId} />;
}

function TemplateForm({ reportId, connectionId, data, queryKey: key }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState(() =>
    Object.fromEntries(data.templates.map((item) => [keyOf(item.pageType, item.field), item.template]))
  );
  const [replace, setReplace] = useState(() =>
    Object.fromEntries(data.templates.map((item) => [item.pageType, item.replaceExisting]))
  );
  const [shop, setShop] = useState(data.shop);
  const [brand, setBrand] = useState(data.brand);
  const [autoApply, setAutoApply] = useState(data.autoApply);
  const [message, setMessage] = useState(null);
  const save = useMutation({
    mutationFn: () =>
      saveMetaTemplates(reportId, {
        templates: Object.entries(values)
          .filter(([, template]) => template.trim())
          .map(([id, template]) => {
            const [pageType, field] = id.split(":");
            return { pageType, field, template, replaceExisting: Boolean(replace[pageType]) };
          }),
        shop,
        brand,
        autoApply: autoApply && Boolean(connectionId),
        connectionId: connectionId || undefined
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(key, result);
      queryClient.invalidateQueries({ queryKey: queryKeys.cmsFixes(reportId), exact: true });
      setMessage({
        tone: "good",
        text: result.changeCount
          ? `Saved. ${result.changeCount} change${result.changeCount === 1 ? "" : "s"} joined the fix preview.`
          : "Saved. Every matching page already fits the templates."
      });
    },
    onError: (caught) => setMessage({ tone: "error", text: caught.message })
  });
  const types = data.pageTypes.filter((item) => item.type !== "legal");
  return (
    <details className="cms-edge meta-templates" open={data.templates.length > 0}>
      <summary>Templates by page type</summary>
      <p className="cms-note">
        Write one pattern per page type and every matching page gets its own title, description and alt text. Use{" "}
        <code>{"{name}"}</code>, <code>{"{category}"}</code>, <code>{"{brand}"}</code> and <code>{"{shop}"}</code>;
        descriptions can add <code>{"{excerpt}"}</code> and alt text <code>{"{n}"}</code> for the image number. Anything
        a page doesn’t have is left out, and titles that would be cut off lose their last part.
      </p>
      <form
        className="meta-templates-form"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="meta-templates-names">
          <label>
            Shop or site name
            <input
              maxLength={80}
              onChange={(event) => setShop(event.target.value)}
              placeholder={data.defaultShop}
              value={shop}
            />
          </label>
          <label>
            Brand
            <input
              maxLength={80}
              onChange={(event) => setBrand(event.target.value)}
              placeholder={shop || data.defaultShop}
              value={brand}
            />
          </label>
        </div>
        {types.map((group) => (
          <fieldset className="meta-templates-group" key={group.type}>
            <legend>
              {group.label} <span className="meta-templates-count">{group.pages} in this audit</span>
            </legend>
            {FIELDS.map(([field, label]) => {
              const id = keyOf(group.type, field);
              return (
                <label key={field}>
                  {label}
                  <input
                    maxLength={300}
                    onChange={(event) => setValues((current) => ({ ...current, [id]: event.target.value }))}
                    placeholder={(EXAMPLES[group.type] || fallback)[field]}
                    value={values[id] || ""}
                  />
                </label>
              );
            })}
            <label className="cms-row-check">
              <input
                checked={Boolean(replace[group.type])}
                onChange={(event) => setReplace((current) => ({ ...current, [group.type]: event.target.checked }))}
                type="checkbox"
              />
              <span>Also replace titles and descriptions that are already fine</span>
            </label>
          </fieldset>
        ))}
        <label className="cms-row-check">
          <input
            checked={autoApply && Boolean(connectionId)}
            disabled={!connectionId}
            onChange={(event) => setAutoApply(event.target.checked)}
            type="checkbox"
          />
          <span>
            Each week, apply the templates to new pages in your CMS after the audit runs
            {!connectionId && " (connect your CMS first)"}
          </span>
        </label>
        {data.lastAutoResult && (
          <p className="cms-site-meta">
            Last weekly run:{" "}
            {data.lastAutoResult.status === "applied" ? (
              <>
                {data.lastAutoResult.changed} change{data.lastAutoResult.changed === 1 ? "" : "s"} applied
              </>
            ) : (
              data.lastAutoResult.reason || data.lastAutoResult.error
            )}
          </p>
        )}
        <button className="app-button" disabled={save.isPending} type="submit">
          {save.isPending ? "Saving…" : "Save templates"}
        </button>
      </form>
      {message && (
        <p className={`cms-note ${message.tone === "error" ? "cms-error" : ""}`} role="status">
          {message.text}
        </p>
      )}
      {data.samples.length > 0 && (
        <ul className="meta-templates-samples">
          {data.samples.map((sample) => (
            <li key={`${sample.pageUrl}:${sample.field}`}>
              <span className="cms-site-meta">
                {pathOf(sample.pageUrl)} · {FIELDS.find(([field]) => field === sample.field)?.[1]}
              </span>
              <span>{sample.after}</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
