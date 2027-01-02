import { escapeHtml } from "../../../shared/html.js";
import { articleFor, CHANGELOG, COMPARISONS } from "../../../shared/acquisition-pages.js";
import { OFFER_KEYS, PAID_AGENCY_LIMITS, PAID_MONITOR_LIMIT } from "../../../shared/offers.js";
import { BLOG_POSTS } from "../../../shared/blog-posts.js";
import { longDate, publicProductPageHtml } from "./layout.js";

/** @typedef {(typeof COMPARISONS)[number]} Comparison */
/** @typedef {(typeof BLOG_POSTS)[number]} BlogPost */
/** @typedef {{ date: string, items: string[], anchored?: boolean }} ChangelogEntry */
/** @typedef {{ start: string, entries: ChangelogEntry[] }} ChangelogWeek */

/** @param {string[]} items */
const listItems = (items) => items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");

/** @param {string} tool @param {string[]} items @param {boolean} ours */
const strengthBox = (tool, items, ours) =>
  `<div class="${ours ? "vs-ours" : ""}"><h3>${escapeHtml(tool)} is stronger at</h3><ul>${listItems(items)}</ul></div>`;

/** @param {string} href @param {string} text */
const externalLink = (href, text) =>
  `<a href="${escapeHtml(href)}" rel="nofollow noopener" target="_blank">${escapeHtml(text)}</a>`;

/** @param {Comparison & { sources: NonNullable<Comparison["sources"]> }} page */
const comparisonSources = (page) => {
  const links = page.sources.map((source) => externalLink(source.url, source.label));
  const checked = [...new Set(page.sources.map((source) => source.checked))]
    .map((date) => `<time datetime="${date}">${longDate(date)}</time>`)
    .join(" and ");
  const named = links.length > 1 ? `${links.slice(0, -1).join(", ")} and ${links.at(-1)}` : links[0];
  return `Facts about ${escapeHtml(page.rival)} come from its own ${named}, checked on ${checked}; check them for current prices.`;
};

/** @param {Record<string, string>} prices */
const ourPlanCosts = (prices) => {
  const pro = prices[OFFER_KEYS.MONITORING];
  const agency = prices[OFFER_KEYS.AGENCY_WORKSPACE];
  const sites = `up to ${PAID_AGENCY_LIMITS.clientSites} client sites and ${PAID_AGENCY_LIMITS.teamSeats} team seats`;
  const proSites = `up to ${PAID_MONITOR_LIMIT} monitored sites`;
  return pro && agency
    ? `SEO Fix Kit's Agency Workspace is ${agency} for ${sites}, and Pro is ${pro} for ${proSites}.`
    : `SEO Fix Kit's Agency Workspace covers ${sites}, and Pro covers ${proSites}; both prices are on the pricing page and at checkout.`;
};

/** @param {string} origin @param {Comparison} page @param {Record<string, string>} prices */
const comparisonCosts = (origin, page, prices) =>
  page.costs
    ? `
      <section class="band">
        <h2>What each costs</h2>
        <p>${escapeHtml(page.costs)}</p>
        <p>${ourPlanCosts(prices)} A one-time Fix Pack unlocks a single report. See <a href="${origin}/pricing#plans">pricing</a>.</p>
      </section>`
    : "";

/** @param {string} origin @param {string | undefined} slug @param {{ newLook?: boolean }} [options] @param {Record<string, string>} [prices] */
export const comparisonHtml = (origin, slug, { newLook = false } = {}, prices = {}) => {
  const page = COMPARISONS.find((item) => item.slug === slug);
  if (!page) return null;
  const strengths = newLook
    ? `<div class="vs-strengths">${strengthBox(page.rival, page.theyWin, false)}${strengthBox("SEO Fix Kit", page.weWin, true)}</div>`
    : `<div class="table-scroll" tabindex="0" role="region" aria-label="Strengths compared">
          <table class="view-compare">
            <caption>Strengths of ${escapeHtml(page.rival)} and SEO Fix Kit</caption>
            <thead><tr><th scope="col">Strength</th><th scope="col">Stronger tool</th></tr></thead>
            <tbody>${[
              ...page.theyWin.map((item) => [item, page.rival]),
              ...page.weWin.map((item) => [item, "SEO Fix Kit"])
            ]
              .map(([item, tool]) => `<tr><td>${escapeHtml(item)}</td><td>${escapeHtml(tool)}</td></tr>`)
              .join("")}</tbody>
          </table>
        </div>`;
  return publicProductPageHtml({
    origin,
    path: `/vs/${page.slug}`,
    title: `SEO Fix Kit vs ${page.rival}`,
    description: `How SEO Fix Kit compares with ${page.rival}: what each does better, why teams look for ${articleFor(page.rival)} ${page.rival} alternative, and which to pick.`,
    eyebrow: "Compare",
    heading: `SEO Fix Kit vs ${page.rival}`,
    lead: page.summary,
    body: `
      <section class="band">
        <h2>Where each tool is stronger</h2>
        ${strengths}
      </section>
      <section class="band" id="switching">
        <h2${newLook ? ' class="list-heading"' : ""}>Why teams look for ${articleFor(page.rival)} ${escapeHtml(page.rival)} alternative</h2>
        <ul class="check-list">${listItems(page.whySwitch)}</ul>
      </section>${comparisonCosts(origin, page, prices)}
      <section class="band">
        ${
          newLook
            ? "<h2>Check the facts</h2>"
            : `<h2>Which to pick</h2>
        <p>${escapeHtml(page.bestFor)}</p>`
        }
        <p>${page.sources ? comparisonSources(page) : `Facts about ${escapeHtml(page.rival)} come from <a href="${escapeHtml(page.rivalUrl)}" rel="nofollow noopener">its own site</a> as of December 2026; check it for current prices.`} <a href="${origin}/check">Check a page free</a> to see SEO Fix Kit's evidence for yourself.</p>
        <p>Other comparisons: ${COMPARISONS.filter((item) => item.slug !== page.slug)
          .map((item) => `<a href="${origin}/vs/${item.slug}">vs ${escapeHtml(item.rival)}</a>`)
          .join(" · ")}.</p>
        <p>See <a href="${origin}/vs">every comparison</a>.</p>
      </section>`
  });
};

const WEEK_TOP_ITEMS = 3;

/** @param {string} item */
export const changeKind = (item) =>
  /\b(no longer|bug)\b/i.test(item) ? "Fixed" : /\b(now|clearer|faster)\b/i.test(item) ? "Changed" : "New";

/** @param {string[]} items */
const taggedItems = (items) =>
  items
    .map((item) => {
      const kind = changeKind(item);
      return `<li><span class="change-tag" data-change="${kind.toLowerCase()}">${kind}</span> ${escapeHtml(item)}</li>`;
    })
    .join("");

/** @param {{ entries: ChangelogEntry[] }} week */
const changelogFold = (week) => {
  const [first, ...rest] = week.entries;
  const more = [{ ...first, items: first.items.slice(WEEK_TOP_ITEMS), anchored: false }, ...rest].filter(
    (entry) => entry.items.length
  );
  const count = more.reduce((sum, entry) => sum + entry.items.length, 0);
  return `
        <h3 id="${first.date}"${first.date === weekStart(first.date) ? ' class="week-first-day"' : ""}><time datetime="${first.date}">${longDate(first.date)}</time></h3>
        <ul class="week-top">${taggedItems(first.items.slice(0, WEEK_TOP_ITEMS))}</ul>${
          count
            ? `
        <details class="fold"><summary>${count} more change${count === 1 ? "" : "s"} this week</summary>${changelogDays({ entries: more }, taggedItems)}
        </details>`
            : ""
        }`;
};

/** @param {{ entries: ChangelogEntry[] }} week @param {(items: string[]) => string} [items] */
const changelogDays = (week, items = listItems) =>
  week.entries
    .map(
      (entry) => `
        ${entry.anchored === false ? "" : `<h3 id="${entry.date}"><time datetime="${entry.date}">${longDate(entry.date)}</time></h3>`}
        <ul class="check-list">${items(entry.items)}</ul>`
    )
    .join("");

/** @param {string} origin @param {{ newLook?: boolean }} [options] */
export const changelogHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    path: "/changelog",
    title: "Changelog",
    description: "What's new in SEO Fix Kit: new checks, integrations and fixes, newest first.",
    eyebrow: "Changelog",
    heading: "What’s new",
    lead: "New checks, integrations and fixes, newest first.",
    body: changelogWeeks()
      .map(
        (week) => `
      <section class="band changelog-week" id="week-${week.start}">
        <h2>Week of <time datetime="${week.start}">${longDate(week.start)}</time></h2>${newLook && week.entries[0]?.items.length ? changelogFold(week) : changelogDays(week)}
      </section>`
      )
      .join("")
  });

/** @param {string} date */
const weekStart = (date) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

const changelogWeeks = () => {
  /** @type {ChangelogWeek[]} */
  const weeks = [];
  for (const entry of CHANGELOG) {
    const start = weekStart(entry.date);
    if (weeks.at(-1)?.start !== start) weeks.push({ start, entries: [] });
    /** @type {ChangelogWeek} */ (weeks.at(-1)).entries.push(entry);
  }
  return weeks;
};

/** @param {string} origin */
const blogFeedLink = (origin) =>
  `<link rel="alternate" type="application/rss+xml" title="SEO Fix Kit blog" href="${origin}/blog/feed.xml" />`;

/** @param {{ sections: { heading: string }[] }} post @param {boolean} featured */
const postCover = (post, featured) =>
  `<div class="post-cover" aria-hidden="true"><strong>In this guide</strong>${post.sections
    .slice(0, featured ? 4 : 3)
    .map(
      (section, index) =>
        `<b class="post-cover-item"><b>${index + 1}</b>${escapeHtml(section.heading.replace(/^\d+\.\s*/, ""))}</b>`
    )
    .join("")}</div>`;

/** @param {string} origin @param {{ newLook?: boolean }} [options] */
export const blogIndexHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    path: "/blog",
    headLinks: blogFeedLink(origin),
    title: "Blog: guides to technical SEO and AI search",
    description: "Practical guides to technical SEO and AI search readiness from the SEO Fix Kit team.",
    eyebrow: "Blog",
    heading: "Guides to fixing what search engines and AI see",
    lead: "The SEO Fix Kit blog has short, practical guides to the problems our audits find most often, and how to fix them.",
    body: `
      <section class="band"><ul class="check-list${newLook ? " post-grid" : ""}">${BLOG_POSTS.map((post, index) =>
        newLook
          ? `
        <li class="post-row row-link"><time datetime="${post.date}">${longDate(post.date)}</time>${postCover(post, index === 0)}<a href="${origin}/blog/${post.slug}">${escapeHtml(post.title)}</a><span>${escapeHtml(post.description)}</span> ${index === 0 ? `<p class="post-read">${readingMinutes(post)} min read</p>` : ""}</li>`
          : `
        <li><a href="${origin}/blog/${post.slug}">${escapeHtml(post.title)}</a><br /><span>${escapeHtml(post.description)}</span> <time datetime="${post.date}">${longDate(post.date)}</time></li>`
      ).join("")}</ul>
      <p><a href="${origin}/blog/feed.xml">RSS feed</a></p></section>`
  });

const READING_WORDS_PER_MINUTE = 230;

/** @param {BlogPost} post */
export const readingMinutes = (post) => {
  const text = [
    post.title,
    post.description,
    ...post.sections.flatMap((section) => [section.heading, ...section.paragraphs])
  ];
  const words = text.join(" ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / READING_WORDS_PER_MINUTE));
};

/** @param {unknown} line */
export const blogParagraphHtml = (line) =>
  String(line)
    .split(/`([^`]+)`/)
    .map((part, index) => (index % 2 ? `<code>${escapeHtml(part)}</code>` : escapeHtml(part)))
    .join("");

const BLOG_CODE_STYLE = `
      .band p code { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: 4px; color: var(--ink); font-size: .875em; overflow-wrap: anywhere; padding: .1em .35em; }`;

/** @param {string} origin @param {string | undefined} slug @param {{ newLook?: boolean }} [options] */
export const blogPostHtml = (origin, slug, { newLook = false } = {}) => {
  const post = BLOG_POSTS.find((item) => item.slug === slug);
  if (!post) return null;
  const url = `${origin}/blog/${post.slug}`;
  return publicProductPageHtml({
    origin,
    mainClass: newLook ? "nl-article" : "",
    withContents: newLook,
    withContentsJump: newLook,
    extraStyle: BLOG_CODE_STYLE,
    path: `/blog/${post.slug}`,
    headLinks: blogFeedLink(origin),
    title: ("searchTitle" in post && post.searchTitle) || post.title,
    description: post.description,
    eyebrow: "Blog",
    heading: post.title,
    lead: post.description,
    byline: newLook
      ? `Published <time datetime="${post.date}">${longDate(post.date)}</time> by the <span class="nowrap">SEO Fix Kit</span> team · ${readingMinutes(post)} min read`
      : `Published <time datetime="${post.date}">${longDate(post.date)}</time> by the SEO Fix Kit team`,
    body: `${post.sections
      .map(
        (section) => `
      <section class="band">
        <h2>${escapeHtml(section.heading)}</h2>
        ${section.paragraphs.map((line) => `<p>${blogParagraphHtml(line)}</p>`).join("")}
      </section>`
      )
      .join("")}
      ${
        newLook
          ? `<section class="band post-end"><p class="post-back"><a href="${origin}/blog" class="link-arrow">All guides <span class="arrow" aria-hidden="true">→</span></a></p></section>`
          : `<section class="band"><p><a href="${origin}/check">Check one page free</a> or <a href="${origin}/blog">read more guides</a>.</p></section>`
      }`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: post.title,
        description: post.description,
        datePublished: post.date,
        dateModified: post.date,
        url,
        mainEntityOfPage: url,
        image: `${origin}/og-image.png`,
        author: { "@type": "Organization", name: "SEO Fix Kit", url: origin },
        publisher: { "@type": "Organization", name: "SEO Fix Kit", url: origin }
      }
    ]
  });
};

/** @param {unknown} [value] */
const xmlText = (value = "") =>
  String(value).replace(
    /[<>&]/g,
    (char) => /** @type {Record<string, string>} */ ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[char]
  );

/** @param {string} origin */
export const blogFeed = (origin) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>SEO Fix Kit blog</title>
    <link>${origin}/blog</link>
    <description>Practical guides to technical SEO and AI search readiness.</description>
${BLOG_POSTS.map(
  (post) => `    <item>
      <title>${xmlText(post.title)}</title>
      <link>${origin}/blog/${post.slug}</link>
      <guid>${origin}/blog/${post.slug}</guid>
      <pubDate>${new Date(`${post.date}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${xmlText(post.description)}</description>
    </item>`
).join("\n")}
  </channel>
</rss>
`;
