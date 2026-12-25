/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {ReturnType<typeof presenceFacts>} PresenceFacts */
/** @typedef {import("./audit/types").AdDensity} AdDensity */

const LIST = 4;

const VERIFY_TAGS = {
  Yandex: {
    meta: "yandex-verification",
    languages: ["ru", "kk", "be", "uz"],
    docs: "https://yandex.com/support/webmaster/service/rights.html"
  },
  Baidu: { meta: "baidu-site-verification", languages: ["zh"], docs: "https://ziyuan.baidu.com/" },
  Naver: { meta: "naver-site-verification", languages: ["ko"], docs: "https://searchadvisor.naver.com/" },
  Seznam: {
    meta: "seznam-wmt",
    languages: ["cs"],
    docs: "https://napoveda.seznam.cz/en/search/seznam-webmaster-tools/"
  }
};
const PRO_TYPES =
  /^(?:LegalService|Attorney|Notary|FinancialService|AccountingService|InsuranceAgency|BankOrCreditUnion|AutoInsurance)$/i;
const PERSON_TYPES = /^(?:Person|Attorney)$/i;

/** @param {string | undefined} value */
const pathOf = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};
/** @param {string[]} items
 * @param {number} [limit] */
const listed = (items, limit = LIST) =>
  items.length > limit ? `${items.slice(0, limit).join("; ")} and ${items.length - limit} more` : items.join("; ");
/** @param {unknown} value
 * @returns {unknown[]} */
const asList = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);
/** @param {Record<string, unknown> | null | undefined} node */
const typesOf = (node) => asList(node?.["@type"]).map((type) => String(type).replace(/^https?:\/\/schema\.org\//i, ""));
/** @param {string} html */
function metaTags(html) {
  /** @type {Map<string, string>} */
  const tags = new Map();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    /** @param {string} name */
    const attr = (name) =>
      match[0]
        .match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))
        ?.slice(1)
        .find((value) => value !== undefined);
    const key = (attr("property") ?? attr("name") ?? "").toLowerCase();
    const content = attr("content");
    if (key && content !== undefined && !tags.has(key)) tags.set(key, content);
  }
  return tags;
}

/** @param {string} html */
function schemaFacts(html) {
  /** @type {{ types: Set<string>, people: { name: string, attorney: boolean, credential: boolean, memberOf: boolean, knowsAbout: boolean }[], productOffer: boolean }} */
  const result = { types: new Set(), people: [], productOffer: false };
  /** @param {unknown} input parsed JSON-LD
   * @param {number} [depth] */
  const visit = (input, depth = 0) => {
    const node = /** @type {Record<string, unknown>} */ (input);
    if (depth > 8 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((item) => visit(item, depth + 1));
    const types = typesOf(node);
    types.forEach((type) => result.types.add(type));
    if (types.some((type) => /^Product$/i.test(type)) && node.offers) result.productOffer = true;
    if (types.some((type) => PERSON_TYPES.test(type)) && result.people.length < 10)
      result.people.push({
        name: String(node.name || "").slice(0, 60),
        attorney:
          types.some((type) => /^Attorney$/i.test(type)) ||
          /attorney|lawyer|solicitor|advis|planner|accountant|cpa\b/i.test(String(node.jobTitle || "")),
        credential: Boolean(node.hasCredential),
        memberOf: Boolean(node.memberOf),
        knowsAbout: Boolean(node.knowsAbout)
      });
    for (const [key, value] of Object.entries(node)) if (key !== "@context") visit(value, depth + 1);
  };
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(match[1]));
    } catch {
      continue;
    }
  }
  return result;
}

export function presenceFacts(html = "") {
  const source = String(html).slice(0, 1_500_000);
  const schema = schemaFacts(source);
  const meta = metaTags(source);
  /** @param {string} name */
  const metaContent = (name) => (meta.has(name) ? meta.get(name) : null);
  const ogType = (metaContent("og:type") || "").toLowerCase();
  return {
    verification: Object.entries(VERIFY_TAGS)
      .filter(([, tag]) => metaContent(tag.meta) !== null)
      .map(([engine]) => engine),
    pinterest: /p:domain_verify|pinit(?:_main)?\.js|assets\.pinterest\.com|pinterest\.[a-z.]+\/(?!pin\/create)/i.test(
      source
    ),
    pins: {
      ogType,
      title: Boolean(metaContent("og:title")),
      description: Boolean(metaContent("og:description")),
      price: Boolean(metaContent("product:price:amount") || metaContent("og:price:amount")),
      currency: Boolean(metaContent("product:price:currency") || metaContent("og:price:currency")),
      published: Boolean(metaContent("article:published_time")),
      product: schema.types.has("Product"),
      productOffer: schema.productOffer
    },
    googlePodcasts: [
      ...new Set(
        [...source.matchAll(/<a\b[^>]*href=["']((?:https?:)?\/\/podcasts\.google\.com[^"']*)["']/gi)].map((match) =>
          match[1].slice(0, 120)
        )
      )
    ].slice(0, 5),
    pro: [...schema.types].filter((type) => PRO_TYPES.test(type)).slice(0, 3),
    people: schema.people
  };
}

/** @param {AuditPage} page */
const factsOf = (page) => page.static?.hygiene?.presence || null;

/** @param {{ pages?: AuditPage[] }} [input] */
export function presenceFindings({ pages = [] } = {}) {
  /** @type {AuditFinding[]} */
  const findings = [];
  const rows = pages
    .filter((page) => page.isHtml !== false && factsOf(page))
    .map((page) => ({
      page,
      facts: /** @type {PresenceFacts} */ (factsOf(page)),
      label: pathOf(page.finalUrl || page.url)
    }));
  if (!rows.length) return findings;

  const home = rows[0];
  const lang = String(home.page.static?.lang || home.page.rendered?.lang || "")
    .toLowerCase()
    .split(/[-_]/)[0];
  const engines = Object.entries(VERIFY_TAGS).filter(
    ([engine, tag]) => tag.languages.includes(lang) && !rows.some((row) => row.facts.verification.includes(engine))
  );
  if (engines.length)
    findings.push({
      type: "issue",
      severity: "notice",
      title: `No ${engines.map(([engine]) => engine).join(" or ")} verification tag found`,
      why: `Your pages are in a language where ${engines.map(([engine]) => engine).join(" and ")} matter${engines.length === 1 ? "s" : ""}. Its webmaster tools show indexing errors, queries and penalties you won't see in Google Search Console. Low priority: you may already be verified by DNS or a file, which we can't see from outside.`,
      evidence: `No ${engines.map(([, tag]) => `<meta name="${tag.meta}">`).join(" or ")} on the homepage or crawled pages (page language: ${lang}).`,
      fix: `Add the site to ${engines.map(([engine, tag]) => `${engine} (${tag.docs})`).join(" and ")} and verify it, by meta tag, DNS record or file.`,
      acceptance: "The site shows as verified in each engine's webmaster tools.",
      confidence: "needs-review",
      effort: "5-15 min",
      workType: "config"
    });

  const heavyAds = /** @type {(typeof rows[number] & { ads: AdDensity })[]} */ (
    rows
      .map((row) => ({ ...row, ads: row.page.rendered?.domHygiene?.adDensity }))
      .filter(({ ads }) => ads && (ads.aboveFoldShare >= 30 || (ads.inMain >= 4 && ads.mainWords / ads.inMain < 200)))
  );
  if (heavyAds.length)
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Ads crowd the main content",
      why: "Google's page experience and helpful content guidance treat pages where ads push down or break up the main content as a poor experience, and the Better Ads Standards count ad density above 30% as intrusive. Visitors leave faster and Discover can stop showing the page.",
      evidence: `${listed(heavyAds.map(({ label, ads }) => `${label} (${ads.slots} ad slot${ads.slots === 1 ? "" : "s"}, ${ads.inMain} beside the main text${ads.mainWords ? ` of ${ads.mainWords} words` : ""}, ${ads.aboveFoldShare}% of the first screen)`))}.`,
      fix: "Keep ads under 30% of the first screen, start the main text before the first ad, and space in-content ads at least every 300 to 400 words. Lazy-load ads below the fold.",
      acceptance:
        "On each listed page, ads cover under 30% of the first screen and there is at least 200 words of text per in-content ad.",
      source: "https://www.betterads.org/standards/",
      confidence: "needs-review",
      effort: "30-90 min",
      workType: "technical"
    });

  if (rows.some((row) => row.facts.pinterest)) {
    const productGaps = rows
      .filter(({ facts }) => facts.pins.product || /product/.test(facts.pins.ogType))
      .filter(({ facts }) => !facts.pins.productOffer && !(facts.pins.price && facts.pins.currency && facts.pins.title))
      .map((row) => `${row.label} (no price)`);
    const articleGaps = rows
      .filter(({ facts }) => facts.pins.ogType === "article")
      .filter(({ facts }) => !facts.pins.title || !facts.pins.description || !facts.pins.published)
      .map(
        ({ label, facts }) =>
          `${label} (missing ${[!facts.pins.title && "og:title", !facts.pins.description && "og:description", !facts.pins.published && "article:published_time"].filter(Boolean).join(", ")})`
      );
    const gaps = [...productGaps, ...articleGaps];
    if (gaps.length)
      findings.push({
        type: "issue",
        severity: "notice",
        title: "Pages aren't ready for Pinterest Rich Pins",
        why: "You link to Pinterest, so your pages get pinned. Rich Pins pull the price, stock, title and description from your page and keep them in sync, which makes pins clickable and up to date. Pinterest needs Open Graph tags or Product markup with a price to build them.",
        evidence: `${listed(gaps)}.`,
        fix: 'On product pages, add Product markup with offers (price and currency), or og:type "product" with product:price:amount and product:price:currency. On articles, set og:type "article" with og:title, og:description and article:published_time. Then validate one URL in Pinterest\'s Rich Pins validator.',
        acceptance: "Pinterest's Rich Pins validator accepts a product page and an article page.",
        source: "https://help.pinterest.com/en/business/article/rich-pins",
        confidence: "verified",
        effort: "15-45 min",
        workType: "content"
      });
  }

  const podcasts = rows.filter(({ facts }) => facts.googlePodcasts.length);
  if (podcasts.length)
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Links still point to Google Podcasts, which shut down",
      why: "Google Podcasts closed in 2024. Its links now redirect to YouTube Music's start page, so a broken-link check passes them, but listeners who tap “Listen on Google Podcasts” lose the episode.",
      evidence: `${listed(podcasts.map(({ label, facts }) => `${label} (${facts.googlePodcasts[0]})`))}.`,
      fix: "Replace each Google Podcasts link or badge with your show's YouTube Music, Apple Podcasts or Spotify link, or your own RSS feed.",
      acceptance: "No page links to podcasts.google.com.",
      source: "https://support.google.com/googleplaymusic_podcasts/answer/14460588",
      confidence: "verified",
      effort: "5-15 min",
      workType: "content"
    });

  const proTypes = [...new Set(rows.flatMap(({ facts }) => facts.pro))];
  if (proTypes.length) {
    const people = rows.flatMap(({ label, facts }) => facts.people.map((person) => ({ ...person, label })));
    const experts = people.filter((person) => person.attorney);
    const thin = experts.filter((person) => !person.credential || !person.memberOf || !person.knowsAbout);
    if (!experts.length || thin.length)
      findings.push({
        type: "issue",
        severity: "notice",
        title: "Lawyer and adviser profiles don't mark up their credentials",
        why: `This is a ${proTypes.join(" / ")} site, which Google holds to its highest trust standard (Your Money or Your Life). Marking each lawyer or adviser up as a Person or Attorney with hasCredential (bar admission, licence), memberOf (bar or professional body) and knowsAbout (practice areas) lets search engines and AI answers connect the advice to a qualified person.`,
        evidence: experts.length
          ? `${listed(thin.map((person) => `${person.name || "unnamed"} on ${person.label} (missing ${[!person.credential && "hasCredential", !person.memberOf && "memberOf", !person.knowsAbout && "knowsAbout"].filter(Boolean).join(", ")})`))}.`
          : "No Person or Attorney markup for any lawyer or adviser on the crawled pages.",
        fix: "On each team profile, add Person (or Attorney) markup with name, jobTitle, hasCredential (an EducationalOccupationalCredential naming the licence or bar admission and who issued it), memberOf (the bar association or professional body) and knowsAbout (practice areas), and link it from articles they wrote or reviewed.",
        acceptance: "Every lawyer or adviser profile carries hasCredential, memberOf and knowsAbout in its markup.",
        source: "https://developers.google.com/search/docs/fundamentals/creating-helpful-content",
        confidence: "needs-review",
        effort: "30-90 min",
        workType: "content"
      });
  }
  return findings;
}
