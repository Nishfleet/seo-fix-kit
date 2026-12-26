const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** @param {string | number | Date} value
 * @param {Date} [now]
 */
export function shortDate(value, now = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const day = `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
  return date.getUTCFullYear() === now.getUTCFullYear() ? day : `${day} ${date.getUTCFullYear()}`;
}

/** @param {string | number | Date} value
 * @param {{ timeZone?: string, now?: Date }} [options]
 */
export function shortDateTime(value, { timeZone, now = new Date() } = {}) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  let parts;
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      hour: "2-digit",
      hourCycle: "h23",
      minute: "2-digit",
      month: "numeric",
      timeZone,
      year: "numeric"
    }).formatToParts(date);
  } catch {
    return shortDateTime(date, { now });
  }
  const part = (/** @type {string} */ type) => parts.find((item) => item.type === type)?.value || "";
  const year = Number(part("year"));
  const day = `${Number(part("day"))} ${MONTHS[Number(part("month")) - 1]}`;
  const thisYear = Number(new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric" }).format(now));
  return `${year === thisYear ? day : `${day} ${year}`}, ${part("hour")}:${part("minute")}`;
}

/** @param {string | number | Date} value
 * @param {string} [timeZone]
 */
export function longDate(value, timeZone = "UTC") {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone, year: "numeric" }).format(date);
}

/** @param {string | number | Date} value */
export function longDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", minute: "2-digit" }).format(date);
  return `${longDate(date, zone)}, ${time}`;
}
