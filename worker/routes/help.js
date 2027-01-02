import { escapeHtml } from "../../shared/html.js";
import { HELP_ARTICLES, HELP_CATEGORIES, helpArticle, helpArticleMarkdown } from "../../shared/help-articles.js";
import { ISSUE_AREAS, ISSUE_LIBRARY } from "../../shared/issue-library.js";
import { GLOSSARY } from "../../shared/glossary.js";
import { llmsText, publicProductPageHtml } from "./pages.js";
import { legalContents, longDate } from "./pages/layout.js";
import { sitemapScopeReady } from "../lib/google.js";
import { referralsOn } from "../lib/referrals.js";
import { ssoProviders } from "../lib/sso.js";
import { liveCmsNames } from "../lib/integration-ready.js";
import { metaAdsOn, tiktokAdsOn } from "../lib/ad-libraries.js";
import { reportDomainsOn } from "../lib/report-domain-claims.js";
import { filterEmptyHtml } from "../lib/new-look.js";
import { searchTerm, searchTries } from "../../shared/quoted-value.js";
import { finder } from "../../shared/find-match.js";

/** @typedef {NonNullable<ReturnType<typeof helpArticle>> & { video?: { youtubeId?: string, title?: string, uploaded?: string } }} HelpArticle */
/** @typedef {import("../../shared/help-articles.js").HelpBlock & { id?: string, anchors?: boolean }} HelpBlock */
/** @typedef {import("../../shared/help-articles.js").HelpInstalls} HelpInstalls */

/** @param {string} origin
 * @param {string | undefined} text */
const inline = (text, origin) =>
  escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
      const url = href.startsWith("/") ? `${origin}${href}` : href;
      const external = /^https?:/.test(href) && !href.startsWith(origin);
      return `<a href="${url}"${external ? ' rel="noopener"' : ""}>${label}</a>`;
    });

/** @param {HelpBlock} block
 * @param {string} item */
const itemId = (block, item) => {
  const name = block.anchors && /^\*\*([^*]+)\*\*/.exec(item)?.[1];
  return name ? ` id="${name.toLowerCase().replace(/[^a-z0-9]+/g, "")}"` : "";
};

/** @param {string} origin
 * @param {HelpBlock | string} block
 * @param {HelpInstalls} [installs] */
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

/** @param {unknown} text
 * @returns {string} lowercase, with typographic apostrophes and quotes made straight, so either kind finds the other.
 * Runs on the server and, as source text, in the help center's own search script.
 */
const foldText = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[‘’‚‛ʼ′]/g, "'")
    .replace(/[“”„‟″«»]/g, '"');

/** @param {HelpArticle} article */
const searchText = (article) =>
  foldText([article.title, article.summary, ...(article.keywords || [])].join(" , ")).replace(/\s+/g, " ");

/** @param {HelpArticle} article */
const bodyText = (article) => foldText(helpArticleMarkdown(article, "")).replace(/\s+/g, " ");

/** @param {HelpArticle} article */
const bodyWords = (article) =>
  [
    ...new Set(
      bodyText(article)
        .split(" ")
        .map((word) => word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
        .filter((word) => word.length > 2)
    )
  ].join(" ");

/** @param {unknown} query */
export const queryTries = (query) => searchTries(query).map((term) => foldText(term).split(/\s+/).filter(Boolean));

const holds = finder();

/** @typedef {{ title: string, summary: string, text: string, group?: string }} SearchEntry */

/** @param {SearchEntry} entry lowercase title, summary with keywords, body and category title
 * @param {string[]} words lowercase query words
 * @returns {number} 0 unless every word starts a word somewhere in the entry; otherwise higher for title hits, then
 * summary hits, then body hits, with bonuses when the title starts with or holds the whole query, when the keywords hold
 * the whole question as typed and when the category is what was named. Runs on the server and, as source text, in the
 * help center's own search script, so both rank the same way.
 */
export function helpRank(entry, words) {
  const raw = words.join(" ");
  const typed = holds.words(raw);
  const phrase = typed.join(" ");
  if (
    !holds(`${entry.title} , ${entry.summary}`, raw) &&
    !holds(`${entry.title} , ${entry.summary} , ${entry.text}`, raw, false, true)
  )
    return 0;
  let score = 0;
  for (const word of typed) {
    if (holds(entry.title, word)) score += 100;
    else if (holds(entry.summary, word)) score += 10;
    else score += 1;
  }
  if (entry.summary.split(" , ").includes(raw)) score += 1000;
  if (entry.group && holds(entry.group, raw)) score += 500;
  if (entry.title.startsWith(phrase)) return score + 2000;
  return typed.length > 1 && entry.title.includes(phrase) ? score + 1000 : score;
}

/** @param {SearchEntry[]} entries
 * @param {string[]} words
 * @returns {number[]} each entry's rank. While any title or summary matches, a body counts only for whole words, so a
 * stem or the start of a longer word doesn't list an article. When nothing matches, generic words are dropped. Runs on
 * the server and, as source text, in the page.
 */
export function helpScores(entries, words) {
  const ranked = (/** @type {string[]} */ typed) => {
    const phrase = typed.join(" ");
    const named = entries.map((entry) => holds(`${entry.title} , ${entry.summary}`, phrase));
    const strict = named.includes(true);
    return entries.map((entry, at) =>
      !strict || named[at] || holds(`${entry.title} , ${entry.summary} , ${entry.text}`, phrase, true, true)
        ? helpRank(entry, typed)
        : 0
    );
  };
  const scores = ranked(words);
  const rest = holds.core(words.join(" "));
  if (scores.some(Boolean) || !rest.length || rest.length === holds.words(words.join(" ")).length) return scores;
  return ranked(rest);
}

/** @param {HelpArticle} article */
const searchEntry = (article) => ({
  title: foldText(article.title),
  summary: searchText(article),
  text: bodyText(article),
  group: foldText(HELP_CATEGORIES.find((category) => category.id === article.category)?.title)
});

/** @param {HelpArticle[]} articles
 * @param {string[]} words */
const rankArticles = (articles, words) => helpScores(articles.map(searchEntry), words);

/** @param {HelpArticle[]} articles
 * @param {string} query
 * @returns {number[]} each article's rank among those holding the most of a query's words, 0 for the rest */
const closestRanks = (articles, query) => {
  const near = holds.closest(
    articles.map((article) => ({
      title: foldText(article.title),
      name: searchText(article),
      text: bodyText(article)
    })),
    query
  );
  return articles.map((_, at) => (near.includes(at) ? near.length - near.indexOf(at) : 0));
};

/** @param {string} origin
 * @param {HelpArticle} article */
const articleCard = (article, origin) => `
          <li data-help-card data-slug="${escapeHtml(article.slug)}" data-search="${escapeHtml(searchText(article))}">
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

/** @param {boolean} newLook */
const searchScript = (newLook) => `
    <script nonce="__SFK_NONCE__">
      (() => {
        const holds = (${finder.toString()})();
        const helpRank = ${helpRank.toString()};
        const rank = ${helpScores.toString()};
        const fold = ${foldText.toString()};
        const searchTerm = ${searchTerm.toString()};
        const searchTries = ${searchTries.toString()};
        const input = document.getElementById("help-q");
        const count = document.getElementById("help-count");
        const bands = [...document.querySelectorAll(".help-category")];
        const tail = bands.at(-1)?.nextSibling || null;
        const items = [...document.querySelectorAll("[data-help-card]")].map((card, index) => ({
          card,
          index,
          list: card.parentElement,
          band: card.closest(".help-category"),
          title: fold(card.querySelector("strong").textContent),
          summary: card.dataset.search,
          group: fold(card.closest(".help-category").querySelector("h2").textContent),
          text: "",
          score: 1
        }));
        let body = null;
        const load = () =>
          (body ??= fetch("/help-index.json?body=1", { credentials: "same-origin" })
            .then((response) => (response.ok ? response.json() : []))
            .then((entries) => {
              const text = new Map(entries.map((entry) => [entry.path, entry.text || ""]));
              for (const item of items) item.text = text.get("/docs/" + item.card.dataset.slug) || "";
            })
            .catch(() => {}));
        const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
        const run = () => {
          const tries = searchTries(input.value).map((term) => fold(term).split(/\\s+/).filter(Boolean));
          const words = tries.find((words) => rank(items, words).some(Boolean)) || tries[0];
          const scores = words.length ? rank(items, words) : items.map(() => 1);
          const close =
            words.length && !scores.some(Boolean)
              ? holds.closest(items.map((item) => ({ title: item.title, name: item.summary, text: item.text })), input.value)
              : [];
          close.forEach((at, place) => (scores[at] = close.length - place));
          const near = close.length > 0;
          let shown = 0;
          for (const [at, item] of items.entries()) {
            item.score = scores[at];
            item.card.hidden = !item.score;
            if (item.score) shown += 1;
          }
          const order = [...items].sort((a, b) => b.score - a.score || a.index - b.index);
          for (const item of order) item.list.append(item.card);
          const best = new Map();
          for (const band of bands) {
            const own = items.filter((item) => item.band === band);
            const hits = own.filter((item) => item.score).length;
            best.set(band, Math.max(0, ...own.map((item) => item.score)) * 1000 - bands.indexOf(band));
            band.hidden = !hits;${
              newLook
                ? `
            const group = band.querySelector(".help-group");
            group.open = words.length > 0;
            group.querySelector("summary").textContent = words.length ? plural(hits, near ? "closest match" : "match", near ? "closest matches" : "matches") : plural(own.length, "article", "articles");`
                : ""
            }
          }
          const sorted = words.length ? [...bands].sort((a, b) => best.get(b) - best.get(a)) : bands;
          for (const band of sorted) band.parentElement.insertBefore(band, tail);
          count.textContent = words.length ? (near ? plural(shown, "closest match", "closest matches") : shown ? plural(shown, "article", "articles") : ${newLook ? '"Nothing matches"' : '"No articles match. Try fewer words, or email support@seofixkit.com."'}) : "";${
            newLook
              ? `
          empty.hidden = !words.length || (shown > 0 && !near);
          empty.querySelector("strong").textContent = near ? "Closest matches." : "Nothing matches.";
          empty.querySelector("[data-filter-hint]").textContent = near
            ? "None has every word. Try another word"
            : "Try another word";
          document.querySelector(".help-sections").hidden = !shown;
          for (const link of document.querySelectorAll(".help-sections a")) {
            const hits = items.filter((item) => item.score && item.band.id === link.hash.slice(1)).length;
            link.parentElement.hidden = !hits;
            link.querySelector(".side-count").textContent = hits;
          }`
              : ""
          }
        };
        const keep = () => {
          const url = new URL(location.href);
          if (input.value.trim()) url.searchParams.set("q", input.value);
          else url.searchParams.delete("q");
          history.replaceState(history.state, "", url);
        };
        input.addEventListener("input", () => {
          run();
          keep();
          load().then(run);
        });${
          newLook
            ? `
        const empty = document.querySelector(".help-search .filter-empty");
        empty.querySelector("[data-filter-clear]").addEventListener("click", (event) => {
          event.preventDefault();
          input.value = "";
          run();
          keep();
          input.focus();
        });`
            : ""
        }
        input.addEventListener("focus", load, { once: true });
        if (input.value) load().then(run);${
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

/** @param {HelpInstalls} [installs] an article about a feature that is switched off stays
 * reachable by its link, but isn't listed or suggested. */
const listedArticles = (installs = {}) =>
  HELP_ARTICLES.filter(
    (article) =>
      installs.features?.[SWITCHED_ARTICLES[/** @type {keyof typeof SWITCHED_ARTICLES} */ (article.slug)]] !== false
  );

/** @param {number} count */
const articleCount = (count) => `${count} ${count === 1 ? "article" : "articles"}`;

/** @param {number} count
 * @param {boolean} near */
const matchCount = (count, near) => `${count} ${near ? "closest " : ""}${count === 1 ? "match" : "matches"}`;

/** @param {string} origin
 * @param {HelpArticle[]} articles
 * @param {boolean} newLook
 * @param {boolean} open
 * @param {boolean} near */
const categoryCards = (articles, origin, newLook, open, near) => {
  const cards = `<ul class="help-cards">${articles.map((article) => articleCard(article, origin)).join("")}
        </ul>`;
  return newLook
    ? `<details class="help-group"${open ? " open" : ""}><summary>${open ? matchCount(articles.length, near) : articleCount(articles.length)}</summary>${cards}</details>`
    : cards;
};

/** @param {HelpArticle[]} articles */
const sectionJumps = (articles) => {
  const sections = HELP_CATEGORIES.map(
    (category) =>
      /** @type {const} */ ([
        category,
        articles.filter((/** @type {HelpArticle} */ article) => article.category === category.id).length
      ])
  );
  return `
      <nav class="help-sections" aria-label="Help sections"${articles.length ? "" : " hidden"}><ul>${sections
        .map(
          ([category, count]) =>
            `<li${count ? "" : " hidden"}><a href="#${category.id}">${escapeHtml(category.title)} <span class="side-count">${count}</span></a></li>`
        )
        .join("")}</ul></nav>`;
};

const INDEX_PAGES = [
  { title: "Help centre", path: "/docs", words: "docs help articles support" },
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
 * @param {{ withBody?: boolean }} [options] withBody adds each help article's body words as text, for the help center's
 * own search
 * @returns {{ title: string, path: string, words: string, group?: string, text?: string }[]} every help article, issue explanation, glossary term and
 * docs page, as the title, the path and extra words to match, for the app's Help search. Switched-off features stay out.
 */
export function helpSearchIndex(installs = {}, { withBody = false } = {}) {
  const area = Object.fromEntries(ISSUE_AREAS.map((item) => [item.id, item.title]));
  const category = Object.fromEntries(HELP_CATEGORIES.map((item) => [item.id, item.title]));
  return [
    ...listedArticles(installs).map((article) => ({
      title: article.title,
      path: `/docs/${article.slug}`,
      words: (article.keywords || []).join(" "),
      group: category[article.category] || "",
      ...(withBody ? { text: bodyWords(article) } : {})
    })),
    ...ISSUE_LIBRARY.map((entry) => ({
      title: entry.name,
      path: `/issues/${entry.slug}`,
      words: "",
      group: area[entry.area] || ""
    })),
    ...GLOSSARY.map((entry) => ({
      title: entry.term,
      path: `/glossary/${entry.slug}`,
      words: "",
      group: "glossary definition"
    })),
    ...INDEX_PAGES
  ];
}

/** @param {string} origin
 * @param {HelpInstalls} [installs] */
export function helpIndexHtml(origin, query = "", installs = {}, { newLook = false } = {}) {
  const q = String(query || "")
    .trim()
    .slice(0, 80);
  const listed = listedArticles(installs);
  const tries = queryTries(q);
  const words = tries.find((words) => rankArticles(listed, words).some(Boolean)) || tries[0];
  const exact = words.length ? rankArticles(listed, words) : listed.map(() => 1);
  const close = words.length && !exact.some(Boolean) ? closestRanks(listed, q) : [];
  const near = close.some(Boolean);
  const ranks = near ? close : exact;
  const scores = new Map(listed.map((article, at) => [article, ranks[at]]));
  const shown = listed
    .filter((article) => scores.get(article))
    .sort(
      (a, b) =>
        /** @type {number} */ (scores.get(b)) - /** @type {number} */ (scores.get(a)) ||
        listed.indexOf(a) - listed.indexOf(b)
    );
  /** @param {typeof HELP_CATEGORIES[number]} category */
  const best = (category) => shown.find((article) => article.category === category.id);
  const groups = words.length
    ? [...HELP_CATEGORIES].sort((a, b) => {
        const [first, second] = [best(a), best(b)];
        return (
          /** @type {number} */ (second ? scores.get(second) : 0) -
            /** @type {number} */ (first ? scores.get(first) : 0) ||
          HELP_CATEGORIES.indexOf(a) - HELP_CATEGORIES.indexOf(b)
        );
      })
    : HELP_CATEGORIES;
  const categories = groups
    .map((category) => {
      const articles = shown.filter((article) => article.category === category.id);
      return `
      <section class="band help-category" id="${category.id}"${articles.length ? "" : " hidden"}>
        <h2>${escapeHtml(category.title)}</h2>
        <p>${escapeHtml(category.description)}</p>
        ${categoryCards(articles, origin, newLook, words.length > 0, near)}
      </section>`;
    })
    .join("");
  const html = publicProductPageHtml({
    origin,
    path: "/docs",
    title: "Help centre and API docs",
    description:
      "Search the SEO Fix Kit help centre: run an audit, verify a site, ship fixes by pull request or CMS, connect Google and GitHub, billing, the API and MCP.",
    eyebrow: "Help centre",
    heading: "How can we help?",
    lead: `${listed.length} short articles, from your first audit to proven fixes. Every article is also plain Markdown for AI assistants.`,
    extraStyle: HELP_STYLE,
    ...(newLook ? { mainClass: "nl-reading", closing: "light" } : {}),
    body: `
      <form class="help-search" role="search" action="${origin}/docs" method="get" toolname="search_help_center" tooldescription="Search the SEO Fix Kit help centre articles. Use it when someone asks how to do something in SEO Fix Kit, such as verifying a site or getting a refund. Returns matching help articles. Example: verify">
        <label for="help-q">Search the help centre</label>
        <input id="help-q" name="q" type="search" value="${escapeHtml(q)}" placeholder="Search help" autocomplete="off" toolparamdescription="Words to search for, like verify, refund or webhook" />
        ${
          newLook
            ? filterEmptyHtml({
                shown: Boolean(q) && (!shown.length || near),
                near,
                also: ', or email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>',
                clearHref: `${origin}/docs`
              })
            : ""
        }<p class="help-count" id="help-count" aria-live="polite">${q ? (near ? matchCount(shown.length, true) : shown.length ? `${shown.length} ${shown.length === 1 ? "article" : "articles"}` : newLook ? "Nothing matches" : "No articles match. Try fewer words, or email support@seofixkit.com.") : ""}</p>
      </form>${newLook ? sectionJumps(shown) : ""}
      ${categories}
      <section class="band">
        <h2>Still stuck?</h2>
        <p>Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> or use the chat on <a href="${origin}/support">Support</a>. Developers: the <a href="${origin}/docs/api-keys">API</a>, <a href="${origin}/docs/webhooks">webhooks</a> and <a href="${origin}/docs/mcp">MCP server</a> each have their own article, and the <a href="${origin}/docs/api">API reference</a> lists every endpoint.</p>
      </section>`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        name: "SEO Fix Kit help centre",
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

/** @param {HelpArticle["video"]} video */
const videoBlock = (video) =>
  video?.youtubeId
    ? `<iframe class="help-video" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.youtubeId)}" title="${escapeHtml(video.title)}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>`
    : "";

/** @param {Partial<Env>} [env] */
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

/** @param {string} slug */
export const helpArticleLookFinal = (slug) => Boolean(helpArticle(slug));

/** @param {string[]} paragraphs */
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

/** @param {string[]} blocks */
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

/** @param {string} origin
 * @param {HelpArticle} current
 * @param {HelpInstalls} installs */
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
  return `<nav class="side-nav side-help" aria-label="Help centre">
          <a class="side-title side-home" href="${origin}/docs">Help centre</a>${groups}
        </nav>`;
};

/** @param {string} origin
 * @param {HelpArticle} current
 * @param {HelpInstalls} installs */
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
  return `<details class="help-jump"><summary>All help articles${category ? `<span>In ${escapeHtml(category.title)}</span>` : ""}</summary><nav aria-label="Help centre"><ul><li><a href="${origin}/docs">Help centre home</a></li>${groups}</ul></nav></details>`;
};

/** @param {string} body */
const onThisPage = (body) => {
  const contents = legalContents(body);
  return `${contents.body}${contents.toc}`;
};

/** @param {string} origin
 * @param {string} slug
 * @param {HelpInstalls} [installs] */
export function helpArticleHtml(origin, slug, installs = {}, { newLook = false } = {}) {
  const article = /** @type {HelpArticle | null} */ (helpArticle(slug));
  if (!article) return null;
  const category = HELP_CATEGORIES.find((item) => item.id === article.category);
  const url = `${origin}/docs/${article.slug}`;
  const listed = new Set(listedArticles(installs));
  const related = /** @type {HelpArticle[]} */ (
    (article.related || []).map(helpArticle).filter((item) => listed.has(/** @type {HelpArticle} */ (item)))
  );
  /** @type {Array<Record<string, unknown>>} */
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
        { "@type": "ListItem", position: 1, name: "Help centre", item: `${origin}/docs` },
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
  const crumbLinks = `<a href="${origin}/docs">Help centre</a> › <a href="${origin}/docs#${article.category}">${escapeHtml(category?.title || "")}</a>`;
  /** @param {boolean} withCrumb */
  const articleBody = (withCrumb) => `
      <article class="band help-article">${
        withCrumb
          ? `
        <p class="help-crumb">${crumbLinks}</p>`
          : ""
      }
        ${videoBlock(article.video)}
        ${article.steps ? `<ol class="help-steps">${article.steps.map((step) => `<li>${inline(step, origin)}</li>`).join("")}</ol>` : ""}
        ${(newLook ? withEventGrid : (/** @type {string[]} */ blocks) => blocks)(
          article.body.map((block) => blockHtml(block, origin, installs, newLook)).filter(Boolean)
        ).join("\n        ")}
        <p class="help-meta">Updated ${newLook ? `<time datetime="${escapeHtml(article.updated)}">${longDate(String(article.updated))}</time>` : escapeHtml(article.updated)} · <a href="${url}.md">Markdown</a></p>
      </article>`;
  /** @param {string} listClass */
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
    eyebrow: category ? category.title : "Help centre",
    heading: article.title,
    lead: article.summary,
    extraStyle: ARTICLE_STYLE,
    structuredData,
    ...(newLook ? { mainClass: "nl-reading", closing: "light" } : {}),
    ...(newLook ? { eyebrowHtml: `<p class="help-crumb eyebrow hero-crumb">${crumbLinks}</p>` } : {}),
    body: newLook
      ? `
      <div class="side-layout">
        ${helpSideNav(origin, article, installs)}
        <div class="side-body">${helpJumpNav(origin, article, installs)}${onThisPage(`${articleBody(false)}${relatedBand("help-cards related-list")}`)}
        </div>
      </div>`
      : `${articleBody(true)}${relatedBand("help-cards")}`
  });
  return html;
}

/** @param {string} origin
 * @param {string} slug
 * @param {HelpInstalls} [installs] */
export function helpMarkdown(origin, slug, installs = {}) {
  const article = helpArticle(slug);
  return article ? helpArticleMarkdown(article, origin, installs) : null;
}

/** @param {string} origin
 * @param {Partial<Env>} [env] */
export const llmsFullText = (origin, env = {}) =>
  `${llmsText(origin, env)}
# Help centre (full text)

${HELP_ARTICLES.map((article) => helpArticleMarkdown(article, origin, helpInstallLinks(env))).join("\n---\n\n")}`;
