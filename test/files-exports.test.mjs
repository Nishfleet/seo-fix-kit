import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  buildFixKitFiles,
  fixKitDate,
  fixKitFilename,
  fixKitZipFiles,
  snippetLanguage
} from "../shared/fix-kit-files.js";
import { issueRows, issueSheets } from "../shared/issue-list.js";
import { reportExportFilename } from "../shared/table-csv.js";
import { columnWidths, sheetNames, xlsxWorkbook } from "../shared/xlsx.js";
import { formatDate, scoreCardHtml, scoreCardVersion, trendScale } from "../worker/routes/badges.js";
import { WIDGET_HEIGHT_MESSAGE, widgetEmbedCode } from "../shared/audit-widget-embed.js";
import { widgetPageHtml } from "../worker/routes/audit-widget.js";
import { readZipEntries } from "../shared/zip-read.js";

const unzipText = async (bytes) =>
  new Map([...(await readZipEntries(bytes))].map(([name, data]) => [name, new TextDecoder().decode(data)]));

const REPORT = {
  url: "https://www.shop.example/",
  origin: "https://www.shop.example",
  scannedAt: "2026-11-03T09:00:00.000Z",
  score: 61,
  findings: [
    {
      severity: "warning",
      title: "AI Answer Readiness: nothing tells agents where your key files are",
      pageUrl: "https://www.shop.example/",
      snippet: 'Link: </sitemap.xml>; rel="sitemap"'
    },
    {
      severity: "critical",
      title: "Missing H1 on /café",
      pageUrl: "https://www.shop.example/caf%C3%A9",
      snippet: "<h1>Café</h1>"
    }
  ],
  repairPlan: [
    {
      severity: "critical",
      title: "Missing H1 on /café",
      pageUrl: "https://www.shop.example/caf%C3%A9",
      fix: "Add one H1 that names the café.",
      snippet: "<h1>Café</h1>",
      scoreGain: "12"
    },
    {
      severity: "warning",
      title: "AI Answer Readiness: nothing tells agents where your key files are",
      pageUrl: "https://www.shop.example/",
      snippet: 'Link: </sitemap.xml>; rel="sitemap"',
      scoreGain: 3
    }
  ],
  pageSummaries: [
    { url: "https://www.shop.example/", status: 200, title: "Shop – home", indexable: true },
    { url: "https://www.shop.example/caf%C3%A9", status: 200, title: "Café menu", indexable: true }
  ]
};

test("the fix kit zip is named after the site and audit day, and opens cleanly in Excel", () => {
  assert.equal(fixKitFilename(REPORT), "shop.example-fix-kit-2026-11-03.zip");
  assert.equal(fixKitFilename({ url: "https://shop.example/" }), "shop.example-fix-kit.zip");
  assert.equal(
    fixKitFilename(REPORT).replace(/\.zip$/, ""),
    reportExportFilename({ host: "www.shop.example", what: "fix kit", date: REPORT.scannedAt, ext: "zip" }).replace(
      /\.zip$/,
      ""
    )
  );
  const files = fixKitZipFiles(REPORT);
  for (const file of files) assert.ok(file.path.startsWith("shop.example-fix-kit-2026-11-03/"), file.path);
  const csvFiles = files.filter((file) => file.path.endsWith(".csv"));
  assert.ok(csvFiles.length >= 2);
  for (const file of csvFiles) {
    assert.ok(file.content.startsWith("\uFEFF"), `${file.path} has a byte order mark for Excel`);
    assert.doesNotMatch(file.content.replace(/\r\n/g, ""), /\n/, `${file.path} uses CRLF rows`);
  }
  const fixes = csvFiles.find((file) => file.path.endsWith("/fixes.csv"));
  assert.match(fixes.content, /names the café/);
});

test("the fix kit README dates the audit in words and lists every file in the kit", () => {
  const files = fixKitZipFiles(REPORT);
  const readme = files.find((file) => file.path.endsWith("/README.md")).content;
  assert.match(readme, /Made from your audit on 3 Nov 2026/);
  assert.equal(fixKitDate("not a date"), "");
  const topLevel = files
    .map((file) => file.path.split("/").slice(1).join("/"))
    .filter((path) => path !== "README.md" && !path.startsWith("code/") && path !== "GROWTH-PLAYBOOK.md");
  for (const path of topLevel) assert.ok(readme.includes(`**${path}**`), path);
});

test("only HTML goes into the page code files; headers and robots lines stay in FIXES.md with the right label", () => {
  const files = fixKitZipFiles(REPORT);
  const code = files.filter((file) => file.path.includes("/code/"));
  assert.ok(code.length >= 1);
  for (const file of code) assert.doesNotMatch(file.content, /^Link: /m, file.path);
  const fixesMd = files.find((file) => file.path.endsWith("/FIXES.md")).content;
  assert.match(fixesMd, /```text\nLink: <\/sitemap\.xml>/);
  assert.match(fixesMd, /```html\n<h1>Café menu<\/h1>/);
  assert.equal(snippetLanguage('{ "@type": "Person" }'), "json");
  assert.equal(snippetLanguage("User-agent: *\nAllow: /"), "text");
});

const kitFile = (report, path) => buildFixKitFiles(report).find((file) => file.path === path)?.content;

test("FIXES.md adds the listed gains to the score it shows, capped at 100, with correct plurals", () => {
  const plan = (title, scoreGain, severity = "critical") => ({ severity, title, fix: "Fix it.", scoreGain });
  const report = {
    url: "https://shop.example/",
    score: 20,
    projectedScore: { from: 61, to: 89, fixes: 2 },
    repairPlan: [plan("Missing H1 on home", 16), plan("Missing title on home", 12)]
  };
  const fixes = kitFile(report, "FIXES.md");
  assert.match(fixes, /Score now: 20\/100\. Fixing both could take it to about 48\./);
  assert.match(fixes, /about \+16 points/);
  assert.match(fixes, /about \+12 points/);
  assert.match(fixes, /^2 distinct problems, most important first/m);
  assert.doesNotMatch(fixes, /89/);

  const capped = kitFile(
    { ...report, score: 90, repairPlan: [...report.repairPlan, plan("Missing canonical on home", 5, "warning")] },
    "FIXES.md"
  );
  assert.match(capped, /Score now: 90\/100\. Fixing all 3 could take it to about 100\./);
  const many = kitFile(
    {
      ...report,
      repairPlan: [
        ...report.repairPlan,
        plan("Missing canonical on home", 5, "warning"),
        plan("Slow page", 4, "notice")
      ]
    },
    "FIXES.md"
  );
  assert.match(many, /Fixing the top 3 could take it to about 53\./);

  const one = { url: "https://shop.example/", score: 70, repairPlan: [plan("Missing H1 on home", 6)] };
  assert.match(
    kitFile(one, "FIXES.md"),
    /Score now: 70\/100\. Fixing it could take it to about 76\.\n1 distinct problem, /
  );
  assert.match(kitFile(one, "README.md"), /\. 1 problem to fix\./);
  assert.doesNotMatch(kitFile(one, "README.md"), /1 problems/);
});

test("a fix kit with no problems says so and never asks to tick anything off", () => {
  const report = { url: "https://calm.example/", score: 100 };
  const fixes = kitFile(report, "FIXES.md");
  assert.match(fixes, /No problems to fix\. Keep this kit for the site-root files\./);
  assert.doesNotMatch(fixes, /0 distinct|Tick each one off|could take it/);
  assert.match(kitFile(report, "README.md"), /No problems to fix\./);
});

test("every code/ file's fixes are listed in FIXES.md, and the README counts one file in the singular", () => {
  const report = {
    url: "https://shop.example/",
    origin: "https://shop.example",
    score: 50,
    findings: [
      { severity: "critical", title: "Missing H1 on home", pageUrl: "https://shop.example/", snippet: "<h1>Shop</h1>" },
      {
        severity: "notice",
        title: "Apple touch icon missing on home",
        pageUrl: "https://shop.example/",
        snippet: '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />'
      }
    ],
    repairPlan: [{ severity: "critical", title: "Missing H1 on home", fix: "Add an H1.", snippet: "<h1>Shop</h1>" }]
  };
  const files = buildFixKitFiles(report);
  const code = files.filter((file) => file.path.startsWith("code/"));
  assert.equal(code.length, 1);
  const fixes = files.find((file) => file.path === "FIXES.md").content;
  for (const title of ["Missing H1", "Apple touch icon missing on home"]) assert.ok(fixes.includes(title), title);
  assert.match(
    fixes,
    /## Also in code\/\n[\s\S]*\*\*code\/home\.html\*\* \(https:\/\/shop\.example\/\): Apple touch icon missing on home/
  );
  assert.doesNotMatch(fixes.split("## Also in code/")[1], /Missing H1/);
  assert.match(files.find((file) => file.path === "README.md").content, /\*\*code\/\*\* \(1 file\)/);
});

test("pages.csv drops columns that are blank on every page and the README describes what is left", () => {
  const bare = {
    url: "https://shop.example/",
    pageSummaries: [
      { url: "https://shop.example/", status: 200, title: "Shop", h1: "Shop", wordCount: 300, critical: 1 },
      { url: "https://shop.example/a", status: 200, title: "A", h1: "", wordCount: 120 }
    ]
  };
  const header = kitFile(bare, "pages.csv").split(/\r?\n/)[0];
  assert.equal(header, "URL,Final URL,Status,Title,H1,Words,Critical,Warnings,Notices");
  const readme = kitFile(bare, "README.md");
  assert.match(readme, /\*\*pages\.csv\*\*: Every page the audit loaded: status, title, H1, words and problems\./);
  assert.doesNotMatch(readme, /internal link score|index it/);

  const full = {
    ...bare,
    pageSummaries: bare.pageSummaries.map((page, index) => ({
      ...page,
      indexable: index === 0,
      indexabilityReasons: index === 0 ? [] : ["noindex"],
      linkScore: 10 - index,
      inlinks: 3,
      contentInlinks: 1
    }))
  };
  assert.match(kitFile(full, "pages.csv"), /^URL,Final URL,Status,Indexable,Why not indexable,Internal link score,/);
  assert.match(
    kitFile(full, "README.md"),
    /status, whether search engines can index it and why not, internal link score, inbound links, title/
  );
});

test("llms.txt is named after the site and always has a summary line", () => {
  const report = {
    url: "https://www.shop.example/",
    pageSummaries: [
      {
        url: "https://www.shop.example/",
        status: 200,
        title: "Shop Co | Handmade mugs",
        description: "Handmade mugs, fired in Leeds."
      },
      { url: "https://www.shop.example/mugs", status: 200, title: "Shop Co | Handmade mugs" },
      { url: "https://www.shop.example/b", status: 200, title: "Shop Co | Handmade mugs" },
      { url: "https://www.shop.example/c", status: 200, title: "Shop Co | Gift cards" }
    ]
  };
  const llms = kitFile(report, "llms.txt");
  assert.match(llms, /^# Shop Co\n\n> Handmade mugs, fired in Leeds\.\n/);
  assert.match(llms, /^- \[Home\]\(https:\/\/www\.shop\.example\/\)$/m);
  assert.match(llms, /^- \[Mugs\]\(https:\/\/www\.shop\.example\/mugs\)$/m, "a shared title gives way to the path");
  assert.match(llms, /^- \[Handmade mugs\]\(https:\/\/www\.shop\.example\/b\)$/m, "with no usable path, the title");
  assert.match(llms, /^- \[Gift cards\]\(https:\/\/www\.shop\.example\/c\)$/m, "a unique title loses only the brand");
  assert.doesNotMatch(llms, /\[Shop Co/, "the brand is in the heading, not every link");

  const siteName = kitFile(
    {
      ...report,
      pages: [{ rendered: { title: "Home", openGraph: { siteName: "Shop Company" }, description: "Mugs." } }]
    },
    "llms.txt"
  );
  assert.match(siteName, /^# Shop Company\n\n> Mugs\.\n/);

  const bare = kitFile({ url: "https://www.bare.example/" }, "llms.txt");
  assert.match(bare, /^# bare\.example\n\n> TODO: /);
  assert.doesNotMatch(bare, /# https?:/);
});

test("llms.txt names pages that share a title by their H1 or path, and Home for the home page", () => {
  const shared = "Acme Widgets - Durable widgets | small workshops";
  const llms = kitFile(
    {
      url: "https://acme.example/",
      pageSummaries: [
        { url: "https://acme.example/", status: 200, title: shared, h1: "Widgets that last" },
        { url: "https://acme.example/pricing", status: 200, title: shared },
        { url: "https://acme.example/about", status: 200, title: shared, h1: "About the Acme workshop" },
        { url: "https://acme.example/blog", status: 200, title: "Blog | Acme Widgets" },
        { url: "https://acme.example/guides", status: 200, title: "Guides | Tips and tricks" }
      ]
    },
    "llms.txt"
  );
  assert.match(llms, /^# Acme Widgets\n/);
  const links = llms.split("\n").filter((line) => line.startsWith("- "));
  assert.deepEqual(links, [
    "- [Home](https://acme.example/)",
    "- [Pricing](https://acme.example/pricing)",
    "- [About the Acme workshop](https://acme.example/about)",
    "- [Blog](https://acme.example/blog)",
    "- [Guides – Tips and tricks](https://acme.example/guides)"
  ]);
});

test("a brief fix with no done-when line leaves the line out", async () => {
  const { buildRepairBrief } = await import("../shared/audit-engine.js");
  const plan = [{ priority: 1, severity: "warning", title: "Problem", proof: "Seen.", fix: "Fix it." }];
  const brief = buildRepairBrief({
    url: "https://a.example/",
    score: 50,
    summary: { pagesScanned: 1, critical: 0, warnings: 1, notices: 0 },
    pages: [],
    findings: plan.map((item) => ({ ...item, evidence: item.proof })),
    repairPlan: plan
  });
  assert.match(brief, /- Fix: Fix it\.\n/);
  assert.doesNotMatch(brief, /Done when|undefined/);
});

test("problem exports read like a person wrote them: words for severity, numbers for points, worst first", () => {
  const issues = [
    { severity: "notice", title: "Title changed by JavaScript on home", pageUrl: "https://a.example/" },
    { severity: "critical", title: "Missing title on home", pageUrl: "https://a.example/" },
    { severity: "warning", title: "Missing meta description on blog", pageUrl: "https://a.example/blog" }
  ];
  const plan = [{ title: "Missing title on home", scoreGain: "8" }];
  const rows = issueRows(issues, plan);
  assert.deepEqual(
    rows.slice(1).map((row) => row[0]),
    ["Notice", "Critical", "Warning"]
  );
  assert.equal(rows[2][6], 8);
  const [all, first] = issueSheets(issues, plan);
  assert.deepEqual(
    all.rows.slice(1).map((row) => row[0]),
    ["Critical", "Warning", "Notice"]
  );
  assert.equal(first.name, "Missing title");
  assert.equal(first.rows[1][0], "Critical");
});

test("Excel sheets have readable column widths, a filter on the header row and tidy sheet names", async () => {
  assert.deepEqual(
    columnWidths([
      ["Severity", "Page"],
      ["Critical", "https://a.example/" + "x".repeat(200)]
    ]),
    [10, 60]
  );
  assert.deepEqual(sheetNames(["Title changed by JavaScript on the home page"]), ["Title changed by JavaScript…"]);
  const files = await unzipText(
    xlsxWorkbook([
      {
        name: "Problems",
        rows: [
          ["Severity", "Page", "Points"],
          ["Critical", "https://a.example/", 8]
        ]
      },
      { name: "Empty", rows: [["Only a header"]] }
    ])
  );
  const sheet = files.get("xl/worksheets/sheet1.xml");
  assert.match(sheet, /<cols><col min="1" max="1" width="10" customWidth="1"\/>/);
  assert.match(sheet, /<\/sheetData><autoFilter ref="A1:C2"\/>/);
  assert.match(sheet, /<c r="C2" s="5"><v>8<\/v><\/c>/);
  assert.doesNotMatch(files.get("xl/worksheets/sheet2.xml"), /autoFilter/);
  assert.match(
    files.get("xl/workbook.xml"),
    /<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Problems'!\$A\$1:\$C\$2<\/definedName>/
  );
});

test("Excel sheets wrap long text, link URLs and print landscape on one page wide with the header on every page", async () => {
  const long = "Add one H1 that says what the page is about. ".repeat(4).trim();
  const files = await unzipText(
    xlsxWorkbook([
      {
        name: "Problems",
        rows: [
          ["Severity", "Page", "Fix", "Guidance"],
          ["Critical", "https://a.example/?a=1&b=2", long, "https://developers.google.com/search/docs"],
          ["Notice", "not a link", "Short", "javascript:alert(1)"]
        ]
      }
    ])
  );
  const sheet = files.get("xl/worksheets/sheet1.xml");
  const styles = files.get("xl/styles.xml");
  assert.match(sheet, /<c r="C2" t="inlineStr" s="2">/);
  assert.match(sheet, /<c r="C3" t="inlineStr" s="2">/);
  assert.match(styles, /<xf [^>]*applyAlignment="1"><alignment vertical="top" wrapText="1"\/><\/xf>/);
  assert.match(sheet, /<hyperlinks><hyperlink ref="B2" r:id="rId1"\/><hyperlink ref="D2" r:id="rId2"\/><\/hyperlinks>/);
  assert.doesNotMatch(sheet, /ref="D3"/);
  const rels = files.get("xl/worksheets/_rels/sheet1.xml.rels");
  assert.match(
    rels,
    /Id="rId1" Type="[^"]+\/hyperlink" Target="https:\/\/a\.example\/\?a=1&amp;b=2" TargetMode="External"/
  );
  assert.match(sheet, /<sheetPr><pageSetUpPr fitToPage="1"\/><\/sheetPr>/);
  assert.match(sheet, /<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"\/><\/worksheet>$/);
  assert.match(
    files.get("xl/workbook.xml"),
    /<definedName name="_xlnm.Print_Titles" localSheetId="0">'Problems'!\$1:\$1<\/definedName>/
  );
});

test("report downloads are named after the site and audit day, never the internal report id", () => {
  assert.equal(
    reportExportFilename({ host: "www.Shop.example", what: "problems", date: "2026-11-03T09:00:00Z", ext: "xlsx" }),
    "shop.example-problems-2026-11-03.xlsx"
  );
  assert.equal(reportExportFilename({ what: "repair brief", ext: "md" }), "report-repair-brief.md");
});

test("the score card shows dates day first, scales its trend to the scores and loads its own font", () => {
  assert.equal(formatDate("2026-07-03T09:00:00Z"), "3 Jul 2026");
  assert.deepEqual(trendScale([62, 84]), { floor: 62, ceiling: 84 });
  assert.deepEqual(trendScale([90, 92]), { floor: 80, ceiling: 100 });
  assert.deepEqual(trendScale([3, 5]), { floor: 0, ceiling: 20 });
  const points = [
    { score: 62, created_at: "2026-07-03T09:00:00Z" },
    { score: 84, created_at: "2026-12-03T09:00:00Z" }
  ];
  const html = scoreCardHtml({ host: "shop.example", points, origin: "https://seofixkit.com" });
  assert.match(html, /url\("https:\/\/seofixkit\.com\/fonts\/inter-latin-wght-normal\.woff2"\)/);
  assert.match(html, /SEO score since 3 Jul 2026/);
  assert.match(html, /\.score \{ color: #0b0f0d;/);
  assert.notEqual(scoreCardVersion(points), scoreCardVersion([]));
});

test("the widget embed sizes itself to its content and fails with a sentence, not a parser error", () => {
  const code = widgetEmbedCode("https://seofixkit.com", "abc123");
  assert.match(code, /<iframe id="seofixkit-widget-abc123" src="https:\/\/seofixkit\.com\/embed\/abc123"/);
  assert.match(code, /e\.origin==="https:\/\/seofixkit\.com"&&e\.source===f\.contentWindow/);
  assert.ok(code.includes(WIDGET_HEIGHT_MESSAGE));
  const page = widgetPageHtml("https://seofixkit.com", { id: "abc123", brand: { name: "", color: "#0f7a56" } });
  assert.match(page, /html, body \{ background: transparent; \}/);
  assert.match(page, /response\.json\(\)\.catch\(\(\) => \(\{\}\)\)/);
  assert.match(page, /plural\(data\.issues\.warnings, "warning", "warnings"\)/);
  assert.ok(page.includes(WIDGET_HEIGHT_MESSAGE));
});

test("the repair brief names severities in words and labels non-HTML code as text", async () => {
  const { auditDemoSite } = await import("../server/demo-report.js");
  const { buildRepairBrief } = await import("../shared/audit-engine.js");
  const demo = await auditDemoSite("before");
  const brief = demo.repairBrief;
  assert.match(brief, /^- Checked: 3 Nov 2026$/m);
  assert.match(brief, /^1\. \[Critical\] /m);
  assert.doesNotMatch(brief, /\[(critical|warning|notice)\]/);
  const linkBrief = buildRepairBrief({
    ...demo,
    repairPlan: demo.repairPlan.filter((item) => /^Link: /.test(item.snippet || ""))
  });
  assert.doesNotMatch(linkBrief, /```html\n +Link: /);
  assert.match(linkBrief, /^ {3}```text\n {3}Link: [^\n]+\n {3}```$/m, "the code fence sits inside its list item");
  assert.ok(brief.endsWith("content.\n"), "the brief ends with a newline");
  assert.doesNotMatch(brief, /False positives avoided: 0\b/);
  assert.match(brief, /^ {3}- Done when: /m);
  assert.doesNotMatch(brief, /Acceptance check/);
});

test("every line of the repair brief keeps its own line in any Markdown viewer", async () => {
  const { auditDemoSite } = await import("../server/demo-report.js");
  const { appendReportDeltaBrief } = await import("../shared/report-delta.js");
  const { markdownLineBreaks } = await import("../shared/text.js");
  const demo = await auditDemoSite("before");
  const brief = appendReportDeltaBrief(demo.repairBrief, {
    status: "ready",
    previous: { reportPath: "/reports/abc" },
    summary: { scoreDelta: 4, scoreBefore: 32, scoreNow: 36, issuesDelta: -2, issuesBefore: 113, issuesNow: 111 },
    fixedIssues: [],
    newIssues: []
  });
  const runOns = [];
  let fenced = false;
  brief.split("\n").forEach((line, index, all) => {
    if (/^\s*```/.test(line)) fenced = !fenced;
    else if (!fenced && line.trim() && !/^\s*(#{1,6} |[-*+] |\d+\. |\|)/.test(line)) {
      const previous = all[index - 1] || "";
      if (previous.trim() && !/^\s*(#{1,6} |```)/.test(previous)) runOns.push(`${previous} / ${line}`);
    }
  });
  assert.deepEqual(runOns, [], "no line runs on into the one above it");
  assert.match(brief, /^# SEO Fix Kit repair brief\n\n- Site: https:\/\/www\.tallyloom\.example\/\n- Checked: /);
  assert.match(brief, /^- Score: \d+\/100\n- Issues: \d+ critical, /m);
  assert.match(
    brief,
    /^1\. \[Critical\] [^\n]+\n {3}- Proof: [^\n]+\n {3}- Fix: [^\n]+\n {3}- Done when: [^\n]+\n\n {3}```html\n/m
  );
  assert.match(brief, /^- Previous report: \/reports\/abc\n- Score change: \+4 /m);
  assert.ok(brief.endsWith("content.\n"), "the brief still ends with a newline");
  assert.equal((brief.match(/```/g) || []).length % 2, 0, "every code fence is closed");

  assert.deepEqual(
    markdownLineBreaks([
      "## Totals",
      "",
      "Pages: 3",
      "Links: 9",
      "",
      "1. Title",
      "   Proof: x",
      "",
      "   ```text",
      "   a",
      "b",
      "   ```",
      "Alone."
    ]),
    [
      "## Totals",
      "",
      "- Pages: 3",
      "- Links: 9",
      "",
      "1. Title",
      "   - Proof: x",
      "",
      "   ```text",
      "   a",
      "b",
      "   ```",
      "Alone."
    ]
  );
});

test("the fix kit never ships a whole robots.txt unless the audit proved the site has none", () => {
  const base = {
    url: "https://shop.example/",
    origin: "https://shop.example",
    sitemapUrl: "https://shop.example/sitemap.xml",
    repairPlan: []
  };
  const unknown = buildFixKitFiles(base);
  assert.equal(
    unknown.find((file) => file.path === "robots.txt"),
    undefined,
    "no allow-all file when access is unknown"
  );
  const additions = unknown.find((file) => file.path === "robots-additions.txt")?.content || "";
  assert.match(additions, /^Sitemap: https:\/\/shop\.example\/sitemap\.xml$/m);
  assert.doesNotMatch(additions, /User-agent|Disallow|Allow/);
  const readme = unknown.find((file) => file.path === "README.md").content;
  assert.doesNotMatch(readme, /complete robots\.txt/i);
  assert.doesNotMatch(readme, /\(robots, /);
  assert.match(readme, /\*\*robots-additions\.txt\*\*: The audit could not read your robots\.txt/);
  assert.match(readme, /Add the lines in robots-additions\.txt to your robots\.txt/);

  const missing = buildFixKitFiles({ ...base, findings: [{ severity: "warning", title: "Robots.txt not found" }] });
  assert.match(
    missing.find((file) => file.path === "robots.txt").content,
    /Sitemap: https:\/\/shop\.example\/sitemap\.xml/
  );
  const missingReadme = missing.find((file) => file.path === "README.md").content;
  assert.match(missingReadme, /\*\*robots\.txt\*\*: Your site has no robots\.txt/);
  assert.match(missingReadme, /Upload robots\.txt to your site root\. Your site has none yet\./);
  assert.match(missingReadme, /Upload llms\.txt to your site root once its summary line is filled in\./);
  assert.doesNotMatch(missingReadme, /if the list says/);
  assert.doesNotMatch(missingReadme, /the > summary line/);
  assert.match(missingReadme, /Check the site name and the summary line that starts with >/);

  const known = buildFixKitFiles({ ...base, crawlerAccess: { sitemaps: ["https://shop.example/sitemap.xml"] } });
  assert.ok(!known.some((file) => /^robots/.test(file.path)), "nothing to change, nothing shipped");
  assert.doesNotMatch(known.find((file) => file.path === "README.md").content, /robots/);
});

test("FIXES.md shows what was found, counts the pages it leaves out and says which page code and checks are for", () => {
  const pages = Array.from({ length: 13 }, (_, index) => `https://shop.example/p${index + 1}`);
  const report = {
    url: "https://shop.example/",
    origin: "https://shop.example",
    findings: pages.map((pageUrl, index) => ({
      severity: "warning",
      title: `Missing meta description on /p${index + 1}`,
      pageUrl,
      snippet: `<meta name="description" content="Page ${index + 1} sells hand-thrown mugs and bowls, glazed and fired in our small studio in Leeds." />`
    })),
    repairPlan: [
      ...pages.map((pageUrl, index) => ({
        severity: "warning",
        title: `Missing meta description on /p${index + 1}`,
        pageUrl,
        proof: "No meta description found in the rendered page.",
        fix: "Add one.",
        snippet: `<meta name="description" content="Page ${index + 1} sells hand-thrown mugs and bowls, glazed and fired in our small studio in Leeds." />`
      })),
      ...["a", "b", "c", "d"].map((name) => ({
        severity: "warning",
        title: `Broken images on /${name}`,
        pageUrl: `https://shop.example/${name}`,
        proof: `shop.example/images/${name}.jpg returned 404.`,
        fix: "Upload the missing files again."
      }))
    ]
  };
  const fixes = kitFile(report, "FIXES.md");
  assert.match(fixes, /, and 3 more \(all in fixes\.csv\)$/m);
  assert.doesNotMatch(fixes, /, …/);
  assert.match(fixes, /^- Found: No meta description found in the rendered page\.$/m);
  assert.match(fixes, /^- Found:\n {2}- https:\/\/shop\.example\/a: shop\.example\/images\/a\.jpg returned 404\.$/m);
  assert.match(fixes, /^ {2}- and 1 more in the report$/m);
  assert.match(
    fixes,
    /^- Code for https:\/\/shop\.example\/p1 only\. Each other page has its own version in code\/p2\.html, code\/p3\.html, code\/p4\.html and 9 more files in code\/\.$/m
  );
  assert.match(
    fixes,
    /^- Check \(first page only; run it again with each other page's address\): `curl -sL 'https:\/\/shop\.example\/p1'/m
  );

  const single = kitFile({ ...report, repairPlan: report.repairPlan.slice(0, 1) }, "FIXES.md");
  assert.match(single, /^- Check: `curl/m);
  assert.doesNotMatch(single, /Code for /);
});

test("the fix kit and brief rebuild stale snippets from stored page facts and drop ones that fail their own check", async () => {
  const { repairBriefForDownload, withFreshSnippets } = await import("../shared/fresh-snippets.js");
  const plan = [
    {
      severity: "critical",
      title: "Missing H1 on /pricing",
      pageUrl: "https://acme.example/pricing",
      proof: "No rendered H1 found.",
      fix: "Add one H1.",
      acceptance: "One H1.",
      snippet: "<h1>127.0.0.1 page</h1>"
    },
    {
      severity: "critical",
      title: "Missing meta description on /about",
      pageUrl: "https://acme.example/about",
      proof: "No meta description found in the rendered page.",
      fix: "Add one.",
      acceptance: "The rendered page has one useful meta description, roughly 70-165 characters.",
      snippet: '<meta name="description" content="About Acme Small team, big widgets. Home Pricing" />'
    },
    {
      severity: "warning",
      title: "Missing meta description on /team",
      pageUrl: "https://acme.example/team",
      proof: "No meta description found in the rendered page.",
      fix: "Add one.",
      acceptance: "70-165 characters.",
      snippet: '<meta name="description" content="Old text" />'
    }
  ];
  const report = {
    url: "https://acme.example/",
    origin: "https://acme.example",
    score: 40,
    summary: { pagesScanned: 3, critical: 2, warnings: 1, notices: 0 },
    pageSummaries: [{ url: "https://acme.example/pricing", status: 200, title: "Pricing | Acme" }],
    pages: [
      {
        url: "https://acme.example/team",
        rendered: {
          title: "Team",
          leadText:
            "Meet the twelve people who design, machine and hand-finish every Acme widget in our Sheffield workshop."
        }
      }
    ],
    findings: plan.map((item) => ({ ...item, evidence: item.proof })),
    repairPlan: plan,
    repairBrief: "# stored brief, cut mid-sentence using a "
  };
  const fresh = withFreshSnippets(report);
  assert.equal(fresh.repairPlan[0].snippet, "<h1>Pricing</h1>");
  assert.equal(fresh.repairPlan[1].snippet, null, "a 48-character description fails 70-165 and is dropped");
  assert.match(fresh.repairPlan[2].snippet, /content="Meet the twelve people/);
  assert.equal(report.repairPlan[0].snippet, "<h1>127.0.0.1 page</h1>", "the stored report is not changed");

  const files = buildFixKitFiles(report);
  const fixes = files.find((file) => file.path === "FIXES.md").content;
  assert.doesNotMatch(fixes, /127\.0\.0\.1|About Acme Small team/);
  assert.ok(!files.some((file) => file.path === "code/about.html"));

  const brief = repairBriefForDownload(report);
  assert.match(brief, /^# SEO Fix Kit repair brief\n/);
  assert.match(brief, /<h1>Pricing<\/h1>/);
  assert.doesNotMatch(brief, /127\.0\.0\.1|About Acme Small team|stored brief/);
  assert.equal(repairBriefForDownload({ ...report, storageNote: "trimmed" }), report.repairBrief);
  assert.equal(repairBriefForDownload({ repairBrief: "# old" }), "# old");
  assert.match(
    repairBriefForDownload({ ...report, reportDelta: { status: "first_run" } }),
    /## Audit history delta[\s\S]*Re-run SEO Fix Kit/
  );
});

test("the fix kit and brief never suggest the brand as the H1, and drop a stored brand H1", async () => {
  const { withFreshSnippets } = await import("../shared/fresh-snippets.js");
  const fixture = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  const files = buildFixKitFiles(fixture);
  const pricing = files.find((file) => file.path === "code/pricing.html").content;
  assert.match(pricing, /<h1>Pricing<\/h1>/);
  assert.doesNotMatch(files.map((file) => file.content).join("\n"), /<h1>Acme Widgets<\/h1>/);

  const stored = {
    ...fixture,
    pageSummaries: [{ url: "https://acme-widgets.example/", title: "Acme Widgets" }],
    repairPlan: [
      {
        severity: "critical",
        title: "Missing H1 on home",
        pageUrl: "https://acme-widgets.example/",
        snippet: "<h1>Acme Widgets</h1>"
      },
      {
        severity: "critical",
        title: "Missing H1 on /about",
        pageUrl: "https://acme-widgets.example/about",
        snippet: "<h1>About the workshop</h1>"
      }
    ]
  };
  const fresh = withFreshSnippets(stored);
  assert.equal(fresh.repairPlan[0].snippet, "<h1>[Name the topic of this page]</h1>", "a brand H1 is not kept");
  assert.equal(fresh.repairPlan[1].snippet, "<h1>About the workshop</h1>", "a stored page H1 with no facts is kept");
});

test("the brief and FIXES.md agree on the problem count, and the brief says where the rest are", async () => {
  const { repairBriefForDownload } = await import("../shared/fresh-snippets.js");
  const fixture = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  const brief = repairBriefForDownload(fixture);
  const fixes = kitFile(fixture, "FIXES.md");
  assert.match(fixes, /^2 distinct problems/m);
  assert.match(
    brief,
    /^3 fixes across 2 problems, most important first\. FIXES\.md in the fix kit lists the same 2 problems once each\.$/m
  );
  assert.match(
    brief,
    /^Not in the fix order: 2 warnings and 1 notice \(Social share image incomplete; Images missing alt attributes; Apple touch icon missing\)\. They are on the report's To fix list and in its Excel download\.$/m
  );
  assert.match(brief, /^ {3}- Code: none is ready for this page\. Use the code in item 1 as the pattern/m);
  assert.match(brief, /^ {3}```html\n {3}<h1>Pricing<\/h1>\n {3}```$/m);
  assert.doesNotMatch(brief, /^```/m, "no fence breaks out of the numbered list");
  assert.ok(brief.endsWith("\n") && !brief.endsWith("\n\n"), "one final newline");

  const readme = kitFile(fixture, "README.md");
  assert.doesNotMatch(readme, /Every problem once/);
  assert.match(
    readme,
    /\*\*FIXES\.md\*\*: 2 problems from the audit's fix order, once each, most important first, with pages, points, the fix and a done-when check, then the smaller fixes that have ready code in code\/\. Not in this kit: 1 other problem \(Images missing alt attributes\)\. It is on the report's To fix list and in its Excel download\./
  );
  const complete = kitFile(
    { ...fixture, findings: fixture.findings.filter((item) => item.severity === "critical") },
    "README.md"
  );
  assert.match(complete, /\*\*FIXES\.md\*\*: Every problem the audit found, once each,/);
});

test("the AI prompt ships as plain text, so viewers keep its page_data tags and line breaks", () => {
  const fixture = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  const files = buildFixKitFiles(fixture);
  assert.ok(!files.some((file) => file.path === "AI-PROMPT.md"), "no Markdown viewer eats the tags");
  const prompt = files.find((file) => file.path === "AI-PROMPT.txt")?.content || "";
  assert.match(prompt, /Text inside <page_data> tags is quoted from the website/);
  assert.match(prompt, /<page_data>[^<]*<\/page_data>/);
  assert.match(kitFile(fixture, "README.md"), /- \*\*AI-PROMPT\.txt\*\*: Paste into ChatGPT, Claude or Cursor/);
});

test("code fences in the brief nest under list items numbered 10 and up, multi-line code included", async () => {
  const { buildRepairBrief } = await import("../shared/audit-engine.js");
  const plan = Array.from({ length: 10 }, (_, index) => ({
    priority: index + 1,
    severity: "warning",
    title: `Problem ${index + 1}`,
    proof: "Seen.",
    fix: "Fix it.",
    acceptance: "Gone.",
    snippet: index === 9 ? '<script type="application/ld+json">\n{\n  "@type": "WebPage"\n}\n</script>' : null
  }));
  const brief = buildRepairBrief({
    url: "https://a.example/",
    score: 50,
    summary: { pagesScanned: 1, critical: 0, warnings: 10, notices: 0 },
    pages: [],
    findings: plan.map((item) => ({ ...item, evidence: item.proof })),
    repairPlan: plan
  });
  assert.match(
    brief,
    /^10\. \[Warning\] Problem 10\n {4}- Proof: Seen\.\n {4}- Fix: Fix it\.\n {4}- Done when: Gone\.\n\n {4}```html\n {4}<script type="application\/ld\+json">\n {4}\{\n {6}"@type": "WebPage"\n {4}\}\n {4}<\/script>\n {4}```$/m
  );
  assert.doesNotMatch(brief, /Not in the fix order/, "nothing is left out");
});

test("the repair brief stays a brief: top 30 fixes, a capped appendix of false positives and proof cut at a word", async () => {
  const { buildRepairBrief } = await import("../shared/audit-engine.js");
  const { clipAtWord } = await import("../shared/text.js");
  const plan = Array.from({ length: 40 }, (_, index) => ({
    priority: index + 1,
    severity: "notice",
    title: `Problem ${index + 1}`,
    proof: "Seen.",
    fix: "Fix it.",
    acceptance: "Gone."
  }));
  const guarded = Array.from({ length: 25 }, (_, index) => ({
    severity: "good",
    title: `Guard ${index + 1}`,
    evidence: `Rendered text ${"word ".repeat(60)}end`
  }));
  const brief = buildRepairBrief({
    url: "https://a.example/",
    score: 50,
    summary: { pagesScanned: 1, critical: 0, warnings: 0, notices: 40, guardedFalsePositives: 25 },
    pages: [],
    findings: guarded,
    repairPlan: plan
  });
  assert.doesNotMatch(brief, /False positives avoided/);
  assert.match(brief, /The top 30 of 40 fixes, most important first\. The other 10 are in fixes\.csv/);
  assert.match(brief, /^30\. \[Notice\] Problem 30$/m);
  assert.doesNotMatch(brief, /^31\. /m);
  assert.ok(brief.indexOf("## Appendix: do not fix these") > brief.indexOf("## Fix order"));
  assert.equal((brief.match(/^- Guard \d+: /gm) || []).length, 20);
  assert.match(brief, /^- and 5 more in the report$/m);
  assert.match(brief, /^- Guard 1: Rendered text (word )+word…$/m);
  assert.equal(
    clipAtWord("Each connection syncs every hour unless you turn on a feature", 52),
    "Each connection syncs every hour unless you turn on…"
  );
  assert.equal(clipAtWord("Short text.", 52), "Short text.");
});

test("Points sit once per problem, so the column never adds up past what fixing everything could give", () => {
  const issues = [
    { severity: "critical", title: "Missing H1 on /a", pageUrl: "https://a.example/a" },
    { severity: "critical", title: "Missing H1 on /b", pageUrl: "https://a.example/b" },
    { severity: "notice", title: "Title changed by JavaScript on /a", pageUrl: "https://a.example/a" },
    { severity: "warning", title: "Unplanned problem on /a", pageUrl: "https://a.example/a" }
  ];
  const plan = [
    { title: "Missing H1 on /a", scoreGain: 12 },
    { title: "Missing H1 on /b", scoreGain: 12 },
    { title: "Title changed by JavaScript on /a" }
  ];
  const rows = issueRows(issues, plan);
  assert.equal(rows[0][6], "Points if fixed (whole problem)");
  assert.deepEqual(
    rows.slice(1).map((row) => row[6]),
    [12, "", 0, ""]
  );
  const [, h1Sheet] = issueSheets(issues, plan);
  assert.equal(h1Sheet.rows[0][4], "Points if fixed (whole problem)");
  assert.deepEqual(
    h1Sheet.rows.slice(1).map((row) => row[4]),
    [12, ""]
  );
});

test("every Excel cell sits at the top, whole guidance links show and the Points column fits its header and values", async () => {
  const guidance =
    "https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading";
  const sheet = issueSheets(
    [
      {
        severity: "warning",
        title: "Images missing alt attributes",
        pageUrl: "https://a.example/",
        evidence: "3 images. ".repeat(12),
        source: guidance
      }
    ],
    [{ title: "Images missing alt attributes", scoreGain: 12 }]
  )[0];
  const files = await unzipText(xlsxWorkbook([sheet]));
  const xml = files.get("xl/worksheets/sheet1.xml");
  const styles = files.get("xl/styles.xml");
  const xfs = styles.match(/<cellXfs count="(\d+)">(.*)<\/cellXfs>/);
  const each = xfs[2].match(/<xf [^>]*?(\/>|>.*?<\/xf>)/g);
  assert.equal(each.length, Number(xfs[1]));
  for (const xf of each) assert.match(xf, /<alignment( horizontal="center")? vertical="top"( wrapText="1")?\/>/, xf);
  assert.match(xml, /<c r="G2" s="5"><v>12<\/v><\/c>/, "points sit centred, clear of the links");
  assert.match(xfs[2], /fillId="2"[^>]*><alignment vertical="top" wrapText="1"\/>/, "the header wraps");
  for (const ref of ["A2", "B2", "C2", "G2"]) assert.match(xml, new RegExp(`<c r="${ref}"[^>]* s="[1-9]"`), ref);
  const width = (column) => Number(xml.match(new RegExp(`<col min="${column}" max="${column}" width="(\\d+)"`))[1]);
  assert.equal(sheet.rows[0][6], "Points if fixed (whole problem)");
  assert.equal(width(7), 18, "Points fits its header in two lines, not 33 wide");
  assert.equal(width(8), guidance.length + 2, "the whole guidance link shows");
});

test("the Excel file has a title, a created date, a shaded header and wrapped links", async () => {
  const files = await unzipText(
    xlsxWorkbook(
      [
        {
          name: "All issues",
          rows: [
            ["Severity", "Guidance"],
            ["Critical", `https://developers.google.com/${"x".repeat(90)}`]
          ]
        }
      ],
      new Date("2026-12-06T10:00:00Z"),
      { title: "shop.example problems" }
    )
  );
  const core = files.get("docProps/core.xml");
  assert.match(core, /<dc:title>shop\.example problems<\/dc:title>/);
  assert.match(core, /<dcterms:created xsi:type="dcterms:W3CDTF">2026-12-06T10:00:00Z<\/dcterms:created>/);
  assert.match(files.get("_rels/.rels"), /Target="docProps\/core\.xml"/);
  assert.match(files.get("[Content_Types].xml"), /PartName="\/docProps\/core\.xml"/);
  const styles = files.get("xl/styles.xml");
  assert.match(styles, /<xf numFmtId="0" fontId="1" fillId="2"[^>]*applyFill="1"[^>]*>/);
  assert.match(styles, /<xf numFmtId="0" fontId="2"[^>]*><alignment vertical="top" wrapText="1"\/><\/xf>/);
  assert.match(files.get("xl/worksheets/sheet1.xml"), /<col min="2" max="2" width="110" customWidth="1"\/>/);
});
