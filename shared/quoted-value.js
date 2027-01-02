/** @param {unknown} value
 * @returns {string} an address without the quotes, angle brackets, parentheses or square brackets wrapped around it,
 * keeping the brackets that are part of an IPv6 address. Self-contained, so a page can inline it as source text.
 */
export function unquoted(value) {
  let text = String(value ?? "").trim();
  for (;;) {
    const wrapped =
      /^(?:<([\s\S]*)>|\(([\s\S]*)\)|\[(?![\da-f]*:[\da-f:.]*\]$)([\s\S]*)\]|["'`“”„‘’‚«‹]([\s\S]*)["'`“”‘’»›])$/i.exec(
        text
      );
    if (!wrapped) return text;
    text = (wrapped[1] ?? wrapped[2] ?? wrapped[3] ?? wrapped[4]).trim();
  }
}

/** @param {unknown} value
 * @returns {string} a search or filter term without the quotes, backticks, parentheses or square brackets wrapped
 * around it. Angle brackets stay, so a search for a tag finds the tag. Self-contained, so a page can inline it as
 * source text.
 */
export function searchTerm(value) {
  let text = String(value ?? "").trim();
  for (;;) {
    const wrapped = /^(?:\(([\s\S]*)\)|\[([\s\S]*)\]|["'`“”„‟″‘’‚‛«‹]([\s\S]*)["'`“”‟″‘’‛»›])$/.exec(text);
    if (!wrapped) return text;
    text = (wrapped[1] ?? wrapped[2] ?? wrapped[3]).trim();
  }
}

/** @param {unknown} value
 * @returns {string[]} the readings of a search term, best first: without the punctuation that ends its words, as typed,
 * and without the angle brackets around its words. A search shows the first reading that matches anything. Needs
 * searchTerm beside it, so a page can inline both as source text.
 */
export function searchTries(value) {
  let tidy = String(value ?? "").trim();
  let last;
  do {
    last = tidy;
    tidy = searchTerm(tidy)
      .split(/\s+/)
      .map((word) => word.replace(/[.?!,;:…]+$/, "") || word)
      .join(" ");
  } while (tidy !== last);
  const bare = tidy
    .split(" ")
    .map((word) => word.replace(/^<\/?|\/?>$/g, "") || word)
    .join(" ");
  return [...new Set([tidy, searchTerm(value), bare])];
}

/** @param {string} text lowercase
 * @param {string} term lowercase word or words
 * @returns {boolean} whether the text holds the term once each plural word in it may also be its singular, as a whole
 * word, so "broken links" finds "broken link" without "news" finding "new". Self-contained, so a page can inline it as
 * source text.
 */
export function holdsSingular(text, term) {
  const odd = /** @type {Record<string, string>} */ ({
    indices: "index",
    analyses: "analysis",
    criteria: "criterion",
    statuses: "status",
    aliases: "alias",
    menus: "menu",
    skus: "sku"
  });
  let plural = false;
  const parts = term.split(" ").map((word) => {
    const escape = (/** @type {string} */ part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const end = /[a-z]*$/.exec(word)?.[0] || "";
    let ones = /** @type {string[]} */ ([]);
    if (Object.hasOwn(odd, end)) ones = [odd[end]];
    else if (/^(?:news|https|analytics|this|its|was|has|does|yes|axis|cms|sms|aws|dns|ios)$|sis$/.test(end)) ones = [];
    else if (end.length > 4 && end.endsWith("ies")) ones = [`${end.slice(0, -3)}y`, end.slice(0, -1)];
    else if (end.length > 4 && /(?:ss|x|z|ch|sh)es$/.test(end)) ones = [end.slice(0, -2), end.slice(0, -1)];
    else if (end.length > 2 && /[^su]s$/.test(end)) ones = [end.slice(0, -1)];
    if (!ones.length) return escape(word);
    plural = true;
    return `(?<![a-z0-9])${escape(word.slice(0, -end.length))}(?:${[end, ...ones].join("|")})(?![a-z0-9])`;
  });
  return plural && new RegExp(parts.join("\\s+")).test(text);
}

/** @param {string} text lowercase
 * @param {string} term lowercase word or words
 * @returns {boolean} whether a find box counts the text as matching the term. Needs holdsSingular beside it, so a page
 * can inline both as source text.
 */
export function holdsTerm(text, term) {
  return text.includes(term) || holdsSingular(text, term);
}

const ADDRESS_FIELDS = 'input:is([type="email"], [type="url"], [inputmode="email"], [inputmode="url"])';

/** @description Takes the wrapping quotes out of an address field once it is typed or pasted, before the browser or
 * the page validates it.
 * @param {any} root
 */
export function unquoteAddressFields(root) {
  root.addEventListener(
    "change",
    (/** @type {any} */ event) => {
      const field = event.target;
      if (!field.matches?.(ADDRESS_FIELDS)) return;
      const clean = unquoted(field.value);
      if (clean === field.value.trim()) return;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set?.call(field, clean);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    },
    true
  );
}
