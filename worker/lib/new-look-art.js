import { escapeHtml as esc } from "../../shared/html.js";
import { ISSUE_AREAS, ISSUE_LIBRARY } from "../../shared/issue-library.js";
import { GLOSSARY, GLOSSARY_BY_SLUG, GLOSSARY_CATEGORIES } from "../../shared/glossary.js";
import { CHANGELOG, COMPARISONS, lowerFirst } from "../../shared/acquisition-pages.js";
import { INTEGRATIONS } from "../../shared/integrations-catalog.js";
import { TEMPLATES } from "../../shared/templates.js";
import { FREE_TOOLS, defaultValues } from "../../shared/free-tools/catalog.js";
import { INTEGRATION_STEP_NAMES } from "./integration-step-names.js";
import { renderOutput } from "../../shared/free-tools/render.js";
import { CHECK_AREAS, CHECK_CATALOGUE, checkName } from "../../shared/check-catalogue.js";
import { issueSlugFor } from "../../shared/issue-match.js";
import { AGENT_SKILL_GROUPS, AGENT_SKILLS } from "../../shared/agent-skills.js";
import { PROMPT_LIBRARY } from "../../shared/mcp-prompts.js";

export const EXAMPLE_SITE = {
  host: "fernwaysupply.example",
  pages: "WBFBBFWFBFFBWFFBFBBFWFFBFBFFWBFFFFBFFWFFBFFBFFFW",
  score: 71,
  trend: [58, 58, 59, 61, 61, 62, 64, 65, 67, 68, 70, 71],
  problems: [
    { tone: "bad", name: "Product schema has no price", pages: 14, points: 5 },
    { tone: "warn", name: "Collections have two main headings", pages: 6, points: 4 },
    { tone: "warn", name: "Home page loads fonts and styles slowly", pages: 1, points: 2 }
  ]
};

const SQUARE = { B: "sq-bad", W: "sq-warn", G: "sq-fixed" };

export const squareCounts = (pattern) => ({
  bad: pattern.split("B").length - 1,
  warn: pattern.split("W").length - 1,
  fixed: pattern.split("G").length - 1,
  fine: pattern.split("F").length - 1
});

const crawlMap = (pattern) =>
  `<span class="art-map">${[...pattern].map((code) => (SQUARE[code] ? `<i class="${SQUARE[code]}"></i>` : "<i></i>")).join("")}</span>`;

const problemRow = ({ tone, name, meta, end = "" }) =>
  `<li class="art-row"><i class="art-sev sq-${tone}"></i><span><strong>${esc(name)}</strong>${meta ? `<small>${esc(meta)}</small>` : ""}</span>${end ? `<em>${esc(end)}</em>` : ""}</li>`;

const tallyRow = (label, count, latest = false) =>
  `<li${latest ? ' class="is-latest"' : ""}><span>${esc(label)}</span><span class="art-map">${"<i></i>".repeat(count)}</span><b>${count}</b></li>`;

const PHONE_TALLY_ROWS = 3;

const tallyList = (rows, [row, items], kind = "") => {
  const rest = rows.slice(PHONE_TALLY_ROWS);
  const more = rest.length
    ? `<li class="art-more"><span>${esc(`+ ${rest.length} more ${rest.length === 1 ? row : `${row}s`} of ${items}`)}</span><span></span><b>${rest.reduce((sum, one) => sum + one.count, 0)}</b></li>`
    : "";
  return `<ul class="art-tally${kind}">${rows.map((row, index) => tallyRow(row.label, row.count, row.latest && !index)).join("")}${more}</ul>`;
};

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

const firstSentence = (text) => String(text).match(/^[^.!?]*[.!?]/)?.[0] || String(text);

const figure = ({ kind, label, head, body, layer = "", note }) =>
  `<div class="hero-art art-is-${kind}" role="img" aria-label="${esc(label)}" data-hero-art><div class="art-card"><p class="art-head">${head}</p>${body}</div>${layer}${note ? `<p class="art-note">${esc(note)}</p>` : ""}</div>`;

const navyLayer = (title, text) =>
  `<div class="art-layer"><p class="art-layer-title">${esc(title)}</p><p>${esc(text)}</p></div>`;

const site = EXAMPLE_SITE;
const pageCount = site.pages.length;
const toFix = site.problems.reduce((sum, problem) => sum + problem.pages, 0);
const after = site.score + site.problems.reduce((sum, problem) => sum + problem.points, 0);
const MADE_UP = "Example with made-up numbers";

const SEVERITY_TONE = { critical: "bad", warning: "warn", notice: "notice" };

const counted = (count, word) => (word === "critical" ? `${count} critical` : plural(count, word));

const SEVERITIES = [
  ["critical", "bad", "critical"],
  ["warning", "warn", "warning"],
  ["notice", "notice", "notice"]
];

export const issueChecks = (entry) => {
  const checks = CHECK_CATALOGUE.filter((check) => issueSlugFor(check.title) === entry.slug);
  return SEVERITIES.flatMap(([severity]) => checks.filter((check) => check.severity === severity));
};

const SHOWN_CHECKS = 2;

const CHECK_GROUP_PREFIX = /^(?:AI Answer Readiness|Accessibility|Lighthouse Agentic Browsing): /;

export const checkLabel = (title) => {
  const text = checkName(title);
  if (!CHECK_GROUP_PREFIX.test(text)) return text;
  const plain = text.replace(CHECK_GROUP_PREFIX, "");
  return plain.charAt(0).toUpperCase() + plain.slice(1);
};

export const FEW_CHECKS = 3;

const SEVERITY_WORD = { critical: "Critical", warning: "Warning", notice: "Notice" };

const fewChecksArt = (entry, checks) =>
  figure({
    kind: "checks",
    label: `The ${plural(checks.length, "audit check")} for the issue “${entry.name}”: ${checks.map((check) => `${checkLabel(check.title)}, ${check.severity}`).join("; ")}. ${checks.length} of the audit's ${CHECK_CATALOGUE.length} checks`,
    head: `<span>${plural(checks.length, "check")} in the audit</span><span>By severity</span>`,
    body: `<ul class="art-rows art-few">${checks
      .map((check) =>
        problemRow({
          tone: SEVERITY_TONE[check.severity],
          name: checkLabel(check.title),
          meta: CHECK_AREAS.find((area) => area.id === check.area)?.title || "",
          end: SEVERITY_WORD[check.severity]
        })
      )
      .join(
        ""
      )}</ul><p class="art-foot"><span>Share of the audit</span><strong>${checks.length} of ${CHECK_CATALOGUE.length} checks</strong></p>`
  });

const issueArt = (entry) => {
  const checks = issueChecks(entry);
  if (!checks.length) return "";
  if (checks.length <= FEW_CHECKS) return fewChecksArt(entry, checks);
  const counts = SEVERITIES.map(([severity, tone, word]) => ({
    tone,
    word,
    count: checks.filter((check) => check.severity === severity).length
  })).filter((item) => item.count);
  const shown = checks.slice(0, SHOWN_CHECKS);
  const rest = checks.length - shown.length;
  return figure({
    kind: "checks",
    label: `The ${plural(checks.length, "audit check")} for the issue “${entry.name}”: ${counts.map((item) => counted(item.count, item.word)).join(", ")}`,
    head: `<span>${plural(checks.length, "check")} in the audit</span><span>One square per check</span>`,
    body: `<span class="art-map art-checks-map">${checks.map((check) => `<i class="sq-${SEVERITY_TONE[check.severity]}"></i>`).join("")}</span><p class="art-legend">${counts.map((item) => `<span><i class="sq-${item.tone}"></i>${counted(item.count, item.word)}</span>`).join("")}</p><ul class="art-rows">${shown
      .map((check) => problemRow({ tone: SEVERITY_TONE[check.severity], name: checkLabel(check.title) }))
      .join(
        ""
      )}</ul>${rest ? `<p class="art-foot"><span>More checks for this issue</span><strong>+${rest}</strong></p>` : ""}`
  });
};

const issuesIndexArt = () => {
  const rows = ISSUE_AREAS.map((area) => ({
    label: area.title,
    count: ISSUE_LIBRARY.filter((entry) => entry.area === area.id).length
  }))
    .filter((row) => row.count)
    .sort((one, two) => two.count - one.count);
  return figure({
    kind: "tally",
    label: `${plural(ISSUE_LIBRARY.length, "issue guide")} in ${rows.length} areas, one square per guide: ${rows.map((row) => `${row.label} ${row.count}`).join(", ")}`,
    head: `<span>${plural(ISSUE_LIBRARY.length, "issue guide")}</span><span>One square per guide</span>`,
    body: tallyList(rows, ["area", "guides"])
  });
};

const termArt = (entry) => {
  const category = GLOSSARY_CATEGORIES.find((item) => item.id === entry.category)?.label || "SEO glossary";
  const related = (entry.related || []).map((slug) => GLOSSARY_BY_SLUG.get(slug)?.term).filter(Boolean);
  return figure({
    kind: "term",
    label: `${entry.term}, as a page check reports it, with how to get it right`,
    head: `<span>${site.host}/trail-shoes</span><span>Page check</span>`,
    body: `<ul class="art-rows">${problemRow({ tone: "warn", name: entry.term, meta: category, end: "Check" })}</ul>${
      related.length
        ? `<p class="art-chips"><span>Related</span>${related.map((term) => `<b>${esc(term)}</b>`).join("")}</p>`
        : ""
    }`,
    layer: navyLayer("How to get it right", firstSentence(entry.fix)),
    note: "Example page check"
  });
};

const glossaryIndexArt = () => {
  const rows = GLOSSARY_CATEGORIES.map((category) => ({
    label: category.label,
    count: GLOSSARY.filter((entry) => entry.category === category.id).length
  })).filter((row) => row.count);
  return figure({
    kind: "tally",
    label: `${GLOSSARY.length} glossary terms in ${rows.length} groups, one square per term`,
    head: `<span>${GLOSSARY.length} terms</span><span>One square per term</span>`,
    body: tallyList(rows, ["group", "terms"])
  });
};

const sentences = (text) => String(text).split(/(?<=[.!?])\s+(?=[A-Z])/);

const pickArt = (comparison) => {
  const [theirs, ours, ...rest] = sentences(comparison.bestFor);
  if (!theirs || !ours) return "";
  const row = (name, text, brand) =>
    `<li class="art-pick${brand ? " is-ours" : ""}"><span class="art-tile${brand ? " art-tile-brand" : ""}">${brand ? "<i></i>" : `<b>${esc(name.charAt(0))}</b>`}${esc(name)}</span><p>${esc(text)}</p></li>`;
  return figure({
    kind: "pick",
    label: `Which to pick: ${[theirs, ours, ...rest].join(" ")}`,
    head: `<span>Which to pick</span><span>${esc(comparison.rival)} or SEO Fix Kit</span>`,
    body: `<ul class="art-picks">${row(comparison.rival, theirs, false)}${row("SEO Fix Kit", ours, true)}</ul>${rest.length ? `<p class="art-pick-note">${esc(rest.join(" "))}</p>` : ""}`
  });
};

const AUDIENCE_MAPS = {
  "/shopify-seo-audit": {
    host: site.host,
    groups: [
      ["Products", "B".repeat(14) + "F".repeat(14)],
      ["Collections", "WWWWWW"],
      ["Pages", "W" + "F".repeat(7)],
      ["Blog posts", "FFFFFF"]
    ],
    foot: ["Score 71. Fix three problems", `${site.score} → ${after}`]
  },
  "/small-business-seo-audit": {
    host: "harbourplumbing.example",
    groups: [
      ["Home", "W"],
      ["Services", "BBFFFFFF"],
      ["Service areas", "WWWWWW"],
      ["About, contact", "FFB"]
    ]
  },
  "/wordpress-seo-audit": {
    host: "northtrailjournal.example",
    groups: [
      ["Posts", "BBBB" + "F".repeat(20)],
      ["Pages", "FFFFFFFF"],
      ["Categories", "WWFFFF"],
      ["Tag pages", "W".repeat(10)]
    ]
  },
  "/webflow-seo-audit": {
    host: "lumenstudio.example",
    groups: [
      ["Static pages", "WFFFFFFFF"],
      ["CMS: Blog", "BBBBBB" + "F".repeat(12)],
      ["CMS: Team", "FFFFF"],
      ["Utility pages", "WFF"]
    ]
  },
  "/rendered-vs-static-seo-audit": {
    host: "orbitapp.example",
    legend: { fixed: "raw-HTML warnings ruled out" },
    groups: [
      ["Product pages", "GGGGGGGGBBFF"],
      ["Docs", "GGGGFFFF"],
      ["Blog", "GGWF"]
    ]
  },
  "/ai-answer-readiness": {
    host: site.host,
    unit: "One square per page, per crawler",
    legend: { bad: "blocked", warn: "raw HTML only", fine: "readable" },
    groups: [
      ["GPTBot", "BBBBBBBBBBBB"],
      ["ClaudeBot", "WWWWFFFFFFFF"],
      ["PerplexityBot", "WWWWFFFFFFFF"],
      ["Googlebot", "FFFFFFFFFFFF"]
    ]
  },
  "/best-seo-tools-for-agencies": {
    host: "4 client sites",
    unit: "One square per page",
    groups: [
      ["Bakery", "WBFFFFFFFF"],
      ["Dental clinic", "BBBWWFFFFFFF"],
      ["Online store", "BBBBBBWWWW" + "F".repeat(14)],
      ["Law firm", "WFFFFFFFFFFFFF"]
    ]
  }
};

const LEGEND = { bad: "losing points", warn: "warnings", fixed: "fixed", fine: "fine" };

const singular = (words) => words.replace(/\bwarnings\b/, "warning");
const LEGEND_TONE = { bad: "sq-bad", warn: "sq-warn", fixed: "sq-fixed", fine: "" };

export const audienceMap = (path) => AUDIENCE_MAPS[path] || null;

const audienceMapArt = (path) => {
  const map = AUDIENCE_MAPS[path];
  if (!map) return "";
  const all = map.groups.map(([, pattern]) => pattern).join("");
  const counts = squareCounts(all);
  const words = { ...LEGEND, ...map.legend };
  const legend = Object.keys(LEGEND)
    .filter((key) => counts[key])
    .map((key) => ({ key, text: `${counts[key]} ${counts[key] === 1 ? singular(words[key]) : words[key]}` }));
  const toFixHere = counts.bad + counts.warn;
  return figure({
    kind: "groups",
    label: `Example crawl map of ${map.host}, ${map.groups.map(([name, pattern]) => `${name} ${pattern.length}`).join(", ")}: ${legend.map((item) => item.text).join(", ")}`,
    head: `<span>${esc(map.host)}</span><span>${esc(map.unit || "One square per page")}</span>`,
    body: `<ul class="art-tally art-groups">${map.groups
      .map(([name, pattern]) => `<li><span>${esc(name)}</span>${crawlMap(pattern)}<b>${pattern.length}</b></li>`)
      .join("")}</ul><p class="art-legend">${legend
      .map((item) => `<span><i class="${LEGEND_TONE[item.key]}"></i>${esc(item.text)}</span>`)
      .join(
        ""
      )}</p><p class="art-foot"><span>${esc(map.foot?.[0] || "To fix")}</span><strong>${esc(map.foot?.[1] || `${toFixHere} of ${all.length}`)}</strong></p>`,
    note: MADE_UP
  });
};

const LIVE_EXAMPLES = {
  "redirect-checker": {
    path: "/",
    data: {
      status: 200,
      finalUrl: `https://www.${site.host}/`,
      chain: [
        { from: `http://${site.host}/`, to: `https://${site.host}/`, status: 301 },
        { from: `https://${site.host}/`, to: `https://www.${site.host}/`, status: 302 }
      ]
    }
  },
  "http-header-checker": {
    path: "/",
    data: {
      status: 200,
      finalUrl: `https://${site.host}/`,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "max-age=600",
        "strict-transport-security": "max-age=31536000",
        "x-content-type-options": "nosniff"
      }
    }
  },
  "indexability-checker": {
    path: "/trail-shoes",
    data: {
      status: 200,
      finalUrl: `https://${site.host}/trail-shoes`,
      headers: { "content-type": "text/html; charset=utf-8" },
      robotsTxt: "User-agent: *\nDisallow: /cart/",
      page: { title: "Trail shoes", canonical: `https://${site.host}/trail-shoes`, canonicalCount: 1 }
    }
  },
  "ai-crawler-checker": {
    path: "/trail-shoes",
    data: {
      status: 200,
      finalUrl: `https://${site.host}/trail-shoes`,
      robotsTxt: "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /cart/",
      page: { rawWords: 640 }
    }
  },
  "structured-data-validator": {
    path: "/trail-shoes",
    data: {
      status: 200,
      finalUrl: `https://${site.host}/trail-shoes`,
      page: { jsonLd: [{ text: "", types: ["Product", "Offer"] }], jsonLdProblems: ["Offer is missing price."] }
    }
  },
  "core-web-vitals": {
    path: "/trail-shoes",
    data: {
      status: 200,
      finalUrl: `https://${site.host}/trail-shoes`,
      crux: {
        scope: "page",
        metrics: { largest_contentful_paint: 2900, interaction_to_next_paint: 180, cumulative_layout_shift: 0.04 }
      }
    }
  }
};

export const LIVE_TOOL_SLUGS = Object.keys(LIVE_EXAMPLES);

const NOTE_RANK = { fail: -1, error: 0, warn: 1, info: 2 };

const firstNote = (notes) => [...notes].sort((one, two) => NOTE_RANK[one.level] - NOTE_RANK[two.level]).slice(0, 1);

const cropResult = (full) => {
  const result = { ...full, notes: firstNote(full.notes) };
  const preview = result.preview;
  if (preview?.kind === "verdict") return { ...result, preview: { ...preview, details: preview.details.slice(0, 2) } };
  if (preview?.kind === "stats") return { ...result, preview: { ...preview, rows: preview.rows.slice(0, 4) } };
  return result;
};

const toolResultArt = (tool, values, data, path) =>
  figure({
    kind: "result",
    label: `Example result of the ${lowerFirst(tool.name)} for ${site.host}${path}`,
    head: `<span>${site.host}${path}</span><span>Result</span>`,
    body: `<div class="art-result">${renderOutput(cropResult({ ...tool.generate(values, undefined, data), code: "" }), { countTips: true }).replace(/ role="status"/g, "")}</div>`,
    note: "Example result"
  });

const toolArt = (slug) => {
  const example = LIVE_EXAMPLES[slug];
  const tool = FREE_TOOLS.find((item) => item.slug === slug);
  if (!example || !tool) return "";
  return toolResultArt(tool, { url: `https://${site.host}${example.path}` }, example.data, example.path);
};

const toolsIndexArt = () => {
  const tool = FREE_TOOLS.find((item) => item.slug === "robots-txt-tester");
  if (!tool) return "";
  const values = {
    ...defaultValues(tool),
    robots: "User-agent: *\nDisallow: /cart/\n\nUser-agent: GPTBot\nDisallow: /",
    userAgent: "Googlebot",
    path: "/trail-shoes"
  };
  return toolResultArt(tool, values, undefined, "/robots.txt");
};

const setupLine = (item) =>
  `${plural(item.steps?.length || 1, "step")}: ${INTEGRATION_STEP_NAMES[item.slug].join(", ")}. ${firstSentence(item.plan || "Free with any account.")}`;

const integrationArt = (item, others = []) =>
  figure({
    kind: "connect",
    label: item
      ? `${item.name} ${item.status === "soon" ? "coming soon" : "connected"} to SEO Fix Kit. Setup: ${setupLine(item)}`
      : `Data sources connected to SEO Fix Kit: ${others.map((other) => other.name).join(", ")}`,
    head: `<span>${site.host}</span><span>${item?.status === "soon" ? "Coming soon" : "Connected"}</span>`,
    body: `<div class="art-connect"><span class="art-tile art-tile-brand"><i></i>SEO Fix Kit</span><span class="art-wire"></span><span class="art-tiles${item ? "" : " art-bracket"}">${(item
      ? [item]
      : others
    )
      .map((one) => `<span class="art-tile"><b>${esc(one.name.charAt(0))}</b>${esc(one.name)}</span>`)
      .join("")}</span></div>${
      item
        ? `<ul class="art-facts"><li><span>Setup</span><b class="art-steps">${INTEGRATION_STEP_NAMES[item.slug]
            .map((name, index) => `<span><i>${index + 1}</i>${esc(name)}</span>`)
            .join(
              ""
            )}</b></li><li><span>Plan</span><em>${esc(firstSentence(item.plan || "Free with any account."))}</em></li></ul>`
        : `<p class="art-evidence"><span>In the report</span>Clicks, visits and edits sit beside the fix they belong to.</p>`
    }`,
    note: item ? "" : "Three of the integrations"
  });

const csvRows = (content) =>
  content
    .trim()
    .split("\n")
    .slice(0, 5)
    .map((line) =>
      [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].map((cell) =>
        cell[1].replace(/^"|"$/g, "").replace(/""/g, '"')
      )
    )
    .map((cells) => cells.slice(0, 3));

const templateArt = (template) => {
  const csv = template.format === "CSV";
  const body = csv
    ? `<table class="art-sheet">${csvRows(template.content)
        .map(
          (cells, index) =>
            `<tr>${cells.map((cell) => (index ? `<td>${esc(cell)}</td>` : `<th>${esc(cell)}</th>`)).join("")}</tr>`
        )
        .join("")}</table>`
    : `<div class="art-code art-doc">${esc(template.content.split("\n").slice(0, 7).join("\n"))}</div>`;
  return figure({
    kind: "sheet",
    label: `The first lines of ${template.filename}`,
    head: `<span>${esc(template.filename)}</span><span>${esc(template.format)}</span>`,
    body
  });
};

const weekOf = (date) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

export const weekLabel = (date, now = new Date()) => {
  const day = new Date(`${date}T00:00:00Z`);
  const year = day.getUTCFullYear() === now.getUTCFullYear() ? {} : { year: "numeric" };
  return day.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...year, timeZone: "UTC" });
};

export const changelogWeeks = (entries = CHANGELOG, limit = 6) => {
  const weeks = [];
  for (const entry of entries) {
    const start = weekOf(entry.date);
    if (weeks.at(-1)?.start !== start) weeks.push({ start, count: 0 });
    weeks.at(-1).count += entry.items.length;
  }
  return weeks.slice(0, limit);
};

const changelogArt = () => {
  const weeks = changelogWeeks();
  const total = weeks.reduce((sum, week) => sum + week.count, 0);
  return figure({
    kind: "tally",
    label: `${total} changes shipped in the last ${plural(weeks.length, "week")}, one square per change`,
    head: `<span>${total} changes in ${plural(weeks.length, "week")}</span><span>One square per change</span>`,
    body: tallyList(
      weeks.map((week) => ({ label: weekLabel(week.start), count: week.count, latest: true })),
      ["week", "changes"],
      " art-weeks"
    )
  });
};

const findingArt = () =>
  figure({
    kind: "finding",
    label: "Example: a real problem with its evidence, a false alarm ruled out, and a fix confirmed by a rerun",
    head: `<span>${site.host}</span><span>Report</span>`,
    body: `<ul class="art-rows">${[
      problemRow({
        tone: "bad",
        name: site.problems[0].name,
        meta: `Evidence on ${plural(site.problems[0].pages, "page")}`,
        end: "Real"
      }),
      problemRow({
        tone: "notice",
        name: "Main heading missing",
        meta: "The browser shows the heading",
        end: "False alarm"
      }),
      problemRow({ tone: "fixed", name: site.problems[2].name, meta: "Confirmed by a rerun", end: "Fixed" })
    ].join("")}</ul>`,
    note: MADE_UP
  });

export const BRAND_COLOURS = [
  ["Green", "#0f7a56"],
  ["Mint", "#d3ebdf"],
  ["Ink", "#0b1210"]
];

const pressArt = () =>
  figure({
    kind: "brand",
    label: `The SEO Fix Kit logo: a mark of nine squares, one per page of a crawl map, beside the name. Brand colours ${BRAND_COLOURS.map(([name, hex]) => `${name} ${hex}`).join(", ")}`,
    head: "<span>Logo</span><span>Brand colours</span>",
    body: `<p class="art-logo"><img src="/brand/logo.svg" alt="" width="282" height="64"></p><ul class="art-swatches">${BRAND_COLOURS.map(
      ([name, hex]) => `<li><i style="background:${hex}"></i><span>${esc(name)}</span><b>${hex}</b></li>`
    ).join("")}</ul>`
  });

const codeTokens = (text) =>
  text
    .trim()
    .split(/\s+/)
    .map((token) => `<span class="art-tok">${esc(token)}</span>`)
    .join(" ");

const SECURITY_HEADERS = [
  "strict-transport-security: max-age=31536000; includeSubDomains; preload",
  "x-content-type-options: nosniff",
  "x-frame-options: DENY",
  "referrer-policy: strict-origin-when-cross-origin",
  "set-cookie: __Host-sfk_session=…; HttpOnly; Secure; SameSite=Strict"
];

const securityArt = () =>
  figure({
    kind: "headers",
    label: "Response headers and the session cookie flags seofixkit.com sends",
    head: "<span>seofixkit.com</span><span>Response headers</span>",
    body: `<div class="art-code">${SECURITY_HEADERS.map((line) => {
      const [name, value] = [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1)];
      return `<span class="art-line"><b>${esc(name)}:</b> ${codeTokens(value)}</span>`;
    }).join("")}</div>`
  });

const luminance = (hex) => {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

export const contrastRatio = (one, two) => {
  const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a);
  return Math.floor(((light + 0.05) / (dark + 0.05)) * 10) / 10;
};

export const SITE_COLOURS = [
  ["Body text on white", "#1a2b42", "#ffffff"],
  ["Quiet text on white", "#5b6a82", "#ffffff"],
  ["Quiet text on the grey well", "#5b6a82", "#f5f7fa"],
  ["Button text on green", "#ffffff", "#007a50"]
];

const accessibilityArt = () =>
  figure({
    kind: "contrast",
    label: `Text contrast measured on this site's colours, against the WCAG AA minimum of 4.5 to 1: ${SITE_COLOURS.map(([name, ink, ground]) => `${name} ${contrastRatio(ink, ground)} to 1`).join(", ")}`,
    head: "<span>This site’s colours</span><span>AA needs 4.5:1</span>",
    body: `<ul class="art-rows">${SITE_COLOURS.map(([name, ink, ground]) =>
      problemRow({ tone: "fixed", name, meta: `${ink} on ${ground}`, end: `${contrastRatio(ink, ground)}:1` })
    ).join("")}</ul>`
  });

const FIX_FILES = [
  ["README.md", "What is inside and where each file goes"],
  ["FIXES.md", `${plural(site.problems.length, "problem")}, most important first`],
  ["fixes.csv", "The same list for a spreadsheet or tracker"],
  ["AI-PROMPT.txt", "Paste into an AI coding assistant"],
  ["code/", `${plural(toFix, "page")} of ready code`],
  ["sitemap.xml", `${pageCount} indexable pages`]
];

const pricingArt = () =>
  figure({
    kind: "files",
    label: `Example Fix Pack files for ${site.host}: ${FIX_FILES.map(([name]) => name).join(", ")}, then a rerun from ${site.score} to ${after}`,
    head: `<span>${site.host}</span><span>Fix files</span>`,
    body: `<ul class="art-files">${FIX_FILES.map(([name, meta]) => `<li><b>${esc(name)}</b><span>${esc(meta)}</span></li>`).join("")}</ul><p class="art-foot"><span>Rerun after the fixes</span><strong>${site.score} → ${after}</strong></p>`,
    note: MADE_UP
  });

export function heroArtFor(path) {
  let match;
  if ((match = /^\/issues\/([\w-]+)$/.exec(path))) {
    const entry = ISSUE_LIBRARY.find((item) => item.slug === match[1]);
    return entry ? issueArt(entry) : "";
  }
  if (path === "/issues") return issuesIndexArt();
  if ((match = /^\/glossary\/([\w-]+)$/.exec(path))) {
    const entry = GLOSSARY_BY_SLUG.get(match[1]);
    return entry ? termArt(entry) : "";
  }
  if (path === "/glossary") return glossaryIndexArt();
  if ((match = /^\/vs\/([\w-]+)$/.exec(path))) {
    const comparison = COMPARISONS.find((item) => item.slug === match[1]);
    return comparison ? pickArt(comparison) : "";
  }
  if (AUDIENCE_MAPS[path]) return audienceMapArt(path);
  if ((match = /^\/integrations\/([\w-]+)$/.exec(path))) {
    const item = INTEGRATIONS.find((one) => one.slug === match[1]);
    return item ? integrationArt(item) : "";
  }
  if (path === "/integrations")
    return integrationArt(
      null,
      ["google-search-console", "google-analytics-4", "wordpress"]
        .map((slug) => INTEGRATIONS.find((one) => one.slug === slug))
        .filter(Boolean)
    );
  if (path === "/templates") {
    const template = TEMPLATES.find((one) => one.format === "CSV");
    return template ? templateArt(template) : "";
  }
  if ((match = /^\/tools\/([\w-]+)$/.exec(path))) return toolArt(match[1]);
  if (path === "/tools") return toolsIndexArt();
  if (path === "/changelog") return changelogArt();
  if (path === "/about") return findingArt();
  if (path === "/press") return pressArt();
  if (path === "/security") return securityArt();
  if (path === "/accessibility") return accessibilityArt();
  if (path === "/pricing") return pricingArt();
  return referenceArtFor(path);
}

const skillsArt = () =>
  figure({
    kind: "skills",
    label: `${AGENT_SKILLS.length} agent skills in ${AGENT_SKILL_GROUPS.length} groups, one square per skill: ${AGENT_SKILL_GROUPS.map((group) => `${group.title} ${group.skills.length}`).join(", ")}`,
    head: `<span>${plural(AGENT_SKILLS.length, "agent skill")}</span><span>One square per skill</span>`,
    body: `<ul class="art-tally">${AGENT_SKILL_GROUPS.map(
      (group) =>
        `<li><span>${esc(group.title)}</span><span class="art-map">${"<i></i>".repeat(group.skills.length)}</span><b>${group.skills.length}</b></li>`
    ).join(
      ""
    )}</ul><p class="art-foot"><span>Free and MIT licensed</span><strong>${plural(AGENT_SKILLS.length, "skill")}</strong></p>`
  });

const chatArt = () => {
  const prompt = PROMPT_LIBRARY.find((item) => item.name === "audit_site");
  const ask = prompt?.examples.find((example) => /summari[sz]e/.test(example)) || prompt?.examples[0];
  if (!prompt || !ask) return "";
  return figure({
    kind: "chat",
    label: `Example: asked “${ask}”, an assistant runs ${prompt.name} and answers that ${site.host} scored ${site.score}, with ${plural(site.problems.length, "problem")} worth ${site.score} → ${after}`,
    head: `<span>AI assistant with SEO Fix Kit</span><span>${esc(prompt.name)}</span>`,
    body: `<p class="art-ask">${esc(ask)}</p><p class="art-reply">${site.host} scored ${site.score}. Three problems are worth fixing, worst first:</p><ul class="art-answer">${site.problems
      .map((problem) =>
        problemRow({
          tone: problem.tone,
          name: problem.name,
          meta: plural(problem.pages, "page"),
          end: `+${problem.points} pts`
        })
      )
      .join("")}</ul><p class="art-foot"><span>Fix all three</span><strong>${site.score} → ${after}</strong></p>`,
    note: "Example answer with made-up numbers"
  });
};

const REFERENCE_ART = {
  "/agent-skills": skillsArt,
  "/ai-prompts": chatArt
};

export const referenceArtFor = (path) => REFERENCE_ART[path]?.() || "";
