import { articleFor, COMPARISONS, lowerFirst, shortTerm } from "../../shared/acquisition-pages.js";
import { escapeHtml } from "../../shared/html.js";
import { GLOSSARY, GLOSSARY_BY_SLUG, GLOSSARY_CATEGORIES } from "../../shared/glossary.js";
import { INTEGRATIONS, INTEGRATION_CATEGORIES, integrationAsServed } from "../../shared/integrations-catalog.js";
import { readyIntegrations } from "../lib/integration-ready.js";
import { TEMPLATES, TEMPLATE_TYPES } from "../../shared/templates.js";
import { fitTitle, publicProductPageHtml } from "./pages.js";

const esc = escapeHtml;

const metaDescription = (text) => (text.length > 158 ? `${text.slice(0, 155).replace(/\s+\S*$/, "")}…` : text);

const GROWTH_STYLE = `
      .growth-grid { display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .growth-card { color: inherit; display: grid; gap: 6px; align-content: start; text-decoration: none; }
      .growth-card:hover { text-decoration: none; transform: translateY(-1px); }
      .growth-card h3 { color: var(--ink); font-size: 16px; margin: 0; }
      .growth-card p { color: var(--ink-soft); font-size: 14px; font-weight: 400; line-height: 1.5; margin: 0; }
      .growth-tag { color: var(--accent); font-family: var(--font-mono); font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
      .growth-tag.soon { color: var(--ink-muted); }
      .growth-section { border-top: 1px solid var(--line); padding: 32px 0; }
      .growth-section > h2 { margin-bottom: 20px; }
      .growth-steps { display: grid; gap: 10px; margin: 0; padding-left: 22px; }
      .growth-note { color: var(--ink-muted); font-size: 14px; margin: 16px 0 0; }
      .growth-crumbs { color: var(--ink-muted); font-size: 14px; margin: 0 0 24px; }
      .growth-crumbs a { color: inherit; }
      .growth-terms { columns: 3 220px; column-gap: 24px; list-style: none; margin: 0; padding: 0; }
      .growth-terms li { break-inside: avoid; font-size: 15px; margin: 0 0 16px; }
      .growth-terms li span { color: var(--ink-soft); display: block; font-size: 14px; line-height: 1.5; margin-top: 2px; }
      .growth-preview { max-height: 420px; overflow: auto; white-space: pre; }
      .growth-actions { display: flex; flex-wrap: wrap; gap: 12px; margin: 24px 0 0; }
      @media (max-width: 860px) { .growth-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 560px) { .growth-grid { grid-template-columns: 1fr; } }`;

const crumbs = (origin, trail) =>
  `<nav class="growth-crumbs" aria-label="Breadcrumb">${trail
    .map(([href, label]) => (href ? `<a href="${origin}${href}">${esc(label)}</a>` : `<span>${esc(label)}</span>`))
    .join(" › ")}</nav>`;

const breadcrumbLd = (origin, trail) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: trail.map(([href, label], index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: label,
    item: `${origin}${href}`
  }))
});

const itemListLd = (origin, name, items) => ({
  "@context": "https://schema.org",
  "@type": "ItemList",
  name,
  itemListElement: items.map(([path, label], index) => ({
    "@type": "ListItem",
    position: index + 1,
    url: `${origin}${path}`,
    name: label
  }))
});

const card = (origin, href, title, text, tag = "", tagClass = "") =>
  `<a class="card growth-card" href="${origin}${href}">${tag ? `<span class="growth-tag${tagClass}">${esc(tag)}</span>` : ""}<h3>${esc(title)}</h3><p>${esc(text)}</p></a>`;

const matters = (term) => {
  const words = shortTerm(term);
  return / and /.test(words) || (/[a-z]s$/.test(words) && !/(ss|us|is)$/.test(words)) ? "matter" : "matters";
};

const list = (items) => items.map((item) => `<li>${esc(item)}</li>`).join("");

const servedIntegrations = (env) => {
  const ready = readyIntegrations(env);
  return INTEGRATIONS.map((item) => integrationAsServed(item, ready));
};

export function integrationsIndexHtml(origin, env = {}) {
  const integrations = servedIntegrations(env);
  const live = integrations.filter((item) => item.status === "live").length;
  const sections = INTEGRATION_CATEGORIES.map((category) => {
    const items = integrations.filter((item) => item.category === category.id);
    return `
      <section class="growth-section" aria-labelledby="int-${category.id}">
        <h2 id="int-${category.id}">${esc(category.label)}</h2>
        <div class="growth-grid">
          ${items
            .map((item) =>
              card(
                origin,
                `/integrations/${item.slug}`,
                item.name,
                item.summary,
                item.status === "soon" ? item.soonLabel || "Coming soon" : "",
                " soon"
              )
            )
            .join("\n          ")}
        </div>
      </section>`;
  }).join("");
  return publicProductPageHtml({
    origin,
    path: "/integrations",
    title: "Integrations: Search Console, GitHub, WordPress",
    description: `${live} live SEO Fix Kit integrations: bring in your search data, ship fixes to your code or CMS, and alert Slack, Jira or your own tools.`,
    eyebrow: "Integrations",
    heading: "Integrations for the tools you already use.",
    lead: "Bring in your own search data to rank fixes by traffic, ship fixes straight to your site, and send problems to the place your team already works.",
    body: sections,
    structuredData: [
      itemListLd(
        origin,
        "SEO Fix Kit integrations",
        INTEGRATIONS.map((item) => [`/integrations/${item.slug}`, item.name])
      )
    ],
    faq: [
      {
        q: "Do integrations cost extra?",
        a: "No. Each integration is included with the plan it needs, which its page says. There are no add-on fees."
      },
      {
        q: "Can SEO Fix Kit change my site without asking?",
        a: "No. Search data connections are read-only. Changes to WordPress, Shopify or Webflow are previewed and applied only when you approve them, and each can be undone. GitHub fixes arrive as pull requests that you merge yourself."
      },
      {
        q: "How do I disconnect?",
        a: "Remove any connection from Sites in your account. Disconnecting Google also revokes our access at Google."
      }
    ],
    extraStyle: GROWTH_STYLE
  });
}

export function integrationHtml(origin, slug, env = {}) {
  const integrations = servedIntegrations(env);
  const item = integrations.find((entry) => entry.slug === slug);
  if (!item) return null;
  const category = INTEGRATION_CATEGORIES.find((entry) => entry.id === item.category);
  const siblings = integrations.filter((entry) => entry.category === item.category && entry.slug !== item.slug);
  const trail = [
    ["/integrations", "Integrations"],
    [`/integrations/${item.slug}`, item.name]
  ];
  return publicProductPageHtml({
    origin,
    path: `/integrations/${item.slug}`,
    title: `${item.name} integration`,
    description: metaDescription(`${item.summary} How it works and how to set it up.`),
    eyebrow: item.status === "soon" ? `${category.label} · ${item.soonLabel || "Coming soon"}` : category.label,
    heading: `SEO Fix Kit + ${item.name}`,
    lead: `The ${item.name} integration ${item.status === "soon" ? "will let" : "lets"} you ${lowerFirst(item.summary)}`,
    breadcrumbs: crumbs(origin, trail),
    body: `
      <section class="growth-section">
        <h2>What the ${esc(item.name)} integration does</h2>
        <p>${esc(`The ${item.name} integration ${item.status === "soon" ? "will do" : "does"} ${item.does.length === 1 ? "one thing" : `${item.does.length} things`} for SEO Fix Kit users:`)}</p>
        <ul class="check-list">${list(item.does)}</ul>
        ${item.plan ? `<p class="growth-note">${esc(item.plan)}</p>` : ""}
      </section>
      <section class="growth-section">
        <h2>${item.status === "soon" ? `When the ${esc(item.name)} integration ships` : `How to set up the ${esc(item.name)} integration`}</h2>
        <p>${esc(item.status === "soon" ? `The ${item.name} integration is not live yet. Here is where it stands:` : `The ${item.name} integration takes ${item.steps.length === 1 ? "one step" : `${item.steps.length} steps`} to set up:`)}</p>
        <ol class="growth-steps">${list(item.steps)}</ol>
        ${item.docs ? `<p class="growth-note"><a class="link-arrow" href="${item.docs.startsWith("https://") ? item.docs : `${origin}${item.docs}`}">More detail</a></p>` : ""}
      </section>
      ${
        siblings.length
          ? `<section class="growth-section">
        <h2>More ${esc(category.label.toLowerCase())}</h2>
        <div class="growth-grid">${siblings
          .map((entry) => card(origin, `/integrations/${entry.slug}`, entry.name, entry.summary))
          .join("")}</div>
        <p class="growth-note"><a href="${origin}/integrations">All integrations</a></p>
      </section>`
          : ""
      }`,
    structuredData: [breadcrumbLd(origin, trail)],
    extraStyle: GROWTH_STYLE
  });
}

const firstSentence = (text) => String(text).split(/(?<=[.!?])\s+/)[0];

const glossaryLink = (origin, entry) => `<a href="${origin}/glossary/${entry.slug}">${esc(entry.term)}</a>`;

export function glossaryIndexHtml(origin) {
  const sections = GLOSSARY_CATEGORIES.map((category) => {
    const terms = GLOSSARY.filter((entry) => entry.category === category.id).sort((a, b) =>
      a.term.localeCompare(b.term)
    );
    return `
      <section class="growth-section" aria-labelledby="g-${category.id}">
        <h2 id="g-${category.id}">${esc(category.label)}</h2>
        <ul class="growth-terms">${terms.map((entry) => `<li>${glossaryLink(origin, entry)}<span>${esc(firstSentence(entry.definition))}</span></li>`).join("")}</ul>
      </section>`;
  }).join("");
  return publicProductPageHtml({
    origin,
    path: "/glossary",
    title: "SEO glossary: technical SEO and AI search terms",
    description: `${GLOSSARY.length} SEO terms explained in plain words, from canonical tags and hreflang to Core Web Vitals, AI Overviews and llms.txt, with how to check and fix each one.`,
    eyebrow: "Glossary",
    heading: "SEO terms, explained plainly.",
    lead: `${GLOSSARY.length} terms from technical SEO and AI search. Each one says what it is, why it matters and how to check or fix it.`,
    body: sections,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "DefinedTermSet",
        "@id": `${origin}/glossary`,
        name: "SEO Fix Kit SEO glossary",
        url: `${origin}/glossary`,
        hasDefinedTerm: GLOSSARY.map((entry) => ({
          "@type": "DefinedTerm",
          name: entry.term,
          url: `${origin}/glossary/${entry.slug}`
        }))
      }
    ],
    extraStyle: GROWTH_STYLE
  });
}

export function glossaryTermHtml(origin, slug) {
  const entry = GLOSSARY_BY_SLUG.get(slug);
  if (!entry) return null;
  const related = (entry.related || []).map((key) => GLOSSARY_BY_SLUG.get(key)).filter(Boolean);
  const checks = [
    entry.tool && [entry.tool, "Check it with our free tool"],
    entry.blog && [entry.blog, "Read the full guide"],
    entry.integration && [`/integrations/${entry.integration}`, "Connect it to SEO Fix Kit"]
  ].filter(Boolean);
  const trail = [
    ["/glossary", "Glossary"],
    [`/glossary/${entry.slug}`, entry.term]
  ];
  return publicProductPageHtml({
    origin,
    path: `/glossary/${entry.slug}`,
    title: fitTitle(
      `${entry.term}: what it is and how to fix it`,
      `${entry.term}: meaning and fixes`,
      `${entry.term} explained`,
      entry.term
    ),
    description: metaDescription(`${entry.definition} ${entry.why}`),
    eyebrow: "SEO glossary",
    heading: entry.term,
    lead: entry.lead,
    breadcrumbs: crumbs(origin, trail),
    body: `
      <section class="growth-section">
        <h2>Why ${esc(lowerFirst(shortTerm(entry.term)))} ${matters(entry.term)}</h2>
        <p>${esc(`${shortTerm(entry.term)} ${matters(entry.term)} because ${lowerFirst(entry.why)}`)}</p>
      </section>
      <section class="growth-section">
        <h2>How to get ${esc(lowerFirst(shortTerm(entry.term)))} right</h2>
        <p>${esc(`To get ${lowerFirst(shortTerm(entry.term))} right, ${lowerFirst(entry.fix)}`)}</p>
        <p>The <a href="${origin}/check">free page check</a> loads a page in a real browser and flags this and every related problem, with the fix.</p>
        ${checks.length ? `<p>${checks.map(([href, label]) => `<a class="link-arrow" href="${origin}${href}">${esc(label)}</a>`).join(" · ")}</p>` : ""}
      </section>
      ${
        related.length
          ? `<section class="growth-section">
        <h2>Related terms</h2>
        <div class="growth-grid">${related
          .map((other) => card(origin, `/glossary/${other.slug}`, other.term, other.definition))
          .join("")}</div>
        <p class="growth-note"><a href="${origin}/glossary">All ${GLOSSARY.length} terms</a></p>
      </section>`
          : ""
      }`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "DefinedTerm",
        name: entry.term,
        description: entry.definition,
        url: `${origin}/glossary/${entry.slug}`,
        inDefinedTermSet: `${origin}/glossary`
      },
      breadcrumbLd(origin, trail)
    ],
    extraStyle: GROWTH_STYLE
  });
}

export function templatesIndexHtml(origin) {
  return publicProductPageHtml({
    origin,
    path: "/templates",
    title: "Free SEO templates: audit report, checklists",
    description: `${TEMPLATES.length} free SEO templates: an audit report, a client report, a technical checklist, robots.txt for AI crawlers, an llms.txt starter and more.`,
    eyebrow: "Free templates",
    heading: "Free SEO templates, ready to fill in.",
    lead: "SEO Fix Kit's free SEO templates are plain Markdown, CSV and text files that open in any editor, Google Docs or Sheets. No sign-up, no email gate.",
    body: `
      <section class="growth-section">
        <h2>All templates</h2>
        <div class="growth-grid">
          ${TEMPLATES.map((item) => card(origin, `/templates/${item.slug}`, item.title, item.summary, item.format)).join("\n          ")}
        </div>
      </section>`,
    structuredData: [
      itemListLd(
        origin,
        "Free SEO templates",
        TEMPLATES.map((item) => [`/templates/${item.slug}`, item.title])
      )
    ],
    faq: [
      {
        q: "Can I use these for client work?",
        a: "Yes. Use, change and rebrand them however you like, including for paid client work."
      },
      {
        q: "Why Markdown and CSV?",
        a: "They open everywhere, paste cleanly into Google Docs, Notion or Sheets, and never carry macros."
      }
    ],
    extraStyle: GROWTH_STYLE
  });
}

export const templateDownloadPath = (item) => `/templates/${item.slug}/${item.filename}`;

export function templateHtml(origin, slug) {
  const item = TEMPLATES.find((entry) => entry.slug === slug);
  if (!item) return null;
  const trail = [
    ["/templates", "Templates"],
    [`/templates/${item.slug}`, item.title]
  ];
  const others = TEMPLATES.filter((entry) => entry.slug !== item.slug).slice(0, 3);
  return publicProductPageHtml({
    origin,
    path: `/templates/${item.slug}`,
    title: fitTitle(`${item.title} (free download)`, item.title),
    description: metaDescription(`${item.summary} Free ${item.format} download, no sign-up.`),
    eyebrow: `Free template · ${item.format}`,
    heading: item.title,
    lead: item.summary,
    breadcrumbs: crumbs(origin, trail),
    body: `
      <div class="growth-actions">
        <a class="btn btn-primary" href="${origin}${templateDownloadPath(item)}" download="${esc(item.filename)}">Download ${esc(item.filename)}</a>
        ${item.interactive ? `<a class="btn btn-secondary" href="${origin}${item.interactive}">Use the interactive version</a>` : ""}
      </div>
      <section class="growth-section">
        <h2>Use it when</h2>
        <ul class="check-list">${list(item.useWhen)}</ul>
      </section>
      <section class="growth-section">
        <h2>Preview</h2>
        <pre class="code-block growth-preview" tabindex="0" aria-label="${esc(item.filename)} preview">${esc(item.content)}</pre>
      </section>
      <section class="growth-section">
        <h2>More templates</h2>
        <div class="growth-grid">${others.map((entry) => card(origin, `/templates/${entry.slug}`, entry.title, entry.summary, entry.format)).join("")}</div>
        <p class="growth-note"><a href="${origin}/templates">All templates</a></p>
      </section>`,
    structuredData: [breadcrumbLd(origin, trail)],
    extraStyle: GROWTH_STYLE
  });
}

export function templateDownload(slug, filename) {
  const item = TEMPLATES.find((entry) => entry.slug === slug && entry.filename === filename);
  if (!item) return null;
  return {
    body: item.content,
    contentType: `${TEMPLATE_TYPES[item.format]}; charset=utf-8`,
    filename: item.filename
  };
}

export function comparisonsIndexHtml(origin) {
  return publicProductPageHtml({
    origin,
    path: "/vs",
    title: "SEO Fix Kit compared with other SEO audit tools",
    description: `Honest comparisons of SEO Fix Kit with ${COMPARISONS.length} other SEO tools, from Ahrefs and Semrush to Screaming Frog and Sitebulb: what each does better and which to pick.`,
    eyebrow: "Compare",
    heading: "How SEO Fix Kit compares.",
    lead: `SEO Fix Kit is an SEO audit that fixes what it finds and proves each fix with a rerun. Here it is next to ${COMPARISONS.length} other tools, including Ahrefs, Semrush and Screaming Frog, with where each one is stronger.`,
    body: `
      <section class="growth-section">
        <h2>At a glance</h2>
        <div class="table-scroll">
          <table class="view-compare">
            <caption>Where each tool is stronger than SEO Fix Kit, and where SEO Fix Kit is stronger.</caption>
            <thead><tr><th scope="col">Tool</th><th scope="col">Stronger at</th><th scope="col">SEO Fix Kit is stronger at</th></tr></thead>
            <tbody>
              ${COMPARISONS.map((item) => `<tr><th scope="row"><a href="${origin}/vs/${item.slug}">${esc(item.rival)}</a></th><td>${esc(item.theyWin[0])}</td><td>${esc(item.weWin[0])}</td></tr>`).join("\n              ")}
            </tbody>
          </table>
        </div>
      </section>
      <section class="growth-section">
        <h2>Every comparison</h2>
        <div class="growth-grid">
          ${COMPARISONS.map((item) => card(origin, `/vs/${item.slug}`, `vs ${item.rival}`, item.bestFor)).join("\n          ")}
        </div>
      </section>
      <section class="growth-section">
        <h2>Looking to switch?</h2>
        <p>${COMPARISONS.map((item) => `<a href="${origin}/alternatives/${item.slug}">${esc(item.rival)} alternatives</a>`).join(" · ")}</p>
      </section>`,
    structuredData: [
      itemListLd(
        origin,
        "SEO Fix Kit comparisons",
        COMPARISONS.map((item) => [`/vs/${item.slug}`, `SEO Fix Kit vs ${item.rival}`])
      )
    ],
    extraStyle: GROWTH_STYLE
  });
}

export function alternativesHtml(origin, slug) {
  const page = COMPARISONS.find((item) => item.slug === slug);
  if (!page) return null;
  const others = COMPARISONS.filter((item) => item.slug !== page.slug);
  const trail = [
    ["/vs", "Compare"],
    [`/alternatives/${page.slug}`, `${page.rival} alternatives`]
  ];
  return publicProductPageHtml({
    origin,
    path: `/alternatives/${page.slug}`,
    title: fitTitle(
      `${page.rival} alternative for SEO audits that fix themselves`,
      `${page.rival} alternative that fixes what it finds`,
      `${page.rival} alternative`
    ),
    description: metaDescription(
      `Looking for ${articleFor(page.rival)} ${page.rival} alternative? Why teams switch, what SEO Fix Kit does differently, and what you keep with ${page.rival}.`
    ),
    eyebrow: "Alternatives",
    heading: `${articleFor(page.rival, true)} ${page.rival} alternative that fixes what it finds.`,
    lead: `${page.rival} is a good tool, and for some teams it stays the right one. These are the reasons people look elsewhere, and what SEO Fix Kit does instead.`,
    breadcrumbs: crumbs(origin, trail),
    body: `
      <section class="growth-section">
        <h2>Why teams look for ${articleFor(page.rival)} ${esc(page.rival)} alternative</h2>
        <ul class="check-list">${list(page.whySwitch)}</ul>
      </section>
      <section class="growth-section">
        <h2>What SEO Fix Kit does instead</h2>
        <ul class="check-list">${list(page.weWin)}</ul>
      </section>
      <section class="growth-section">
        <h2>What ${esc(page.rival)} still does better</h2>
        <ul class="check-list">${list(page.theyWin)}</ul>
        <p>${esc(page.bestFor)}</p>
        <p><a class="link-arrow" href="${origin}/vs/${page.slug}">Full comparison: SEO Fix Kit vs ${esc(page.rival)}</a></p>
      </section>
      <section class="growth-section">
        <h2>Other tools people compare</h2>
        <p>${others.map((item) => `<a href="${origin}/vs/${item.slug}">vs ${esc(item.rival)}</a>`).join(" · ")}</p>
        <p class="growth-note">Facts about ${esc(page.rival)} come from <a href="${esc(page.rivalUrl)}" rel="nofollow noopener">its own site</a> as of December 2026; check it for current prices and features.</p>
      </section>`,
    structuredData: [breadcrumbLd(origin, trail)],
    extraStyle: GROWTH_STYLE
  });
}
