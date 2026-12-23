const TIME = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const DAY = { day: "numeric", month: "short" };

/** @param {number} at when the data on screen was fetched (ms)
 * @param {Date} [now]
 * @returns {string} the line shown over figures that failed to refresh, naming when they are from
 */
export function staleLine(at, now = new Date()) {
  const date = new Date(at);
  if (!at || Number.isNaN(date.getTime())) return "Couldn’t refresh. Showing the last data we loaded.";
  const time = date.toLocaleTimeString("en-GB", /** @type {Intl.DateTimeFormatOptions} */ (TIME));
  if (date.toDateString() === now.toDateString()) return `Couldn’t refresh. Showing data from ${time}.`;
  const day = date.toLocaleDateString("en-GB", /** @type {Intl.DateTimeFormatOptions} */ (DAY));
  return `Couldn’t refresh. Showing data from ${day}, ${time}.`;
}
