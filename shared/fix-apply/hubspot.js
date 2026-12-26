import { headWithJsonLd, jsonLdFromHead, nullable } from "./head-html.js";
import { comparableHost, fieldLabel, sameFieldValue } from "./ops.js";

/** @typedef {import("./types").FixRequest} FixRequest */
/** @typedef {import("./types").StatusError} StatusError */
/** @typedef {import("./types").FieldValues} FieldValues */
/** @typedef {import("./types").FixConnection<{ portalId?: string | number }, { accessToken: string }>} HubSpotConnection */
/** @typedef {import("./types").FixTarget & { id: string, kind: string, pageUrl?: string }} HubSpotTarget */
/** @typedef {{ id?: string | number, url?: string, name?: unknown, htmlTitle?: unknown, headHtml?: string, routePrefix?: string, destination?: string, domain?: string, [field: string]: unknown }} HubSpotRecord @description a page, post, redirect or domain */
/** @typedef {HubSpotRecord & { message?: unknown, hub_domain?: string, results?: HubSpotRecord[], paging?: { next?: { after?: unknown } } }} HubSpotResponse */

export const HUBSPOT_SCOPES = ["content", "oauth"];
const API = "https://api.hubapi.com";
/** @type {Record<string, string>} */
const FIELDS = { title: "htmlTitle", description: "metaDescription", canonical: "linkRelCanonicalUrl" };
/** @type {Record<string, string>} */
const KINDS = {
  "site-page": "/cms/v3/pages/site-pages",
  "landing-page": "/cms/v3/pages/landing-pages",
  post: "/cms/v3/blogs/posts"
};

/** @param {FixRequest} request
 * @param {Pick<HubSpotConnection, "credentials">} connection
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<HubSpotResponse | null>} */
export async function hubspotJson(request, connection, method, path, body = undefined) {
  const response = await request(`${API}${path}`, {
    method,
    headers: {
      accept: "application/json",
      authorization: `Bearer ${connection.credentials.accessToken}`,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = /** @type {HubSpotResponse | null} @description HubSpot answers JSON objects */ (
    await response.json().catch(() => null)
  );
  if (!response.ok) {
    const error = /** @type {StatusError} */ (
      new Error(`HubSpot: ${String(data?.message || `HTTP ${response.status}`).slice(0, 300)}`)
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

const REDIRECTS = "/cms/v3/url-redirects";
const SITE_KIND = "site";
const REDIRECT_PAGES = 20;

/** @param {string} path */
const cleanRoute = (path) => (path.split(/[?#]/)[0].replace(/\/+$/, "") || "/").toLowerCase();

/** @param {unknown} [value]
 * @returns {{ host: string, path: string }} */
const redirectRoute = (value = "") => {
  const text = String(value || "").trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      return { host: comparableHost(url.hostname), path: cleanRoute(url.pathname) };
    } catch {
      return { host: "", path: "" };
    }
  }
  if (text.startsWith("/")) return { host: "", path: cleanRoute(text) };
  const slash = text.indexOf("/");
  const first = slash < 0 ? text : text.slice(0, slash);
  if (first.includes("."))
    return { host: comparableHost(first), path: cleanRoute(slash < 0 ? "/" : text.slice(slash)) };
  return { host: "", path: cleanRoute(`/${text}`) };
};

/** @description A redirect for one query string is not the redirect of the bare page.
 * @param {string} routePrefix
 * @param {URL} page */
const sameQuery = (routePrefix, page) => {
  const query = routePrefix.split("#")[0].split("?")[1];
  return !query || `?${query}` === page.search;
};

/** @param {FixRequest} request
 * @param {HubSpotConnection} connection
 * @param {string} pageUrl
 * @returns {Promise<HubSpotRecord | null>} */
export async function hubspotRedirectFor(request, connection, pageUrl) {
  const page = new URL(pageUrl);
  const route = cleanRoute(page.pathname);
  const host = comparableHost(page.hostname);
  /** @param {HubSpotRecord} item */
  const samePage = (item) => {
    const theirs = redirectRoute(item?.routePrefix);
    return (
      theirs.path === route &&
      (!theirs.host || theirs.host === host) &&
      sameQuery(String(item?.routePrefix || ""), page)
    );
  };
  let after = "";
  for (let batch = 0; batch < REDIRECT_PAGES; batch += 1) {
    const data = await hubspotJson(
      request,
      connection,
      "GET",
      `${REDIRECTS}?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`
    );
    const found = (data?.results || []).find(samePage);
    if (found) return found;
    after = String(data?.paging?.next?.after || "");
    if (!after) return null;
  }
  return null;
}

const pathOf = (url = "") => {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "";
  }
};

/** @description HubSpot's slug is the address as typed, not percent-encoded.
 * @param {string} path */
const decodePath = (path) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

/** @description The draft fields a write would replace although they hold the customer's unpublished value:
 * a PATCH to a published page changes its draft along with the live page.
 * @param {HubSpotRecord} live
 * @param {HubSpotRecord | null} draft
 * @param {Record<string, string | null>} update */
const draftClashes = (live, draft, update) =>
  Object.entries(update)
    .filter(([field, value]) => {
      const pending = String(draft?.[field] ?? live[field] ?? "");
      return pending !== String(live[field] ?? "") && pending !== (value ?? "");
    })
    .map(([field]) => field);

/** @param {HubSpotRecord} item */
const neverPublished = (item) => /^(?!.*PUBLISHED).*(DRAFT|SCHEDULED)/.test(String(item.currentState || ""));

/** @param {FieldValues} values
 * @param {HubSpotRecord} live
 * @returns {Record<string, string | null>} */
function pageUpdate(values, live) {
  /** @type {Record<string, string | null>} */
  const update = {};
  if ("jsonLd" in values) update.headHtml = headWithJsonLd(live.headHtml, values.jsonLd);
  for (const [key, value] of Object.entries(values)) if (FIELDS[key]) update[FIELDS[key]] = value ?? "";
  return update;
}

/** @param {{ request: FixRequest }} deps
 * @returns {import("./types").FixAdapter<HubSpotConnection, HubSpotTarget>} */
export function createHubSpotAdapter({ request }) {
  /** @param {HubSpotConnection} connection
   * @param {HubSpotTarget} target
   * @returns {Promise<{ path: string, live: HubSpotRecord, draft: HubSpotRecord | null }>} the published copy and the draft */
  async function versions(connection, target) {
    const path = `${KINDS[target.kind]}/${encodeURIComponent(target.id)}`;
    const live = (await hubspotJson(request, connection, "GET", path)) || {};
    const draft = neverPublished(live)
      ? null
      : await hubspotJson(request, connection, "GET", `${path}/draft`).catch((error) =>
          error.status === 404 ? null : Promise.reject(error)
        );
    return { path, live, draft };
  }

  return {
    provider: "hubspot",
    label: "HubSpot",
    supportedKeys: (connection, target) =>
      target?.kind === SITE_KIND ? ["redirect"] : [...Object.keys(FIELDS), "jsonLd"],
    async resolve(connection, pageUrl) {
      const host = comparableHost(pageUrl);
      const path = pathOf(pageUrl);
      const slug = path === "/" ? "" : decodePath(path.slice(1));
      for (const [kind, base] of Object.entries(KINDS)) {
        const data = await hubspotJson(request, connection, "GET", `${base}?slug=${encodeURIComponent(slug)}&limit=10`);
        const item = (data?.results || []).find(
          (result) => comparableHost(result.url) === host && pathOf(result.url) === path
        );
        if (item)
          return {
            ok: true,
            target: {
              id: String(item.id),
              kind,
              label: String(item.name || item.htmlTitle || path).slice(0, 200),
              adminUrl: `https://app.hubspot.com/pages/${connection.meta.portalId}/editor/${item.id}`
            }
          };
      }
      return {
        ok: true,
        target: {
          id: "site",
          kind: SITE_KIND,
          label: path,
          adminUrl: `https://app.hubspot.com/content-settings/${connection.meta.portalId}/redirects`,
          pageUrl
        }
      };
    },
    async read(connection, target, keys) {
      if (target.kind === SITE_KIND) {
        if (!keys.includes("redirect")) return {};
        const pageUrl = /** @type {string} @description the site target always carries its pageUrl */ (target.pageUrl);
        const found = await hubspotRedirectFor(request, connection, pageUrl);
        return { redirect: found?.destination ? new URL(found.destination, pageUrl).href : null };
      }
      const item = await hubspotJson(
        request,
        connection,
        "GET",
        `${KINDS[target.kind]}/${encodeURIComponent(target.id)}`
      );
      return Object.fromEntries(
        keys.map((key) => [key, key === "jsonLd" ? jsonLdFromHead(item?.headHtml) : nullable(item?.[FIELDS[key]])])
      );
    },
    async write(connection, target, values) {
      if (target.kind === SITE_KIND) {
        for (const key of Object.keys(values)) if (key !== "redirect") throw new Error(`HubSpot cannot set ${key}.`);
        if (!("redirect" in values)) return;
        const pageUrl = /** @type {string} @description the site target always carries its pageUrl */ (target.pageUrl);
        const found = await hubspotRedirectFor(request, connection, pageUrl);
        if (!values.redirect) {
          if (found?.id)
            await hubspotJson(request, connection, "DELETE", `${REDIRECTS}/${encodeURIComponent(found.id)}`);
          return;
        }
        if (found?.id)
          await hubspotJson(request, connection, "PATCH", `${REDIRECTS}/${encodeURIComponent(found.id)}`, {
            destination: values.redirect
          });
        else
          await hubspotJson(request, connection, "POST", REDIRECTS, {
            routePrefix: pathOf(pageUrl),
            destination: values.redirect,
            redirectStyle: 301
          });
        return;
      }
      const { path, live, draft } = await versions(connection, target);
      const update = pageUpdate(values, live);
      if (draftClashes(live, draft, update).length)
        throw new Error(
          `"${target.label}" has unpublished changes to the same setting in HubSpot, and saving would overwrite them. Publish or discard them in HubSpot, then try again.`
        );
      await hubspotJson(request, connection, "PATCH", path, update);
    },
    async undoLimit(connection, target, changes) {
      if (target.kind === SITE_KIND) return null;
      const { live, draft } = await versions(connection, target);
      if (neverPublished(live)) return null;
      const blocked = changes.filter((change) => {
        const now = change.key === "jsonLd" ? jsonLdFromHead(live.headHtml) : nullable(live[FIELDS[change.key]]);
        const restore = pageUpdate({ [change.key]: change.before }, live);
        return sameFieldValue(change.key, now, change.after) && draftClashes(live, draft, restore).length > 0;
      });
      if (!blocked.length) return null;
      const steps = blocked
        .map((change) =>
          change.key === "jsonLd"
            ? "remove the structured data block marked seofixkit:json-ld from the page's head HTML"
            : `set the ${fieldLabel(change.key)} to ${change.before ? `"${change.before}"` : "empty"}`
        )
        .join(", and ");
      return `Our change to the ${blocked.map((change) => fieldLabel(change.key)).join(", ")} is still live. Undo can't restore it without overwriting your unpublished changes to "${target.label}". To finish, open the page in HubSpot, ${steps}, then click Update or Publish. That also puts your other unpublished changes live.`;
    }
  };
}
