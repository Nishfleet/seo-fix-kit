import { escapeHtml as esc } from "../../shared/html.js";
import { ISSUE_AREAS, ISSUE_LIBRARY } from "../../shared/issue-library.js";
import { GLOSSARY, GLOSSARY_BY_SLUG, GLOSSARY_CATEGORIES } from "../../shared/glossary.js";
import { CHANGELOG } from "../../shared/acquisition-pages.js";
import { INTEGRATIONS } from "../../shared/integrations-catalog.js";
import { TEMPLATES } from "../../shared/templates.js";
import { HELP_ARTICLES } from "../../shared/help-articles.js";
import { BLOG_POSTS } from "../../shared/blog-posts.js";
import { FREE_TOOLS, defaultValues } from "../../shared/free-tools/catalog.js";
import { renderOutput } from "../../shared/free-tools/render.js";
import { CHECK_CATALOGUE, checkCatalogueSummary } from "../../shared/check-catalogue.js";
import { SEO_MYTHS } from "../../shared/seo-myths.js";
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

const trendLine = (points, width = 120, height = 32) => {
  const low = Math.min(...points);
  const span = Math.max(...points) - low || 1;
  const step = width / (points.length - 1);
  const coords = points
    .map(
      (value, index) => `${Math.round(index * step)},${Math.round(height - 2 - ((value - low) / span) * (height - 4))}`
    )
    .join(" ");
  return `<svg class="art-trend" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><polyline points="${coords}" /></svg>`;
};

const problemRow = ({ tone, name, meta, end = "" }) =>
  `<li class="art-row"><i class="art-sev sq-${tone}"></i><span><strong>${esc(name)}</strong>${meta ? `<small>${esc(meta)}</small>` : ""}</span>${end ? `<em>${esc(end)}</em>` : ""}</li>`;

const tallyRow = (label, count, latest = false) =>
  `<li${latest ? ' class="is-latest"' : ""}><span>${esc(label)}</span><span class="art-map">${"<i></i>".repeat(count)}</span><b>${count}</b></li>`;

const PHONE_TALLY_ROWS = 3;

const tallyList = (rows) => {
  const rest = rows.slice(PHONE_TALLY_ROWS);
  const more = rest.length
    ? `<li class="art-more"><span>${esc(`+ ${rest.length} more`)}</span><span></span><b>${rest.reduce((sum, row) => sum + row.count, 0)}</b></li>`
    : "";
  return `<ul class="art-tally">${rows.map((row, index) => tallyRow(row.label, row.count, row.latest && !index)).join("")}${more}</ul>`;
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

const issueArt = (entry) => {
  const area = ISSUE_AREAS.find((item) => item.id === entry.area)?.title || "Issue";
  return figure({
    kind: "problem",
    label: `Example: how a report shows ${entry.name}, with its evidence and the first fix step`,
    head: `<span>${site.host}</span><span>Report</span>`,
    body: `<ul class="art-rows">${problemRow({ tone: "bad", name: entry.name, meta: area, end: "To fix" })}</ul><p class="art-evidence"><span>Evidence</span><code>${esc(entry.example)}</code></p>`,
    layer: navyLayer("Fix", entry.fix[0]),
    note: "Example of a report entry"
  });
};

const reportRows = () =>
  `<ul class="art-rows">${site.problems
    .map((problem) =>
      problemRow({
        tone: problem.tone,
        name: problem.name,
        meta: plural(problem.pages, "page"),
        end: `+${problem.points} pts`
      })
    )
    .join("")}</ul>`;

const issuesIndexArt = () =>
  figure({
    kind: "report",
    label: `Example: ${site.problems.length} problems on ${site.host}, ranked by the points each fix is worth`,
    head: `<span>${site.host}</span><span>${plural(toFix, "page")} to fix</span>`,
    body: `${reportRows()}<p class="art-foot"><span>Fix all three</span><strong>${site.score} → ${after}</strong></p>`,
    note: MADE_UP
  });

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
    body: tallyList(rows)
  });
};

const reportArt = (label) =>
  figure({
    kind: "report",
    label,
    head: `<span>${site.host}</span><span>${pageCount} pages</span>`,
    body: `<div class="art-score"><strong>${site.score}</strong><span>Score<small>+${site.score - site.trend[0]} in 12 weeks</small></span>${trendLine(site.trend)}</div>${reportRows()}<p class="art-foot"><span>Fix files ready</span><strong>${site.score} → ${after}</strong></p>`,
    note: MADE_UP
  });

const mapArt = () => {
  const counts = squareCounts(site.pages);
  return figure({
    kind: "map",
    label: `Example crawl map of ${site.host}: ${pageCount} pages, ${counts.bad} losing points, ${counts.warn} with warnings, ${counts.fine} fine`,
    head: `<span>${site.host}</span><span>One square per page</span>`,
    body: `${crawlMap(site.pages)}<p class="art-legend"><span><i class="sq-bad"></i>${counts.bad} losing points</span><span><i class="sq-warn"></i>${counts.warn} warnings</span><span><i></i>${counts.fine} fine</span></p><p class="art-foot"><span>Score ${site.score}. Fix three problems</span><strong>${site.score} → ${after}</strong></p>`,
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

const cropResult = (result) => {
  const preview = result.preview;
  if (preview?.kind === "verdict") return { ...result, preview: { ...preview, details: preview.details.slice(0, 2) } };
  if (preview?.kind === "stats") return { ...result, preview: { ...preview, rows: preview.rows.slice(0, 4) } };
  return result;
};

const toolResultArt = (tool, values, data, path) =>
  figure({
    kind: "result",
    label: `Example result of the ${tool.name.toLowerCase()} for ${site.host}${path}`,
    head: `<span>${site.host}${path}</span><span>Result</span>`,
    body: `<div class="art-result">${renderOutput(cropResult({ ...tool.generate(values, undefined, data), code: "" })).replace(/ role="status"/g, "")}</div>`,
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

const integrationArt = (item, others = []) =>
  figure({
    kind: "connect",
    label: item
      ? `${item.name} connected to SEO Fix Kit: ${firstSentence(item.does?.[0] || item.summary)}`
      : `Data sources connected to SEO Fix Kit: ${others.map((other) => other.name).join(", ")}`,
    head: `<span>${site.host}</span><span>Connected</span>`,
    body: `<div class="art-connect"><span class="art-tile art-tile-brand"><i></i>SEO Fix Kit</span><span class="art-wire"></span><span class="art-tiles">${(item
      ? [item]
      : others
    )
      .map((one) => `<span class="art-tile"><b>${esc(one.name.charAt(0))}</b>${esc(one.name)}</span>`)
      .join("")}</span></div>${
      item
        ? `<p class="art-evidence"><span>In the report</span>${esc(firstSentence(item.does?.[0] || item.summary))}</p>`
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

const docsArt = () => {
  const article = HELP_ARTICLES[0];
  const step = String(article.steps?.[0] || "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  const markdown = `# ${article.title}\n\n${article.summary}\n\n1. ${String(article.steps?.[0] || "")}`;
  return figure({
    kind: "docs",
    label: `The help article ${article.title}, and the same article as plain Markdown`,
    head: `<span>Help center</span><span>/docs/${article.slug}</span>`,
    body: `<p class="art-title">${esc(article.title)}</p><p class="art-text">${esc(article.summary)}</p><p class="art-text art-step"><b>1</b>${esc(step)}</p>`,
    layer: `<div class="art-layer art-code art-md">${esc(markdown)}</div>`
  });
};

const blogArt = () => {
  const post = [...BLOG_POSTS].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!post) return "";
  const headings = post.sections.slice(0, 2).map((section) => section.heading.replace(/^\d+\.\s*/, ""));
  return figure({
    kind: "guide",
    label: `The newest guide, ${post.title}, with its first ${plural(headings.length, "section")}`,
    head: `<span>Blog</span><span>Newest guide</span>`,
    body: `<p class="art-title">${esc(post.title)}</p><p class="art-text">${esc(post.description)}</p>${headings
      .map((heading, index) => `<p class="art-text art-step"><b>${index + 1}</b>${esc(heading)}</p>`)
      .join("")}`
  });
};

const weekOf = (date) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

const shortDay = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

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
    body: tallyList(weeks.map((week) => ({ label: shortDay(week.start), count: week.count, latest: true })))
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

const ACCESSIBILITY_CHECKS = [
  ["axe-core in a real browser", "No serious or critical issue merges"],
  ["Text contrast", "Checked against WCAG AA"],
  ["Small phones", "Layouts reflow"],
  ["Reduced motion", "Animation stops when asked"]
];

const accessibilityArt = () =>
  figure({
    kind: "checks",
    label: "The accessibility checks every change goes through before it merges",
    head: "<span>Every pull request</span><span>Checks</span>",
    body: `<ul class="art-rows">${ACCESSIBILITY_CHECKS.map(([name, meta]) => problemRow({ tone: "fixed", name, meta })).join("")}</ul>`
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

const PROOF_STEPS = [
  ["Before", 85, 7],
  ["Fix 1", 99, 2],
  ["Fix 2", 100, 0]
];

const proofArt = () =>
  figure({
    kind: "proof",
    label: "tinystudio.in scores: 85 with 7 problems, 99 with 2 after fix 1, 100 with none after fix 2",
    head: "<span>tinystudio.in</span><span>Same audit, same host</span>",
    body: `<div class="art-score"><strong>100</strong><span>Score<small>85 → 99 → 100</small></span>${trendLine(
      PROOF_STEPS.map(([, score]) => score)
    )}</div><p class="art-foot"><span>Problems found</span><strong>${PROOF_STEPS.map(([, , problems]) => problems).join(" → ")}</strong></p>`,
    note: "Real audits from the case study"
  });

const USE_CASES =
  /^\/(shopify|small-business|wordpress|webflow|rendered-vs-static)-seo-audit$|^\/ai-answer-readiness$|^\/best-seo-tools-for-agencies$/;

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
  if (/^\/vs(\/[\w-]+)?$/.test(path))
    return reportArt(
      `Example SEO Fix Kit report for ${site.host}: score ${site.score}, ${site.problems.length} problems ranked by points, fix files ready`
    );
  if (USE_CASES.test(path)) return mapArt();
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
  if ((match = /^\/templates(?:\/([\w-]+))?$/.exec(path))) {
    const template = match[1]
      ? TEMPLATES.find((one) => one.slug === match[1])
      : TEMPLATES.find((one) => one.format === "CSV");
    return template ? templateArt(template) : "";
  }
  if ((match = /^\/tools\/([\w-]+)$/.exec(path))) return toolArt(match[1]);
  if (path === "/tools") return toolsIndexArt();
  if (path === "/docs") return docsArt();
  if (path === "/blog") return blogArt();
  if (path === "/changelog") return changelogArt();
  if (path === "/about" || path === "/press") return findingArt();
  if (path === "/security") return securityArt();
  if (path === "/accessibility") return accessibilityArt();
  if (path === "/pricing") return pricingArt();
  if (path === "/proof") return proofArt();
  return referenceArtFor(path);
}

const fixedPattern = (pattern) => pattern.replace(/[BW]/g, "G");

const loopArt = () => {
  const counts = squareCounts(site.pages);
  const fixed = squareCounts(fixedPattern(site.pages));
  return figure({
    kind: "loop",
    label: `Example audit loop for ${site.host}: ${pageCount} pages loaded in a real browser, ${counts.bad} losing points and ${counts.warn} with warnings; ${plural(site.problems.length, "problem")} kept with evidence and a false alarm ruled out; the rerun after the fixes shows ${fixed.fixed} pages fixed and the score going from ${site.score} to ${after}`,
    head: `<span>${site.host}</span><span>One square per page</span>`,
    body: `<div class="art-loop-step"><p class="art-loop-label"><b>Audit</b><span>${pageCount} pages in a real browser</span></p>${crawlMap(site.pages)}<p class="art-legend"><span><i class="sq-bad"></i>${counts.bad} losing points</span><span><i class="sq-warn"></i>${counts.warn} warnings</span><span><i></i>${counts.fine} fine</span></p></div><p class="art-loop-kept">${plural(site.problems.length, "problem")} kept, each with evidence. 1 false alarm ruled out.</p><div class="art-loop-step art-loop-rerun"><p class="art-loop-label"><b>Rerun</b><span>after the fixes</span></p>${crawlMap(fixedPattern(site.pages))}<p class="art-legend"><span><i class="sq-fixed"></i>${fixed.fixed} fixed</span><span><i></i>${fixed.fine} fine</span></p></div><p class="art-foot"><span>Score after the rerun</span><strong>${site.score} → ${after}</strong></p>`,
    note: MADE_UP
  });
};

const MYTH_SWAPS = [
  ["keyword-density", "Keyword density", "Title and H1 name different topics"],
  ["text-to-html-ratio", "Text-to-HTML ratio", "Large HTML response"],
  ["sitemap-priority", "Sitemap priority", "Sitemap can't be read"],
  ["toxic-links", "Toxic link score", "Hidden links to spam sites, a sign the site was hacked"]
];

const SEVERITY_TONE = { critical: "bad", warning: "warn", notice: "notice" };

export const mythSwaps = () =>
  MYTH_SWAPS.map(([id, label, title]) => {
    const myth = SEO_MYTHS.find((item) => item.id === id);
    const check = CHECK_CATALOGUE.find((item) => item.title === title);
    return myth && check && myth.checks.includes(title) ? { label, title, tone: SEVERITY_TONE[check.severity] } : null;
  }).filter(Boolean);

const mythsArt = () => {
  const swaps = mythSwaps();
  if (!swaps.length) return "";
  return figure({
    kind: "myths",
    label: `${plural(swaps.length, "SEO myth")} the audit does not flag, each with the check it runs instead: ${swaps.map((swap) => `${swap.label}, instead ${swap.title}`).join("; ")}`,
    head: "<span>Not flagged</span><span>Checked instead</span>",
    body: `<ul class="art-swaps">${swaps
      .map(
        (swap) =>
          `<li><s>${esc(swap.label)}</s><span><i class="art-sev sq-${swap.tone}"></i>${esc(swap.title)}</span></li>`
      )
      .join("")}</ul><p class="art-foot"><span>Checks in the audit</span><strong>${CHECK_CATALOGUE.length}</strong></p>`
  });
};

const skillsArt = () =>
  figure({
    kind: "skills",
    label: `${AGENT_SKILLS.length} agent skills in ${AGENT_SKILL_GROUPS.length} groups, one square per skill: ${AGENT_SKILL_GROUPS.map((group) => `${group.title} ${group.skills.length}`).join(", ")}`,
    head: `<span>npx skills add seofixkit.com</span><span>One square per skill</span>`,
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

const barSvg = (parts, total) => {
  let x = 0;
  return `<svg class="art-bar" viewBox="0 0 ${total} 8" preserveAspectRatio="none">${parts
    .map(([tone, value]) => {
      const rect = `<rect class="bar-${tone}" x="${x}" y="0" width="${value}" height="8" />`;
      x += value;
      return rect;
    })
    .join("")}</svg>`;
};

export const catalogueAreas = (summary = checkCatalogueSummary(), shown = 4) => {
  const areas = [...summary.areas].sort((one, two) => two.count - one.count);
  const rest = areas.slice(shown);
  return [
    ...areas.slice(0, shown).map((area) => ({ label: area.title, count: area.count })),
    ...(rest.length
      ? [
          {
            label: plural(rest.length, "more area"),
            count: rest.reduce((sum, area) => sum + area.count, 0),
            rest: true
          }
        ]
      : [])
  ];
};

const catalogueArt = () => {
  const summary = checkCatalogueSummary();
  const rows = catalogueAreas(summary);
  const top = Math.max(...rows.filter((row) => !row.rest).map((row) => row.count));
  return figure({
    kind: "catalogue",
    label: `${summary.total} checks: ${summary.critical} critical, ${summary.warning} warnings and ${summary.notice} notices, across ${plural(summary.areas.length, "area")}. Largest: ${rows.map((row) => `${row.label} ${row.count}`).join(", ")}`,
    head: `<span>${summary.total} checks</span><span>${plural(summary.areas.length, "area")}</span>`,
    body: `${barSvg(
      [
        ["bad", summary.critical],
        ["warn", summary.warning],
        ["notice", summary.notice]
      ],
      summary.total
    )}<p class="art-legend"><span><i class="sq-bad"></i>${summary.critical} critical</span><span><i class="sq-warn"></i>${summary.warning} warnings</span><span><i class="sq-notice"></i>${summary.notice} notices</span></p><ul class="art-areas">${rows
      .map(
        (row) =>
          `<li><span>${esc(row.label)}</span>${row.rest ? "<i></i>" : `<svg class="art-bar" viewBox="0 0 ${top} 6" preserveAspectRatio="none"><rect x="0" y="0" width="${row.count}" height="6" /></svg>`}<b>${row.count}</b></li>`
      )
      .join("")}</ul>`
  });
};

const REFERENCE_ART = {
  "/methodology": loopArt,
  "/seo-myths": mythsArt,
  "/agent-skills": skillsArt,
  "/ai-prompts": chatArt,
  "/checks": catalogueArt
};

export const referenceArtFor = (path) => REFERENCE_ART[path]?.() || "";
