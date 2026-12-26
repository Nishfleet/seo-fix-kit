import { languageDirection } from "./report-language.js";
import { UI_LANGUAGE_NAMES_EN, collapse, translateText, uiStringOf } from "./ui-language.js";

export const LOCALIZED_PATHS = ["/", "/pricing", "/check", "/docs", "/tools"];
export const LOCALES = Object.keys(UI_LANGUAGE_NAMES_EN);
export const READY_COVERAGE = 0.9;
export const MACHINE_NOTE = "This page was translated by machine from English.";

const SKIP_TAGS = new Set(["script", "style", "code", "pre", "textarea", "svg", "noscript", "template"]);
const TEXT_ATTRIBUTES = ["placeholder", "aria-label", "title", "alt"];
const META_NAMES = /^(description|og:title|og:description|twitter:title|twitter:description)$/i;

/** @typedef {{ text: string, tag?: undefined } | { tag: string, text?: undefined }} HtmlToken */
/** @typedef {(tag: string, context: { name: string, skipping: boolean }) => string} OnTag */

/** @param {string} lang @param {string} path @returns {string} */
export const localizedPath = (lang, path) => (lang === "en" ? path : `/${lang}${path === "/" ? "/" : path}`);

/** @param {string} pathname @returns {{ lang: string, path: string } | null} */
export function parseLocalizedPath(pathname) {
  const match = pathname.match(/^\/([a-z]{2})(\/.*)?$/);
  if (!match || !LOCALES.includes(match[1])) return null;
  const path = match[2] && match[2] !== "/" ? match[2] : "/";
  return LOCALIZED_PATHS.includes(path) ? { lang: match[1], path } : null;
}

/** @param {string} html @returns {HtmlToken[]} */
function tokens(html) {
  /** @type {HtmlToken[]} */
  const out = [];
  const pattern = /<!--[\s\S]*?-->|<[^>]+>/g;
  let last = 0;
  for (const match of html.matchAll(pattern)) {
    if (match.index > last) out.push({ text: html.slice(last, match.index) });
    out.push({ tag: match[0] });
    last = match.index + match[0].length;
  }
  if (last < html.length) out.push({ text: html.slice(last) });
  return out;
}

/** @param {string} tag */
const tagName = (tag) => tag.match(/^<\/?([a-zA-Z][\w-]*)/)?.[1]?.toLowerCase() || "";
/** @param {string} tag */
const isClosing = (tag) => tag.startsWith("</");
/** @param {string} tag */
const isNoTranslate = (tag) => /\stranslate\s*=\s*["']?no\b/i.test(tag);

/** @param {string} value */
const decode = (value) =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
/** @param {string} value */
const encodeText = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** @param {string} value */
const encodeAttr = (value) => encodeText(value).replace(/"/g, "&quot;");

/** @param {string} html @param {{ onText: (text: string) => string, onTag: OnTag }} handlers @returns {string} */
function walk(html, { onText, onTag }) {
  /** @type {string[]} */
  const skip = [];
  let inHead = false;
  let inTitle = false;
  return tokens(html)
    .map((token) => {
      if (token.tag) {
        const name = tagName(token.tag);
        if (name === "head") inHead = !isClosing(token.tag);
        if (name === "title") inTitle = !isClosing(token.tag);
        if (!token.tag.startsWith("<!--") && name) {
          const selfClosing = token.tag.endsWith("/>");
          if (isClosing(token.tag)) {
            if (skip.at(-1) === name) skip.pop();
          } else if (!selfClosing && (SKIP_TAGS.has(name) || isNoTranslate(token.tag))) skip.push(name);
        }
        return onTag(token.tag, { name, skipping: skip.length > 0 });
      }
      /** @description tokens() gives every token either a non-empty tag or its text, so a token without a tag has text */
      const text = /** @type {string} */ (token.text);
      if (skip.length || (inHead && !inTitle)) return text;
      return onText(text);
    })
    .join("");
}

/** @param {string} tag @param {string} name */
function attrValue(tag, name) {
  const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i"));
  return match ? decode(match[1]) : null;
}

/** @param {string} tag @param {string} name @param {(value: string) => string} translate */
function mapAttrs(tag, name, translate) {
  if (name === "meta") {
    const key = attrValue(tag, "name") || attrValue(tag, "property") || "";
    if (!META_NAMES.test(key)) return tag;
    return tag.replace(
      /(\scontent=")([^"]*)(")/i,
      (all, a, value, b) => `${a}${encodeAttr(translate(decode(value)))}${b}`
    );
  }
  let out = tag;
  for (const attribute of TEXT_ATTRIBUTES)
    out = out.replace(
      new RegExp(`(\\s${attribute}=")([^"]*)(")`, "i"),
      (all, a, value, b) => `${a}${encodeAttr(translate(decode(value)))}${b}`
    );
  return out;
}

/** @param {string} html @returns {string[]} */
export function pageStrings(html) {
  /** @type {Set<string>} */
  const found = new Set();
  /** @param {string} value */
  const add = (value) => {
    const text = uiStringOf(decode(value));
    if (text) found.add(text);
    return value;
  };
  walk(html, {
    onText: add,
    onTag: (tag, { name, skipping }) => {
      if (!skipping && !isClosing(tag)) mapAttrs(tag, name, (value) => add(value));
      return tag;
    }
  });
  return [...found];
}

/** @param {string[]} strings @param {Record<string, string>} [dictionary] */
export function coverage(strings, dictionary = {}) {
  if (!strings.length) return 0;
  return strings.filter((text) => Object.hasOwn(dictionary, text)).length / strings.length;
}

/** @param {string} origin @param {string} path @param {string[]} langs */
export function hreflangLinks(origin, path, langs) {
  if (!langs.length) return "";
  const all = ["en", ...langs.filter((lang) => lang !== "en")];
  return [
    ...all.map((lang) => `<link rel="alternate" hreflang="${lang}" href="${origin}${localizedPath(lang, path)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${path}" />`
  ].join("\n    ");
}

/** @param {string} html @param {string} origin @param {string} path @param {string[]} langs */
export function withHreflang(html, origin, path, langs) {
  const links = hreflangLinks(origin, path, langs);
  return links ? html.replace(/<\/head>/i, `    ${links}\n  </head>`) : html;
}

/** @param {string} html
 * @param {{ lang: string, path: string, origin: string, dictionary: Record<string, string>, ready: Record<string, string[]> }} options */
export function localizeHtml(html, { lang, path, origin, dictionary, ready }) {
  /** @param {string} page */
  const readyIn = (page) => ready[page] || [];
  const readyLangs = readyIn(path);
  /** @param {string} value */
  const translate = (value) => {
    const key = collapse(value);
    return key && dictionary[key] ? translateText(value, dictionary) : value;
  };
  /** @param {string} href */
  const localHref = (href) => {
    const local = LOCALIZED_PATHS.find((candidate) => href === `${origin}${candidate}` || href === candidate);
    if (!local || !readyIn(local).includes(lang)) return href;
    return `${origin}${localizedPath(lang, local)}`;
  };
  const url = `${origin}${localizedPath(lang, path)}`;
  let out = walk(html, {
    onText: (text) => encodeText(translate(decode(text))),
    onTag: (tag, { name, skipping }) => {
      if (isClosing(tag)) return tag;
      let next = skipping ? tag : mapAttrs(tag, name, translate);
      if (name === "a")
        next = next.replace(/(\shref=")([^"#?]*)([^"]*")/i, (all, a, href, rest) => `${a}${localHref(href)}${rest}`);
      return next;
    }
  });
  out = out
    .replace(/<html\b([^>]*?)\slang="[^"]*"/i, `<html$1 lang="${lang}"`)
    .replace(/<html\b([^>]*?)\sdir="[^"]*"/i, "<html$1")
    .replace(/<html\b/i, `<html dir="${languageDirection(lang)}"`)
    .replace(/<link rel="canonical" href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${url}" />`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/i, `$1${url}$2`)
    .replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*" \/>\s*/gi, "");
  out = withHreflang(out, origin, path, readyLangs);
  const note = dictionary[MACHINE_NOTE] || MACHINE_NOTE;
  return out.replace(
    /(<main\b[^>]*>)/i,
    `$1<p class="machine-note" lang="${lang}" style="font-size:13px;margin:0 auto;max-width:1120px;padding:8px 22px 0;color:var(--ink-muted)">${encodeText(note)} <a href="${origin}${path}" hreflang="en" lang="en">English</a></p>`
  );
}
