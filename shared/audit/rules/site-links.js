import { isChallenged } from "../../bot-walls.js";
import { isEmailProtectionUrl } from "../../cloudflare-rules.js";
import { isPrivateSignInPage } from "../../nav-rules.js";
import { safeOrigin } from "../../url.js";
import { DOCS, RESOURCE_LIMITS } from "../limits.js";
import { crawlKey, formatResourceUrl, isBrokenResource, isSameSiteOrigin, resourceErrorText } from "../page-helpers.js";
import { forCount } from "../../for-count.js";

const EXTERNAL_UNREACHABLE_MIN = 5;

const EXTERNAL_UNREACHABLE_SHARE = 0.8;

/** @param {import("../types").AuditPage[]} pages */
export function brokenAssetGroups(pages = [], startUrl = "") {
  const siteOrigin = safeOrigin(startUrl);
  /** @type {Map<string, import("../types").BrokenAsset & { pages: number, sameSite: boolean }>} */
  const groups = new Map();
  for (const page of pages)
    for (const asset of page.brokenAssets || []) {
      const entry = groups.get(asset.url) || {
        ...asset,
        pages: 0,
        sameSite: Boolean(siteOrigin) && isSameSiteOrigin(safeOrigin(asset.url), siteOrigin)
      };
      entry.pages += 1;
      groups.set(asset.url, entry);
    }
  return [...groups.values()].sort(
    (a, b) => Number(b.sameSite) - Number(a.sameSite) || b.pages - a.pages || a.url.localeCompare(b.url)
  );
}

/** @param {import("../types").AuditPage[]} pages
 * @param {(check: import("../types").ResourceCheck) => boolean} [isBroken] */
export function sitewideBrokenLinks(pages = [], isBroken = () => false) {
  if (pages.length < 3) return [];
  /** @type {Map<string, { check: import("../types").ResourceCheck, pages: number, regions: Map<string, number> }>} */
  const seen = new Map();
  for (const page of pages) {
    /** @type {Map<string, import("../types").ResourceCheck>} */
    const onPage = new Map();
    for (const check of page.linkChecks || [])
      if (isBroken(check) && !onPage.has(check.url)) onPage.set(check.url, check);
    for (const [url, check] of onPage) {
      const entry = seen.get(url) || { check, pages: 0, regions: new Map() };
      entry.pages += 1;
      const link = (page.rendered?.links || page.rendered?.internalLinks || []).find((item) => item.href === url);
      const region = link?.position && link.position !== "content" ? link.position : "content";
      entry.regions.set(region, (entry.regions.get(region) || 0) + 1);
      seen.set(url, entry);
    }
  }
  /** @type {Record<string, string>} */
  const names = { nav: "menu", header: "header", footer: "footer", sidebar: "sidebar" };
  return [...seen.values()]
    .filter((entry) => entry.pages >= 3 && entry.pages >= pages.length / 2)
    .map(({ check, pages: count, regions }) => {
      const [top] = [...regions].sort((a, b) => b[1] - a[1]);
      return { check, pages: count, region: names[top[0]] || "" };
    })
    .sort((a, b) => b.pages - a.pages || a.check.url.localeCompare(b.check.url));
}

const HELP_PATH =
  /^\/(?:docs?|documentation|help|help-?cent(?:er|re)|support|kb|knowledge-?base|faqs?|guides?|manual)(?:\/|$)/i;
const HELP_HOST = /^(?:docs|help|support|kb|learn)\./i;
const SIGN_IN_SEGMENT = /\/(?:log-?in|sign-?in|signin|auth|sso|session|users\/sign_in|account\/login)(?:\/|$)/i;

/** @param {string} value @returns {URL | null} */
const parsedUrl = (value) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/** @description Help and docs addresses on the site that end on a sign-in page instead of the help itself, from the pages
 * the crawl opened and the links it checked. AI answers lean on public help docs for "how does it work" and "is it worth
 * it" questions, and crawlers never sign in.
 * @param {import("../types").AuditPage[]} pages @param {string} startUrl
 * @returns {Array<{ url: string, finalUrl: string }>} */
export function helpDocsBehindSignIn(pages = [], startUrl = "") {
  const siteHost = (parsedUrl(startUrl)?.hostname || "").replace(/^www\./, "");
  /** @param {string} host */
  const onSite = (host) => !siteHost || host === siteHost || host.endsWith(`.${siteHost}`);
  /** @type {Map<string, string>} */
  const found = new Map();
  /** @param {string | undefined} from @param {string | undefined} to */
  const consider = (from, to) => {
    const start = parsedUrl(String(from || ""));
    const end = parsedUrl(String(to || ""));
    if (!start || !end || found.has(start.href)) return;
    if (!onSite(start.hostname.replace(/^www\./, ""))) return;
    if (!HELP_PATH.test(start.pathname) && !HELP_HOST.test(start.hostname)) return;
    if (SIGN_IN_SEGMENT.test(start.pathname) || !SIGN_IN_SEGMENT.test(end.pathname)) return;
    found.set(start.href, end.href);
  };
  for (const page of pages) {
    consider(page.url, page.rendered?.finalUrl || page.finalUrl);
    for (const check of page.linkChecks || [])
      if (check.redirected || check.finalUrl) consider(check.url, check.finalUrl);
  }
  return [...found].map(([url, finalUrl]) => ({ url, finalUrl }));
}

/** @param {import("../types").ResourceCheck | null | undefined} check */
export function isSlowResource(check) {
  return !check?.status && /timeout|timed out|aborted/i.test(String(check?.error || ""));
}

/** @description The link facts both the site-wide checks and each page's checks read: whether plain requests were refused, which external checks got no answer, and which internal links count as broken.
 * @param {import("../types").AuditPage[]} pages */
export function siteLinkFacts(pages) {
  const plainRequestsBlocked = pages.some((page) => page.rawUnavailable);
  /** @param {import("../types").ResourceCheck} check */
  const refusedByBotWall = (check) => plainRequestsBlocked && (!check.status || [401, 403].includes(check.status));
  const externalChecks = pages.flatMap((page) => (page.linkChecks || []).filter((check) => check.kind === "external"));
  const externalNoAnswer = externalChecks.filter((check) => !check.status).length;
  const externalUnreachable =
    externalNoAnswer >= EXTERNAL_UNREACHABLE_MIN &&
    externalNoAnswer >= externalChecks.length * EXTERNAL_UNREACHABLE_SHARE;
  const crawledOk = new Set(
    pages
      .filter((page) => Number(page.status) >= 200 && Number(page.status) < 300)
      .flatMap((page) =>
        /** @type {string[]} */ ([page.url, page.finalUrl, page.rendered?.finalUrl].filter(Boolean)).map(crawlKey)
      )
  );
  const challenged = pages.flatMap((page) =>
    (page.linkChecks || []).filter((check) => check.kind === "internal" && isChallenged(check))
  );
  /** @param {import("../types").ResourceCheck} check */
  const isBrokenInternal = (check) =>
    check.kind === "internal" &&
    isBrokenResource(check) &&
    !refusedByBotWall(check) &&
    !isChallenged(check) &&
    !(!check.status && crawledOk.has(crawlKey(check.url))) &&
    !isSlowResource(check) &&
    !isEmailProtectionUrl(check.url);
  return {
    plainRequestsBlocked,
    refusedByBotWall,
    externalChecks,
    externalNoAnswer,
    externalUnreachable,
    crawledOk,
    challenged,
    isBrokenInternal
  };
}

/** @description The site-wide link findings that come before any page finding: slow internal links, bot challenges, a broken link repeated across the site and broken shared assets. Returns the URLs of the site-wide broken links, so each page leaves them out.
 * @param {{ pages: import("../types").AuditPage[], startUrl: string }} context
 * @param {ReturnType<typeof siteLinkFacts>} facts
 * @param {(finding: import("../types").AuditFinding) => void} add */
export function siteLinkFindings(
  { pages, startUrl },
  { plainRequestsBlocked, crawledOk, challenged, isBrokenInternal },
  add
) {
  const slowLinks = [
    ...new Set(
      pages.flatMap((page) =>
        (page.linkChecks || [])
          .filter((check) => check.kind === "internal" && isSlowResource(check) && !crawledOk.has(crawlKey(check.url)))
          .map((check) => formatResourceUrl(check.url))
      )
    )
  ];
  if (slowLinks.length && !plainRequestsBlocked)
    add({
      type: "issue",
      severity: "warning",
      title: "Some internal pages took too long to respond",
      why: `These links gave no response within ${RESOURCE_LIMITS.timeoutMs / 1000} s. They may work for a patient visitor, but slow pages waste crawl budget and many people leave before they load.`,
      evidence: `${slowLinks.length} URL${slowLinks.length === 1 ? "" : "s"}, including ${slowLinks.slice(0, 3).join(", ")}.`,
      fix: "Open each URL and time it. Cache it, speed up the database or search query behind it, or stop linking to it if it's an internal search or filter page.",
      acceptance: "Each URL starts responding within 2 seconds.",
      source: "https://developers.google.com/search/docs/crawling-indexing/large-site-managing-crawl-budget",
      confidence: "needs-review",
      effort: "30-90 min",
      workType: "technical"
    });
  if (challenged.length && !plainRequestsBlocked) {
    const urls = [...new Set(challenged.map((check) => formatResourceUrl(check.url)))];
    add({
      type: "issue",
      severity: "notice",
      title: "A bot challenge stopped some of our link checks",
      why: "Your CDN or firewall answered some requests with a challenge page instead of the page itself. Those links weren't checked, and search and AI crawlers that hit the same rule can be blocked too.",
      evidence: `${urls.length} URL${urls.length === 1 ? "" : "s"} challenged, including ${urls.slice(0, 3).join(", ")}.`,
      fix: "Check the firewall, rate-limit or bot rules that match these paths, and make sure verified search and AI crawlers are allowed through. Also allow user agents containing SEOFixKit so these links can be checked; the linked guide has a Cloudflare rule.",
      source: DOCS.ourCrawler,
      confidence: "needs-review",
      effort: "15-30 min",
      workType: "technical"
    });
  }
  const helpBehindSignIn = helpDocsBehindSignIn(pages, startUrl);
  if (helpBehindSignIn.length && !plainRequestsBlocked)
    add({
      type: "issue",
      severity: "warning",
      title: "Help docs send visitors to a sign-in page",
      why: "Buyers and AI answers lean on public help docs to learn how a product works and whether it's worth it. Search and AI crawlers never sign in, so docs behind a login can't be read, cited or found, and a buyer who isn't a customer yet hits a wall.",
      evidence: helpBehindSignIn
        .slice(0, 5)
        .map(({ url, finalUrl }) => `${formatResourceUrl(url)} ends on ${formatResourceUrl(finalUrl)}`)
        .join("; "),
      fix: "Make the help articles that explain what the product does, how it works, setup and pricing public. Keep only account-specific pages behind the login, and link to the public docs from the sign-in page.",
      acceptance: "Each listed address opens its help page without signing in.",
      source: "https://developers.google.com/search/docs/crawling-indexing/googlebot",
      confidence: "needs-review",
      effort: "1-3 h",
      workType: "content"
    });
  const sitewideBroken = sitewideBrokenLinks(
    pages.filter((page) => !isPrivateSignInPage(page)),
    isBrokenInternal
  );
  if (sitewideBroken.length)
    add({
      type: "issue",
      severity: "critical",
      title: "Broken link repeated across the site",
      why: "The same dead link sits on most pages, which usually means it lives in the menu, header, footer or a shared sidebar. Every visitor can hit it, and crawlers meet it on every page. One change to the shared template fixes it everywhere.",
      evidence: sitewideBroken
        .slice(0, 5)
        .map(
          ({ check, pages: count, region }) =>
            `${formatResourceUrl(check.url)} returned ${check.status || resourceErrorText(check.error)} on ${count} ${forCount(count, "page", "pages")}${region ? ` (in the ${region})` : ""}`
        )
        .join("; "),
      fix: "Fix the link once in the shared menu, footer or sidebar template: point it at a page that loads, add a redirect, or remove it.",
      acceptance: "None of the listed links appears broken on any page in the next audit.",
      source: DOCS.linkBestPractices,
      effort: "15-30 min",
      workType: "code"
    });
  const sitewideBrokenUrls = new Set(sitewideBroken.map(({ check }) => check.url));
  const brokenAssets = brokenAssetGroups(pages, startUrl);
  if (brokenAssets.length) {
    const ownFile = brokenAssets.some((asset) => asset.sameSite);
    add({
      type: "issue",
      severity: ownFile ? "critical" : "warning",
      title: "JavaScript or CSS files fail to load",
      why: "When a script or stylesheet returns an error, browsers and Google's renderer get a half-built page: missing styles, menus or content that the script was meant to add, and layout that jumps. A JavaScript error check doesn't catch it, because a file that never loads never throws.",
      evidence: brokenAssets
        .slice(0, 5)
        .map(
          (asset) =>
            `${formatResourceUrl(asset.url)} (${asset.type === "stylesheet" ? "CSS" : "JavaScript"}) returned ${asset.status} on ${asset.pages} page${asset.pages === 1 ? "" : "s"}`
        )
        .join("; "),
      fix: "Restore each file at its address, update the theme or template to point at the file's new name, or remove the tag if the file is no longer needed. Clear the CDN cache after a theme or build change.",
      acceptance: "Every script and stylesheet the pages load returns 200 in the next audit.",
      source: DOCS.javascript,
      effort: "15-45 min",
      workType: "code"
    });
  }
  return sitewideBrokenUrls;
}
