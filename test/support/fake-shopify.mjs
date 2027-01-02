import { createShopifyAdapter, SHOPIFY_ROBOTS_FILE } from "../../shared/fix-apply/shopify.js";

export const SHOP = "https://acme-widgets.example";
const PRODUCT = "gid://shopify/Product/1";

/** @param {{ value: string, type: string } | undefined} field */
const digest = (field) => (field ? JSON.stringify([field.value, field.type]) : null);

/** @param {string} query
 * @param {any} v
 * @param {any} state
 * @returns {{ name: string, checked: boolean }[]} what a mutation writes, and whether it compares a version first */
function touched(query, v, state) {
  if (/metafieldsSet/.test(query))
    return v.metafields.map((m) => ({ name: `${m.namespace}.${m.key}`, checked: m.compareDigest !== undefined }));
  if (/metafieldsDelete/.test(query))
    return v.metafields.map((m) => ({ name: `${m.namespace}.${m.key}`, checked: false }));
  if (/fileUpdate/.test(query)) return [{ name: "alt", checked: false }];
  if (/translationsRegister|translationsRemove/.test(query))
    return (v.keys || v.translations.map((item) => item.key)).map((key) => ({ name: `fr.${key}`, checked: false }));
  if (/urlRedirectCreate/.test(query)) return [{ name: `redirect:${v.urlRedirect.path}`, checked: true }];
  if (/urlRedirectUpdate/.test(query)) return [{ name: `redirect:${v.urlRedirect.path}`, checked: false }];
  if (/urlRedirectDelete/.test(query))
    return [{ name: `redirect:${state.redirects.find((r) => r.id === v.id)?.path}`, checked: false }];
  if (/themeFiles/.test(query)) return [{ name: "robots", checked: false }];
  return [];
}

/** @description An in-memory Shopify store behind the Admin GraphQL API. Metafields carry a compareDigest, which
 * metafieldsSet checks as Shopify does.
 * @param {{ onMutation?: (fields: { name: string, checked: boolean }[]) => Response | null | undefined }} [hooks]
 *   told what each mutation is about to change, before it does; an answer it returns is sent instead */
export function fakeShopify({ onMutation } = {}) {
  const state = { metafields: {}, translations: {}, redirects: [], files: {}, media: [], fail: null, seq: 0 };
  const source = { meta_title: "Main title", meta_description: "Main description" };
  const request = async (url, init) => {
    const { query, variables: v } = JSON.parse(init.body);
    const answer = (data) => Response.json({ data });
    const broken = state.fail?.(query);
    if (broken) return broken;
    const instead = /^\s*mutation/.test(query) && onMutation?.(touched(query, v, state));
    if (instead) return instead;
    const ok = () => answer({ result: { userErrors: [] } });
    if (/productByIdentifier/.test(query)) return answer({ item: { id: PRODUCT, title: "Widget" } });
    if (/translatableResource/.test(query))
      return answer({
        translatableResource: {
          translatableContent: Object.entries(source).map(([key, value]) => ({ key, value, digest: `d-${key}` })),
          translations: Object.entries(state.translations).map(([key, value]) => ({ key, value }))
        }
      });
    if (/translationsRegister/.test(query)) {
      for (const item of v.translations) state.translations[item.key] = item.value;
      return ok();
    }
    if (/translationsRemove/.test(query)) {
      for (const key of v.keys) delete state.translations[key];
      return ok();
    }
    if (/urlRedirects\(/.test(query)) {
      const wanted = /^path:'(.*)'$/.exec(v.query)?.[1];
      return answer({ urlRedirects: { nodes: state.redirects.filter((r) => !wanted || r.path === wanted) } });
    }
    if (/urlRedirectCreate/.test(query)) {
      if (state.redirects.some((r) => r.path === v.urlRedirect.path))
        return answer({ result: { userErrors: [{ message: "Path has already been taken" }] } });
      state.redirects.push({ id: `r${++state.seq}`, ...v.urlRedirect });
      return ok();
    }
    if (/urlRedirectUpdate/.test(query)) {
      Object.assign(
        state.redirects.find((r) => r.id === v.id),
        v.urlRedirect
      );
      return ok();
    }
    if (/urlRedirectDelete/.test(query)) {
      state.redirects = state.redirects.filter((r) => r.id !== v.id);
      return ok();
    }
    if (/themes\(/.test(query)) {
      const content = state.files[SHOPIFY_ROBOTS_FILE];
      const nodes = content === undefined ? [] : [{ filename: SHOPIFY_ROBOTS_FILE, body: { content } }];
      return answer({ themes: { nodes: [{ id: "gid://shopify/OnlineStoreTheme/1", files: { nodes } }] } });
    }
    if (/themeFilesUpsert/.test(query)) {
      state.files[v.files[0].filename] = v.files[0].body.value;
      return ok();
    }
    if (/themeFilesDelete/.test(query)) {
      delete state.files[v.files[0]];
      return ok();
    }
    if (/HasMetafields/.test(query)) {
      const node = {};
      for (const [, alias, ns, key] of query.matchAll(/(f\d+): metafield\(namespace: "([^"]+)", key: "([^"]+)"\)/g)) {
        const field = state.metafields[`${ns}.${key}`];
        node[alias] = field ? { ...field, compareDigest: digest(field) } : null;
      }
      return answer({ node });
    }
    if (/metafieldsSet/.test(query)) {
      const bad = v.metafields.find((m) => m.type === "single_line_text_field" && /\n/.test(m.value));
      if (bad) return answer({ metafieldsSet: { userErrors: [{ message: "Value must be a single line." }] } });
      const stale = v.metafields.some(
        (m) => m.compareDigest !== undefined && m.compareDigest !== digest(state.metafields[`${m.namespace}.${m.key}`])
      );
      if (stale) return answer({ metafieldsSet: { userErrors: [{ message: "stale", code: "STALE_OBJECT" }] } });
      for (const m of v.metafields) state.metafields[`${m.namespace}.${m.key}`] = { value: m.value, type: m.type };
      return answer({ metafieldsSet: { userErrors: [] } });
    }
    if (/metafieldsDelete/.test(query)) {
      for (const m of v.metafields) delete state.metafields[`${m.namespace}.${m.key}`];
      return answer({ metafieldsDelete: { userErrors: [] } });
    }
    if (/media\(first/.test(query))
      return answer({
        node: { media: { nodes: state.media.map((m) => ({ id: m.id, alt: m.alt, image: { url: m.url } })) } }
      });
    if (/fileUpdate/.test(query)) {
      for (const file of v.files) state.media.find((m) => m.id === file.id).alt = file.alt;
      return answer({ fileUpdate: { userErrors: [] } });
    }
    throw new Error(`unexpected query ${query}`);
  };
  const adapter = createShopifyAdapter({ request, themeWrites: true, translationWrites: true });
  const snapshot = () =>
    structuredClone({
      metafields: state.metafields,
      translations: state.translations,
      redirects: state.redirects.map(({ path, target }) => ({ path, target })),
      files: state.files,
      alts: state.media.map((m) => m.alt || "")
    });
  return { state, request, adapter, snapshot };
}
