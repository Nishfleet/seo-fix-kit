import { hasNoindex } from "./robots-directives.js";

/** @typedef {import("./audit/types").AddressedPage} AddressedPage */
/** @typedef {import("./audit/types").StaticPageFacts} StaticPageFacts */
/** @typedef {{ url: string, desktop?: StaticPageFacts, mobile?: StaticPageFacts }} ParitySampleResult */

export const PARITY_AGENTS = {
  desktop:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  mobile:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
};
export const PARITY_SAMPLE = 3;

/** @param {string} url */
const pathOf = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};

/** @param {AddressedPage[]} [pages] */
export function paritySample(pages = []) {
  const ok = pages.filter((page) => page.isHtml !== false && Number(page.status) >= 200 && Number(page.status) < 300);
  const [home, ...rest] = ok;
  const top = rest.sort((a, b) => (b.linkScore || 0) - (a.linkScore || 0));
  return [home, ...top]
    .filter(Boolean)
    .slice(0, PARITY_SAMPLE)
    .map((page) => page.finalUrl || page.url);
}

/** @param {StaticPageFacts} [desktop] @param {StaticPageFacts} [mobile] */
export function parityDifferences(desktop = {}, mobile = {}) {
  const gaps = [];
  const words = [desktop.wordCount || 0, mobile.wordCount || 0];
  if (words[0] >= 100 && words[1] < words[0] * 0.7)
    gaps.push(`mobile has ${words[1]} words against ${words[0]} on desktop`);
  const links = [desktop.internalLinks?.length || 0, mobile.internalLinks?.length || 0];
  if (links[0] >= 10 && links[1] < links[0] * 0.7)
    gaps.push(`mobile has ${links[1]} internal links against ${links[0]} on desktop`);
  if ((desktop.title || "") !== (mobile.title || "")) gaps.push("the titles differ");
  if ((desktop.canonical || "") !== (mobile.canonical || "")) gaps.push("the canonical tags differ");
  if (hasNoindex(mobile.robots) && !hasNoindex(desktop.robots)) gaps.push("mobile is noindexed and desktop isn't");
  const missingSchema = [...new Set(desktop.schemaTypes || [])].filter(
    (type) => type !== "invalid-json" && !(mobile.schemaTypes || []).includes(type)
  );
  if (missingSchema.length) gaps.push(`mobile lacks ${missingSchema.join(", ")} schema`);
  if (desktop.viewport && !mobile.viewport) gaps.push("mobile has no viewport tag");
  return gaps;
}

/** @param {ParitySampleResult[]} [samples] */
export function parityFindings(samples = []) {
  const differing = samples
    .map((sample) => ({ url: sample.url, gaps: parityDifferences(sample.desktop, sample.mobile) }))
    .filter((sample) => sample.gaps.length);
  if (!differing.length) return [];
  return [
    {
      type: "issue",
      severity: "warning",
      title: "Mobile visitors get different content than desktop",
      why: "Google indexes the mobile version of every page. Content, links, tags or schema missing on mobile don't count in search, even if desktop has them.",
      evidence: `${differing
        .map((sample) => `${pathOf(sample.url)}: ${sample.gaps.join("; ")}`)
        .join(". ")}. Checked by fetching each page as a phone and as a desktop browser.`,
      fix: "Serve the same main content, links, title, canonical and structured data to phones. Use responsive design rather than a separate mobile version.",
      confidence: "verified",
      effort: "30-90 min",
      source: "https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing"
    }
  ];
}
