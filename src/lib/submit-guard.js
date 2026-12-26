export const REPEAT_SUBMIT_MS = 300;

/** @typedef {{ at: number, values: string }} SubmitMark */

/** @param {HTMLFormElement} form @returns {string} every control's current value in order, named or not */
export function formValues(form) {
  return Array.from(form.elements, (control) => {
    const field = /** @type {HTMLInputElement} */ (control);
    if (field.type === "checkbox" || field.type === "radio") return field.checked ? "1" : "0";
    return typeof field.value === "string" ? field.value : "";
  }).join("\u0000");
}

/** @param {SubmitMark | undefined} previous @param {SubmitMark} current @param {number} [windowMs]
 * @returns {boolean} whether current repeats previous: the same values sent again within the window, as a double click does */
export function isRepeatSubmit(previous, current, windowMs = REPEAT_SUBMIT_MS) {
  if (!previous) return false;
  const gap = current.at - previous.at;
  return gap >= 0 && gap < windowMs && previous.values === current.values;
}

/** @param {Document | HTMLElement} root @param {number} [windowMs] @returns {() => void} removes the guard */
export function guardRepeatSubmits(root, windowMs = REPEAT_SUBMIT_MS) {
  const last = new WeakMap();
  const onSubmit = (/** @type {Event} */ event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.hasAttribute("data-allow-repeat")) return;
    const mark = { at: event.timeStamp, values: formValues(form) };
    if (isRepeatSubmit(last.get(form), mark, windowMs)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    last.set(form, mark);
  };
  root.addEventListener("submit", onSubmit, true);
  return () => root.removeEventListener("submit", onSubmit, true);
}
