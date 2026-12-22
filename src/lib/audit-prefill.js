export function fillAuditUrl(value, tries = 20) {
  const input = /** @type {HTMLInputElement | null} */ (document.getElementById("audit-url"));
  if (!input) {
    if (tries > 0) window.setTimeout(() => fillAuditUrl(value, tries - 1), 50);
    return;
  }
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.focus();
}
