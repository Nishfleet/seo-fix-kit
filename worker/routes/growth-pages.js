import { COMPARISONS, lowerFirst } from "../../shared/acquisition-pages.js";
import { escapeHtml } from "../../shared/html.js";
import { GLOSSARY, GLOSSARY_BY_SLUG, GLOSSARY_CATEGORIES } from "../../shared/glossary.js";
import { INTEGRATIONS, INTEGRATION_CATEGORIES, integrationAsServed } from "../../shared/integrations-catalog.js";
import { readyIntegrations } from "../lib/integration-ready.js";
import { TEMPLATES, TEMPLATE_TYPES } from "../../shared/templates.js";
import { fitTitle, publicProductPageHtml } from "./pages.js";
import { filterBoxHtml, rowListHtml } from "../lib/new-look.js";
import { glossaryKeywords, integrationKeywords } from "../lib/find-keywords.js";

/** @typedef {import("../../shared/glossary.js").GlossaryExtra} GlossaryExtra */
/** @typedef {ReturnType<typeof servedIntegrations>[number]} ServedIntegration */

const esc = escapeHtml;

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
      .growth-terms li > span { color: var(--ink-soft); display: block; font-size: 14px; line-height: 1.5; margin-top: 2px; }
      .growth-preview { max-height: 420px; overflow: auto; white-space: pre; }
      .growth-actions { display: flex; flex-wrap: wrap; gap: 12px; margin: 24px 0 0; }
      @media (max-width: 860px) { .growth-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 560px) { .growth-grid { grid-template-columns: 1fr; } }`;

const crumbs = (/** @type {string} */ origin, /** @type {string[][]} */ trail) =>
  `<nav class="growth-crumbs" aria-label="Breadcrumb">${trail
    .map(([href, label], index) =>
      index === trail.length - 1
        ? `<span aria-current="page">${esc(label)}</span>`
        : `<a href="${origin}${href}">${esc(label)}</a>`
    )
    .join(" › ")}</nav>`;

const breadcrumbLd = (/** @type {string} */ origin, /** @type {string[][]} */ trail) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: trail.map(([href, label], index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: label,
    item: `${origin}${href}`
  }))
});

const itemListLd = (/** @type {string} */ origin, /** @type {string} */ name, /** @type {string[][]} */ items) => ({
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

const card = (
  /** @type {string} */ origin,
  /** @type {string} */ href,
  /** @type {string} */ title,
  /** @type {string} */ text,
  tag = "",
  tagClass = ""
) =>
  `<a class="card growth-card" href="${origin}${href}">${tag ? `<span class="growth-tag${tagClass}">${esc(tag)}</span>` : ""}<h3>${esc(title)}</h3><p>${esc(text)}</p></a>`;

const list = (/** @type {string[]} */ items) => items.map((item) => `<li>${esc(item)}</li>`).join("");

const integrationRows = (/** @type {string} */ origin, /** @type {ServedIntegration[]} */ items) =>
  rowListHtml(
    items.map((item) => ({
      href: `${origin}/integrations/${item.slug}`,
      name: item.name,
      line: item.summary,
      keywords: integrationKeywords(item.slug),
      label:
        item.status === "soon"
          ? item.soonLabel === "Switching on soon"
            ? "Coming soon"
            : item.soonLabel || "Coming soon"
          : ""
    }))
  );

const servedIntegrations = (/** @type {Env | Record<string, unknown>} */ env) => {
  const ready = readyIntegrations(env);
  return INTEGRATIONS.map((item) => integrationAsServed(item, ready));
};

export function integrationsIndexHtml(
  /** @type {string} */ origin,
  /** @type {Env | Record<string, unknown>} */ env = {},
  { newLook = false } = {}
) {
  const integrations = servedIntegrations(env);
  const live = integrations.filter((item) => item.status === "live").length;
  const sections = INTEGRATION_CATEGORIES.map((category, index) => {
    const items = integrations.filter((item) => item.category === category.id);
    if (newLook)
      return `
      <section class="growth-section" aria-labelledby="int-${category.id}" data-filter-group id="group-${index + 1}">
        <h2 id="int-${category.id}">${esc(category.label)}</h2>
        ${integrationRows(origin, items)}
      </section>`;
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
    withHeroActions: newLook,
    heroEnd: newLook
      ? `
        <div class="list-tools">${filterBoxHtml("Find a tool you use", ["mailto:support@seofixkit.com", "ask us about another tool"])}<div class="group-chips" role="group" aria-label="Show a group"><button type="button" data-target="" aria-pressed="true">All</button>${INTEGRATION_CATEGORIES.map(
          (category, index) =>
            `<button type="button" data-target="group-${index + 1}" aria-pressed="false">${esc(category.label)}</button>`
        ).join("")}</div></div>`
      : "",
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

export function integrationHtml(
  /** @type {string} */ origin,
  /** @type {string} */ slug,
  /** @type {Env | Record<string, unknown>} */ env = {},
  { newLook = false } = {}
) {
  const integrations = servedIntegrations(env);
  const item = integrations.find((entry) => entry.slug === slug);
  if (!item) return null;
  const category = /** @type {(typeof INTEGRATION_CATEGORIES)[number]} */ (
    INTEGRATION_CATEGORIES.find((entry) => entry.id === item.category)
  );
  const siblings = integrations.filter((entry) => entry.category === item.category && entry.slug !== item.slug);
  const trail = [
    ["/integrations", "Integrations"],
    [`/integrations/${item.slug}`, item.name]
  ];
  const planNote = newLook ? String(item.plan || "").replace(/^[^.!?]*[.!?]\s*/, "") : item.plan;
  return publicProductPageHtml({
    origin,
    path: `/integrations/${item.slug}`,
    title: fitTitle(`${item.name} integration`, `${item.name.replace(/ \(.*\)$/, "")} integration`),
    description: `${item.summary} How it works and how to set it up.`,
    eyebrow: item.status === "soon" ? `${category.label} · ${item.soonLabel || "Coming soon"}` : category.label,
    heading: `SEO Fix Kit + ${item.name}`,
    lead: `The ${item.name} integration ${item.status === "soon" ? "will let" : "lets"} you ${lowerFirst(item.summary)}`,
    breadcrumbs: crumbs(origin, trail),
    withHeroActions: newLook,
    body: `
      <section class="growth-section${newLook ? " split-head" : ""}">
        <h2>What the ${esc(item.name)} integration does</h2>
        <ul class="check-list">${list(item.does)}</ul>
        ${planNote ? `<p class="growth-note">${esc(planNote)}</p>` : ""}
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
        <h2>More ${esc(lowerFirst(category.label))}</h2>
        ${
          newLook
            ? integrationRows(origin, siblings)
            : `<div class="growth-grid">${siblings
                .map((entry) =>
                  card(
                    origin,
                    `/integrations/${entry.slug}`,
                    entry.name,
                    entry.summary,
                    entry.status === "soon" ? entry.soonLabel || "Coming soon" : "",
                    " soon"
                  )
                )
                .join("")}</div>`
        }
        <p class="growth-note"><a href="${origin}/integrations">All integrations</a></p>
      </section>`
          : ""
      }`,
    structuredData: [breadcrumbLd(origin, trail)],
    extraStyle: GROWTH_STYLE
  });
}

const firstSentence = (/** @type {string} */ text) => String(text).split(/(?<=[.!?])\s+/)[0];

const glossaryLink = (
  /** @type {string} */ origin,
  /** @type {{ slug: string; term: string; definition: string; why: string; fix: string; lead?: string; } & GlossaryExtra} */ entry
) => `<a href="${origin}/glossary/${entry.slug}">${esc(entry.term)}</a>`;

const codeInText = (/** @type {string} */ html) =>
  html.replace(/<main\b[\s\S]*<\/main>/, (main) =>
    main
      .replace(/&lt;(?:(?!&gt;|&lt;|<)[\s\S])+&gt;/g, '<code class="glossary-code">$&</code>')
      .replace(/(?<=>[^<>]*)\?[a-z_]+=\w+/g, '<code class="glossary-code glossary-query">$&</code>')
  );

export function glossaryIndexHtml(/** @type {string} */ origin, { newLook = false } = {}) {
  const group = newLook ? " data-filter-group" : "";
  const item = (/** @type {string} */ slug) => (newLook ? ` data-filter-item="${esc(glossaryKeywords(slug))}"` : "");
  const sections = GLOSSARY_CATEGORIES.map((category) => {
    const terms = GLOSSARY.filter((entry) => entry.category === category.id).sort((a, b) =>
      a.term.localeCompare(b.term)
    );
    return `
      <section class="growth-section" aria-labelledby="g-${category.id}"${group}>
        <h2 id="g-${category.id}">${esc(category.label)}</h2>
        <ul class="growth-terms">${terms.map((entry) => `<li${item(entry.slug)}>${glossaryLink(origin, entry)}<span>${esc(firstSentence(entry.definition))}</span></li>`).join("")}</ul>
      </section>`;
  }).join("");
  const html = publicProductPageHtml({
    origin,
    path: "/glossary",
    title: "SEO glossary: technical SEO and AI search terms",
    description: `${GLOSSARY.length} SEO terms explained in plain words, from canonical tags and hreflang to Core Web Vitals, AI Overviews and llms.txt, with how to check and fix each one.`,
    eyebrow: "Glossary",
    heading: "SEO terms, explained plainly.",
    lead: `${GLOSSARY.length} terms from technical SEO and AI search. Each one says what it is, why it matters and how to check or fix it.`,
    ...(newLook ? { mainClass: "nl-reading", closing: "light" } : {}),
    heroEnd: newLook
      ? `
        ${filterBoxHtml("Find a term", [`${origin}/docs`, "search the help centre"])}`
      : "",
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
  return newLook ? codeInText(html) : html;
}

export function glossaryTermHtml(/** @type {string} */ origin, /** @type {string} */ slug, { newLook = false } = {}) {
  const entry = GLOSSARY_BY_SLUG.get(slug);
  if (!entry) return null;
  const related = (entry.related || []).map((key) => GLOSSARY_BY_SLUG.get(key)).filter((other) => other !== undefined);
  const checks = [
    entry.tool && [entry.tool, "Check it with our free tool"],
    entry.blog && [entry.blog, "Read the full guide"],
    entry.integration && [`/integrations/${entry.integration}`, "Connect it to SEO Fix Kit"]
  ].filter((check) => Array.isArray(check));
  const trail = [
    ["/glossary", "Glossary"],
    [`/glossary/${entry.slug}`, entry.term]
  ];
  const html = publicProductPageHtml({
    origin,
    path: `/glossary/${entry.slug}`,
    title: fitTitle(
      `${entry.term}: what it is and how to fix it`,
      `${entry.term}: meaning and fixes`,
      `${entry.term} explained`,
      entry.term
    ),
    description: `${entry.definition} ${entry.why}`,
    eyebrow: "SEO glossary",
    heading: entry.term,
    lead: entry.lead || entry.definition,
    breadcrumbs: crumbs(origin, trail),
    ...(newLook ? { mainClass: "nl-reading", closing: "light" } : {}),
    body: `
      <section class="growth-section">
        <h2>Why it matters</h2>
        <p>${esc(entry.why)}</p>
      </section>
      <section class="growth-section">
        <h2>How to get it right</h2>
        <p>${esc(`To get this right, ${lowerFirst(entry.fix)}`)}</p>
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
  return newLook ? codeInText(html) : html;
}

export function templatesIndexHtml(/** @type {string} */ origin) {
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

export const templateDownloadPath = (/** @type {{ slug: string, filename: string }} */ item) =>
  `/templates/${item.slug}/${item.filename}`;

const CSV_PREVIEW_ROWS = 13;

const csvCells = (/** @type {string} */ line) =>
  [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map((match) =>
    match[1].replace(/^"|"$/g, "").replace(/""/g, '"')
  );

const csvPreview = (/** @type {string} */ content) => {
  const text = content.replace(/^\n/, "");
  if (!/,/.test(text.split("\n")[0])) return "";
  const lines = text.trim().split("\n");
  const rows = lines.slice(0, CSV_PREVIEW_ROWS).map(csvCells);
  if (!rows.every((row) => row.length === rows[0].length)) return "";
  const blank = rows[0].map((cell, index) => rows.slice(1).every((row) => !row[index]?.trim()));
  const names = rows[0].filter((cell, index) => blank[index]).map((cell) => cell.trim());
  const trim = names.length && names.length < rows[0].length;
  const kept = (/** @type {string[]} */ row) => (trim ? row.filter((cell, index) => !blank[index]) : row);
  const total = lines.length - 1;
  const notes = [
    total > rows.length - 1 ? `First ${rows.length - 1} of ${total} rows. The download has all of them.` : "",
    trim ? `Blank columns to fill in: ${names.join(", ")}.` : ""
  ].filter(Boolean);
  const columns = kept(rows[0]);
  const values = rows.slice(1).map(kept);
  const grouped = values.some((row, index) => index && row[0] === values[index - 1][0]);
  const shared = grouped
    ? columns.flatMap((name, index) =>
        index && values.every((row) => row[index] === values[0][index])
          ? [{ name, index, value: values[0][index] }]
          : []
      )
    : [];
  const cellClass = (/** @type {string} */ cell, /** @type {number} */ row, /** @type {number} */ index) =>
    [
      cell === "Not started" ? "csv-status" : "",
      grouped && !index ? (row && values[row - 1][0] === cell ? "csv-repeat" : "csv-group") : "",
      shared.some((column) => column.index === index) ? "csv-same" : ""
    ]
      .filter(Boolean)
      .join(" ");
  const head = columns.map((cell) => `<th scope="col">${esc(cell)}</th>`).join("");
  const continues = (/** @type {number} */ at) => grouped && at > 0 && values[at]?.[0] === values[at - 1][0];
  const body = values
    .map((row, at) => {
      const within = [continues(at) ? "csv-continues" : "", continues(at + 1) ? "csv-continued" : ""]
        .filter(Boolean)
        .join(" ");
      const cells = row.map((cell, index) => {
        const name = cellClass(cell, at, index);
        return `<td data-head="${esc(columns[index])}"${name ? ` class="${name}"` : ""}>${esc(cell)}</td>`;
      });
      return `<tr${within ? ` class="${within}"` : ""}>${cells.join("")}</tr>`;
    })
    .join("");
  const everyRow = shared.map((column) => `${column.name}: ${column.value}`).join(", ");
  return `<div class="table-scroll csv-wrap"><table class="csv-table" data-trimmed="1"${grouped ? " data-grouped" : ""}><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${notes.length || everyRow ? `<p class="csv-note">${notes.join(" ")}${everyRow ? ` <span class="csv-shared">Every row starts with ${esc(everyRow)}.</span>` : ""}</p>` : ""}`;
};

const wholeCompounds = (/** @type {string} */ label) =>
  `<span>${label.replace(/\S+-\S+/g, '<span class="keep-whole">$&</span>')}</span>`;

export function templateHtml(/** @type {string} */ origin, /** @type {string} */ slug, { newLook = false } = {}) {
  const item = TEMPLATES.find((entry) => entry.slug === slug);
  if (!item) return null;
  const trail = [
    ["/templates", "Templates"],
    [`/templates/${item.slug}`, item.title]
  ];
  const others = TEMPLATES.filter((entry) => entry.slug !== item.slug).slice(0, 3);
  const csv = newLook ? csvPreview(item.content) : "";
  const label = item.interactiveLabel || "Use the interactive version";
  const actions = `
      <div class="growth-actions">
        <a class="btn btn-primary" href="${origin}${templateDownloadPath(item)}" download="${esc(item.filename)}">Download the template</a>
        ${item.interactive ? `<a class="btn btn-secondary" href="${origin}${item.interactive}">${newLook ? wholeCompounds(label) : label}</a>` : ""}
      </div>`;
  return publicProductPageHtml({
    origin,
    path: `/templates/${item.slug}`,
    title: fitTitle(`${item.title} (free download)`, item.title),
    description: `${item.summary} Free ${item.format} download, no sign-up.`,
    eyebrow: `Free template · ${item.format}`,
    heading: item.title,
    lead: item.summary,
    breadcrumbs: crumbs(origin, newLook ? [trail[0], ["", `Free ${item.format} template`]] : trail),
    heroEnd: newLook ? actions : "",
    heroAside: newLook
      ? `<section class="hero-panel" aria-labelledby="use-when-title"><div class="hero-panel-card"><h2 class="hero-panel-head" id="use-when-title">Use it when</h2><ul class="check-list">${list(item.useWhen)}</ul></div></section>`
      : "",
    body: `${
      newLook
        ? ""
        : `${actions}
      <section class="growth-section">
        <h2>Use it when</h2>
        <ul class="check-list">${list(item.useWhen)}</ul>
      </section>`
    }
      <section class="growth-section">
        <h2>Preview</h2>
        <pre class="code-block growth-preview" tabindex="0" aria-label="${esc(item.filename)} preview"${csv ? " hidden" : ""}>${esc(item.content)}</pre>${csv}${
          newLook && !csv ? `\n        <p class="growth-note">The download has the whole file.</p>` : ""
        }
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

export function templateDownload(/** @type {string} */ slug, /** @type {string} */ filename) {
  const item = TEMPLATES.find((entry) => entry.slug === slug && entry.filename === filename);
  if (!item) return null;
  return {
    body: item.content,
    contentType: `${TEMPLATE_TYPES[/** @type {keyof typeof TEMPLATE_TYPES} */ (item.format)]}; charset=utf-8`,
    filename: item.filename
  };
}

const FIRST_COMPARISONS = 3;

const compareBlock = (/** @type {string} */ origin, /** @type {(typeof COMPARISONS)[number]} */ item) => {
  const href = `${origin}/vs/${item.slug}`;
  return `<li><div class="compare-block-head"><h3><a href="${href}">${esc(item.rival)}</a></h3></div><dl><div><dt>${esc(item.rival)} is stronger at</dt><dd>${esc(item.theyWin[0])}</dd></div><div><dt>SEO Fix Kit is stronger at</dt><dd>${esc(item.weWin[0])}</dd></div></dl><details class="compare-pick"><summary>Which to pick</summary><p>${esc(item.bestFor)}</p></details><p class="compare-block-links"><a href="${href}">Full comparison</a> · <a href="${href}#switching">Why teams switch</a></p></li>`;
};

const switchLinks = (/** @type {string} */ origin, /** @type {boolean} */ newLook) =>
  newLook
    ? `<ul class="next-links">${COMPARISONS.map((item) => `<li><a href="${origin}/vs/${item.slug}#switching">Why teams switch from ${esc(item.rival)}<span class="next-arrow" aria-hidden="true">→</span></a></li>`).join("")}</ul>`
    : `<p>${COMPARISONS.map((item) => `<a href="${origin}/vs/${item.slug}#switching">Why teams switch from ${esc(item.rival)}</a>`).join(" · ")}</p>`;

export function comparisonsIndexHtml(/** @type {string} */ origin, { newLook = false } = {}) {
  const covered = newLook ? " hidden" : "";
  return publicProductPageHtml({
    origin,
    path: "/vs",
    title: "SEO Fix Kit compared with other SEO audit tools",
    description: `Honest comparisons of SEO Fix Kit with ${COMPARISONS.length} other SEO tools, from Ahrefs and Semrush to Screaming Frog and Sitebulb: what each does better and which to pick.`,
    eyebrow: "Compare",
    heading: "How SEO Fix Kit compares.",
    lead: `SEO Fix Kit is an SEO audit that fixes what it finds and proves each fix with a rerun. Here it is next to ${COMPARISONS.length} other tools, including Ahrefs, Semrush and Screaming Frog, with where each one is stronger.`,
    body: `
      <section class="growth-section">${
        newLook
          ? `
        <h2>Tool by tool</h2>
        <ol class="compare-blocks">${COMPARISONS.slice(0, FIRST_COMPARISONS)
          .map((item) => compareBlock(origin, item))
          .join("")}</ol>
      </section>
      <section class="growth-section">
        <h2>${COMPARISONS.length - FIRST_COMPARISONS} more tools</h2>
        <ol class="compare-blocks">${COMPARISONS.slice(FIRST_COMPARISONS)
          .map((item) => compareBlock(origin, item))
          .join("")}</ol>`
          : `
        <h2>At a glance</h2>
        <div class="table-scroll">
          <table class="view-compare">
            <caption>Where each tool is stronger than SEO Fix Kit, and where SEO Fix Kit is stronger.</caption>
            <thead><tr><th scope="col">Tool</th><th scope="col">Stronger at</th><th scope="col">SEO Fix Kit is stronger at</th></tr></thead>
            <tbody>
              ${COMPARISONS.map((item) => `<tr><th scope="row"><a href="${origin}/vs/${item.slug}">${esc(item.rival)}</a></th><td>${esc(item.theyWin[0])}</td><td>${esc(item.weWin[0])}</td></tr>`).join("\n              ")}
            </tbody>
          </table>
        </div>`
      }
      </section>
      <section class="growth-section"${covered}>
        <h2>Every comparison</h2>
        <div class="growth-grid">
          ${COMPARISONS.map((item) => card(origin, `/vs/${item.slug}`, `vs ${item.rival}`, item.bestFor)).join("\n          ")}
        </div>
      </section>
      <section class="growth-section">
        <h2>Choosing for an agency?</h2>
        <p>See <a href="${origin}/best-seo-tools-for-agencies">the best SEO tools for agencies</a>: who each suits, its starting price and where it beats SEO Fix Kit.</p>
      </section>
      <section class="growth-section"${covered}>
        <h2>Looking to switch?</h2>
        ${switchLinks(origin, newLook)}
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
