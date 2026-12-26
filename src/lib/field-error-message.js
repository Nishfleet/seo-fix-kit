/** @typedef {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} Field */

/** @param {string} label @returns {string} the request for one of the things a list field's plural label names */
const atLeastOne = (label) => {
  const one = label.replace(/(?<![siu])s(?= or |$)/g, "").replace(/^[A-Z](?=[a-z])/, (first) => first.toLowerCase());
  return `Add at least one ${one}.`;
};

/** @param {Field} field @param {string} [name] @returns {string} what is wrong with the field, in the app's words */
export function fieldErrorMessage(field, name) {
  const label = (name || field.labels?.[0]?.textContent || field.getAttribute("aria-label") || "This field")
    .replace(/\s*\(.*\)\s*$/, "")
    .trim();
  const { validity } = field;
  if (validity.valueMissing) {
    const list = ["text", "textarea"].includes(field.type) && /(?<![siu])s$/.test(label);
    return field.dataset?.errorMissing || (list ? atLeastOne(label) : `${label} is required.`);
  }
  if (validity.typeMismatch && field.type === "email") return "Enter a full email address, like name@example.com.";
  if (validity.typeMismatch && field.type === "url") return "Enter a full web address, like https://example.com.";
  if (validity.patternMismatch && field.title) return field.title;
  if (validity.rangeUnderflow)
    return field.type === "date"
      ? `${label} can’t be before ${field.getAttribute("min")}.`
      : `${label} must be at least ${field.getAttribute("min")}.`;
  if (validity.rangeOverflow)
    return field.type === "date"
      ? `${label} can’t be after ${field.getAttribute("max")}.`
      : `${label} must be at most ${field.getAttribute("max")}.`;
  return field.validationMessage;
}
