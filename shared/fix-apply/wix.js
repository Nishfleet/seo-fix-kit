import { lastPathSegment } from "./head-html.js";
import { LOCALE_SEGMENT, translatedPageReason } from "./locale.js";
import { fieldLabel, sameFieldValue, versionConflict } from "./ops.js";

/** @typedef {import("./types").FixRequest} FixRequest */
/** @typedef {import("./types").StatusError} StatusError */
/** @typedef {import("./types").FieldValues} FieldValues */
/** @typedef {import("./types").FixConnection<Record<string, unknown>, { accessToken: string }>} WixConnection */
/** @typedef {import("./types").FixTarget & { id: string, kind: string, revision?: unknown }} WixTarget */
/** @typedef {{ type?: string, children?: string | null, props?: { name?: string, content?: string | null }, custom?: boolean, disabled?: boolean }} WixTag */
/** @typedef {{ tags?: WixTag[], [field: string]: unknown }} WixSeoData */
/** @typedef {{ id?: string, name?: string, revision?: unknown, seoData?: WixSeoData }} WixProduct */
/** @typedef {{ message?: unknown, catalogVersion?: unknown, product?: WixProduct, products?: WixProduct[], draftPost?: { seoData?: WixSeoData, hasUnpublishedChanges?: boolean, status?: string }, post?: { id?: string, title?: string, seoData?: WixSeoData }, site?: { url?: string, siteDisplayName?: string }, instance?: { instanceId?: unknown } }} WixResponse */

const API = "https://www.wixapis.com";

/** @param {FixRequest} request
 * @param {Pick<WixConnection, "credentials">} connection
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<WixResponse | null>} */
export async function wixJson(request, connection, method, path, body = undefined) {
  const response = await request(`${API}${path}`, {
    method,
    headers: {
      accept: "application/json",
      authorization: connection.credentials.accessToken,
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = /** @type {WixResponse | null} @description Wix answers JSON objects */ (
    await response.json().catch(() => null)
  );
  if (!response.ok) {
    const error = /** @type {StatusError} */ (
      new Error(`Wix: ${String(data?.message || `HTTP ${response.status}`).slice(0, 300)}`)
    );
    error.status = response.status;
    throw error;
  }
  return data;
}

/** @param {WixTag} tag */
const isTitle = (tag) => !tag.disabled && tag.type === "title";
/** @param {WixTag} tag */
const isDescription = (tag) => !tag.disabled && tag.type === "meta" && tag.props?.name === "description";

/** @param {WixSeoData | null} [seoData] */
export function wixSeoValues(seoData = {}) {
  const tags = seoData?.tags || [];
  return {
    title: tags.find(isTitle)?.children ?? null,
    description: tags.find(isDescription)?.props?.content ?? null
  };
}

/** @description Changes the tag in force where it stands, keeping its flags, so undo restores it as it was.
 * Switched-off tags are left alone.
 * @param {WixTag[]} tags
 * @param {(tag: WixTag) => boolean} matches
 * @param {string | null} value
 * @param {(tag: WixTag) => WixTag} update
 * @param {WixTag} added */
function setTag(tags, matches, value, update, added) {
  if (value === null) return tags.filter((tag) => !matches(tag));
  const at = tags.findIndex(matches);
  if (at < 0) return [...tags, { ...added, custom: true, disabled: false }];
  return tags.map((tag, index) => (index === at ? update(tag) : tag));
}

/** @param {WixSeoData | null} [seoData]
 * @param {FieldValues} [values] */
export function wixSeoData(seoData = {}, values = {}) {
  let tags = [...(seoData?.tags || [])];
  if ("title" in values) {
    const children = values.title;
    tags = setTag(tags, isTitle, children, (tag) => ({ ...tag, children }), { type: "title", children });
  }
  if ("description" in values) {
    const content = values.description;
    tags = setTag(tags, isDescription, content, (tag) => ({ ...tag, props: { ...tag.props, content } }), {
      type: "meta",
      props: { name: "description", content }
    });
  }
  return { ...seoData, tags };
}

const UNPUBLISHED_EDITS =
  "This post has unpublished edits in Wix, and saving its SEO would publish them too. Publish or discard them in Wix, then try again.";

/** @param {string} pageUrl */
const queryLanguage = (pageUrl) => {
  try {
    const lang = new URL(pageUrl).searchParams.get("lang") || "";
    return LOCALE_SEGMENT.test(lang) ? lang.toLowerCase() : "";
  } catch {
    return "";
  }
};

/** @param {string} pageUrl */
const pathParts = (pageUrl) => {
  try {
    return new URL(pageUrl).pathname.split("/").filter(Boolean);
  } catch {
    return [];
  }
};

export const WIX_CATALOG_V3 = "V3_CATALOG";

/** @param {string | undefined} version
 * @param {string} [id] */
const productPath = (version, id = "") =>
  `/stores/${version === WIX_CATALOG_V3 ? "v3" : "v1"}/products${id ? `/${encodeURIComponent(id)}` : ""}`;

/** @param {{ request: FixRequest }} deps
 * @returns {import("./types").FixAdapter<WixConnection, WixTarget>} */
export function createWixAdapter({ request }) {
  /** @type {Map<string, Promise<string>>} */
  const versions = new Map();

  /** @param {WixConnection} connection */
  function catalogVersion(connection) {
    const key = String(connection.credentials.accessToken || "");
    if (!versions.has(key))
      versions.set(
        key,
        wixJson(request, connection, "GET", "/stores/v3/provision/version")
          .then((data) => String(data?.catalogVersion || ""))
          .catch(() => "")
      );
    return versions.get(key);
  }

  /** @param {WixConnection} connection
   * @param {string} id
   * @returns {Promise<WixProduct>} */
  async function product(connection, id) {
    const version = await catalogVersion(connection);
    return (await wixJson(request, connection, "GET", productPath(version, id)))?.product || {};
  }

  /** @param {WixConnection} connection
   * @param {string} id */
  const draftPost = async (connection, id) =>
    (await wixJson(request, connection, "GET", `/blog/v3/draft-posts/${encodeURIComponent(id)}?fieldsets=SEO`))
      ?.draftPost;

  /** @param {WixConnection} connection
   * @param {WixTarget} target
   * @returns {Promise<WixSeoData>} */
  const load = async (connection, target) => (await draftPost(connection, target.id))?.seoData || {};

  /** @param {WixConnection} connection
   * @param {string} slug */
  async function findProduct(connection, slug) {
    const version = await catalogVersion(connection);
    if (version === WIX_CATALOG_V3) {
      const data = await wixJson(request, connection, "POST", "/stores/v3/products/query", {
        query: { filter: { slug: { $eq: slug } }, cursorPaging: { limit: 1 } }
      });
      return data?.products?.[0];
    }
    const data = await wixJson(request, connection, "POST", "/stores/v1/products/query", {
      query: { filter: JSON.stringify({ slug }), paging: { limit: 1 } }
    });
    return data?.products?.[0];
  }

  /** @description Targets resolved for an apply that has not written yet. Only an apply refuses a post with
   * unpublished edits: undo still restores the draft, without publishing it.
   * @type {WeakSet<WixTarget>} */
  const applying = new WeakSet();

  /** @param {WixConnection} connection
   * @param {WixTarget} target
   * @param {FieldValues} values */
  async function writePost(connection, target, values) {
    const draft = await draftPost(connection, target.id);
    const pending = Boolean(draft?.hasUnpublishedChanges);
    if (pending && applying.has(target)) throw new Error(UNPUBLISHED_EDITS);
    const path = `/blog/v3/draft-posts/${encodeURIComponent(target.id)}`;
    /** @param {WixSeoData} seoData */
    const save = (seoData) => wixJson(request, connection, "PATCH", path, { draftPost: { id: target.id, seoData } });
    const previous = draft?.seoData || {};
    await save(wixSeoData(previous, values));
    if (pending || (draft?.status && draft.status !== "PUBLISHED")) return;
    try {
      await wixJson(request, connection, "POST", `${path}/publish`, {});
    } catch (error) {
      await save(previous).catch(() => null);
      throw error;
    }
    applying.delete(target);
  }

  /** @param {WixConnection} connection
   * @param {WixTarget} target
   * @param {FieldValues} values */
  async function writeProduct(connection, target, values) {
    const version = await catalogVersion(connection);
    const current = await product(connection, target.id);
    const seoData = wixSeoData(current.seoData || {}, values);
    const path = productPath(version, target.id);
    if (version !== WIX_CATALOG_V3) {
      await wixJson(request, connection, "PATCH", path, { product: { seoData } });
      return;
    }
    const changed = `"${target.label}" was changed in Wix since we read it.`;
    const revision = target.revision ?? current.revision;
    if (revision !== current.revision) throw versionConflict(changed);
    await wixJson(request, connection, "PATCH", path, { product: { id: target.id, revision, seoData } }).catch(
      (error) => Promise.reject(error.status === 409 ? versionConflict(changed) : error)
    );
  }

  return {
    provider: "wix",
    label: "Wix",
    supportedKeys: () => ["title", "description"],
    async resolve(connection, pageUrl) {
      const parts = pathParts(pageUrl);
      const slug = lastPathSegment(pageUrl);
      const anchor = parts.findIndex((part) => part === "post" || part === "product-page");
      const lang = queryLanguage(pageUrl);
      const locale = anchor > 0 && LOCALE_SEGMENT.test(parts[anchor - 1]) ? parts[anchor - 1].toLowerCase() : lang;
      if (locale)
        return {
          ok: false,
          reason: translatedPageReason("Wix", locale, "Wix Multilingual's Translation Manager")
        };
      if (parts.includes("post") && slug) {
        const data = await wixJson(
          request,
          connection,
          "GET",
          `/blog/v3/posts/slugs/${encodeURIComponent(slug)}`
        ).catch((error) => (error.status === 404 ? null : Promise.reject(error)));
        if (data?.post?.id && (await draftPost(connection, data.post.id))?.hasUnpublishedChanges)
          return { ok: false, reason: UNPUBLISHED_EDITS };
        if (data?.post?.id) {
          const target = { id: data.post.id, kind: "post", label: data.post.title || slug, adminUrl: "" };
          applying.add(target);
          return { ok: true, target };
        }
      }
      if (parts.includes("product-page") && slug) {
        const found = await findProduct(connection, slug);
        if (found?.id)
          return { ok: true, target: { id: found.id, kind: "product", label: found.name || slug, adminUrl: "" } };
      }
      return {
        ok: false,
        reason:
          "Wix lets apps change SEO on blog posts and store products only. For other pages, follow the steps shown."
      };
    },
    async read(connection, target, keys) {
      let seoData;
      if (target.kind === "post") seoData = await load(connection, target);
      else {
        const current = await product(connection, target.id);
        if (current.revision !== undefined) target.revision = current.revision;
        seoData = current.seoData || {};
      }
      /** @type {FieldValues} */
      const values = wixSeoValues(seoData);
      return Object.fromEntries(keys.map((key) => [key, values[key] ?? null]));
    },
    write(connection, target, values) {
      return target.kind === "post" ? writePost(connection, target, values) : writeProduct(connection, target, values);
    },
    async undoLimit(connection, target, changes) {
      if (target.kind !== "post") return null;
      const published = await wixJson(
        request,
        connection,
        "GET",
        `/blog/v3/posts/${encodeURIComponent(target.id)}?fieldsets=SEO`
      ).catch((error) => (error.status === 404 ? null : Promise.reject(error)));
      if (!published?.post) return null;
      /** @type {FieldValues} */
      const live = wixSeoValues(published.post.seoData);
      const ours = changes.filter((change) => sameFieldValue(change.key, live[change.key] ?? null, change.after));
      if (!ours.length || !(await draftPost(connection, target.id))?.hasUnpublishedChanges) return null;
      const fields = ours.map((change) => fieldLabel(change.key)).join(", ");
      return `Our change to the ${fields} is still live. Undo puts the old value back in the post's draft but does not publish it, because Wix can only publish the whole draft, including your unpublished edits. To finish, open "${target.label}" in the Wix Blog editor and publish it when your edits are ready.`;
    }
  };
}
