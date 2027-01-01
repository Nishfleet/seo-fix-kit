import { contentSignalGroups, rslLicenseOf } from "./robots-access.js";
import { pathAndQuery as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {import("./audit/types").FetchedText} FetchedText */
/** @typedef {ReturnType<typeof import("./audit/pagespeed.js").agenticBrowsingOf>} AgenticBrowsing */
/** @typedef {import("./robots-access.js").ContentSignal} ContentSignal */
/** @typedef {ReturnType<typeof historyFacts>} HistoryFacts */

const LIST = 4;
/** @type {Record<string, string>} */
const CURRENCY = {
  GB: "GBP",
  US: "USD",
  CA: "CAD",
  AU: "AUD",
  NZ: "NZD",
  CH: "CHF",
  LI: "CHF",
  JP: "JPY",
  IN: "INR",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  PL: "PLN",
  CZ: "CZK",
  HU: "HUF",
  RO: "RON",
  BR: "BRL",
  MX: "MXN",
  ZA: "ZAR",
  SG: "SGD",
  HK: "HKD",
  KR: "KRW",
  CN: "CNY",
  AE: "AED",
  SA: "SAR",
  TR: "TRY",
  IL: "ILS",
  IS: "ISK"
};
for (const region of "AT BE BG HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES".split(" "))
  CURRENCY[region] = "EUR";

/** @param {string[]} items
 * @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");
/** @param {string | undefined} value */
const keyOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return String(value || "").toLowerCase();
  }
};

const POP_HANDLER = /addEventListener\s*\(\s*["']popstate["']|onpopstate\s*=/g;
const HISTORY_PUSH =
  /history\s*\.\s*pushState|location\s*\.\s*(?:href\s*=|replace\s*\(|assign\s*\()|window\s*\.\s*location\s*=/;

/** @param {string} source */
function popstateBodies(source) {
  const bodies = [];
  for (const match of source.matchAll(POP_HANDLER)) {
    const head = source.slice(match.index, match.index + 200);
    const arrow = /=>\s*(?!\{)[^;\n]{1,300}/.exec(head);
    const brace = head.indexOf("{");
    if (arrow && (brace < 0 || arrow.index < brace)) {
      bodies.push(arrow[0]);
      continue;
    }
    const open = source.indexOf("{", match.index);
    if (open < 0 || open - match.index > 200) continue;
    let depth = 0;
    let end = open;
    for (; end < source.length && end - open < 4000; end += 1) {
      if (source[end] === "{") depth += 1;
      else if (source[end] === "}" && --depth === 0) break;
    }
    bodies.push(source.slice(open, end + 1));
  }
  return bodies;
}

export function historyFacts(html = "") {
  const scripts = [...String(html).matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((match) =>
    match[1].slice(0, 200_000)
  );
  const trap = scripts.some((source) => popstateBodies(source).some((body) => HISTORY_PUSH.test(body)));
  const stacked = scripts.some(
    (source) =>
      /(?:history\s*\.\s*pushState\s*\([^)]*\)\s*;?\s*){3}/.test(source) ||
      /for\s*\([^)]*\)\s*\{?[^}]{0,200}history\s*\.\s*pushState/.test(source)
  );
  return { backTrap: trap, stackedHistory: stacked };
}

/** @param {AuditPage} page */
const wordsOf = (page) => Number(page.rendered?.wordCount || page.static?.wordCount || 0);
/** @param {AuditPage} page */
const sectionsOf = (page) =>
  (page.rendered?.headings || page.static?.headings || []).filter((heading) => /^h[23]$/i.test(String(heading.level)))
    .length;
/** @param {string} [code] */
const regionOf = (code = "") => String(code).split(/[-_]/)[1]?.toUpperCase() || "";

/** @param {{ pages?: AuditPage[], robots?: FetchedText | null, performance?: { status?: string, agenticBrowsing?: AgenticBrowsing } | null, rslProbe?: FetchedText | null }} [input] */
export function skillpackFindings({ pages = [], robots = null, performance = null, rslProbe = null } = {}) {
  /** @type {AuditFinding[]} */
  const findings = [];
  const html = pages.filter(
    (page) =>
      page.isHtml !== false && /** @type {number} */ (page.status) >= 200 && /** @type {number} */ (page.status) < 300
  );

  const agentic = performance?.agenticBrowsing;
  if (agentic?.total && agentic.passed < agentic.total) {
    const failed = agentic.audits.filter((audit) => audit.result === "fail");
    findings.push({
      type: "issue",
      severity: "notice",
      title: `Lighthouse Agentic Browsing: ${agentic.passed}/${agentic.total} ${forCount(agentic.total, "check passes", "checks pass")}`,
      why: "Lighthouse's Agentic Browsing category tests how well a browser agent can read and act on the page: a clean accessibility tree, stable layout, llms.txt and WebMCP tools. It scores pass or fail per check, not a 0 to 100 number.",
      evidence: `Failed on the homepage: ${listed(failed.map((audit) => audit.title))}.`,
      fix: "Open the page in PageSpeed Insights or Lighthouse, expand Agentic Browsing and fix each failed check. Most are fixed by giving controls accessible names, reserving space for late content and publishing llms.txt.",
      acceptance: `Lighthouse shows ${agentic.total}/${agentic.total} in Agentic Browsing.`,
      source: "https://developer.chrome.com/docs/lighthouse/agentic-browsing/scoring",
      confidence: "verified",
      effort: "30-90 min",
      workType: "technical"
    });
  }

  const body = robots?.ok && typeof robots.body === "string" ? robots.body : "";
  const groups = contentSignalGroups(body);
  if (groups.some((group) => group.signal)) {
    const missing = groups.filter((group) => !group.signal);
    /** @param {ContentSignal} signal */
    const describe = (signal) =>
      /** @type {(keyof ContentSignal)[]} */ (["search", "ai-input", "ai-train"])
        .filter((key) => key in signal)
        .map(
          (key) =>
            `${key === "ai-input" ? "user-triggered AI" : key === "ai-train" ? "training" : "search"} ${signal[key] ? "yes" : "no"}`
        )
        .join(", ");
    if (missing.length)
      findings.push({
        type: "issue",
        severity: "notice",
        title: "Some robots.txt groups have no Content-Signal",
        why: "A crawler reads only the robots.txt group that names it most specifically. A Content-Signal line under User-agent: * doesn't reach a crawler that has its own group, so that crawler sees no preference for search, AI answers or AI training.",
        evidence: `Declared: ${listed(groups.filter((group) => group.signal).map((group) => `${group.agents.join(", ")} (${describe(/** @type {ContentSignal} */ (group.signal))})`))}. Missing in: ${listed(missing.map((group) => group.agents.join(", ")))}.`,
        fix: "Repeat your Content-Signal line in every User-agent group, setting search, ai-input (user-triggered AI fetches) and ai-train separately, for example Content-Signal: search=yes, ai-input=yes, ai-train=no.",
        acceptance: "Every User-agent group in robots.txt carries a Content-Signal line.",
        source: "https://contentsignals.org/",
        confidence: "verified",
        effort: "5-15 min",
        workType: "config"
      });
  }

  const licenses = rslLicenseOf(body);
  if (licenses.length) {
    const fetched = rslProbe?.status === 200 && /<rsl\b|<license\b/i.test(String(rslProbe.body || "").slice(0, 20_000));
    findings.push({
      type: "issue",
      severity: fetched ? "info" : "notice",
      title: fetched
        ? "robots.txt declares an RSL content licence"
        : "The RSL licence file in robots.txt can't be read",
      why: "Really Simple Licensing (RSL) lets AI companies find the terms for using your content from a License: line in robots.txt. It only works if the licence file it points to loads and is valid RSL XML. AI companies already pay this way: since November 2026 Yahoo Scout licenses content through the Internet Licensing Collective (formerly the RSL Collective), which pays its publisher members.",
      evidence: `License: ${licenses.join(", ")}${rslProbe ? ` returned ${rslProbe.status || "no response"}${fetched ? " with RSL XML" : ""}` : ""}.`,
      fix: fetched
        ? "No change needed. Keep the licence file up to date when your terms change."
        : "Publish the licence file at that URL as RSL XML (an <rsl> document with your licence terms), or fix the License: URL.",
      acceptance: "The License: URL in robots.txt returns RSL XML.",
      source: "https://rslstandard.org/",
      confidence: "verified",
      effort: "15-45 min",
      workType: "config"
    });
  }

  const hijack = /** @type {(AuditPage & { static: { hygiene: { history: HistoryFacts } } })[]} */ (
    html.filter((page) => page.static?.hygiene?.history?.backTrap || page.static?.hygiene?.history?.stackedHistory)
  );
  if (hijack.length)
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Scripts may hijack the back button",
      why: "Google's spam policies count back-button hijacking as a deceptive practice: adding fake history entries or catching the back button to keep visitors on the page or send them to ads. It can lead to a manual action, and visitors hate it.",
      evidence: `${listed(hijack.map((page) => `${pathOf(page.finalUrl || page.url)} (${page.static.hygiene.history.backTrap ? "redirects or re-pushes history on popstate" : "pushes several history entries on load"})`))}.`,
      fix: "Remove scripts that call history.pushState on load or on popstate to trap the visitor, including exit-intent and ad scripts that do it. Only push history entries when the visitor actually moves to new content.",
      acceptance: "Pressing back once on each listed page returns to the previous site or search result.",
      source: "https://developers.google.com/search/docs/essentials/spam-policies",
      confidence: "needs-review",
      effort: "15-45 min",
      workType: "technical"
    });

  const mismatched = /** @type {string[]} */ (
    html
      .map((page) => {
        const url = page.finalUrl || page.url;
        const own = (page.static?.hreflangs || []).find((item) => keyOf(item.href) === keyOf(url));
        const region = regionOf(own?.hreflang || (page.static?.hreflangs?.length ? page.static?.lang : ""));
        const expected = CURRENCY[region];
        const currencies = [
          ...new Set((page.storeFacts?.products || []).map((product) => product.currency).filter(Boolean))
        ];
        return expected && currencies.length && !currencies.includes(expected)
          ? `${pathOf(url)} (${own?.hreflang || page.static?.lang}: prices in ${currencies.join(", ")}, expected ${expected})`
          : null;
      })
      .filter(Boolean)
  );
  if (mismatched.length)
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Prices are in the wrong currency for the page's country",
      why: "Each hreflang URL tells Google which country the page is for. When its prices are in another currency, Google Shopping and Merchant Center can disapprove the offers, and visitors bounce when they see a price they can't pay in.",
      evidence: `${listed(mismatched)}.`,
      fix: "Show and mark up prices in the local currency on each country URL, or change the hreflang region to match the currency you actually sell in.",
      acceptance: "Each country URL's priceCurrency matches the currency of its hreflang region.",
      source: "https://support.google.com/merchants/answer/6324371",
      confidence: "needs-review",
      effort: "1-3 hours",
      workType: "technical"
    });

  const byKey = new Map(html.map((page) => [keyOf(page.finalUrl || page.url), page]));
  const seen = new Set();
  const gaps = [];
  for (const page of html) {
    const cluster = [page];
    for (const alt of page.static?.hreflangs || []) {
      const other = byKey.get(keyOf(alt.href));
      if (other && !cluster.includes(other)) cluster.push(other);
    }
    if (cluster.length < 2) continue;
    const id = cluster
      .map((item) => keyOf(item.finalUrl || item.url))
      .sort()
      .join("|");
    if (seen.has(id)) continue;
    seen.add(id);
    const fullest = cluster.reduce((best, item) => (wordsOf(item) > wordsOf(best) ? item : best));
    const top = wordsOf(fullest);
    const topSections = sectionsOf(fullest);
    for (const item of cluster) {
      if (item === fullest) continue;
      const thinWords = top >= 300 && wordsOf(item) < top * 0.5;
      const fewSections = topSections >= 4 && sectionsOf(item) < topSections * 0.5;
      if (thinWords || fewSections)
        gaps.push(
          `${pathOf(item.finalUrl || item.url)} has ${wordsOf(item)} ${forCount(wordsOf(item), "word", "words")} and ${sectionsOf(item)} ${forCount(sectionsOf(item), "section", "sections")} vs ${top} and ${topSections} on ${pathOf(fullest.finalUrl || fullest.url)}`
        );
    }
  }
  if (gaps.length)
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Language versions leave out much of the content",
      why: "Hreflang alternates should be the same page in another language. When one version has half the text or skips sections, visitors in that market get less, and Google may treat the thin version as low quality or not worth showing.",
      evidence: `${listed(gaps)}.`,
      fix: "Translate the missing sections, or point hreflang only at versions that cover the same content.",
      acceptance: "Each language version has at least half the words and sections of the fullest version.",
      source: "https://developers.google.com/search/docs/specialty/international/localized-versions",
      confidence: "needs-review",
      effort: "1-3 hours",
      workType: "content"
    });
  return findings;
}
