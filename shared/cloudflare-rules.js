const LIST = 4;
const PROTECTED_LINK = /\/cdn-cgi\/l\/email-protection/gi;
const PROTECTED_SPAN = /\bdata-cfemail=["'][0-9a-f]+["']/gi;
const PLACEHOLDER = /\[email(?:&#160;|&nbsp;|\s)+protected\]/gi;

/** @param {string} source
 * @param {RegExp} pattern */
const count = (source, pattern) => (source.match(pattern) || []).length;

export function emailProtectionFacts(html = "") {
  const source = String(html).slice(0, 1_500_000);
  return {
    links: count(source, PROTECTED_LINK),
    hidden: count(source, PROTECTED_SPAN) + count(source, PLACEHOLDER)
  };
}

/** @param {unknown} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string[]} items */
const listed = (items) =>
  items.length > LIST ? `${items.slice(0, LIST).join("; ")} and ${items.length - LIST} more` : items.join("; ");

/** @param {unknown} [value] */
export function isEmailProtectionUrl(value = "") {
  return /\/cdn-cgi\/l\/email-protection(?:$|[?#/])/i.test(pathOf(value));
}

/** @param {{ pages?: import("./audit/types").AuditPage[] }} [context] */
export function emailObfuscationFindings({ pages = [] } = {}) {
  const hit = pages.filter((page) => {
    const facts = page.static?.hygiene?.emailProtection;
    return page.isHtml !== false && facts && (facts.links || facts.hidden);
  });
  if (!hit.length) return [];
  const links = hit.reduce((sum, page) => sum + (page.static?.hygiene?.emailProtection?.links || 0), 0);
  return [
    {
      type: "issue",
      severity: "notice",
      title: "Cloudflare hides your email address from crawlers and AI agents",
      why: "Cloudflare's Email Address Obfuscation swaps every address for “[email protected]” and a /cdn-cgi/l/email-protection link, then rebuilds it with JavaScript. Search engines, AI answer engines and AI agents that read the raw page see no address, so they can't show it or use it to contact you, and site crawlers report the links as broken.",
      evidence: `${hit.length} page${hit.length === 1 ? "" : "s"} with hidden addresses${links ? ` and ${links} email-protection link${links === 1 ? "" : "s"}` : ""}: ${listed(hit.map((page) => pathOf(page.finalUrl || page.url)))}.`,
      fix: "If spam isn't a worry, turn the feature off in Cloudflare under Scrape Shield, Email Address Obfuscation, or add a Configuration Rule that disables it on your contact pages. To keep it, publish a contact form or a mailto link on one page you exclude, and add “Disallow: /cdn-cgi/l/” to robots.txt so crawlers skip the protection links.",
      acceptance:
        "The raw HTML of each listed page shows the real address in a mailto: link, with no data-cfemail attribute and no /cdn-cgi/l/email-protection link.",
      source: "https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/",
      confidence: "verified",
      effort: "5-15 min",
      workType: "technical"
    }
  ];
}
