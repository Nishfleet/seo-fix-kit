/** @param {unknown} error what the request threw
 * @param {string} [what] what was loading, as in "your clients"
 * @returns {string} plain words for a load that failed: our own offline line, or the server's own words when it turned
 * the request down (a 4xx), and otherwise "We couldn't load …" with no server detail
 */
export function loadErrorText(error, what) {
  const refused = refusalText(error);
  if (refused) return refused;
  const failed = /** @type {{ fallback?: string }} */ (error || {});
  if (what) return `We couldn’t load ${what}.`;
  return failed.fallback || "This didn’t load.";
}

/** @param {unknown} error what the request threw
 * @returns {string} the reason to show for a request that was turned down (the server's own words on a 4xx, our own
 * offline line), or "" for any other failure
 */
export function refusalText(error) {
  const failed = /** @type {{ status?: number, message?: string }} */ (error || {});
  const status = Number(failed.status);
  return failed.message && (status === 0 || (status >= 400 && status < 500)) ? failed.message : "";
}
