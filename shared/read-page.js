import { HEAD_SCAN_MAX_CHARS, JSON_LD_BLOCK_MAX_CHARS, JSON_LD_MAX_BLOCKS } from "./free-tools/live-config.js";
import { lowerAscii, nextOpenTag, openTagPattern, stripTags } from "./html-scan.js";
import { words } from "./words.js";
import { describeSchemaProblem, structuredDataProblems } from "./site-audit-rules.js";

const decode = (value = "") =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** @param {string} tag @param {string} name */
function attr(tag, name) {
  const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return decode((match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim());
}

/** @param {unknown} node @returns {string[]} */
const typesOf = (node) =>
  !node || typeof node !== "object"
    ? []
    : Array.isArray(node)
      ? node.flatMap(typesOf)
      : [
          ...[/** @type {Record<string, unknown>} @description a parsed JSON-LD object */ (node)["@type"]]
            .flat()
            .filter(Boolean)
            .map(String),
          ...(Array.isArray(
            /** @type {Record<string, unknown>} @description a parsed JSON-LD object */ (node)["@graph"]
          )
            ? /** @type {{ "@graph": unknown[] }} @description checked to be an array on the line above */ (node)[
                "@graph"
              ].flatMap(typesOf)
            : [])
        ];

const META_OR_LINK = openTagPattern("meta", "link");
const SCRIPT = openTagPattern("script");
const HEAD = openTagPattern("head");
const HIDDEN_BLOCK = openTagPattern("script", "style", "noscript", "template");
const LD_JSON_TYPE = /type\s*=\s*["']?application\/ld\+json/i;

/** @param {string} head @param {string} lower */
function metaAndLinkTags(head, lower) {
  const tags = [];
  let tag = nextOpenTag(META_OR_LINK, lower);
  while (tag) {
    const end = lower.indexOf(">", tag.at + 5);
    if (end === -1) break;
    tags.push(head.slice(tag.at, end + 1));
    tag = nextOpenTag(META_OR_LINK, lower, end + 1);
  }
  return tags;
}

/** @param {string} head @param {string} lower */
function titleText(head, lower) {
  const at = lower.indexOf("<title");
  const open = at === -1 ? -1 : lower.indexOf(">", at + 6);
  const close = open === -1 ? -1 : lower.indexOf("</title>", open + 1);
  return close === -1 ? "" : head.slice(open + 1, close);
}

/** @param {string} html @param {string} lower @param {number} limit */
function jsonLdTexts(html, lower, limit) {
  const texts = [];
  let tag = nextOpenTag(SCRIPT, lower);
  while (tag && texts.length < limit) {
    const open = lower.indexOf(">", tag.at + 7);
    if (open === -1) break;
    if (LD_JSON_TYPE.test(html.slice(tag.at + 7, open))) {
      const close = lower.indexOf("</script>", open + 1);
      if (close === -1) break;
      texts.push(html.slice(open + 1, close));
      tag = nextOpenTag(SCRIPT, lower, close + 9);
    } else tag = nextOpenTag(SCRIPT, lower, open + 1);
  }
  return texts;
}

/** @param {string} html @param {string} lower */
function withoutHead(html, lower) {
  const tag = nextOpenTag(HEAD, lower);
  const close = tag ? lower.indexOf("</head>", tag.at + 5) : -1;
  return close === -1
    ? html
    : `${html.slice(0, /** @type {{ at: number }} @description a closing head tag is only found after an opening one */ (tag).at)} ${html.slice(close + 7)}`;
}

/** @param {string} html */
function withoutHiddenBlocks(html) {
  const lower = lowerAscii(html);
  const unclosed = new Set();
  let out = "";
  let from = 0;
  let tag = nextOpenTag(HIDDEN_BLOCK, lower);
  while (tag) {
    const close = unclosed.has(tag.name) ? -1 : lower.indexOf(`</${tag.name}>`, tag.at + tag.name.length + 1);
    if (close === -1) {
      unclosed.add(tag.name);
      tag = nextOpenTag(HIDDEN_BLOCK, lower, tag.at + 1);
    } else {
      out += `${html.slice(from, tag.at)} `;
      from = close + tag.name.length + 3;
      tag = nextOpenTag(HIDDEN_BLOCK, lower, from);
    }
  }
  return out + html.slice(from);
}

/** @param {string} html @param {string} baseUrl */
export function readPage(html, baseUrl) {
  const head = html.slice(0, HEAD_SCAN_MAX_CHARS);
  const lowerHtml = lowerAscii(html);
  const lowerHead = lowerHtml.slice(0, HEAD_SCAN_MAX_CHARS);
  const tags = metaAndLinkTags(head, lowerHead);
  const canonicals = tags.filter((tag) => /^<link/i.test(tag) && /\brel\s*=\s*["']?canonical\b/i.test(tag));
  const resolve = (/** @type {string} */ href) => {
    try {
      return new URL(href, baseUrl).href;
    } catch {
      return href;
    }
  };
  const metaRobots = tags
    .filter((tag) => /^<meta/i.test(tag) && /^(robots|googlebot)$/i.test(attr(tag, "name")))
    .map((tag) => attr(tag, "content"))
    .join(", ");
  const jsonLd = jsonLdTexts(html, lowerHtml, JSON_LD_MAX_BLOCKS).map((block) => {
    const text = block.trim();
    try {
      return { text, types: typesOf(JSON.parse(text)) };
    } catch {
      return { text, types: [], invalid: true };
    }
  });
  const problems = structuredDataProblems(jsonLd.filter((block) => !block.invalid).map((block) => block.text)).map(
    (problem) => `${describeSchemaProblem(problem)} (see ${problem.doc}).`
  );
  jsonLd.forEach((block, index) => {
    if (block.invalid) problems.unshift(`JSON-LD block ${index + 1} is not valid JSON, so search engines ignore it.`);
  });
  const text = stripTags(withoutHiddenBlocks(withoutHead(html, lowerHtml))).replace(/&[a-z#0-9]+;/gi, " ");
  return {
    title: decode(titleText(head, lowerHead).trim()),
    canonical: canonicals[0] ? resolve(attr(canonicals[0], "href")) : "",
    canonicalCount: canonicals.length,
    metaRobots,
    rawWords: words(text).length,
    jsonLd: jsonLd.map(({ text: blockText, types }) => ({ text: blockText.slice(0, JSON_LD_BLOCK_MAX_CHARS), types })),
    jsonLdProblems: problems,
    microdata: /\sitemscope\b/i.test(html)
  };
}
