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
