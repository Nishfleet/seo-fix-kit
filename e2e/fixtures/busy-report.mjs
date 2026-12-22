import { scoreFindings } from "../../shared/fix-patterns.js";
import { projectedScore, withScoreGains } from "../../shared/audit-engine.js";

const ORIGIN = "https://fernway-supply.example";

const SECTIONS = [
  ["", 1],
  ["/products", 520],
  ["/blog", 300],
  ["/guides", 291],
  ["/collections", 96],
  ["/pages", 40]
];

const WORDS = ["oak", "ash", "walnut", "birch", "maple", "cedar", "pine", "elm", "teak", "beech"];
const KINDS = ["shelf", "bench", "stool", "table", "rack", "crate", "board", "chest"];

function slug(index) {
  return `${WORDS[index % WORDS.length]}-${KINDS[Math.floor(index / WORDS.length) % KINDS.length]}-${index + 1}`;
}

function buildPages() {
  const pages = [];
  for (const [section, count] of SECTIONS) {
    for (let index = 0; index < count; index += 1) {
      pages.push(section ? `${ORIGIN}${section}/${slug(index)}` : `${ORIGIN}/`);
    }
  }
  return pages;
}

const PRODUCT_SCHEMA = `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "{{ product.title }}",
  "image": "{{ product.featured_image | image_url }}",
  "description": "{{ product.description | strip_html | escape }}",
  "sku": "{{ product.selected_or_first_available_variant.sku }}",
  "brand": { "@type": "Brand", "name": "Fernway Supply" },
  "offers": {
    "@type": "Offer",
    "url": "{{ shop.url }}{{ product.url }}",
    "priceCurrency": "{{ cart.currency.iso_code }}",
    "price": "{{ product.price | money_without_currency }}",
    "availability": "https://schema.org/{% if product.available %}InStock{% else %}OutOfStock{% endif %}",
    "itemCondition": "https://schema.org/NewCondition"
  }
}
</script>`;

const PATTERNS = [
  {
    title: "Product schema has no price",
    severity: "warning",
    pages: (urls) => urls.filter((url) => url.includes("/products/")).slice(0, 412),
    why: "Without a price, Google can't show the product's price or availability in search.",
    fix: "Add an Offer with price and currency to the product template's JSON-LD.",
    snippet: PRODUCT_SCHEMA,
    workType: "structured data",
    effort: "30-60 min"
  },
  {
    title: "Canonical tag points to the staging site",
    severity: "critical",
    pages: (urls) => urls.filter((url) => url.includes("/collections/")).slice(0, 2),
    why: "Search engines follow the canonical and may index the staging site instead of these pages.",
    fix: "Point the canonical at the live URL of each page.",
    snippet: '<link rel="canonical" href="{{ canonical_url }}" />',
    workType: "indexing",
    effort: "15-30 min"
  },
  {
    title: "Hero image is lazy-loaded, so it paints late",
    severity: "warning",
    pages: (urls) => urls.filter((url) => url.includes("/guides/")).slice(0, 1),
    why: "The largest image waits for the browser to scroll-check it, which slows the main paint.",
    fix: 'Remove loading="lazy" from the first image and give it fetchpriority="high".',
    snippet: '<img src="{{ hero }}" fetchpriority="high" width="1600" height="900" alt="{{ hero_alt }}">',
    workType: "speed",
    effort: "15 min"
  },
  {
    title: "Blog posts marked noindex by mistake",
    severity: "warning",
    pages: (urls) => urls.filter((url) => url.includes("/blog/")).slice(0, 1),
    why: "These posts are asking search engines to leave them out of results.",
    fix: "Remove the noindex robots tag from these posts.",
    workType: "indexing",
    effort: "5 min"
  },
  {
    title: "Breadcrumb schema is invalid",
    severity: "notice",
    pages: (urls) => urls.filter((url) => url.includes("/blog/")).slice(0, 286),
    why: "Google ignores breadcrumbs it can't read, so the search result shows a bare URL.",
    fix: "Give each ListItem a position, a name and an item URL.",
    workType: "structured data",
    effort: "20 min"
  },
  {
    title: "Two or more pages share a title",
    severity: "notice",
    pages: (urls) => urls.filter((url) => url.includes("/guides/")).slice(100, 146),
    why: "Pages with the same title compete with each other and are hard to tell apart in results.",
    fix: "Write a distinct title for each page.",
    workType: "content",
    effort: "5 min a page"
  },
  {
    title: "Images have no width and height",
    severity: "notice",
    pages: (urls) => urls.filter((url) => url.includes("/products/")).slice(100, 411),
    why: "The page jumps as images load, which hurts layout stability.",
    fix: "Set width and height on every img tag.",
    workType: "speed",
    effort: "15 min"
  },
  {
    title: "Missing meta description",
    severity: "notice",
    pages: (urls) => urls.filter((url) => url.includes("/pages/")).slice(0, 30),
    why: "A useful description can influence the snippet shown in search.",
    fix: "Add a concise page-specific meta description.",
    workType: "content",
    effort: "5 min a page"
  }
];

const pathOf = (url) => new URL(url).pathname;

/** @param {{ drop?: Record<string, number> }} [options] fewer affected pages per problem title */
export function buildBusyReport({ drop = {} } = {}) {
  const urls = buildPages();
  const findings = [];
  const plan = [];
  for (const pattern of PATTERNS) {
    const pages = pattern.pages(urls).slice(drop[pattern.title] || 0);
    pages.forEach((url, index) => {
      const path = pathOf(url);
      findings.push({
        id: `busy-${findings.length + 1}`,
        confidence: "verified",
        pageUrl: url,
        finalUrl: url,
        pageLabel: path === "/" ? "home" : path,
        type: "issue",
        severity: pattern.severity,
        title: `${pattern.title} on ${path === "/" ? "home" : path}`,
        why: pattern.why,
        evidence: `Seen on ${path}.`,
        fix: pattern.fix,
        ...(pattern.snippet ? { snippet: pattern.snippet } : {})
      });
      if (index === 0)
        plan.push({
          severity: pattern.severity,
          title: findings[findings.length - 1].title,
          pageUrl: url,
          proof: `Seen on ${pages.length} pages.`,
          fix: pattern.fix,
          confidence: "verified",
          ...(pattern.snippet ? { snippet: pattern.snippet } : {}),
          estimatedEffort: pattern.effort,
          workType: pattern.workType
        });
    });
  }
  const score = scoreFindings(findings);
  const ranked = withScoreGains(plan, findings, score)
    .sort((a, b) => (b.scoreGain || 0) - (a.scoreGain || 0))
    .map((item, index) => ({ ...item, priority: index + 1 }));
  const byPage = new Map();
  for (const finding of findings) {
    const list = byPage.get(finding.pageUrl) || [];
    list.push(finding);
    byPage.set(finding.pageUrl, list);
  }
  const redirected = new Set(urls.filter((url) => url.includes("/collections/")).slice(90, 96));
  const pageSummaries = urls.map((url, index) => {
    const own = byPage.get(url) || [];
    const count = (severity) => own.filter((finding) => finding.severity === severity).length;
    return {
      url,
      path: pathOf(url) === "/" ? "home" : pathOf(url),
      status: redirected.has(url) ? 301 : 200,
      finalUrl: url,
      score: scoreFindings(own),
      critical: count("critical"),
      warnings: count("warning"),
      notices: count("notice"),
      guards: 0,
      title: `Fernway Supply ${index + 1}`,
      h1: `Fernway Supply ${index + 1}`,
      wordCount: 400 + ((index * 37) % 900),
      internalLinks: 20 + (index % 30),
      brokenLinks: 0,
      brokenImages: 0,
      loadDurationMs: 700 + ((index * 53) % 1400),
      loadSettled: true,
      schemaTypes: url.includes("/products/") ? ["Product"] : []
    };
  });
  return {
    url: `${ORIGIN}/`,
    origin: ORIGIN,
    score,
    projectedScore: projectedScore(ranked, findings, score),
    findings,
    repairPlan: ranked,
    pageSummaries,
    summary: {
      pagesScanned: urls.length,
      maxPages: 2000,
      crawlLimitHit: false,
      guardedFalsePositives: 0,
      critical: findings.filter((finding) => finding.severity === "critical").length,
      warnings: findings.filter((finding) => finding.severity === "warning").length,
      notices: findings.filter((finding) => finding.severity === "notice").length,
      totalFindings: findings.length
    }
  };
}
