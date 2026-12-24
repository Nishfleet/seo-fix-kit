import { escapeHtml } from "../../shared/html.js";
import { HELP_ARTICLES, HELP_CATEGORIES, helpArticle, helpArticleMarkdown } from "../../shared/help-articles.js";
import { ISSUE_AREAS, ISSUE_LIBRARY } from "../../shared/issue-library.js";
import { GLOSSARY } from "../../shared/glossary.js";
import { llmsText, publicProductPageHtml } from "./pages.js";
import { sitemapScopeReady } from "../lib/google.js";
import { referralsOn } from "../lib/referrals.js";
import { ssoProviders } from "../lib/sso.js";
import { liveCmsNames } from "../lib/integration-ready.js";
import { metaAdsOn, tiktokAdsOn } from "../lib/ad-libraries.js";
import { reportDomainsOn } from "../lib/report-domain-claims.js";

const inline = (text, origin) =>
  escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
      const url = href.startsWith("/") ? `${origin}${href}` : href;
      const external = /^https?:/.test(href) && !href.startsWith(origin);
      return `<a href="${url}"${external ? ' rel="noopener"' : ""}>${label}</a>`;
    });

const itemId = (block, item) => {
  const name = block.anchors && /^\*\*([^*]+)\*\*/.exec(item)?.[1];
  return name ? ` id="${name.toLowerCase().replace(/[^a-z0-9]+/g, "")}"` : "";
};

function blockHtml(block, origin, installs = {}, newLook = false) {
  if (typeof block === "string") return `<p>${inline(block, origin)}</p>`;
  if (block.heading) return `<h2${block.id ? ` id="${escapeHtml(block.id)}"` : ""}>${escapeHtml(block.heading)}</h2>`;
  if (block.steps)
    return `<ol class="help-steps">${block.steps.map((step) => `<li>${inline(step, origin)}</li>`).join("")}</ol>`;
  if (block.list)
    return `<ul>${block.list.map((item) => `<li${itemId(block, item)}>${inline(item, origin)}</li>`).join("")}</ul>`;
  if (block.code) {
    const pre = `<pre class="help-code"><code>${escapeHtml(block.code)}</code></pre>`;
    return newLook
      ? `<div class="code-wrap">${pre}<button type="button" class="code-copy" aria-label="Copy code">Copy</button></div>`
      : pre;
  }
  if (block.whenOff)
    return installs.features?.[block.whenOff] === false ? `<p class="help-note">${inline(block.text, origin)}</p>` : "";
  if (block.whenOn) return installs.features?.[block.whenOn] === false ? "" : `<p>${inline(block.text, origin)}</p>`;
  if (block.note) return `<p class="help-note">${inline(block.note, origin)}</p>`;
  if (block.install)
    return installs[block.install]
      ? `<p><a class="btn btn-primary" href="${escapeHtml(installs[block.install])}" rel="noopener">${escapeHtml(block.label)}</a></p>`
      : "";
  return "";
}

const searchText = (article) =>
  [article.title, article.summary, ...(article.keywords || [])].join(" ").toLowerCase().replace(/\s+/g, " ");

const matches = (article, query) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => `${searchText(article)} ${helpArticleMarkdown(article, "").toLowerCase()}`.includes(word));

const articleCard = (article, origin) => `
          <li data-help-card data-search="${escapeHtml(searchText(article))}">
            <a href="${origin}/docs/${article.slug}"><strong>${escapeHtml(article.title)}</strong></a>
            <span>${escapeHtml(article.summary)}</span>
          </li>`;

const HELP_STYLE = `
      .help-search { margin: 0 0 8px; max-width: 640px; }
      .help-search label { display: block; font-weight: 600; margin: 0 0 8px; }
      .help-search input { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); color: var(--ink); font: inherit; min-height: 48px; padding: 0 16px; width: 100%; }
      .help-search input:focus-visible { border-color: var(--accent); outline: 2px solid var(--accent-surface); }
      .help-count { color: var(--ink-muted); font-size: 14px; margin: 8px 0 0; min-height: 20px; }
      .help-cards { display: grid; gap: 12px; grid-template-columns: repeat(2, minmax(0, 1fr)); list-style: none; margin: 0; padding: 0; }
      .help-cards li { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); display: grid; gap: 4px; padding: 16px 18px; }
      .help-cards li { position: relative; }
      .help-cards li:hover { border-color: var(--line-accent); }
      .help-cards a { color: var(--ink); font-size: 16px; font-weight: 600; text-decoration: none; }
      .help-cards strong { font-weight: inherit; }
      .help-cards a::after { content: ""; inset: 0; position: absolute; }
      .help-cards a:focus-visible { outline: none; }
      .help-cards li:has(a:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
      .help-cards span { color: var(--ink-soft); font-size: 14px; line-height: 1.5; }
      .help-cards [hidden], .band[hidden] { display: none; }
      .help-category > p { margin-top: -8px; }
      @media (max-width: 760px) { .help-cards { grid-template-columns: 1fr; } }`;

const ARTICLE_STYLE = `
      article.help-article { max-width: 760px; }
      article.help-article h2 { margin-top: 32px; }
      article.help-article p code, article.help-article li code { overflow-wrap: anywhere; }
      .help-steps { display: grid; gap: 10px; margin: 0 0 16px; padding-left: 24px; }
      .help-code { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-lg); font-size: 14px; line-height: 1.55; margin: 0 0 16px; overflow-x: auto; padding: 14px 16px; white-space: pre; }
      .help-note { border-left: 3px solid var(--accent); padding-left: 14px; }
      .help-video { aspect-ratio: 16 / 9; border: 0; border-radius: var(--radius-lg); margin: 0 0 24px; width: 100%; }
      .help-meta { color: var(--ink-muted); font-size: 14px; }
      .help-crumb { font-size: 14px; margin: 0 0 12px; }`;

const searchScript = (newLook) => `
    <script nonce="__SFK_NONCE__">
      (() => {
        const input = document.getElementById("help-q");
        const count = document.getElementById("help-count");
        const cards = [...document.querySelectorAll("[data-help-card]")];
        const run = () => {
          const words = input.value.toLowerCase().split(/\\s+/).filter(Boolean);
          let shown = 0;
          for (const card of cards) {
            const hit = words.every((word) => card.dataset.search.includes(word));
            card.hidden = !hit;
            if (hit) shown += 1;
          }
          for (const band of document.querySelectorAll(".help-category")) {
            band.hidden = !band.querySelector("[data-help-card]:not([hidden])");${
              newLook
                ? `
            band.querySelector(".help-group").open = words.length > 0;`
                : ""
            }
          }
          count.textContent = words.length ? (shown ? shown + (shown === 1 ? " article" : " articles") : "No articles match. Try fewer words, or email support@seofixkit.com.") : "";
        };
        input.addEventListener("input", run);
        if (input.value) run();${
          newLook
            ? `
        const openTarget = () => {
          const group = document.getElementById(location.hash.slice(1))?.querySelector(".help-group");
          if (group) group.open = true;
        };
        addEventListener("hashchange", openTarget);
        openTarget();`
            : ""
        }
      })();
    </script>`;

const SWITCHED_ARTICLES = { referrals: "referrals", "report-domains": "reportDomains" };

/** @param {{ features?: Record<string, boolean> }} installs an article about a feature that is switched off stays
 * reachable by its link, but isn't listed or suggested.
 */
const listedArticles = (installs = {}) =>
  HELP_ARTICLES.filter((article) => installs.features?.[SWITCHED_ARTICLES[article.slug]] !== false);

const articleCount = (count) => `${count} ${count === 1 ? "article" : "articles"}`;

const categoryCards = (articles, origin, newLook, open) => {
  const cards = `<ul class="help-cards">${articles.map((article) => articleCard(article, origin)).join("")}
        </ul>`;
  return newLook
    ? `<details class="help-group"${open ? " open" : ""}><summary>${articleCount(articles.length)}</summary>${cards}</details>`
    : cards;
};

const INDEX_PAGES = [
  { title: "Help center", path: "/docs", words: "docs help articles support" },
  { title: "API reference", path: "/docs/api", words: "api rest endpoints openapi developer" },
  { title: "SEO issue library", path: "/issues", words: "issues problems checks explained fix" },
  { title: "SEO glossary", path: "/glossary", words: "glossary terms definitions" },
  { title: "Every check we run", path: "/checks", words: "checks rules audit list" },
  { title: "How we score", path: "/methodology", words: "score methodology points weights" },
  { title: "SEO myths", path: "/seo-myths", words: "myths facts" },
  { title: "Changelog", path: "/changelog", words: "changelog new release updates" },
  { title: "Support", path: "/support", words: "support contact email chat" }
];

/** @param {{ features?: Record<string, boolean> }} [installs]
 * @returns {{ title: string, path: string, words: string }[]} every help article, issue explanation, glossary term and
 * docs page, as the title, the path and extra words to match, for the app's Help search. Switched-off features stay out.
 */
export function helpSearchIndex(installs = {}) {
  const area = Object.fromEntries(ISSUE_AREAS.map((item) => [item.id, item.title]));
  const category = Object.fromEntries(HELP_CATEGORIES.map((item) => [item.id, item.title]));
  return [
    ...listedArticles(installs).map((article) => ({
      title: article.title,
      path: `/docs/${article.slug}`,
      words: [category[article.category], ...(article.keywords || [])].filter(Boolean).join(" ")
    })),
    ...ISSUE_LIBRARY.map((entry) => ({
      title: entry.name,
      path: `/issues/${entry.slug}`,
      words: area[entry.area] || ""
    })),
    ...GLOSSARY.map((entry) => ({ title: entry.term, path: `/glossary/${entry.slug}`, words: "glossary definition" })),
    ...INDEX_PAGES
  ];
}

export function helpIndexHtml(origin, query = "", installs = {}, { newLook = false } = {}) {
  const q = String(query || "")
    .trim()
    .slice(0, 80);
  const listed = listedArticles(installs);
  const shown = q ? listed.filter((article) => matches(article, q)) : listed;
  const categories = HELP_CATEGORIES.map((category) => {
    const articles = shown.filter((article) => article.category === category.id);
    return `
      <section class="band help-category" id="${category.id}"${articles.length ? "" : " hidden"}>
        <h2>${escapeHtml(category.title)}</h2>
        <p>${escapeHtml(category.description)}</p>
        ${categoryCards(articles, origin, newLook, Boolean(q))}
      </section>`;
  }).join("");
  const html = publicProductPageHtml({
    origin,
    path: "/docs",
    title: "Help center and API docs",
    description:
      "Search the SEO Fix Kit help center: run an audit, verify a site, ship fixes by pull request or CMS, connect Google and GitHub, billing, the API and MCP.",
    eyebrow: "Help center",
    heading: "How can we help?",
    lead: `${listed.length} short articles, from your first audit to proven fixes. Every article is also plain Markdown for AI assistants.`,
    extraStyle: HELP_STYLE,
    body: `
      <form class="help-search" role="search" action="${origin}/docs" method="get" toolname="search_help_center" tooldescription="Search the SEO Fix Kit help center articles. Use it when someone asks how to do something in SEO Fix Kit, such as verifying a site or getting a refund. Returns matching help articles. Example: verify">
        <label for="help-q">Search the help center</label>
        <input id="help-q" name="q" type="search" value="${escapeHtml(q)}" placeholder="Search help" autocomplete="off" toolparamdescription="Words to search for, like verify, refund or webhook" />
        <p class="help-count" id="help-count" aria-live="polite">${q ? (shown.length ? `${shown.length} ${shown.length === 1 ? "article" : "articles"}` : "No articles match. Try fewer words, or email support@seofixkit.com.") : ""}</p>
      </form>
      ${categories}
      <section class="band">
        <h2>Still stuck?</h2>
        <p>Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> or use the chat on <a href="${origin}/support">Support</a>. Developers: the <a href="${origin}/docs/api-keys">API</a>, <a href="${origin}/docs/webhooks">webhooks</a> and <a href="${origin}/docs/mcp">MCP server</a> each have their own article, and the <a href="${origin}/docs/api">API reference</a> lists every endpoint.</p>
      </section>`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: "SEO Fix Kit help center",
        url: `${origin}/docs`,
        hasPart: listed.map((article) => ({
          "@type": "TechArticle",
          headline: article.title,
          url: `${origin}/docs/${article.slug}`
        }))
      }
    ],
    scripts: searchScript(newLook)
  });
  return html;
}

const videoBlock = (video) =>
  video?.youtubeId
    ? `<iframe class="help-video" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.youtubeId)}" title="${escapeHtml(video.title)}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>`
    : "";

export function helpInstallLinks(env = {}) {
  const chrome = String(env.CHROME_EXTENSION_URL || "");
  return {
    chrome: /^https:\/\/chromewebstore\.google\.com\//.test(chrome) ? chrome : "",
    features: {
      referrals: referralsOn(env),
      sitemapSubmit: sitemapScopeReady(env),
      sso: ssoProviders(env).length > 0,
      shopifyFixes: liveCmsNames(env).includes("Shopify"),
      webflowFixes: liveCmsNames(env).includes("Webflow"),
      reportDomains: reportDomainsOn(env),
      metaAds: metaAdsOn(env),
      tiktokAds: tiktokAdsOn(env),
      adLibraries: metaAdsOn(env) || tiktokAdsOn(env)
    }
  };
}

export const helpArticleLookFinal = (slug) => Boolean(helpArticle(slug));

const eventNames = (paragraphs) => {
  const names = [];
  let prefix = "";
  for (const [, text] of paragraphs.join("").matchAll(/<code>([^<]*)<\/code>/g)) {
    if (/^[a-z_]+\.[a-z_.]+$/.test(text)) {
      prefix = text.split(".")[0];
      names.push(text);
    } else if (/^\.[a-z_]+$/.test(text) && prefix) names.push(`${prefix}${text}`);
  }
  return [...new Set(names)];
};

const EVENT_HEADING = "<h2>Events</h2>";

const withEventGrid = (blocks) => {
  const at = blocks.indexOf(EVENT_HEADING);
  if (at < 0) return blocks;
  let end = at + 1;
  while (end < blocks.length && blocks[end].startsWith("<p>")) end += 1;
  const paragraphs = blocks.slice(at + 1, end);
  const names = eventNames(paragraphs);
  if (names.length < 8) return blocks;
  const grid = `<ul class="event-grid" aria-label="${names.length} event names">${names.map((name) => `<li><code>${name}</code></li>`).join("")}</ul>`;
  const notes = `<details class="fold event-notes"><summary>What each event means</summary>${paragraphs.join("")}</details>`;
  return [...blocks.slice(0, at + 1), grid, notes, ...blocks.slice(end)];
};

const helpSideNav = (origin, current, installs) => {
  const listed = listedArticles(installs);
  const groups = HELP_CATEGORIES.map((category) => {
    const articles = listed.filter((item) => item.category === category.id);
    if (!articles.length) return "";
    const open = articles.some((item) => item.slug === current.slug);
    const links = articles
      .map(
        (item) =>
          `<li><a href="${origin}/docs/${item.slug}"${item.slug === current.slug ? ' aria-current="page"' : ""}>${escapeHtml(item.title)}</a></li>`
      )
      .join("");
    return `
          <details${open ? " open" : ""}><summary>${escapeHtml(category.title)}</summary><ul>${links}</ul></details>`;
  }).join("");
  return `<nav class="side-nav side-help" aria-label="Help center">
          <a class="side-title side-home" href="${origin}/docs">Help center</a>${groups}
        </nav>`;
};

const helpJumpNav = (origin, current, installs) => {
  const listed = listedArticles(installs);
  const category = HELP_CATEGORIES.find((item) => item.id === current.category);
  const groups = HELP_CATEGORIES.map((group) => {
    const articles = listed.filter((item) => item.category === group.id);
    if (!articles.length) return "";
    return `<li><span>${escapeHtml(group.title)}</span><ul>${articles
      .map(
        (item) =>
          `<li><a href="${origin}/docs/${item.slug}"${item.slug === current.slug ? ' aria-current="page"' : ""}>${escapeHtml(item.title)}</a></li>`
      )
      .join("")}</ul></li>`;
  }).join("");
  return `<details class="help-jump"><summary>All help articles${category ? `<span>In ${escapeHtml(category.title)}</span>` : ""}</summary><nav aria-label="Help center"><ul><li><a href="${origin}/docs">Help center home</a></li>${groups}</ul></nav></details>`;
};

export function helpArticleHtml(origin, slug, installs = {}, { newLook = false } = {}) {
  const article = helpArticle(slug);
  if (!article) return null;
  const category = HELP_CATEGORIES.find((item) => item.id === article.category);
  const url = `${origin}/docs/${article.slug}`;
  const listed = new Set(listedArticles(installs));
  const related = (article.related || []).map(helpArticle).filter((item) => listed.has(item));
  const structuredData = [
    {
      "@context": "https://schema.org",
      "@type": article.steps ? "HowTo" : "TechArticle",
      ...(article.steps
        ? { name: article.title, step: article.steps.map((text) => ({ "@type": "HowToStep", text })) }
        : { headline: article.title }),
      description: article.summary,
      url,
      dateModified: article.updated,
      publisher: { "@type": "Organization", name: "SEO Fix Kit", url: origin }
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Help center", item: `${origin}/docs` },
        { "@type": "ListItem", position: 2, name: article.title, item: url }
      ]
    }
  ];
  if (article.video?.youtubeId) {
    structuredData.push({
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: article.video.title,
      description: article.summary,
      thumbnailUrl: `https://i.ytimg.com/vi/${article.video.youtubeId}/hqdefault.jpg`,
      uploadDate: article.video.uploaded,
      embedUrl: `https://www.youtube-nocookie.com/embed/${article.video.youtubeId}`
    });
  }
  const crumbLinks = `<a href="${origin}/docs">Help center</a> · <a href="${origin}/docs#${article.category}">${escapeHtml(category?.title || "")}</a>`;
  const articleBody = (withCrumb) => `
      <article class="band help-article">${
        withCrumb
          ? `
        <p class="help-crumb">${crumbLinks}</p>`
          : ""
      }
        ${videoBlock(article.video)}
        ${article.steps ? `<ol class="help-steps">${article.steps.map((step) => `<li>${inline(step, origin)}</li>`).join("")}</ol>` : ""}
        ${(newLook ? withEventGrid : (blocks) => blocks)(
          article.body.map((block) => blockHtml(block, origin, installs, newLook)).filter(Boolean)
        ).join("\n        ")}
        <p class="help-meta">Updated ${escapeHtml(article.updated)} · <a href="${url}.md">Markdown</a></p>
      </article>`;
  const relatedBand = (listClass) =>
    related.length
      ? `
      <section class="band">
        <h2>Related help articles</h2>
        <ul class="${listClass}">${related.map((item) => articleCard(item, origin)).join("")}
        </ul>
      </section>`
      : "";
  const html = publicProductPageHtml({
    origin,
    path: `/docs/${article.slug}`,
    title: article.seoTitle || article.title,
    description: article.summary,
    eyebrow: category ? category.title : "Help center",
    heading: article.title,
    lead: article.summary,
    extraStyle: ARTICLE_STYLE,
    structuredData,
    ...(newLook ? { eyebrowHtml: `<p class="help-crumb eyebrow hero-crumb">${crumbLinks}</p>` } : {}),
    body: newLook
      ? `
      <div class="side-layout">
        ${helpSideNav(origin, article, installs)}
        <div class="side-body">${helpJumpNav(origin, article, installs)}${articleBody(false)}${relatedBand("help-cards related-list")}
        </div>
      </div>`
      : `${articleBody(true)}${relatedBand("help-cards")}`
  });
  return html;
}

export function helpMarkdown(origin, slug, installs = {}) {
  const article = helpArticle(slug);
  return article ? helpArticleMarkdown(article, origin, installs) : null;
}

export const llmsFullText = (origin, env = {}) =>
  `${llmsText(origin, env)}
# Help center (full text)

${HELP_ARTICLES.map((article) => helpArticleMarkdown(article, origin, helpInstallLinks(env))).join("\n---\n\n")}`;
