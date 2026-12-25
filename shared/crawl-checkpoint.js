/** @description Keeps a long crawl's pages small, in memory and in the checkpoint a Deep crawl saves between chunks.
 *
 * Most of a crawled page is its link lists: a site's header and footer repeat the same links on every page, and the
 * static and rendered facts usually hold the same lists again. A 1,000-page crawl measured 96 KB a page, so its
 * checkpoint grew to about 91 MB and the heap past 200 MB, against a Worker's 128 MB.
 *
 * `sharePageFacts` makes equal links one frozen object for the whole crawl, and lets the rendered facts reuse the
 * static facts' strings and link lists when they are the same. `encodeCheckpoint` writes each distinct link once and
 * marks rendered facts that match the static ones, and `decodeCheckpoint` rebuilds the same pages, sharing again.
 * Decoding an encoded checkpoint gives back pages equal to the originals.
 */

/** @typedef {{ [key: string]: unknown }} JsonNode */
/** @typedef {{ href: string, [key: string]: unknown }} SharedLink */
/** @typedef {ReturnType<typeof createLinkPool>} LinkPool */
/** @typedef {{ pages?: unknown, links?: unknown, format?: unknown, [field: string]: unknown }} Checkpoint */

export const CHECKPOINT_FORMAT = 2;

/** @description The largest checkpoint a crawl may save. A Worker parses it whole at the start of each chunk, so past this a crawl fails with a clear message instead of running out of memory. */
export const CHECKPOINT_MAX_BYTES = 24 * 1024 * 1024;

const FACT_SIDES = /** @type {const} */ (["static", "rendered"]);

/** @description True for an array of link objects, the only lists worth sharing: every item is a plain object with a string href.
 * @param {unknown} value
 * @returns {value is SharedLink[]}
 */
function isLinkList(value) {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => item && typeof item === "object" && !Array.isArray(item) && typeof item.href === "string")
  );
}

/** @description One frozen copy of each distinct link for a whole crawl. Freezing makes any code that tries to change a shared link throw at once. */
export function createLinkPool() {
  /** @type {Map<string, SharedLink[]>} */
  const byHref = new Map();
  let size = 0;
  return {
    /** @template {{ href: string }} L @param {L} link @returns {L} */
    share: (link) => {
      if (Object.isFrozen(link)) return link;
      const variants = byHref.get(link.href);
      const known = variants?.find((candidate) => sameLink(candidate, link));
      if (known) return /** @type {L} */ (known);
      const frozen = Object.freeze({ ...link });
      if (variants) variants.push(frozen);
      else byHref.set(link.href, [frozen]);
      size += 1;
      return frozen;
    },
    get size() {
      return size;
    }
  };
}

/** @description True when two links have the same fields with the same values. Link fields are strings, numbers and booleans, so a shallow look is enough; anything else is compared as JSON.
 * @param {JsonNode} a
 * @param {JsonNode} b
 */
function sameLink(a, b) {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => {
    const left = a[key];
    const right = b[key];
    if (left === right) return true;
    return typeof left === "object" && left !== null && JSON.stringify(left) === JSON.stringify(right);
  });
}

/** @description A copy of `text` that holds only its own characters. A title or snippet cut from a page's HTML can keep that whole HTML alive (measured: two full copies of every page's HTML held for the whole crawl), and a parsed copy can't. Short strings are already copies.
 * @param {string} text
 * @returns {string}
 */
function ownString(text) {
  return text.length < 13 ? text : JSON.parse(JSON.stringify(text));
}

/** @description Replaces every string in plain objects and arrays under `value` with its own copy, in place. Other objects (maps, sets, class instances) are left as they are.
 * @param {unknown} value
 * @param {Set<object>} [seen]
 */
function ownStrings(value, seen = new Set()) {
  if (!value || typeof value !== "object" || seen.has(value) || Object.isFrozen(value)) return;
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return;
  seen.add(value);
  const node = /** @type {JsonNode} */ (value);
  for (const key of Object.keys(node)) {
    const item = node[key];
    if (typeof item === "string") node[key] = ownString(item);
    else ownStrings(item, seen);
  }
}

/** @description Shares links through `pool`, lets `rendered` reuse equal strings and link lists from `static`, and drops any hold the page's strings keep on its fetched HTML. Changes the page in place and returns it.
 * @template P
 * @param {P} page
 * @param {LinkPool} pool
 * @returns {P}
 */
export function sharePageFacts(page, pool) {
  if (!page || typeof page !== "object") return page;
  ownStrings(page);
  const node = /** @type {JsonNode} */ (page);
  for (const side of FACT_SIDES) {
    const facts = /** @type {JsonNode | null | undefined} */ (node[side]);
    if (!facts || typeof facts !== "object") continue;
    for (const [key, value] of Object.entries(facts)) {
      if (isLinkList(value)) facts[key] = value.map((link) => pool.share(link));
    }
  }
  const { static: staticFacts, rendered } = /** @type {{ static?: JsonNode, rendered?: JsonNode }} */ (node);
  if (staticFacts && rendered && typeof staticFacts === "object" && typeof rendered === "object") {
    for (const [key, value] of Object.entries(rendered)) {
      const twin = staticFacts[key];
      if (typeof value === "string" && value === twin) rendered[key] = twin;
      else if (twin !== value && isLinkList(value) && sameLinks(value, twin)) rendered[key] = twin;
    }
  }
  return page;
}

/** @description True when two link lists hold the same shared links in the same order.
 * @param {unknown[]} a
 * @param {unknown} b
 */
function sameLinks(a, b) {
  return Array.isArray(b) && a.length === b.length && a.every((link, index) => link === b[index]);
}

/** @description A checkpoint ready for JSON: each distinct link once in `links`, link lists as positions in it, and rendered facts equal to the static ones named in `$same`.
 * @param {Checkpoint | null | undefined} checkpoint
 */
export function encodeCheckpoint(checkpoint) {
  if (!checkpoint || !Array.isArray(checkpoint.pages)) return checkpoint;
  /** @type {unknown[]} */
  const table = [];
  /** @type {Map<string, number>} */
  const positions = new Map();
  /** @param {unknown} link */
  const position = (link) => {
    const key = JSON.stringify(link);
    let at = positions.get(key);
    if (at === undefined) {
      at = table.length;
      table.push(link);
      positions.set(key, at);
    }
    return at;
  };
  /** @param {unknown} facts @param {JsonNode | null} twin */
  const encodeFacts = (facts, twin) => {
    if (!facts || typeof facts !== "object" || Array.isArray(facts)) return facts;
    /** @type {JsonNode} */
    const out = {};
    /** @type {string[]} */
    const same = [];
    for (const [key, value] of Object.entries(facts)) {
      if (twin && key in twin && JSON.stringify(twin[key]) === JSON.stringify(value)) same.push(key);
      else if (isLinkList(value)) out[key] = { $links: value.map(position) };
      else out[key] = value;
    }
    if (same.length) out.$same = same;
    return out;
  };
  const pages = checkpoint.pages.map((/** @type {unknown} */ value) => {
    if (!value || typeof value !== "object") return value;
    const page = /** @type {JsonNode} */ (value);
    const staticFacts = page.static && typeof page.static === "object" ? /** @type {JsonNode} */ (page.static) : null;
    const encoded = { ...page };
    if ("static" in page) encoded.static = encodeFacts(page.static, null);
    if ("rendered" in page) encoded.rendered = encodeFacts(page.rendered, staticFacts);
    return encoded;
  });
  return { ...checkpoint, format: CHECKPOINT_FORMAT, links: table, pages };
}

/** @description Rebuilds the pages `encodeCheckpoint` wrote, sharing links (through `pool`, so the rest of the crawl shares the same ones) and equal facts again. An older checkpoint without `format` passes through, with its links shared.
 * @param {Checkpoint | null | undefined} saved
 * @param {LinkPool} [pool]
 */
export function decodeCheckpoint(saved, pool = createLinkPool()) {
  if (!saved || !Array.isArray(saved.pages)) return saved;
  if (saved.format !== CHECKPOINT_FORMAT) {
    for (const page of saved.pages) sharePageFacts(page, pool);
    return saved;
  }
  const links = /** @type {SharedLink[]} */ (saved.links || []).map((link) => pool.share(link));
  /** @param {unknown} value @param {unknown} twin */
  const decodeFacts = (value, twin) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const facts = /** @type {JsonNode} */ (value);
    /** @type {JsonNode} */
    const out = {};
    const same = new Set(Array.isArray(facts.$same) ? facts.$same : []);
    for (const [key, value] of Object.entries(facts)) {
      if (key === "$same") continue;
      const encoded = /** @type {{ $links?: unknown }} */ (value);
      out[key] =
        value && typeof value === "object" && Array.isArray(encoded.$links)
          ? encoded.$links.map((/** @type {number} */ at) => links[at])
          : value;
    }
    for (const key of same) out[key] = reuse(/** @type {JsonNode | null | undefined} */ (twin)?.[key]);
    return out;
  };
  const pages = saved.pages.map((/** @type {unknown} */ value) => {
    if (!value || typeof value !== "object") return value;
    const page = /** @type {JsonNode} */ (value);
    /** @type {JsonNode} */
    const decoded = { ...page };
    if ("static" in page) decoded.static = decodeFacts(page.static, null);
    if ("rendered" in page) decoded.rendered = decodeFacts(page.rendered, decoded.static);
    return decoded;
  });
  const rest = { ...saved, pages };
  delete rest.format;
  delete rest.links;
  return rest;
}

/** @description A value the rendered facts can share with the static ones: strings and shared link lists as they are, anything else as a copy, so no code can change both sides by changing one.
 * @param {unknown} value
 */
function reuse(value) {
  if (value === null || typeof value !== "object") return value;
  if (isLinkList(value) && value.every(Object.isFrozen)) return value;
  return structuredClone(value);
}

/** @description The checkpoint as the JSON a Deep crawl saves, refused when it is over `CHECKPOINT_MAX_BYTES`.
 * @param {unknown} value
 * @param {{ maxBytes?: number }} [options]
 */
export function checkpointJson(value, { maxBytes = CHECKPOINT_MAX_BYTES } = {}) {
  const text = JSON.stringify(value);
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > maxBytes) {
    /** @param {number} count */
    const megabytes = (count) => `${Math.round(count / 104857.6) / 10} MB`;
    throw new Error(
      `This crawl's saved progress is ${megabytes(bytes)}, over the ${megabytes(maxBytes)} a crawl can carry between runs. Try a smaller page limit, or contact support.`
    );
  }
  return text;
}
