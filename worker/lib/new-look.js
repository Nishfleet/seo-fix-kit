import { cookieValue } from "./http.js";
import { escapeHtml } from "../../shared/html.js";
import { typesetPreviewMain } from "./new-look-text.js";
import { NEW_LOOK_ON } from "../../shared/new-look-switch.js";

export const LOOK_COOKIE = "sfk_look";
const LOOK_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
export const NEW_HOME_MOUNT_GRACE_MS = 2000;

export const NEW_LOOK_HEAD_SCRIPT = `try{var q=new URLSearchParams(location.search).get("look"),k="seofixkit-look";if(q==="new")localStorage.setItem(k,"new");if(q==="old")localStorage.removeItem(k);if(localStorage.getItem(k)==="new"){var d=document,h=d.head,m=d.createElement("meta");d.documentElement.dataset.look="new";d.querySelectorAll('meta[name="theme-color"]').forEach(function(t){t.content="#ffffff"});d.write('<link rel="stylesheet" href="/new-look-site.css">');m.name="robots";m.content="noindex, nofollow";h.appendChild(m);var j=d.createElement("script");j.src="/new-look-site.js";h.appendChild(j)}}catch(e){}`;

const SERVER_LOOK_SCRIPT = `try{localStorage.setItem("seofixkit-look","new")}catch(e){}`;

const SERVER_LOOK_HEAD = `
    <meta name="robots" content="noindex, nofollow" />
    <link rel="stylesheet" href="/new-look-site.css" />
    <script src="/new-look-site.js" defer></script>`;

/** @param {Request} request
 * @param {boolean} [on] */
export function previewLook(request, on = NEW_LOOK_ON) {
  const stored = cookieValue(request, LOOK_COOKIE);
  if (on) return { look: "new", cookie: stored ? "clear" : null, switchedOn: true };
  const asked = new URL(request.url).searchParams.get("look");
  if (asked === "new") return { look: "new", cookie: stored === "new" ? null : "new" };
  if (asked === "old") return { look: "old", cookie: stored ? "clear" : null };
  return { look: stored === "new" ? "new" : "old", cookie: null };
}

/** @param {string | null} value @param {boolean} secure */
export function lookCookieHeader(value, secure) {
  const flags = `Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
  return value === "new"
    ? `${LOOK_COOKIE}=new; Max-Age=${LOOK_COOKIE_MAX_AGE}; ${flags}`
    : `${LOOK_COOKIE}=; Max-Age=0; ${flags}`;
}

/** @param {string} html */
export function hasLookSwitch(html) {
  return html.includes(NEW_LOOK_HEAD_SCRIPT);
}

/** @param {string} html the app's shell, which carries no look switch of its own
 * @returns {string} the shell marked as the new look, so it paints that way before the app's code arrives */
export const withShellLook = (html) =>
  /<html\b[^>]*\bdata-look=/.test(html) ? html : html.replace(/<html\b/, '<html data-look="new"');

const HEADER_NAV_END =
  /(<nav class="site-nav" id="site-nav"[\s\S]*?)(<\/nav>\s*<div class="site-header-actions">\s*<a class="btn btn-primary btn-sm header-cta" href="([^"]*)">([^<]*)<\/a>)/;

export const SIGN_UP_LABEL = "Start free";

/** @param {string} html @param {string} origin */
const withNavCta = (html, origin) =>
  html.replace(HEADER_NAV_END, (whole, nav, rest, href, label) => {
    const signUp = origin ? new URL("/#get-started", origin).href : "/#get-started";
    const start = /** @type {string} */ (nav).replace(
      /^<nav\b[^>]*>/,
      (open) => `${open}<a href="${signUp}" class="nav-signup">${SIGN_UP_LABEL}</a>`
    );
    return `${start}<a href="${origin ? new URL(href, origin).href : href}" class="nav-cta">${label.trim()}</a>${rest}<a class="btn btn-primary btn-sm header-signup" href="${signUp}">${SIGN_UP_LABEL}</a>`;
  });

const NO_SCRIPT_MENU = `<details class="site-menu-nojs"><summary class="site-menu-summary"><span>Menu</span><svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 5h11M2.5 11h11" /></svg></summary></details>`;

/** @param {string} html */
const withNoScriptMenu = (html) =>
  html.replace(/<nav class="site-nav" id="site-nav"/, (nav) => `${NO_SCRIPT_MENU}${nav}`);

/** @param {string} html */
const focusableCode = (html) => {
  const start = html.search(/<main\b/);
  const end = html.lastIndexOf("</main>");
  if (start < 0 || end < start) return html;
  const main = html
    .slice(start, end)
    .replace(
      /<pre\b([^>]*)>/g,
      (whole, attrs) =>
        `<pre${attrs}${/\stabindex=/.test(attrs) ? "" : ' tabindex="0"'}${/\saria-label(ledby)?=/.test(attrs) ? "" : ' aria-label="Code example"'}${/\srole=/.test(attrs) ? "" : ' role="group"'}>`
    );
  return html.slice(0, start) + main + html.slice(end);
};

/** @param {string} html */
const focusableMain = (html) => html.replace(/<main\b(?![^>]*\stabindex=)([^>]*\sid="main")/, '<main tabindex="-1"$1');

/** @param {string} html */
const unshaped = (html) => html;

/** @param {string} html @param {{ final?: boolean, origin?: string, path?: string, preview?: boolean, shape?: (html: string, path: string, origin: string) => string }} [options] */
export function withServerLook(
  html,
  { final = false, origin = "", path = "", preview = !NEW_LOOK_ON, shape = unshaped } = {}
) {
  if (!hasLookSwitch(html)) return html;
  const robots = !preview || /<meta name="robots" content="[^"]*noindex/.test(html);
  const head = robots ? SERVER_LOOK_HEAD.replace(/\n {4}<meta name="robots"[^>]*>/, "") : SERVER_LOOK_HEAD;
  return withNoScriptMenu(
    withNavCta(focusableMain(focusableCode(final ? typesetPreviewMain(shape(html, path, origin)) : html)), origin)
  )
    .replace(/<html\b/, `<html data-look="new"${final ? " data-look-final" : ""}`)
    .replace(/(<meta name="theme-color" content=")[^"]*"/g, '$1#ffffff"')
    .replace(`${NEW_LOOK_HEAD_SCRIPT}</script>`, () => `${SERVER_LOOK_SCRIPT}</script>${head}`);
}

/** @param {{ href: string, name: string, line: string, label?: string, keywords?: string }[]} rows */
export const rowListHtml = (rows) =>
  `<ul class="row-list">${rows
    .map(
      ({ href, name, line, label, keywords }) =>
        `<li data-filter-item${keywords ? `="${escapeHtml(keywords)}"` : ""}><a href="${href}"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(line)}</span>${label ? `<em>${escapeHtml(label)}</em>` : ""}</a></li>`
    )
    .join("")}</ul>`;

export const filterEmptyHtml = ({ shown = false, near = false, also = "", clearHref = "" } = {}) =>
  `<div class="filter-empty list-filter-empty"${shown ? "" : " hidden"}><p><strong>${near ? "Closest matches." : "Nothing matches."}</strong> <span data-filter-hint>${near ? "None has every word. Try another word" : "Try another word"}</span>${also}.</p>${
    clearHref
      ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(clearHref)}" data-filter-clear>Clear search</a>`
      : '<button type="button" class="btn btn-secondary btn-sm" data-filter-clear>Clear search</button>'
  }</div>`;

/** @param {string} label
 * @param {[string, string]} onward the link an empty result offers, as its address and its words */
export const filterBoxHtml = (label, [href, words]) =>
  `<div class="list-filter"><input type="search" placeholder="${escapeHtml(label)}" class="field" aria-label="${escapeHtml(label)}">${filterEmptyHtml({ also: `, or <a href="${escapeHtml(href)}">${escapeHtml(words)}</a>` })}<p class="sr-only" role="status"></p></div>`;

const NEW_HOME_BOOT_HEAD = `<noscript><style>#root>.landing{visibility:visible!important}</style></noscript><script nonce="__SFK_NONCE__">addEventListener("load",function(){setTimeout(function(){var d=document.documentElement;if(d.getAttribute("data-boot")==="new"&&!d.hasAttribute("data-home")&&!document.querySelector(".nh"))d.setAttribute("data-boot","old")},${NEW_HOME_MOUNT_GRACE_MS})})</script>`;

/** @param {string} html */
export const withNewHomeBoot = (html) =>
  /<html\b[^>]*\bdata-boot=/.test(html)
    ? html
    : html.replace(/<html\b/, '<html data-boot="new"').replace(/<head>/, () => `<head>${NEW_HOME_BOOT_HEAD}`);
