// upstream: https://www.campaignmonitor.com/css/ — email clients ignore <style> blocks and external CSS unevenly, so this layout is table-based with inline styles.
import { escapeHtml } from "./html.js";
import { SUPPORT_EMAIL, emailHelpLine, emailPasteLinkLine } from "./email-layout-text.js";
import { EMAIL_LOOK } from "./new-look-switch.js";
const SITE_ORIGIN = "https://seofixkit.com";
export const EMAIL_FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const EMAIL_COLORS = Object.freeze({
  ink: "#0b0f0d",
  muted: "#666b68",
  accent: "#0f7a56",
  bad: "#b42318",
  line: "#e8e6e0",
  page: "#fbfaf7",
  card: "#ffffff",
  tint: "#f5f4ef",
  accentTint: "#eef7f2"
});
const { ink: INK, muted: MUTED, accent: ACCENT, bad: BAD, line: LINE, page: PAGE, card: CARD } = EMAIL_COLORS;
const TONES = { ink: INK, muted: MUTED, accent: ACCENT, bad: BAD };

export const EMAIL_NEW_COLORS = Object.freeze({
  ink: "#1a2b42",
  ink2: "#45566d",
  ink3: "#627189",
  link: "#007a50",
  button: "#00704a",
  bad: "#c23a2f",
  line: "#dbe2eb",
  rule: "#edf1f6",
  page: "#f5f7fa",
  card: "#ffffff",
  well: "#f5f7fa",
  mark: "#00915e"
});
const NL = EMAIL_NEW_COLORS;
const NL_DARK = Object.freeze({
  page: "#0d1420",
  card: "#151e2c",
  line: "#2a3648",
  rule: "#223043",
  well: "#1c2637",
  ink: "#e8edf4",
  ink2: "#b6c1cf",
  ink3: "#8e9bad",
  bad: "#ff8f84"
});
const NL_FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const isHex = (value = "") => /^#[0-9a-f]{6}$/i.test(value);

const channels = (hex = "") => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

function luminance(hex = "") {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a = "", b = "") => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

export { contrast as colorContrast };

const mixWhite = (hex = "", amount = 0) =>
  `#${channels(hex)
    .map((value) =>
      Math.round(value + (255 - value) * amount)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;

export function emailLookColors(accent = "") {
  const brand = isHex(accent) ? accent.toLowerCase() : "";
  const button = brand || NL.button;
  const link = brand ? (contrast(brand, NL.card) >= 4.5 ? brand : NL.ink) : NL.link;
  const buttonText = contrast(button, "#ffffff") >= 4.5 ? "#ffffff" : NL.ink;
  let amount = 0.2;
  while (contrast(mixWhite(button, amount), NL_DARK.card) < 4.5 && amount < 1) amount += 0.1;
  return { button, buttonText, link, darkLink: mixWhite(button, Math.min(amount, 1)) };
}

const isNewLook = (look = EMAIL_LOOK) => look === "new";

const oldLookBrand = (accent = "", against = "") =>
  isHex(accent) && contrast(accent, against) >= 4.5 ? accent.toLowerCase() : "";

const DOMAIN = /[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?![a-z0-9-])/gi;

export const emailBreakDomains = (html = "") =>
  String(html).replace(DOMAIN, (domain) => domain.replace(/\./g, ".<wbr>"));

const BARE_DOMAIN = /(?<![\w./@-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?![\w/@-])/gi;

export const emailKeepDomains = (html = "") =>
  String(html).replace(BARE_DOMAIN, (domain) => `<span style="white-space:nowrap">${domain}</span>`);

export const emailPlain = (text = "") => emailKeepDomains(escapeHtml(text));

export const emailKeepDates = (html = "") =>
  String(html)
    .replace(/(\d{1,2}\.?) (\p{L}{3,}\.?)(,?) (\d{4}|\d{1,2}:\d{2})\b/gu, "$1&nbsp;$2$3&nbsp;$4")
    .replace(/(\p{L}{3,}\.?) (\d{1,2}), (\d{4})\b/gu, "$1&nbsp;$2,&nbsp;$3")
    .replace(/(\d{1,2}:\d{2}) (\p{Lu}{2,5})\b/gu, "$1&nbsp;$2");

const headingText = (text = "") => {
  const value = String(text);
  return /[^.]\.$/.test(value) && !/[.!?] /.test(value) ? value.slice(0, -1) : value;
};

const NL_WRAP = "word-break:normal;overflow-wrap:break-word;-webkit-hyphens:none;hyphens:none";

const STYLE = `
:root{color-scheme:light dark;supported-color-schemes:light dark}
a{text-decoration:none}
@media (max-width:480px){
.sfk-outer{padding:24px 12px!important}
.sfk-card{padding:28px 22px!important}
.sfk-btn-table{width:100%!important}
.sfk-btn-a,.sfk-btnb-a{display:block!important;text-align:center!important}
.sfk-pair,.sfk-pair tbody,.sfk-pair tr,.sfk-pair td{display:block!important;width:100%!important;box-sizing:border-box}
.sfk-pair-cell{padding:0 0 10px!important}
.sfk-stat{padding:0 8px!important}
.sfk-stat-value{font-size:22px!important;line-height:30px!important}
.sfk-stat-note{display:block!important}
.sfk-dl{width:112px!important}
}
@media (prefers-color-scheme:dark){
.sfk-page{background:#070908!important}
.sfk-card{background:#0f1412!important;border-color:#232b27!important}
.sfk-card,.sfk-card p,.sfk-card td,.sfk-card div,.sfk-card li,.sfk-card strong,.sfk-ink,.sfk-brand{color:#f2f1ea!important}
.sfk-card .sfk-muted,.sfk-muted,.sfk-muted a{color:#9ea6a1!important}
.sfk-card .sfk-accent,.sfk-accent,.sfk-link,.sfk-muted a.sfk-link{color:#98f0cc!important}
.sfk-muted a.sfk-ink{color:#f2f1ea!important}
.sfk-card .sfk-bad,.sfk-bad{color:#ff9b8f!important}
.sfk-card .sfk-rule,.sfk-rule,.sfk-stat{border-color:#232b27!important}
.sfk-tint,.sfk-stats{background:#151b18!important;border-color:#232b27!important}
.sfk-btn,.sfk-card .sfk-btn-a{background:#98f0cc!important}
.sfk-card .sfk-btn-a{color:#06100c!important}
.sfk-btn2,.sfk-card .sfk-btn2-a{background:transparent!important;border-color:#3a443f!important;color:#f2f1ea!important}
}
[data-ogsc] .sfk-btn,[data-ogsc] .sfk-btn-a{background:#98f0cc!important}
[data-ogsc] .sfk-btn-a{color:#06100c!important}
`
  .replace(/\n/g, "")
  .trim();

/** @param {string} value */
const toneColor = (value) => TONES[/** @type {keyof typeof TONES} */ (value)] || value || INK;

/** @param {string} text
 * @param {"accent" | "bad"} [tone]
 */
export function emailEyebrow(text, tone = "accent", { look = EMAIL_LOOK } = {}) {
  if (isNewLook(look)) {
    const bad = tone === "bad";
    return `<p class="${bad ? "sfk-bad" : "sfk-ink3"}" style="color:${bad ? NL.bad : NL.ink3};font-size:13px;font-weight:500;line-height:20px;margin:0 0 8px;${NL_WRAP}">${emailPlain(text)}</p>`;
  }
  return `<p class="sfk-${tone === "bad" ? "bad" : "accent"}" style="color:${toneColor(tone)};font-size:12px;font-weight:650;letter-spacing:0.06em;line-height:16px;margin:0 0 10px;text-transform:uppercase">${escapeHtml(text)}</p>`;
}

/** @param {string} text
 */
export function emailHeading(text, { look = EMAIL_LOOK } = {}) {
  if (isNewLook(look))
    return `<p class="sfk-ink" style="color:${NL.ink};font-size:22px;font-weight:600;letter-spacing:-0.01em;line-height:30px;margin:0 0 12px;${NL_WRAP}">${emailKeepDates(emailPlain(headingText(text)))}</p>`;
  return `<p style="color:${INK};font-size:22px;font-weight:650;letter-spacing:-0.02em;line-height:30px;margin:0 0 14px">${emailKeepDates(escapeHtml(headingText(text)))}</p>`;
}

/** @param {string} text
 * @param {{ html?: boolean, size?: 14 | 16, tone?: "ink" | "muted", look?: string, accent?: string }} [options]
 */
export function emailText(text, { html = false, size = 16, tone = "ink", look = EMAIL_LOOK } = {}) {
  if (isNewLook(look)) {
    const muted = tone === "muted" || size === 14;
    return `<p class="${muted ? "sfk-ink2" : "sfk-ink"}" style="color:${muted ? NL.ink2 : NL.ink};font-size:${size === 14 ? 14 : 16}px;line-height:${size === 14 ? 22 : 26}px;margin:0 0 16px;${NL_WRAP}">${emailKeepDates(html ? text : emailPlain(text))}</p>`;
  }
  const lineHeight = size === 14 ? 22 : 26;
  return `<p class="sfk-${tone === "muted" ? "muted" : "ink"}" style="color:${toneColor(tone)};font-size:${size}px;line-height:${lineHeight}px;margin:0 0 14px">${emailKeepDates(html ? text : escapeHtml(text))}</p>`;
}

/** @param {string} text
 */
export function emailSubheading(text, { look = EMAIL_LOOK } = {}) {
  if (isNewLook(look))
    return `<p class="sfk-ink" style="color:${NL.ink};font-size:15px;font-weight:600;line-height:22px;margin:28px 0 8px;${NL_WRAP}">${emailPlain(text)}</p>`;
  return `<p style="color:${INK};font-size:14px;font-weight:650;line-height:20px;margin:28px 0 10px">${escapeHtml(text)}</p>`;
}

/** @param {Array<string | [string, string]>} items
 * @param {{ mark?: string, tone?: "accent" | "bad" | "muted", look?: string, numbered?: boolean }} [options]
 */
export function emailList(items, { mark = "&bull;", tone = "accent", look = EMAIL_LOOK, numbered = false } = {}) {
  if (!items.length) return "";
  const bad = tone === "bad";
  const markFor = (/** @type {number} */ index) => (numbered ? `${index + 1}.` : mark);
  if (isNewLook(look))
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 4px">${items
      .map((item, index) => {
        const content = emailKeepDates(
          Array.isArray(item)
            ? `<strong style="font-weight:600">${emailPlain(item[0])}</strong> ${emailPlain(item[1])}`
            : emailPlain(item)
        );
        return (
          "<tr>" +
          `<td class="${bad ? "sfk-bad" : "sfk-ink3"}" width="22" style="color:${bad ? NL.bad : NL.ink3};font-size:15px;font-weight:600;line-height:24px;padding:0 0 6px;vertical-align:top;width:22px">${markFor(index)}</td>` +
          `<td class="sfk-ink" style="color:${NL.ink};font-size:15px;line-height:24px;padding:0 0 6px;vertical-align:top;${NL_WRAP}">${content}</td>` +
          "</tr>"
        );
      })
      .join("")}</table>`;
  const rows = items
    .map((item, index) => {
      const content = emailKeepDates(
        Array.isArray(item)
          ? `<strong style="font-weight:600">${escapeHtml(item[0])}</strong> ${escapeHtml(item[1])}`
          : escapeHtml(item)
      );
      return (
        "<tr>" +
        `<td class="sfk-${tone}" width="22" style="color:${toneColor(tone)};font-size:15px;font-weight:700;line-height:24px;padding:0 0 8px;vertical-align:top;width:22px">${markFor(index)}</td>` +
        `<td style="color:${INK};font-size:15px;line-height:24px;padding:0 0 8px;vertical-align:top">${content}</td>` +
        "</tr>"
      );
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 6px">${rows}</table>`;
}

/** @param {Array<[string, string] | [string, string, { html?: boolean }] | null | false | undefined | "">} rows
 */
export function emailDetails(rows, { look = EMAIL_LOOK } = {}) {
  const kept = /** @type {Array<[string, string, { html?: boolean }?]>} */ (
    rows.filter((row) => Array.isArray(row) && row[1] !== "" && row[1] != null)
  );
  if (!kept.length) return "";
  if (isNewLook(look))
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:8px 0">${kept
      .map(([label, value, options], index) => {
        const border = `${index ? "" : `border-top:1px solid ${NL.rule};`}border-bottom:1px solid ${NL.rule};`;
        const content = emailKeepDates(options?.html ? value : emailPlain(value));
        return (
          "<tr>" +
          `<td class="sfk-ink2 sfk-rule" style="${border}color:${NL.ink2};font-size:15px;line-height:22px;padding:11px 16px 11px 0;vertical-align:top;white-space:nowrap;width:1%">${escapeHtml(label)}</td>` +
          `<td class="sfk-ink sfk-rule" align="right" style="${border}color:${NL.ink};font-size:15px;font-weight:600;line-height:22px;padding:11px 0;text-align:right;vertical-align:top;${NL_WRAP}">${content}</td>` +
          "</tr>"
        );
      })
      .join("")}</table>`;
  const body = kept
    .map(([label, value, options], index) => {
      const border = index ? `border-top:1px solid ${LINE};` : "";
      const content = emailKeepDates(options?.html ? value : escapeHtml(value));
      return (
        "<tr>" +
        `<td class="sfk-muted sfk-rule sfk-dl" width="140" style="${border}color:${MUTED};font-size:14px;line-height:22px;padding:10px 16px 10px 0;vertical-align:top;width:140px">${escapeHtml(label)}</td>` +
        `<td class="sfk-rule" style="${border}color:${INK};font-size:14px;line-height:22px;padding:10px 0;vertical-align:top;word-break:break-word">${content}</td>` +
        "</tr>"
      );
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:4px 0 8px">${body}</table>`;
}

/** @param {string} html already-escaped markup
 * @param {{ look?: string, tone?: "accent" | "neutral" }} [options]
 */
export function emailCallout(html, { look = EMAIL_LOOK, tone = "accent" } = {}) {
  if (isNewLook(look))
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0"><tr><td class="sfk-well sfk-ink" bgcolor="${NL.well}" style="background:${NL.well};border-radius:8px;color:${NL.ink};font-size:14px;line-height:22px;padding:14px 16px">${emailKeepDates(html)}</td></tr></table>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0"><tr><td class="sfk-tint" style="background:${tone === "neutral" ? EMAIL_COLORS.tint : EMAIL_COLORS.accentTint};border-radius:10px;color:${INK};font-size:14px;line-height:22px;padding:14px 16px">${emailKeepDates(html)}</td></tr></table>`;
}

/** @param {string} href
 * @param {string} label
 */
export function emailLink(href, label, { look = EMAIL_LOOK, accent = "", quiet = false } = {}) {
  if (isNewLook(look))
    return `<a class="sfk-link" href="${escapeHtml(href)}" style="color:${emailLookColors(accent).link};font-weight:600;text-decoration:none">${escapeHtml(label)}</a>`;
  const brand = oldLookBrand(accent, CARD);
  if (brand && !quiet)
    return `<a class="sfk-ink" href="${escapeHtml(href)}" style="color:${brand};font-weight:600;text-decoration:underline">${escapeHtml(label)}</a>`;
  if (quiet)
    return `<a class="sfk-muted" href="${escapeHtml(href)}" style="color:${MUTED};text-decoration:underline">${escapeHtml(label)}</a>`;
  return `<a class="sfk-link" href="${escapeHtml(href)}" style="color:${ACCENT};font-weight:600;text-decoration:none">${escapeHtml(label)}</a>`;
}

/** @param {string} why plain text
 * @param {{ unsubscribeUrl?: string, unsubscribeLabel?: string, look?: string }} [options]
 */
export function emailFootnote(
  why,
  { unsubscribeUrl = "", unsubscribeLabel = "Stop these emails", look = EMAIL_LOOK } = {}
) {
  if (isNewLook(look)) {
    const stop = unsubscribeUrl
      ? ` <a href="${escapeHtml(unsubscribeUrl)}" class="sfk-ink3" style="color:${NL.ink3};text-decoration:underline">${escapeHtml(unsubscribeLabel)}</a>.`
      : "";
    return `<p class="sfk-ink3 sfk-rule" style="border-top:1px solid ${NL.rule};color:${NL.ink3};font-size:13px;line-height:20px;margin:32px 0 0;padding:20px 0 0;${NL_WRAP}">${emailPlain(why)}${stop}</p>`;
  }
  const unsubscribe = unsubscribeUrl
    ? ` <a href="${escapeHtml(unsubscribeUrl)}" class="sfk-muted" style="color:${MUTED};text-decoration:underline">${escapeHtml(unsubscribeLabel)}</a>.`
    : "";
  return `<p class="sfk-muted sfk-rule" style="border-top:1px solid ${LINE};color:${MUTED};font-size:13px;line-height:20px;margin:28px 0 0;padding:20px 0 0">${escapeHtml(why)}${unsubscribe}</p>`;
}

/** @param {string} href
 * @param {string} label
 * @param {(text: string) => string} [t] translates the paste-the-link line
 * @param {{ look?: string, accent?: string }} [options]
 * @returns {string}
 */
export function emailButton(href, label, t, { look = EMAIL_LOOK, accent = "" } = {}) {
  const url = escapeHtml(href);
  if (isNewLook(look)) {
    const colors = emailLookColors(accent);
    return [
      '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0">',
      "<tr>",
      `<td class="sfk-btn" align="center" bgcolor="${colors.button}" style="background:${colors.button};border-radius:6px;mso-padding-alt:12px 22px">`,
      `<a class="sfk-btn-a" href="${url}" style="background:${colors.button};border:1px solid ${colors.button};border-radius:6px;color:${colors.buttonText};display:inline-block;font-family:${NL_FONT};font-size:15px;font-weight:600;line-height:20px;mso-padding-alt:0;padding:12px 22px;text-decoration:none">${escapeHtml(label)}</a>`,
      "</td>",
      "</tr>",
      "</table>",
      `<p class="sfk-ink3" style="color:${NL.ink3};font-size:12px;line-height:18px;margin:14px 0 24px;${NL_WRAP}">${escapeHtml(emailPasteLinkLine(t))} <a href="${url}" class="sfk-ink3" style="color:${NL.ink3};text-decoration:underline">${emailBreakDomains(url).replace(/(\w)\//g, "$1/<wbr>")}</a></p>`
    ].join("");
  }
  const brand = oldLookBrand(accent, "#ffffff");
  const fill = brand || ACCENT;
  return [
    '<table role="presentation" class="sfk-btn-table" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0">',
    "<tr>",
    `<td class="${brand ? "sfk-btnb" : "sfk-btn"}" align="center" bgcolor="${fill}" style="background:${fill};border-radius:10px;mso-padding-alt:14px 26px">`,
    `<a class="${brand ? "sfk-btnb-a" : "sfk-btn-a"}" href="${url}" style="background:${fill};border-radius:10px;color:#ffffff;display:inline-block;font-family:${EMAIL_FONT};font-size:16px;font-weight:600;letter-spacing:-0.01em;line-height:20px;mso-padding-alt:0;padding:14px 26px;text-decoration:none">${escapeHtml(label)}</a>`,
    "</td>",
    "</tr>",
    "</table>",
    pasteLine(url, t, [url], [], brand)
  ].join("");
}

const pasteLine = (
  /** @type {string} */ url,
  /** @type {((text: string) => string) | undefined} */ t,
  links = [url],
  /** @type {string[]} */ labels = [],
  brand = ""
) =>
  `<p class="sfk-muted" style="color:${MUTED};font-size:12px;line-height:18px;margin:12px 0 24px;word-break:normal;overflow-wrap:anywhere">${escapeHtml(emailPasteLinkLine(t))} ${links
    .map((href, index) => {
      const link = `<a href="${href}" class="${brand ? "sfk-ink" : "sfk-link"}" style="color:${brand || ACCENT};text-decoration:underline">${href.replace(/(\w)\//g, "$1/<wbr>")}</a>`;
      return labels[index]
        ? `<span style="display:block;margin:8px 0 0">${escapeHtml(labels[index])}:<br />${link}</span>`
        : link;
    })
    .join("")}</p>`;

/** @param {Array<{ href: string, label: string }>} buttons
 * @param {(text: string) => string} [t]
 */
export function emailButtonPair(buttons, t) {
  const urls = buttons.map(({ href }) => escapeHtml(href));
  const cells = buttons
    .map(
      ({ label }, index) =>
        `<td class="sfk-pair-cell" width="50%" style="padding:0 ${index ? 0 : 10}px 0 0;vertical-align:top;width:50%">` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%"><tr>` +
        (index
          ? `<td class="sfk-btn2" align="center" bgcolor="#ffffff" style="background:#ffffff;border-radius:10px;mso-padding-alt:13px 25px">` +
            `<a class="sfk-btn2-a" href="${urls[index]}" style="background:#ffffff;border:1px solid #d6dad7;border-radius:10px;color:${INK};display:block;font-family:${EMAIL_FONT};font-size:16px;font-weight:600;letter-spacing:-0.01em;line-height:20px;mso-padding-alt:0;padding:13px 25px;text-align:center;text-decoration:none;white-space:nowrap">${escapeHtml(label)}</a>`
          : `<td class="sfk-btn" align="center" bgcolor="${ACCENT}" style="background:${ACCENT};border-radius:10px;mso-padding-alt:14px 26px">` +
            `<a class="sfk-btn-a" href="${urls[index]}" style="background:${ACCENT};border-radius:10px;color:#ffffff;display:block;font-family:${EMAIL_FONT};font-size:16px;font-weight:600;letter-spacing:-0.01em;line-height:20px;mso-padding-alt:0;padding:14px 26px;text-align:center;text-decoration:none;white-space:nowrap">${escapeHtml(label)}</a>`) +
        "</td></tr></table></td>"
    )
    .join("");
  return [
    `<table role="presentation" class="sfk-pair" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0"><tr>${cells}</tr></table>`,
    pasteLine(
      urls[0],
      t,
      urls,
      buttons.map(({ label }) => label)
    )
  ].join("");
}

/** @param {{ preheader?: string, body?: string, brand?: { name: string, logoUrl?: string, color?: string, footer?: string } | null, language?: string, dir?: string, layoutText?: { help?: string } | null, look?: string }} [parts]
 * @returns {string}
 */
export function emailLayout({
  preheader = "",
  body = "",
  brand = null,
  language = "en",
  dir = "ltr",
  layoutText = null,
  look = EMAIL_LOOK
} = {}) {
  if (isNewLook(look))
    return newLookLayout({
      preheader,
      body,
      branded: Boolean(brand),
      name: brand?.name || "",
      logoUrl: brand?.logoUrl || "",
      color: brand?.color || "",
      footer: brand?.footer || brand?.name || "",
      language,
      dir,
      help: layoutText?.help || ""
    });
  const lang = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(String(language)) ? language : "en";
  const dirAttribute = dir === "rtl" ? ' dir="rtl"' : "";
  const brandColor = brand?.color && /^#[0-9a-f]{6}$/i.test(brand.color) ? brand.color : ACCENT;
  const logo = brand?.logoUrl && /^https:\/\//.test(brand.logoUrl) ? brand.logoUrl : "";
  const header = brand
    ? `<span class="sfk-brand" style="color:${INK};font-family:${EMAIL_FONT};font-size:16px;font-weight:650;letter-spacing:-0.015em;line-height:28px">${logo ? `<img src="${escapeHtml(logo)}" height="28" alt="" style="border:0;display:inline-block;margin-right:10px;max-width:120px;vertical-align:middle">` : ""}<span style="vertical-align:middle">${escapeHtml(brand.name)}</span></span>`
    : [
        `<a href="${SITE_ORIGIN}" class="sfk-brand" style="color:${INK};font-family:${EMAIL_FONT};font-size:16px;font-weight:650;letter-spacing:-0.015em;line-height:28px;text-decoration:none">`,
        `<img src="${SITE_ORIGIN}/brand/app-icon-48.png" width="28" height="28" alt="" style="border:0;border-radius:7px;display:inline-block;height:28px;margin-right:10px;outline:none;vertical-align:middle;width:28px">`,
        '<span class="sfk-brand" style="vertical-align:middle">SEO Fix Kit</span>',
        "</a>"
      ].join("");
  const help = escapeHtml(layoutText?.help || emailHelpLine()).replace(
    SUPPORT_EMAIL,
    `<a href="mailto:${SUPPORT_EMAIL}" class="sfk-muted" style="color:${MUTED};text-decoration:underline">${SUPPORT_EMAIL}</a>`
  );
  const footer = brand
    ? `<span style="border-top:3px solid ${brandColor};display:inline-block;padding-top:8px">${escapeHtml(brand.footer || brand.name)}</span>`
    : [
        `SEO Fix Kit &middot; <a href="${SITE_ORIGIN}" class="sfk-muted" style="color:${MUTED};text-decoration:underline">seofixkit.com</a><br />`,
        help
      ].join("");
  const preview = String(preheader || "").trim();
  return [
    "<!doctype html>",
    `<html lang="${lang}"${dirAttribute} xmlns="http://www.w3.org/1999/xhtml">`,
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="x-apple-disable-message-reformatting" />',
    '<meta name="format-detection" content="telephone=no, date=no, address=no, email=no" />',
    '<meta name="color-scheme" content="light dark" />',
    '<meta name="supported-color-schemes" content="light dark" />',
    `<title>${brand ? escapeHtml(brand.name) : "SEO Fix Kit"}</title>`,
    `<style>${STYLE}</style>`,
    "</head>",
    `<body class="sfk-page" style="background:${PAGE};margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">`,
    preview
      ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(preview)}${"&#847;&zwnj;&nbsp;".repeat(30)}</div>`
      : "",
    `<table role="presentation" class="sfk-page" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background:${PAGE}">`,
    "<tr>",
    '<td class="sfk-outer" align="center" style="padding:40px 16px 48px">',
    '<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;max-width:560px">',
    "<tr>",
    `<td style="padding:0 2px 20px">`,
    header,
    "</td>",
    "</tr>",
    "<tr>",
    `<td class="sfk-card"${dirAttribute} bgcolor="${CARD}" style="background:${CARD};border:1px solid ${LINE};border-radius:14px;color:${INK};font-family:${EMAIL_FONT};font-size:16px;line-height:26px;padding:36px 36px 32px">`,
    body,
    "</td>",
    "</tr>",
    "<tr>",
    `<td class="sfk-muted" style="padding:24px 2px 0;font-family:${EMAIL_FONT};font-size:12px;line-height:18px;color:${MUTED}">`,
    footer,
    "</td>",
    "</tr>",
    "</table>",
    "<!--[if mso]></td></tr></table><![endif]-->",
    "</td>",
    "</tr>",
    "</table>",
    "</body>",
    "</html>"
  ].join("");
}

function newLookStyle(colors = emailLookColors()) {
  const d = NL_DARK;
  return [
    ":root{color-scheme:light dark;supported-color-schemes:light dark}",
    "@media (prefers-color-scheme:dark){",
    `.sfk-page{background:${d.page}!important}`,
    `.sfk-card{background:${d.card}!important;border-color:${d.line}!important}`,
    `.sfk-card p,.sfk-card td,.sfk-card li,.sfk-card div,.sfk-card strong,.sfk-ink,.sfk-card .sfk-ink{color:${d.ink}!important}`,
    `.sfk-ink2,.sfk-card .sfk-ink2{color:${d.ink2}!important}`,
    `.sfk-ink3,.sfk-card .sfk-ink3{color:${d.ink3}!important}`,
    `.sfk-bad,.sfk-card .sfk-bad{color:${d.bad}!important}`,
    `.sfk-link,.sfk-card .sfk-link{color:${colors.darkLink}!important}`,
    `.sfk-rule,.sfk-card .sfk-rule{border-color:${d.rule}!important}`,
    `.sfk-well,.sfk-card .sfk-well{background:${d.well}!important}`,
    `.sfk-mark{background:${d.ink}!important}`,
    `.sfk-btn,.sfk-card .sfk-btn-a{background:${colors.button}!important;border-color:${colors.button}!important;color:${colors.buttonText}!important}`,
    ".sfk-logo{background:#ffffff!important;border-radius:6px!important;padding:4px 6px!important}",
    "}",
    `[data-ogsc] .sfk-ink{color:${d.ink}!important}`,
    `[data-ogsc] .sfk-ink2{color:${d.ink2}!important}`,
    `[data-ogsc] .sfk-ink3{color:${d.ink3}!important}`,
    `[data-ogsc] .sfk-bad{color:${d.bad}!important}`,
    `[data-ogsc] .sfk-link{color:${colors.darkLink}!important}`,
    `[data-ogsb] .sfk-mark{background:${d.ink}!important}`,
    `[data-ogsc] .sfk-btn-a{color:${colors.buttonText}!important}`,
    `[data-ogsb] .sfk-btn,[data-ogsb] .sfk-btn-a{background:${colors.button}!important}`,
    "[data-ogsb] .sfk-logo{background:#ffffff!important;border-radius:6px!important;padding:4px 6px!important}"
  ].join("");
}

const initialsOf = (name = "") =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() || "")
    .join("") || "S";

function newLookMark() {
  const cell = (index = 0) => {
    const centre = index === 4;
    const color = centre ? NL.mark : NL.ink;
    return `<td ${centre ? "" : 'class="sfk-mark" '}width="6" height="6" bgcolor="${color}" style="background:${color};border-radius:1px;font-size:0;height:6px;line-height:0;width:6px">&nbsp;</td>`;
  };
  const gap = '<td width="2" style="font-size:0;line-height:0;width:2px">&nbsp;</td>';
  const rows = [0, 1, 2].map((row) => `<tr>${[0, 1, 2].map((col) => cell(row * 3 + col)).join(gap)}</tr>`);
  return `<a href="${SITE_ORIGIN}" style="display:block;text-decoration:none"><table role="presentation" aria-hidden="true" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:0">${rows.join('<tr><td colspan="5" height="2" style="font-size:0;height:2px;line-height:0">&nbsp;</td></tr>')}</table></a>`;
}

function newLookHeader(branded = false, brandName = "", logoUrl = "", colors = emailLookColors()) {
  const name = (text = "") =>
    `<td class="sfk-ink" style="color:${NL.ink};font-family:${NL_FONT};font-size:15px;font-weight:600;line-height:20px;padding:0 0 0 10px;vertical-align:middle">${text}</td>`;
  const row = (mark = "", label = "") =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:middle">${mark}</td>${name(label)}</tr></table>`;
  if (!branded)
    return row(
      newLookMark(),
      `<a href="${SITE_ORIGIN}" class="sfk-ink" style="color:${NL.ink};text-decoration:none">SEO Fix Kit</a>`
    );
  const logo = /^https:\/\//.test(logoUrl) ? logoUrl : "";
  const mark = logo
    ? `<span class="sfk-logo" style="display:block"><img src="${escapeHtml(logo)}" height="28" alt="" style="border:0;display:block;height:28px;max-width:140px;outline:none"></span>`
    : `<span style="background:${colors.button};border-radius:6px;color:${colors.buttonText};display:inline-block;font-family:${NL_FONT};font-size:12px;font-weight:700;height:28px;letter-spacing:0.02em;line-height:28px;text-align:center;width:28px">${escapeHtml(initialsOf(brandName))}</span>`;
  return row(mark, escapeHtml(brandName));
}

function newLookLayout({
  preheader = "",
  body = "",
  branded = false,
  name = "",
  logoUrl = "",
  color = "",
  footer = "",
  language = "en",
  dir = "ltr",
  help = ""
}) {
  const lang = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(String(language)) ? language : "en";
  const dirAttribute = dir === "rtl" ? ' dir="rtl"' : "";
  const colors = emailLookColors(color);
  const helpLine = escapeHtml(help || emailHelpLine()).replace(
    SUPPORT_EMAIL,
    `<a href="mailto:${SUPPORT_EMAIL}" class="sfk-ink3" style="color:${NL.ink3};text-decoration:underline">${SUPPORT_EMAIL}</a>`
  );
  const footerHtml = branded
    ? escapeHtml(footer)
    : `SEO Fix Kit &middot; <a href="${SITE_ORIGIN}" class="sfk-ink3" style="color:${NL.ink3};text-decoration:underline">seofixkit.com</a><br />${helpLine}`;
  const preview = String(preheader || "").trim();
  return [
    "<!doctype html>",
    `<html lang="${lang}"${dirAttribute} xmlns="http://www.w3.org/1999/xhtml">`,
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="x-apple-disable-message-reformatting" />',
    '<meta name="format-detection" content="telephone=no, date=no, address=no, email=no" />',
    '<meta name="color-scheme" content="light dark" />',
    '<meta name="supported-color-schemes" content="light dark" />',
    `<title>${branded ? escapeHtml(name) : "SEO Fix Kit"}</title>`,
    `<style>${newLookStyle(colors)}</style>`,
    "</head>",
    `<body class="sfk-page" style="background:${NL.page};margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">`,
    preview
      ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(preview)}${"&#847;&zwnj;&nbsp;".repeat(30)}</div>`
      : "",
    `<table role="presentation" class="sfk-page" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${NL.page}" style="background:${NL.page}">`,
    "<tr>",
    '<td align="center" style="padding:40px 12px 48px">',
    '<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;max-width:560px">',
    "<tr>",
    `<td${dirAttribute} style="padding:0 4px 20px">`,
    newLookHeader(branded, name, logoUrl, colors),
    "</td>",
    "</tr>",
    "<tr>",
    `<td class="sfk-card"${dirAttribute} bgcolor="${NL.card}" style="background:${NL.card};border:1px solid ${NL.line};border-radius:8px;color:${NL.ink};font-family:${NL_FONT};font-size:16px;line-height:26px;padding:32px 28px 28px;${NL_WRAP}">`,
    body,
    "</td>",
    "</tr>",
    "<tr>",
    `<td class="sfk-ink3"${dirAttribute} style="color:${NL.ink3};font-family:${NL_FONT};font-size:12px;line-height:18px;padding:20px 4px 0">`,
    footerHtml,
    "</td>",
    "</tr>",
    "</table>",
    "<!--[if mso]></td></tr></table><![endif]-->",
    "</td>",
    "</tr>",
    "</table>",
    "</body>",
    "</html>"
  ].join("");
}
