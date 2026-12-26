const RAW_TEXT = new Set(["script", "style", "textarea"]);
const KEEP_AS_TYPED = new Set(["code", "pre", "kbd", "samp", "script", "style", "textarea"]);
const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr"
]);
const BRAND_HEADINGS = new Set(["h1", "h2", "h3"]);
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", middot: "·", rarr: "→" };

/** @param {string} text */
const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] !== "#") return /** @type {Record<string, string>} */ (NAMED)[name.toLowerCase()] ?? whole;
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
  });

/** @param {string} text */
const encode = (text) =>
  text.replace(
    /[&<>]/g,
    (char) => /** @type {Record<string, string>} */ ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]
  );

/** @param {string} text */
const curlyApostrophes = (text) =>
  text
    .replace(/(\w)'(\w)/g, "$1\u2019$2")
    .replace(/(\s|^)'(\w)/g, "$1\u2018$2")
    .replace(/(\w[.,!?]?)'(\s|$|[.,;:!?)])/g, "$1\u2019$2");

/** @param {string} attrs @param {string} name */
const withClass = (attrs, name) =>
  /\sclass="/.test(attrs) ? attrs.replace(/\sclass="([^"]*)"/, ` class="$1 ${name}"`) : `${attrs} class="${name}"`;

const LINK_THEN_DOT = /(<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<\/a>)(?: (?:·|&middot;)(?= )|(\.)$)?/g;

const LONG_HEADING = 58;

/** @param {string} html */
const markLongHeading = (html) =>
  html.replace(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/, (whole, attrs, inner) =>
    decode(inner.split(/<[^>]*>/).join("")).trim().length < LONG_HEADING
      ? whole
      : `<h1${withClass(attrs, "long-heading")}>${inner}</h1>`
  );

/** @param {string} inner */
const linkItems = (inner) =>
  inner
    .replace(LINK_THEN_DOT, (whole, link) => `<span class="dot-item">${link}</span>`)
    .replace(/^\s*([^<]*\S:)\s*/, '<span class="dot-label">$1</span> ');

/** @param {string} html */
const markDotLinks = (html) =>
  html.replace(/<p\b([^>]*)>([\s\S]*?)<\/p>/g, (whole, attrs, inner) => {
    const links = (inner.match(/<a\b/g) || []).length;
    const dots =
      inner
        .split(/<[^>]*>/)
        .map(decode)
        .join("")
        .split(" · ").length - 1;
    return links >= 3 && dots >= 2 ? `<p${withClass(attrs, "dot-links")}>${linkItems(inner)}</p>` : whole;
  });

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)([^>]*)>|[^<]+|</g;

/** @param {string} html */
function typesetMain(html) {
  const out = [];
  const open = [];
  let typed = 0;
  let headings = 0;
  TOKEN.lastIndex = 0;
  for (let match = TOKEN.exec(html); match; match = TOKEN.exec(html)) {
    const [token, closing, rawName, attrs = ""] = match;
    if (!rawName) {
      if (token.startsWith("<") || typed) {
        out.push(token);
        continue;
      }
      const text = decode(token);
      let next = text.includes("'") ? curlyApostrophes(text) : text;
      if (headings) next = next.replace(/SEO Fix Kit/g, "SEO\u00a0Fix\u00a0Kit");
      const parent = open.at(-1);
      if (parent?.name === "p" && parent.dotLinks) next = next.replace(/ · /g, "\u00a0· ");
      out.push(next === text ? token : encode(next));
      continue;
    }
    const name = rawName.toLowerCase();
    out.push(token);
    if (closing) {
      const at = open.map((item) => item.name).lastIndexOf(name);
      if (at < 0) continue;
      for (const item of open.splice(at)) {
        if (item.typed) typed -= 1;
        if (item.heading) headings -= 1;
      }
      continue;
    }
    if (RAW_TEXT.has(name)) {
      const end = html.toLowerCase().indexOf(`</${name}`, TOKEN.lastIndex);
      const stop = end < 0 ? html.length : end;
      out.push(html.slice(TOKEN.lastIndex, stop));
      TOKEN.lastIndex = stop;
    }
    if (VOID.has(name) || attrs.trimEnd().endsWith("/")) continue;
    const item = {
      name,
      typed: KEEP_AS_TYPED.has(name) || /\stranslate="no"/.test(attrs),
      heading: BRAND_HEADINGS.has(name),
      dotLinks: name === "p" && /\sclass="[^"]*\bdot-links\b/.test(attrs)
    };
    if (item.typed) typed += 1;
    if (item.heading) headings += 1;
    open.push(item);
  }
  return out.join("");
}

/** @param {string} html */
export function typesetPreviewMain(html) {
  const start = html.search(/<main\b/);
  const end = html.lastIndexOf("</main>");
  if (start < 0 || end < start) return html;
  return html.slice(0, start) + typesetMain(markDotLinks(markLongHeading(html.slice(start, end)))) + html.slice(end);
}
