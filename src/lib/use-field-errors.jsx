import { useRef, useState } from "react";
import { newLookOn, useNewLook } from "./new-look.js";

/** @typedef {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} Field */

/** @param {Field} field @param {string} [name] @returns {string} what is wrong with the field, in the app's words */
export function fieldErrorMessage(field, name) {
  const label = (name || field.labels?.[0]?.textContent || field.getAttribute("aria-label") || "This field")
    .replace(/\s*\(.*\)\s*$/, "")
    .trim();
  const { validity } = field;
  if (validity.valueMissing) return field.dataset?.errorMissing || `${label} is required.`;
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

/** @param {any} error @returns {boolean} whether, in the new look, the server refused a request for what was typed (a
 *   400), so its message belongs under the field rather than in a page message */
export const isFieldError = (error) => newLookOn() && error?.status === 400;

/** @param {Element} element @returns {element is Field} */
const isCheckedField = (element) =>
  (element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement) &&
  element.willValidate &&
  Boolean(element.id);

/** @returns {{
 *   formProps: { noValidate?: boolean, onInput?: (event: import("react").FormEvent<HTMLFormElement>) => void },
 *   guard: (handler: (event: any) => any) => (event: any) => any,
 *   fieldProps: (id: string, name?: string, describedBy?: string) => { id: string, "data-error-name"?: string, "aria-invalid"?: boolean, "aria-describedby"?: string },
 *   errorFor: (id: string) => import("react").ReactNode,
 *   setError: (id: string, message: string) => void,
 *   clear: () => void
 * }}
 *   in the new look a form takes formProps (noValidate, so the browser's own bubble never shows), wraps its submit
 *   handler in guard, spreads fieldProps(id, name) on each field and renders errorFor(id) under it. An empty or
 *   malformed field then stops the submit, gets a message under it that it reads as its description and the error
 *   ring, and takes focus; typing a value that will do clears it, and clear drops every message when the form closes.
 *   setError(id, message) does the same for an answer from the server (see isFieldError), on the field of the form
 *   last submitted through guard. The old look keeps the browser's own checks and its page messages. */
export function useFieldErrors() {
  const newLook = useNewLook();
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const submitted = useRef(/** @type {HTMLFormElement | null} */ (null));
  if (!newLook)
    return {
      formProps: {},
      guard: (handler) => handler,
      fieldProps: (id, _name, describedBy) => (describedBy ? { id, "aria-describedby": describedBy } : { id }),
      errorFor: () => null,
      setError: () => {},
      clear: () => {}
    };
  return {
    formProps: {
      noValidate: true,
      onInput: (event) => {
        const target = /** @type {Element} */ (event.target);
        if (!isCheckedField(target) || !errors[target.id] || !target.validity.valid) return;
        setErrors((current) => {
          const rest = { ...current };
          delete rest[target.id];
          return rest;
        });
      }
    },
    guard: (handler) => (event) => {
      const form = /** @type {HTMLFormElement} */ (event.currentTarget);
      submitted.current = form;
      const invalid = [...form.elements].filter(isCheckedField).filter((field) => !field.validity.valid);
      if (!invalid.length) {
        if (Object.keys(errors).length) setErrors({});
        return handler(event);
      }
      event.preventDefault();
      setErrors(
        Object.fromEntries(invalid.map((field) => [field.id, fieldErrorMessage(field, field.dataset.errorName)]))
      );
      invalid[0].focus();
      return undefined;
    },
    fieldProps: (id, name, describedBy) => {
      const error = errors[id];
      const described = [error && `${id}-error`, describedBy].filter(Boolean).join(" ");
      return {
        id,
        ...(name ? { "data-error-name": name } : {}),
        ...(error ? { "aria-invalid": true } : {}),
        ...(described ? { "aria-describedby": described } : {})
      };
    },
    errorFor: (id) =>
      errors[id] ? (
        <p className="inline-field-error" id={`${id}-error`}>
          {errors[id]}
        </p>
      ) : null,
    setError: (id, message) => {
      setErrors((current) => ({ ...current, [id]: message }));
      const field = submitted.current?.elements.namedItem(id);
      if (field instanceof HTMLElement) field.focus();
    },
    clear: () => setErrors({})
  };
}
