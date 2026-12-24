/** @param {unknown} error what the request threw
 * @param {string} [what] what was loading, as in "your clients"
 * @returns {string} plain words for a load that failed: our own offline line, or the server's own words when it turned
 * the request down (a 4xx), and otherwise "We couldn't load …" with no server detail
 */
export function loadErrorText(error, what) {
  const failed = /** @type {{ status?: number, message?: string, fallback?: string }} */ (error || {});
  const status = Number(failed.status);
  if (failed.message && (status === 0 || (status >= 400 && status < 500))) return failed.message;
  if (what) return `We couldn’t load ${what}. Try again.`;
  return failed.fallback || "This didn’t load. Try again.";
}
