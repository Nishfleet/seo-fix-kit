import { escapeHtml } from "./html.js";

/** @description Hosts the agency call link may point at. Each must also be in the CSP form-action list in
 * worker/lib/http.js, because the booking form's redirect lands there. */
export const AGENCY_BOOKING_HOSTS = ["cal.com", "calendly.com"];

/** @description The path the booking form submits to. It only ever redirects to AGENCY_BOOKING_URL. */
export const AGENCY_BOOKING_PATH = "/agencies/book";

export const AGENCY_SITE_COUNTS = ["1-5", "6-25", "26-100", "More than 100"];

const TOOL_MAX = 80;

/** @description The configured booking link, or "" when AGENCY_BOOKING_URL is unset or is not an https link on
 * cal.com or calendly.com with a booking page path.
 * @param {object} [env]
 * @returns {string} */
export function agencyBookingUrl(env = {}) {
  const value = /** @type {{ AGENCY_BOOKING_URL?: unknown }} */ (env)?.AGENCY_BOOKING_URL;
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
  if (!AGENCY_BOOKING_HOSTS.includes(url.hostname)) return "";
  if (url.pathname.replace(/\/+$/, "") === "") return "";
  url.hash = "";
  return url.href;
}

/** @param {unknown} value
 * @returns {string} */
const siteCount = (value) => (AGENCY_SITE_COUNTS.includes(String(value ?? "")) ? String(value) : "");

/** @param {unknown} value
 * @returns {string} */
const toolName = (value) =>
  Array.from(String(value ?? ""), (character) => (/[\p{Cc}\s]/u.test(character) ? " " : character))
    .join("")
    .replace(/ +/g, " ")
    .trim()
    .slice(0, TOOL_MAX)
    .trim();

/** @description The booking link with the visitor's answers prefilled: Cal.com reads them from `notes`
 * (Additional notes), Calendly from `a1` (the first invitee question). Answers are optional.
 * @param {string} bookingUrl a link from agencyBookingUrl
 * @param {{ sites?: unknown, tool?: unknown }} [answers]
 * @returns {string} */
export function agencyBookingTarget(bookingUrl, { sites, tool } = {}) {
  const url = new URL(bookingUrl);
  const lines = [
    siteCount(sites) && `Client sites: ${siteCount(sites)}`,
    toolName(tool) && `SEO tool now: ${toolName(tool)}`
  ].filter(Boolean);
  if (lines.length) url.searchParams.set(url.hostname === "calendly.com" ? "a1" : "notes", lines.join("\n"));
  return url.href;
}

const BOOKING_STYLE = `<style>
      .agency-call { display: grid; gap: 12px; }
      .agency-call details > summary { cursor: pointer; }
      .agency-call-fields { display: grid; gap: 12px; margin-top: 12px; }
      .agency-call-fields label { display: grid; gap: 4px; font-weight: 600; }
      .agency-call .btn { justify-self: start; }
    </style>`;

/** @description A GET form that opens the booking link in a new tab, with two optional questions. Empty when no
 * valid booking link is configured.
 * @param {string} origin
 * @param {string} bookingUrl a link from agencyBookingUrl, or ""
 * @param {{ id?: string, buttonClass?: string }} [options]
 * @returns {string} */
export function agencyBookingForm(origin, bookingUrl, { id = "agency-call", buttonClass = "btn btn-secondary" } = {}) {
  if (!bookingUrl) return "";
  const options = AGENCY_SITE_COUNTS.map((count) => `<option>${escapeHtml(count)}</option>`).join("");
  return `${BOOKING_STYLE}<form class="agency-call" method="get" action="${escapeHtml(`${origin}${AGENCY_BOOKING_PATH}`)}" target="_blank" rel="noopener"><details><summary>Two quick questions (optional)</summary><div class="agency-call-fields"><label for="${id}-sites">How many client sites do you run?<select class="field" id="${id}-sites" name="sites"><option value="">Choose</option>${options}</select></label><label for="${id}-tool">Which SEO tool do you use now?<input class="field" id="${id}-tool" name="tool" type="text" maxlength="${TOOL_MAX}" autocomplete="off" placeholder="Semrush, Ahrefs, none" /></label></div></details><button class="${escapeHtml(buttonClass)}" type="submit">Book a 15-minute call</button></form>`;
}

/** @description The /agencies block: a heading, one line and the booking form. Empty when no valid link is set.
 * @param {string} origin
 * @param {object} [env]
 * @returns {string} */
export function agencyBookingSection(origin, env = {}) {
  const bookingUrl = agencyBookingUrl(env);
  if (!bookingUrl) return "";
  return `
      <section class="band" id="book-call">
        <h2>Talk it through first</h2>
        <p>Book 15 minutes with us to go over your client sites and whether Agency Workspace fits.</p>
        ${agencyBookingForm(origin, bookingUrl, { id: "agency-call", buttonClass: "btn btn-primary" })}
      </section>`;
}
