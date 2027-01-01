/** @param {unknown} value
 * @returns {string} the value without the quotes or angle brackets wrapped around it. Self-contained, so a page can
 * inline it as source text.
 */
export function unquoted(value) {
  let text = String(value ?? "").trim();
  for (;;) {
    const wrapped = /^(?:<([\s\S]*)>|["'“”„‘’‚«‹]([\s\S]*)["'“”‘’»›])$/.exec(text);
    if (!wrapped) return text;
    text = (wrapped[1] ?? wrapped[2]).trim();
  }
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
