import { FREE_TOOLS, TOOL_CATEGORIES, defaultValues, toolBySlug } from "../../shared/free-tools/catalog.js";
import { SEO_CHECKLIST } from "../../shared/free-tools/checklist.js";
import {
  esc,
  renderChecklist,
  renderFields,
  renderOutput,
  webmcpFormAttributes
} from "../../shared/free-tools/render.js";
import { publicProductPageHtml } from "./pages.js";
import { lowerFirst } from "../../shared/acquisition-pages.js";
import { filterBoxHtml, rowListHtml } from "../lib/new-look.js";
import { toolKeywords } from "../lib/find-keywords.js";

/** @typedef {import("../../shared/free-tools/catalog.js").FreeTool} FreeTool */

const TOOLS_STYLE = `
      .tools-start { margin-bottom: 40px; }
      .tools-lede { color: var(--ink-muted); font-size: 14px; margin: 16px 0 0; }
      .tool-grid { display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .tool-card { color: inherit; display: grid; gap: 6px; text-decoration: none; }
      .tool-card:hover { text-decoration: none; transform: translateY(-1px); }
      .tool-card h3 { color: var(--ink); font-size: 16px; margin: 0; }
      .tool-card p { color: var(--ink-soft); font-size: 14px; font-weight: 400; line-height: 1.5; margin: 0; }
      .tool-card.featured { background: linear-gradient(180deg, var(--accent-surface), transparent 60%), var(--card-bg); border-color: var(--line-accent); }
      .tool-card .tag { color: var(--accent); font-family: var(--font-mono); font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
      .tools-category { border-top: 1px solid var(--line); padding: 32px 0; }
      .tools-category > p { margin: -8px 0 20px; }
      .tool-workspace { align-items: start; display: grid; gap: 20px; grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); margin: 0 0 48px; }
      .tool-panel { background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); box-shadow: var(--shadow-sm); min-width: 0; padding: 24px; }
      .tool-panel-head { align-items: center; display: flex; flex-wrap: wrap; gap: 8px 12px; justify-content: space-between; margin: 0 0 18px; }
      .tool-panel-head h2 { font-size: 16px; margin: 0; }
      .tool-panel-head .actions { display: flex; gap: 8px; }
      .tool-output-panel { max-height: calc(100vh - var(--header-height) - 32px); overflow-y: auto; position: sticky; top: calc(var(--header-height) + 16px); }
      .tool-output-panel[data-more~="bottom"]::after { background: linear-gradient(rgb(15 23 42 / 0), rgb(15 23 42 / 0.14)); bottom: -24px; content: ""; display: block; height: 28px; margin: -28px -24px 0; pointer-events: none; position: sticky; z-index: 1; }
      .tool-form { display: grid; gap: 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .tool-panel > noscript > .no-script-note { margin: 0 0 16px; }
      .tool-field { display: grid; gap: 6px; min-width: 0; }
      .tool-field[hidden] { display: none; }
      .tool-field-wide { grid-column: 1 / -1; }
      .tool-run [hidden] { display: none; }
      .tool-field label { color: var(--ink); font-size: 14px; font-weight: 500; }
      .tool-field .field { width: 100%; }
      .tool-textarea { font-family: var(--font-mono); font-size: 14px; line-height: 1.55; min-height: 0; padding: 12px 14px; resize: vertical; }
      .tool-textarea.is-prose { field-sizing: content; font-family: inherit; font-size: 16px; max-height: 32em; min-height: calc(var(--rows, 5) * 1.55em + 26px); width: 100%; }
      @media (pointer: coarse) { .tool-textarea { font-size: 16px; } }
      .tool-textarea.is-lines { background: linear-gradient(to left, var(--surface-field) 60%, transparent) right / 40px 100% no-repeat local, linear-gradient(to left, color-mix(in srgb, var(--ink) 20%, transparent), transparent) right / 24px 100% no-repeat, var(--surface-field); overflow-x: auto; overflow-wrap: normal; white-space: pre; }
      :root:not(.js) :is(.tool-panel-head .actions, .tool-code-actions, [data-reset-checklist]) { display: none; }
      :root:not(.js) .tool-run [data-tool-run] { display: none !important; }
      .tool-help { color: var(--ink-muted); font-size: 13px; line-height: 1.45; }
      .column-picker { border: 1px solid var(--line); border-radius: var(--radius-lg); margin: 0 0 16px; min-width: 0; padding: 12px 14px; }
      .column-picker legend { color: var(--ink); font-size: 14px; font-weight: 600; padding: 0 4px; }
      .column-picker p { margin: 0 0 10px; }
      .column-picker-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
      .column-picker-grid .tool-field { align-content: start; }
      .column-picker .field { max-width: 100%; min-width: 0; }
      .column-picker .tool-help { overflow-wrap: anywhere; }
      .column-picker-heading { align-items: center; cursor: pointer; display: flex; font-size: 14px; gap: 10px; margin-top: 8px; min-height: 44px; }
      .column-picker-jump { display: none; font-size: 14px; }
      .column-picker-heading input { accent-color: var(--accent-strong); flex: none; height: 18px; width: 18px; }
      .tool-status { align-items: center; color: var(--success); display: inline-flex; font-size: 13px; font-weight: 600; gap: 6px; margin: 0 0 14px; }
      .tool-status::before { background: currentColor; border-radius: 50%; content: ""; height: 7px; width: 7px; }
      .tool-status.has-errors { color: var(--error); }
      [data-tool-output] .tool-status { scroll-margin-top: calc(var(--header-height, 64px) + 16px); }
      .tool-status.is-waiting { color: var(--ink-muted); }
      .tool-status.is-failed { color: var(--ink); }
      .tool-status.is-failed::before { background: var(--ink-muted); }
      .tool-field-error { color: var(--error); font-size: 13px; line-height: 1.45; margin: 0; }
      .tool-code { border: 1px solid var(--line); border-radius: var(--radius); margin: 0 0 16px; overflow: hidden; }
      .tool-code-bar { align-items: center; background: var(--surface-sunken); border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; padding: 6px 6px 6px 14px; }
      .tool-code-bar > span:first-child { color: var(--ink-muted); font-family: var(--font-mono); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tool-code-actions { display: flex; flex-wrap: wrap; gap: 6px; }
      .tool-code .code-block { border: 0; border-radius: 0; margin: 0; overflow: auto; }
      .tool-notes { display: grid; gap: 8px; list-style: none; margin: 0; padding: 0; }
      .tool-notes li { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius); display: flex; font-size: 14px; gap: 10px; line-height: 1.5; padding: 10px 12px; }
      .note-tag { border-radius: 999px; flex: none; font-size: 11px; font-weight: 700; height: fit-content; letter-spacing: .04em; padding: 2px 8px; text-transform: uppercase; }
      .note-error { border-color: var(--error-line) !important; }
      .note-error .note-tag { background: var(--error-surface); color: var(--error); }
      .note-warn .note-tag { background: var(--warning-surface); color: var(--warning); }
      .note-info .note-tag { background: var(--info-surface); color: var(--info); }
      .note-fail .note-tag { background: var(--surface-sunken); color: var(--ink); }
      .note-fail { flex-wrap: wrap; }
      .note-text { min-width: 0; overflow-wrap: anywhere; }
      .note-fail .note-text { flex: 1 1 12ch; }
      .note-fail [data-tool-retry] { align-self: flex-start; flex: none; }
      .tool-ok { color: var(--ink-soft); font-size: 14px; margin: 0; }
      .tool-ok span { color: var(--accent-strong); font-weight: 700; }
      .tool-preview { margin: 0 0 16px; }
      .serp-pair { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
      .serp { background: #fff; border: 1px solid #e3e3e3; border-radius: 12px; color: #202124; font-family: Arial, sans-serif; margin: 0; max-width: 100%; min-width: 0; padding: 14px 16px; }
      .serp figcaption { color: #70757a; font-family: var(--font-mono); font-size: 11px; letter-spacing: .06em; margin: 0 0 10px; text-transform: uppercase; }
      .serp-site { align-items: center; display: flex; gap: 10px; margin: 0 0 4px; }
      .serp-site > span:last-child { min-width: 0; }
      .serp-site strong { color: #202124; display: block; font-size: 14px; font-weight: 400; }
      .serp-site small { color: #4d5156; display: block; font-size: 12px; }
      .serp-site :is(strong, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .serp-favicon { align-items: center; background: #f1f3f4; border: 1px solid #dadce0; border-radius: 50%; color: #4d5156; display: inline-flex; flex: none; font-size: 12px; height: 26px; justify-content: center; width: 26px; }
      .serp-title { color: #1a0dab; font-size: 20px; line-height: 1.3; margin: 0 0 4px; overflow-wrap: anywhere; }
      .serp-description { color: #4d5156; font-size: 14px; line-height: 1.58; margin: 0; overflow-wrap: anywhere; }
      .serp-mobile { max-width: 400px; }
      .serp-mobile .serp-title { font-size: 18px; }
      .tool-measure { display: grid; gap: 6px; margin: 0 0 16px; }
      .tool-measure div { display: flex; flex-wrap: wrap; font-size: 13px; gap: 4px 12px; }
      .tool-measure dt { color: var(--ink-muted); min-width: 100px; }
      .tool-measure dd { color: var(--ink); margin: 0; }
      .og-card { background: #fff; border: 1px solid #dadde1; border-radius: 12px; color: #1c1e21; margin: 0; overflow: hidden; }
      .og-image { align-items: center; aspect-ratio: 1200 / 630; background: repeating-linear-gradient(45deg, #f0f2f5, #f0f2f5 10px, #e9ebee 10px, #e9ebee 20px); color: #606770; display: flex; font-size: 13px; justify-content: center; }
      .og-image img { display: block; height: 100%; object-fit: cover; width: 100%; }
      .og-card figcaption { background: #f0f2f5; display: grid; font-family: Helvetica, Arial, sans-serif; gap: 2px; padding: 10px 12px; }
      .og-card small { color: #606770; font-size: 12px; }
      .og-card strong { font-size: 16px; line-height: 1.3; overflow-wrap: anywhere; }
      .og-card span { color: #606770; font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
      .og-card figcaption > :is(strong, span) { -webkit-box-orient: vertical; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
      .og-card-small figcaption > span { -webkit-line-clamp: 1; line-clamp: 1; }
      .og-card-small { display: grid; grid-template-columns: 120px 1fr; }
      .og-card-small .og-image { aspect-ratio: 1; }
      .verdict { border-radius: var(--radius-lg); padding: 16px; }
      .verdict-ok { background: var(--success-surface); border: 1px solid var(--line-accent); }
      .verdict-blocked { background: var(--error-surface); border: 1px solid var(--error-line); }
      .tool-notes:has(.note-warn) ~ .verdict-ok { background: var(--surface); border-color: var(--line); }
      .tool-notes:has(.note-warn) ~ .verdict-ok .verdict-headline span { display: none; }
      .verdict-headline { color: var(--ink); font-size: 17px; font-weight: 600; margin: 0 0 12px; overflow-wrap: anywhere; }
      .verdict .tool-measure { margin: 0; }
      .tool-stats { display: grid; gap: 10px; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0 0 16px; }
      .tool-stats div { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px; }
      .tool-stats dt { color: var(--ink-muted); font-size: 12px; }
      .tool-stats dd { color: var(--ink); font-size: 20px; font-weight: 600; margin: 4px 0 0; overflow-wrap: anywhere; }
      .tool-stats div.stat-bad { background: var(--error-surface); border-color: var(--error-line); }
      .tool-stats .stat-bad dd { color: var(--error); }
      .tool-stats dd { -webkit-box-orient: vertical; display: -webkit-box; -webkit-line-clamp: 2; overflow: hidden; }
      .tool-stats div.stat-text { grid-column: 1 / -1; }
      .tool-stats .stat-text dd { font-family: var(--font-mono); font-size: 14px; font-weight: 500; line-height: 1.5; -webkit-line-clamp: 4; }
      .tool-summary { color: var(--ink); font-weight: 500; overflow-wrap: anywhere; }
      .tool-tables { display: grid; gap: 16px; margin: 0 0 16px; }
      .tool-tables h3 { font-size: 14px; margin: 0 0 6px; }
      .tool-table { border-collapse: collapse; font-size: 14px; width: 100%; }
      .tool-table th, .tool-table td { border-bottom: 1px solid var(--line); padding: 6px 4px; text-align: right; }
      .tool-table th:first-child { overflow-wrap: anywhere; text-align: left; }
      .tool-table thead th { color: var(--ink-muted); font-size: 12px; font-weight: 500; }
      .tool-table tbody th { color: var(--ink); font-weight: 400; }
      .tool-empty { color: var(--ink-muted); font-size: 14px; margin: 0; }
      .steps { counter-reset: step; display: grid; gap: 12px; grid-template-columns: repeat(3, minmax(0, 1fr)); list-style: none; margin: 0; padding: 0; }
      .steps li { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); counter-increment: step; padding: 18px; }
      .steps li::before { color: var(--accent); content: "0" counter(step); display: block; font-family: var(--font-mono); font-size: 12px; margin: 0 0 8px; }
      .back-link { display: inline-block; font-size: 14px; margin: 0 0 8px; }
      .checklist { display: grid; gap: 16px; margin: 0 0 48px; }
      .checklist-progress { align-items: center; background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-lg); display: flex; flex-wrap: wrap; gap: 12px 20px; padding: 16px 20px; position: sticky; top: calc(var(--header-height) + 8px); z-index: 2; }
      .checklist-progress::before { background: var(--bg); bottom: 100%; content: ""; height: 9px; left: -1px; position: absolute; right: -1px; }
      .checklist-progress p { margin: 0; white-space: nowrap; }
      .checklist :is(input, a) { scroll-margin-top: var(--held, 80px); }
      .checklist-bar { background: var(--surface-sunken); border-radius: 999px; flex: 1 1 160px; height: 8px; overflow: hidden; }
      .checklist-undo { flex-basis: 100%; font-size: 14px; margin: 0; }
      .checklist-undo:empty { display: none; }
      .checklist-undo button { margin-inline-start: 8px; }
      .checklist-bar span { background: var(--accent-strong); display: block; height: 100%; transition: width var(--duration) var(--ease-out); width: 0; }
      .checklist-group { background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-lg); margin: 0; min-width: 0; padding: 8px 20px 12px; }
      .checklist-group legend { color: var(--ink); float: left; font-size: 17px; font-weight: 600; margin: 12px 0 8px; width: 100%; }
      .checklist-group legend span { color: var(--ink-muted); font-family: var(--font-mono); font-size: 12px; font-weight: 500; margin-left: 8px; }
      .checklist-item { align-items: start; border-top: 1px solid var(--line); clear: both; cursor: pointer; display: flex; gap: 12px; padding: 12px 0; }
      .checklist-item input { accent-color: var(--accent-strong); flex: none; height: 18px; margin: 3px 0 0; width: 18px; }
      .checklist-item span { color: var(--ink-soft); font-size: 15px; line-height: 1.55; }
      .checklist-item input:checked + span { color: var(--ink-muted); }
      .checklist-item input:checked + span > span { text-decoration: line-through; text-decoration-color: var(--line-strong); }
      .auto-tag { background: var(--accent-surface); border-radius: 999px; color: var(--accent-strong); font-size: 12px; font-style: normal; font-weight: 600; margin-left: 4px; padding: 1px 8px; white-space: nowrap; }
      .checklist-item a { font-size: 13px; margin-left: 4px; white-space: nowrap; }
      .sr-live { clip: rect(0 0 0 0); height: 1px; overflow: hidden; position: absolute; white-space: nowrap; width: 1px; }
      @media (max-width: 960px) { .tool-workspace { grid-template-columns: 1fr; } .tool-output-panel { max-height: none; overflow: visible; position: static; } .tool-code .code-block { max-height: 440px; } .tool-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .column-picker-jump { align-items: center; display: flex; min-height: 44px; } }
      @media (max-width: 640px) { .tool-panel-head .actions { margin-inline-start: -15px; } .tool-form, .tool-grid, .steps { grid-template-columns: 1fr; } .tool-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .tool-panel { padding: 18px; } .og-card-small { grid-template-columns: 88px 1fr; } .checklist-progress { gap: 8px 12px; padding: 8px 12px; } .checklist-bar { flex: 1 1 32px; } }
      @media (max-width: 380px) { .checklist-progress { padding-bottom: 12px; } .checklist-progress p { font-size: 14px; margin-inline-end: auto; } .checklist-bar { bottom: 4px; height: 4px; left: 12px; position: absolute; right: 12px; } }`;

const toolCard = (
  /** @type {string} */ origin,
  /** @type {FreeTool} */ tool
) => `<a class="card tool-card" href="${origin}/tools/${tool.slug}">
            <h3>${esc(tool.name)}</h3>
            <p>${esc(tool.short)}</p>
          </a>`;

const toolCount = FREE_TOOLS.length;

const START_TOOLS = ["meta-tags", "robots-txt"];

const toolRows = (/** @type {string} */ origin, /** @type {FreeTool[]} */ tools) =>
  rowListHtml(
    tools.map((tool) => ({
      href: `${origin}/tools/${tool.slug}`,
      name: tool.name,
      line: tool.short,
      keywords: toolKeywords(tool.slug)
    }))
  );

function toolsIndexHtml(/** @type {string} */ origin, { newLook = false } = {}) {
  const listed = new Set(
    TOOL_CATEGORIES.flatMap((category) => FREE_TOOLS.filter((tool) => tool.category === category.id))
  );
  const unlisted = START_TOOLS.map(toolBySlug).filter((tool) => tool && !listed.has(tool));
  const categories = TOOL_CATEGORIES.map((category, index) => {
    const tools = FREE_TOOLS.filter((tool) => tool.category === category.id);
    if (newLook)
      return `
      <section class="tools-category" aria-labelledby="cat-${category.id}" data-filter-group>
        <h2 id="cat-${category.id}">${esc(category.title)}</h2>
        <p>${esc(category.text)}</p>
        ${toolRows(origin, tools)}${index === 0 && unlisted.length ? toolRows(origin, /** @type {FreeTool[]} filtered to non-null above */ (unlisted)) : ""}
      </section>`;
    return `
      <section class="tools-category" aria-labelledby="cat-${category.id}">
        <h2 id="cat-${category.id}">${esc(category.title)}</h2>
        <p>${esc(category.text)}</p>
        <div class="tool-grid">
          ${tools.map((tool) => toolCard(origin, tool)).join("\n          ")}
        </div>
      </section>`;
  }).join("");
  return publicProductPageHtml({
    origin,
    path: "/tools",
    title: "Free SEO tools: meta tags, schema, robots.txt",
    description: `${toolCount} free SEO tools that run in your browser: meta tags, schema, robots.txt with AI crawler rules, SERP preview, hreflang, redirects and more. No account.`,
    eyebrow: "Free tools",
    heading: "Free SEO tools that check your work as you type.",
    lead: `${toolCount} tools for the everyday SEO jobs. Each one flags mistakes before you publish. Live checks fetch the address you enter from our server; the rest run in your browser and send nothing to us. None need an account.`,
    heroEnd: newLook ? filterBoxHtml("Find a tool", [`${origin}/check`, "check your page for free"]) : "",
    body: newLook
      ? `
      <h2 class="sr-only" id="tools-start">Start here</h2>${categories}`
      : `
      <h2 class="sr-only" id="tools-start">Start here</h2>
      <section class="tool-grid tools-start" aria-labelledby="tools-start">
        <a class="card tool-card featured" href="${origin}/check">
          <span class="tag">Most used</span>
          <h3>Free page check</h3>
          <p>Load any public page in a real browser and get its real problems with fixes.</p>
        </a>
        ${START_TOOLS.map((slug) => toolCard(origin, /** @type {FreeTool} START_TOOLS are catalog slugs */ (toolBySlug(slug)))).join("\n        ")}
      </section>${categories}`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "Free SEO tools",
        itemListElement: FREE_TOOLS.map((tool, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: `${origin}/tools/${tool.slug}`,
          name: tool.name
        }))
      }
    ],
    faq: [
      {
        q: "Are these tools really free?",
        a: "Yes. There’s no account and no trial. Live URL checks have a generous hourly limit per network to keep them fast for everyone."
      },
      {
        q: "Do you store what I paste?",
        a: "No. The generators run entirely in your browser and send nothing to us. Live URL checks send only the address to our server, which fetches it once and keeps no copy."
      },
      {
        q: "How are these different from the page check?",
        a: "The tools help you write tags and files. The free page check loads a live page in a real browser and tells you what is actually wrong with it."
      }
    ],
    extraStyle: TOOLS_STYLE
  });
}

const LIVE_PLACEHOLDER = "https://example.com/page";

const placeholderFields = (/** @type {FreeTool} */ tool) => ({
  ...tool,
  fields: tool.fields.map((/** @type {(typeof tool.fields)[number]} */ field) =>
    field.name === "url" ? { ...field, value: "", placeholder: LIVE_PLACEHOLDER } : field
  )
});

function toolPageHtml(/** @type {string} */ origin, /** @type {FreeTool} */ tool, { newLook = false } = {}) {
  const shown = newLook && tool.live ? placeholderFields(tool) : tool;
  const values = defaultValues(shown);
  const related = /** @type {FreeTool[]} */ (tool.related.map(toolBySlug).filter(Boolean));
  const workspace = tool.checklist
    ? renderChecklist(SEO_CHECKLIST)
    : `<div class="tool-workspace${newLook && tool.live ? " is-live" : ""}" data-tool="${esc(tool.slug)}">
        <section class="tool-panel" aria-labelledby="tool-input-title">
          <div class="tool-panel-head">
            <h2 id="tool-input-title">${tool.live ? "Page to check" : "Your details"}</h2>
            <div class="actions">
              <button class="btn btn-ghost btn-sm" type="button" data-tool-example>Example</button>
              <button class="btn btn-ghost btn-sm" type="button" data-tool-clear>Clear</button>
            </div>
          </div>${tool.live ? "" : `\n          <noscript><p class="tool-help no-script-note">This tool runs in your browser, so it needs JavaScript. Turn JavaScript on, then edit a field to update the result.</p></noscript>`}
          <form class="tool-form" data-tool-form novalidate ${webmcpFormAttributes(tool)}>
        ${renderFields(shown, values)}${tool.live ? `\n            <div class="tool-field tool-field-wide tool-run"><button class="btn btn-primary" type="submit" data-tool-run>Check</button> <button class="btn btn-secondary" type="button" data-tool-cancel hidden>Cancel</button><noscript><p class="tool-help no-script-note">The check runs on our servers, but this form needs JavaScript to start it and show the result. Turn JavaScript on, then press Check.</p></noscript></div>` : ""}
          </form>
        </section>
        <section class="tool-panel tool-output-panel" aria-labelledby="tool-output-title">
          <div class="tool-panel-head"><h2 id="tool-output-title">Result</h2></div>
          <div data-tool-output>
        ${renderOutput(/** @type {NonNullable<FreeTool["generate"]>} tools without a checklist have one */ (tool.generate)(values))}
          </div>${
            newLook && tool.live
              ? `
          <noscript><p class="tool-empty">The result appears here once JavaScript is on and the check has run.</p></noscript>`
              : ""
          }
          <p class="sr-live" aria-live="polite" data-tool-live></p>
        </section>
      </div>`;
  return publicProductPageHtml({
    origin,
    path: `/tools/${tool.slug}`,
    title: tool.title,
    description: tool.description,
    eyebrow: "Free tool",
    heading: tool.title,
    lead: tool.lead,
    body: `
      ${workspace}${newLook && tool.live ? `\n      <p class="lead lead-after">${esc(tool.lead)}</p>` : ""}
      <section class="band" aria-labelledby="how-title">
        <h2 id="how-title">How to use the ${esc(lowerFirst(tool.name))}</h2>
        <p>${esc(`The ${lowerFirst(tool.name)} is free, needs no account and takes ${tool.howTo.length} steps:`)}</p>
        <ol class="steps">${tool.howTo.map((/** @type {string} */ step) => `<li>${esc(step)}</li>`).join("")}</ol>
      </section>
      <section class="band" aria-labelledby="related-title">
        <h2 id="related-title">Related tools</h2>
        <div class="tool-grid">
          ${related.map((/** @type {FreeTool} */ item) => toolCard(origin, item)).join("\n          ")}
        </div>
        <p class="tools-lede"><a href="${origin}/tools">See all ${toolCount} free tools</a></p>
      </section>`,
    faq: tool.faq,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Free tools", item: `${origin}/tools` },
          { "@type": "ListItem", position: 2, name: tool.name, item: `${origin}/tools/${tool.slug}` }
        ]
      }
    ],
    scripts: `\n    <script type="module" src="/tools.js"></script>`,
    extraStyle: TOOLS_STYLE
  });
}

export { toolPageHtml, toolsIndexHtml };
