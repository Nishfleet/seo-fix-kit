import { hasByline } from "./aeo-signals.js";
import { pageTypeOf } from "./content-refresh.js";
import {
  AFFILIATE_DISCLOSURE,
  CITABILITY_LIMITS,
  INTENT_LABELS,
  intentMismatches,
  passageCitability
} from "./content-signals.js";
import { pathOnly as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {import("./audit/types").FirstScreen} FirstScreen */
/** @typedef {ReturnType<typeof import("./content-signals.js").staticContentSignals>} ContentSignals */
/** @typedef {import("./audit/types").QualityAuthor} QualityAuthor */
/** @typedef {{ url: string, path: string, title: string, h1: string, text: string, words: number, images: { src?: string }[], externalLinks: unknown[], schemaTypes: unknown[], schema: { authors: QualityAuthor[], orgName: string }, article: boolean, hasAuthor: boolean, dated: boolean, newestDate: number | null, signals: ContentSignals | null, firstScreen: FirstScreen | null, indexable?: boolean }} QualityPage */
/** @typedef {{ about?: string, authors?: string, contact?: string, editorial?: string }} SiteTrust */
/** @typedef {QualityPage & { type: string, stockImages: number, sources: number, clickbait: boolean, affiliateUndisclosed: boolean, contradiction: string }} TypedQualityPage */

const LIST = 25;
const SHOWN = 4;
const MIN_PAGES = 3;
const TLDR_WORDS = 800;
const TOC_WORDS = 1500;
const TOC_SECTIONS = 4;
const FORM_FIELDS = 6;
const CTA_TYPES = new Set(["home", "pricing", "product", "tool"]);
const FIRST_HAND =
  /\b(we|i) (tested|tried|measured|surveyed|interviewed|analy[sz]ed|benchmarked|compared|visited|used|bought|spent)\b|\bour (own )?(data|research|study|survey|tests?|testing|experiment|findings|analysis|benchmarks?)\b|\bin (our|my) experience\b|\bhands-on\b|\bfirst-hand\b/i;
const CREDENTIALS =
  /\b(ph\.?d|m\.?d\.?|d\.?o\.?|rn|np|pharm\.?d|cpa|cfa|cfp|j\.?d\.?|esq\.?|mba|msc|bsc|p\.?eng|chartered|certified|licensed|accredited|board[- ]certified|\d+\+? years? (of )?(experience|in the field)|former [a-z]+ (at|for)|(senior|lead|head of|principal) [a-z]+)\b/i;
const NOT_CHECKOUT = /\/(checkout|cart|basket|account|my-account|billing|payment)(\/|$)/i;

/** @param {string[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, SHOWN).join(", ");
  return unique.length > SHOWN ? `${shown} and ${unique.length - SHOWN} more` : shown;
};
/** @param {number} count
 * @param {string} one
 * @param {string} [many] */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
/** @param {number} part
 * @param {number} whole */
const share = (part, whole) => (whole ? part / whole : 0);

/** @param {string} severity
 * @param {string} title
 * @param {string} why
 * @param {string} evidence
 * @param {string} fix
 * @param {Record<string, unknown>} [extra] */
function finding(severity, title, why, evidence, fix, extra = {}) {
  return {
    type: "issue",
    severity,
    title,
    why,
    evidence,
    fix,
    confidence: "verified",
    effort: "30-90 min",
    source: "quality-audit",
    ...extra
  };
}

const FUTURE_LEAD = /\b(?:by|until|till|before|through|bis|d'ici|hasta|entro|tegen)\s+$/i;

/** @param {unknown} title
 * @param {Date} [now] */
const titleYear = (title, now = new Date()) => {
  const text = String(title);
  const thisYear = now.getUTCFullYear();
  const years = [...text.matchAll(/\b(20[2-3]\d)\b/g)]
    .filter((match) => !FUTURE_LEAD.test(text.slice(Math.max(0, match.index - 12), match.index)))
    .map((match) => Number(match[1]))
    .filter((year) => year <= thisYear);
  return years.length ? Math.max(...years) : 0;
};

/** @param {{ title?: string, newestDate?: number | null }} item */
export function selfContradiction(item) {
  const year = titleYear(item.title);
  if (!year || !Number.isFinite(item.newestDate)) return "";
  const updated = new Date(/** @type {number} */ (item.newestDate)).getUTCFullYear();
  return year > updated ? `title says ${year}, but the page was last dated ${updated}` : "";
}

/** @type {Record<string, Record<string, number>>} */
const WEIGHTS = {
  article: { experience: 0.3, expertise: 0.3, authority: 0.2, trust: 0.2 },
  product: { experience: 0.2, expertise: 0.15, authority: 0.2, trust: 0.45 },
  home: { experience: 0.1, expertise: 0.2, authority: 0.4, trust: 0.3 },
  other: { experience: 0.2, expertise: 0.25, authority: 0.25, trust: 0.3 }
};
/** @param {string} type */
const weightFor = (type) =>
  WEIGHTS[
    type === "article" || type === "docs"
      ? "article"
      : ["product", "pricing", "category"].includes(type)
        ? "product"
        : type === "home"
          ? "home"
          : "other"
  ];

/** @param {TypedQualityPage} item
 * @param {{ trust: SiteTrust }} site */
function pageProfile(item, site) {
  const signals = /** @type {Partial<ContentSignals>} */ (item.signals || {});
  const stockShare = item.images.length ? share(item.stockImages, item.images.length) : 0;
  const named = item.hasAuthor || hasByline(item.text.slice(0, 1500));
  const person = item.schema.authors.some(
    (author) => ["person", "organization"].includes(author.type) && (author.sameAs > 0 || author.url)
  );
  const points = {
    experience: [FIRST_HAND.test(item.text), stockShare <= 0.3],
    expertise: [
      named,
      CREDENTIALS.test(item.text),
      item.words >= 300,
      item.sources > 0 || /** @type {number} */ (signals.cite) > 0
    ],
    authority: [person, Boolean(site.trust.about), Boolean(site.trust.authors || site.trust.about)],
    trust: [
      Boolean(site.trust.contact),
      item.dated || (signals.time || 0) > 0,
      Boolean(site.trust.editorial) || item.type !== "article",
      !item.affiliateUndisclosed
    ]
  };
  /** @type {Record<string, number>} */
  const dimensions = {};
  for (const [name, checks] of Object.entries(points))
    dimensions[name] = Math.round((100 * checks.filter(Boolean).length) / checks.length);
  const weights = weightFor(item.type);
  let score = Math.round(Object.entries(weights).reduce((sum, [name, weight]) => sum + dimensions[name] * weight, 0));
  /** @type {[string, number][]} */
  const vetoes = [];
  if (item.clickbait) vetoes.push(["clickbait", 60]);
  if (item.affiliateUndisclosed) vetoes.push(["undisclosed-affiliate", 50]);
  if (item.contradiction) vetoes.push(["self-contradiction", 60]);
  for (const [, cap] of vetoes) score = Math.min(score, cap);
  return { score, dimensions, vetoes: vetoes.map(([reason]) => reason) };
}

/** @type {Record<string, string>} */
const VETO_LABELS = {
  clickbait: "clickbait title",
  "undisclosed-affiliate": "affiliate links with no disclosure",
  "self-contradiction": "title year newer than the content"
};

/** @param {{ htmlPages?: QualityPage[], pages?: AuditPage[], trust?: SiteTrust, isClickbait?: (title: string) => boolean, isStock?: (src: string | undefined) => boolean, rankTracking?: import("./content-signals.js").RankTracking | null }} input */
export function buildQualityDepth({
  htmlPages = [],
  pages = [],
  trust = {},
  isClickbait = () => false,
  isStock = () => false,
  rankTracking = null
}) {
  /** @type {AuditFinding[]} */
  const findings = [];
  const indexable = htmlPages.filter((item) => item.indexable);
  const typed = indexable.map((item) => {
    const type = pageTypeOf(item.url, item.schemaTypes);
    const affiliate = item.signals?.affiliateLinks || [];
    return {
      ...item,
      type: item.article ? "article" : type,
      stockImages: item.images.filter((image) => isStock(image.src)).length,
      sources: item.externalLinks.length,
      clickbait: isClickbait(item.title),
      affiliateUndisclosed: affiliate.length > 0 && !AFFILIATE_DISCLOSURE.test(item.text),
      contradiction: selfContradiction(item)
    };
  });
  const scored = typed.filter((item) => !["legal", "contact"].includes(item.type));
  const profiles = scored.map((item) => ({ item, ...pageProfile(item, { trust }) }));
  const eeat = profiles.length
    ? {
        score: Math.round(profiles.reduce((sum, row) => sum + row.score, 0) / profiles.length),
        dimensions: Object.fromEntries(
          ["experience", "expertise", "authority", "trust"].map((name) => [
            name,
            Math.round(profiles.reduce((sum, row) => sum + row.dimensions[name], 0) / profiles.length)
          ])
        ),
        capped: profiles
          .filter((row) => row.vetoes.length)
          .slice(0, LIST)
          .map((row) => ({
            url: row.item.url,
            score: row.score,
            reasons: row.vetoes.map((reason) => VETO_LABELS[reason])
          })),
        weakest: [...profiles]
          .sort((a, b) => a.score - b.score)
          .slice(0, 5)
          .map((row) => ({ url: row.item.url, score: row.score }))
      }
    : null;

  const enough = htmlPages.length >= MIN_PAGES;
  const articles = typed.filter((item) => item.type === "article");

  const undisclosed = /** @type {(TypedQualityPage & { signals: ContentSignals })[]} */ (
    typed.filter((item) => item.affiliateUndisclosed)
  );
  if (undisclosed.length)
    findings.push(
      finding(
        "warning",
        "Affiliate links with no disclosure",
        "Google's reviews guidance, the FTC and the UK ASA expect a clear disclosure wherever you earn from a link. Undisclosed affiliate links cap a page's trust and can trigger a manual action for unnatural links.",
        `${plural(undisclosed.length, "page")} ${forCount(undisclosed.length, "links", "link")} to affiliate programmes or sponsored destinations with no disclosure wording: ${listed(undisclosed.map((item) => `${item.path} (${pathOf(item.signals.affiliateLinks[0]) || item.signals.affiliateLinks[0]})`))}.`,
        'Add a short disclosure near the top of each page ("We earn a commission if you buy through these links") and mark the links rel="sponsored".',
        {
          acceptance:
            'Each listed page shows a disclosure above the first affiliate link, and those links carry rel="sponsored".',
          affectedPages: undisclosed.slice(0, LIST).map((item) => ({ url: item.url }))
        }
      )
    );

  const contradicting = typed.filter((item) => item.contradiction);
  if (contradicting.length)
    findings.push(
      finding(
        "warning",
        "Titles claim a newer year than the content",
        "A title that says this year on a page last updated years ago contradicts itself. Google treats date bumping without real changes as a trust problem, and readers notice.",
        `${plural(contradicting.length, "page")}: ${listed(contradicting.map((item) => `${item.path} (${item.contradiction})`))}.`,
        "Update the content for the year in the title and change dateModified to match, or take the year out of the title.",
        {
          acceptance: "Every page with a year in its title has a dateModified from that year or later.",
          affectedPages: contradicting.slice(0, LIST).map((item) => ({ url: item.url }))
        }
      )
    );

  if (enough && articles.length) {
    const longReads = articles.filter((item) => item.words >= TLDR_WORDS);
    const noTldr = longReads.filter((item) => !item.signals?.tldr);
    if (noTldr.length && share(noTldr.length, longReads.length) >= 0.5)
      findings.push(
        finding(
          "notice",
          "Long articles open without a TL;DR or key takeaways",
          "A short summary box at the top gives readers the answer fast, and gives AI answers and featured snippets a ready-made passage to quote.",
          `${noTldr.length} of ${plural(longReads.length, "article")} over ${TLDR_WORDS} words have no TL;DR or key takeaways: ${listed(noTldr.map((item) => item.path))}.`,
          'Add a 3-5 bullet "Key takeaways" box under the first heading with the main answer and its numbers.',
          {
            acceptance: "Each listed article has a key takeaways or TL;DR block near the top.",
            affectedPages: noTldr.slice(0, LIST).map((item) => ({ url: item.url }))
          }
        )
      );
    const veryLong = articles.filter(
      (item) =>
        item.words >= TOC_WORDS &&
        (item.signals?.passages || []).filter((row) => row.level === "h2").length >= TOC_SECTIONS
    );
    const noToc = veryLong.filter((item) => !item.signals?.toc);
    if (noToc.length)
      findings.push(
        finding(
          "notice",
          "Long articles have no table of contents",
          "A linked table of contents lets readers jump to their answer and gives Google jump links it can show in results.",
          `${plural(noToc.length, "article")} over ${TOC_WORDS} words with ${TOC_SECTIONS}+ sections have no table of contents: ${listed(noToc.map((item) => item.path))}.`,
          "Add a table of contents after the introduction that links to each H2 by its id.",
          {
            acceptance: "Each listed article has a table of contents linking to its sections.",
            affectedPages: noToc.slice(0, LIST).map((item) => ({ url: item.url }))
          }
        )
      );
    const unmarked = articles.filter((item) => item.signals && !item.signals.time && !item.signals.article);
    if (articles.length >= MIN_PAGES && share(unmarked.length, articles.length) >= 0.5)
      findings.push(
        finding(
          "notice",
          "Articles don't use <article> and <time> markup",
          "<article> marks where the main content starts and ends, <time datetime> gives machines an exact date, and <cite> names sources. Parsers and AI crawlers use them to pick the right text and date.",
          `${unmarked.length} of ${plural(articles.length, "article")} ${forCount(unmarked.length, "has", "have")} neither an <article> element nor a <time> element; ${articles.filter((item) => item.signals?.cite).length} use <cite>. Examples: ${listed(unmarked.map((item) => item.path))}.`,
          'Wrap the article body in <article>, put the published and updated dates in <time datetime="2026-01-31">, and wrap quoted source names in <cite>.',
          {
            acceptance: "Each article has an <article> element and a <time datetime> for its date.",
            affectedPages: unmarked.slice(0, LIST).map((item) => ({ url: item.url }))
          }
        )
      );
    const bylined = articles.filter((item) => item.hasAuthor || hasByline(item.text.slice(0, 1500)));
    const noCredentials = bylined.filter((item) => !CREDENTIALS.test(item.text));
    if (bylined.length >= MIN_PAGES && share(noCredentials.length, bylined.length) >= 0.7)
      findings.push(
        finding(
          "notice",
          "Authors show no credentials",
          "Expertise counts outside health and finance too. A line on what qualifies the author (role, years doing it, certifications) is what readers, raters and AI answers look for.",
          `${noCredentials.length} of ${plural(bylined.length, "article")} with a byline ${forCount(noCredentials.length, "says", "say")} nothing about the author's role or experience: ${listed(noCredentials.map((item) => item.path))}.`,
          "Add a one-line author bio under each byline (role, years of experience, relevant certifications) and the same in the author page and Person jobTitle.",
          {
            acceptance: "Each listed article shows the author's role or experience next to the byline.",
            affectedPages: noCredentials.slice(0, LIST).map((item) => ({ url: item.url }))
          }
        )
      );
  }

  const passages = [];
  for (const item of typed.filter((row) => !["legal", "contact", "home"].includes(row.type)))
    for (const passage of item.signals?.passages || []) {
      const result = passageCitability(passage);
      passages.push({ url: item.url, heading: passage.heading, ...result });
    }
  const weak = passages.filter((row) => row.score < CITABILITY_LIMITS.weakScore).sort((a, b) => a.score - b.score);
  const citability = passages.length
    ? {
        blocks: passages.length,
        average: Math.round(passages.reduce((sum, row) => sum + row.score, 0) / passages.length),
        weak: weak.length,
        weakest: weak
          .slice(0, 10)
          .map(({ url, heading, score, fixes, rewrite }) => ({ url, heading, score, fixes, rewrite }))
      }
    : null;
  if (enough && passages.length >= 5 && share(weak.length, passages.length) >= 0.4)
    findings.push(
      finding(
        "notice",
        "Sections are hard for AI answers to quote",
        "AI answers lift single passages. A section that answers its heading in the first sentence, runs 120-180 words, names its subject and carries a number is the easiest to quote. This score is a heuristic from those four signals, not a forecast of citations.",
        `${weak.length} of ${plural(passages.length, "H2/H3 section")} ${forCount(weak.length, "scores", "score")} under ${CITABILITY_LIMITS.weakScore}/100 (average ${citability?.average}). Weakest: ${listed(weak.map((row) => `${pathOf(row.url)} "${row.heading.slice(0, 50)}" (${row.score}: ${row.fixes[0]})`))}.`,
        'Rewrite the weakest sections first: answer the heading in the opening sentence, name the subject instead of "it" or "this", add one number or named source, and keep each block between 120 and 180 words.',
        {
          acceptance: `A rerun shows fewer than 40% of sections under ${CITABILITY_LIMITS.weakScore}/100.`,
          affectedPages: [...new Set(weak.map((row) => row.url))].slice(0, LIST).map((url) => ({ url }))
        }
      )
    );

  const mismatches = intentMismatches(rankTracking, pages);
  if (mismatches.length)
    findings.push(
      finding(
        "warning",
        "Ranking pages don't match what Google shows for the search",
        "When most of the top 10 are a different kind of page (guides when you show a product page, comparisons when you show a guide), Google has decided searchers want that format. The wrong format rarely reaches the top 3, whatever its quality.",
        `${plural(mismatches.length, "tracked search")}: ${listed(mismatches.map((row) => `"${row.keyword}" (#${row.position}, ${pathOf(row.url)} is one of your ${INTENT_LABELS[row.ownIntent]}; ${row.share}% of the top 10 are ${INTENT_LABELS[row.serpIntent]})`))}.`,
        "For each search, publish or point to the format the top 10 use, for example a guide that links to the product, or a comparison page, and make that page the one you link to for the search.",
        {
          acceptance: "On the next rank check, each listed search ranks a page whose type matches most of the top 10.",
          affectedPages: mismatches.map((row) => ({ url: row.url }))
        }
      )
    );

  const rendered = /** @type {(TypedQualityPage & { firstScreen: FirstScreen })[]} */ (
    typed.filter((item) => item.firstScreen)
  );
  const landing = rendered.filter((item) => CTA_TYPES.has(item.type) && !NOT_CHECKOUT.test(item.path));
  const noCta = landing.filter((item) => !item.firstScreen.ctas?.length);
  const noValue = landing.filter(
    (item) => !item.firstScreen.h1Above || (!item.firstScreen.leadAbove && item.h1.split(/\s+/).length < 4)
  );
  const longForms = rendered
    .filter((item) => !NOT_CHECKOUT.test(item.path))
    .flatMap((item) =>
      (item.firstScreen.forms || [])
        .filter((form) => form.fields > FORM_FIELDS)
        .map((form) => ({ item, fields: form.fields }))
    );
  const proofPages = rendered.filter((item) => ["home", "pricing", "product"].includes(item.type));
  const cro = rendered.length
    ? {
        checked: rendered.length,
        noCta: noCta.length,
        noValue: noValue.length,
        longForms: longForms.length,
        socialProof: proofPages.some((item) => item.firstScreen.proof)
      }
    : null;
  if (enough && noCta.length)
    findings.push(
      finding(
        "warning",
        "Key pages have no button in the first screen",
        "Visitors decide in the first screen. Without a visible primary button there (Start, Book, Buy, Get a quote), most leave before scrolling to find one.",
        `${plural(noCta.length, "page")} ${noCta.length === 1 ? "shows" : "show"} no button or call to action above the fold on a ${noCta[0].firstScreen.fold}px-tall screen: ${listed(noCta.map((item) => item.path))}.`,
        "Put one primary button with a specific verb next to the headline, and keep secondary actions visually quieter.",
        {
          acceptance: "Each listed page shows a primary button without scrolling.",
          affectedPages: noCta.slice(0, LIST).map((item) => ({ url: item.url }))
        }
      )
    );
  if (enough && noValue.length)
    findings.push(
      finding(
        "notice",
        "No clear value proposition above the fold",
        "The headline and one supporting line should say what you offer and for whom before any scrolling. Otherwise visitors can't tell they're in the right place.",
        `${plural(noValue.length, "page")} ${forCount(noValue.length, "has", "have")} no H1 in the first screen, or only a short H1 with no supporting sentence: ${listed(noValue.map((item) => `${item.path}${item.h1 ? ` ("${item.h1.slice(0, 40)}")` : ""}`))}.`,
        "Lead with a headline that names the outcome you deliver, then one sentence on who it's for and why you, both visible without scrolling.",
        {
          acceptance: "Each listed page shows an H1 and a supporting sentence in the first screen.",
          affectedPages: noValue.slice(0, LIST).map((item) => ({ url: item.url }))
        }
      )
    );
  if (enough && longForms.length)
    findings.push(
      finding(
        "notice",
        "Forms ask for too many fields",
        "Every extra field cuts completions. Most lead and signup forms convert best with three to five fields; the rest can be asked later.",
        `${plural(longForms.length, "form")} with more than ${FORM_FIELDS} fields: ${listed(longForms.map((row) => `${row.item.path} (${row.fields} ${forCount(row.fields, "field", "fields")})`))}.`,
        "Cut each form to the fields you need to reply (name, email, one qualifying question). Move the rest to a follow-up step or make them optional.",
        {
          acceptance: `No lead or signup form asks for more than ${FORM_FIELDS} fields.`,
          affectedPages: [...new Set(longForms.map((row) => row.item.url))].slice(0, LIST).map((url) => ({ url }))
        }
      )
    );
  if (enough && proofPages.length && !cro?.socialProof)
    findings.push(
      finding(
        "notice",
        "No testimonials or customer logos on key pages",
        "Proof from other customers (quotes, ratings, logos, case numbers) is what turns interest into trust. Without it, visitors only have your word.",
        `None of ${listed(proofPages.map((item) => item.path))} shows testimonials, reviews or customer logos.`,
        "Add two or three short customer quotes with a name and company, or a row of customer logos, near the main call to action on the home and pricing pages.",
        { acceptance: "The home or pricing page shows customer quotes, ratings or logos." }
      )
    );

  return { eeat, citability, intent: mismatches, cro, findings };
}
