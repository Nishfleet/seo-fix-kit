/** @description How every public page copies text: it says "Copied" only when the text reached the clipboard, and
 * tells a screen reader which of the two happened. Self-contained, so a page can inline it as source text.
 * @param {string} text
 * @param {(text: string) => boolean} [fallback] another way to copy, for when the clipboard refuses
 * @returns {Promise<boolean>} whether the text was copied */
export async function copyAndAnnounce(text, fallback) {
  const { document, navigator } = /** @type {any} */ (globalThis);
  let copied = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    copied = Boolean(fallback?.(text));
  }
  let live = document.getElementById("copy-status");
  if (!live) {
    live = document.createElement("p");
    live.id = "copy-status";
    live.className = "sr-only";
    live.setAttribute("role", "status");
    document.body.append(live);
  }
  live.textContent = "";
  setTimeout(() => (live.textContent = copied ? "Copied" : "Couldn't copy. Select the text and copy it instead."), 50);
  return copied;
}
