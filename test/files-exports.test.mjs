import assert from "node:assert/strict";
import test from "node:test";
import { fixKitDate, fixKitFilename, fixKitZipFiles, snippetLanguage } from "../shared/fix-kit-files.js";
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
  assert.equal(fixKitFilename(REPORT), "seo-fix-kit-shop-example-2026-11-03.zip");
  assert.equal(fixKitFilename({ url: "https://shop.example/" }), "seo-fix-kit-shop-example.zip");
  const files = fixKitZipFiles(REPORT);
  for (const file of files) assert.ok(file.path.startsWith("seo-fix-kit-shop-example-2026-11-03/"), file.path);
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
  for (const path of topLevel) assert.match(readme, new RegExp(`\\*\\*${path.replace(/\./g, "\\.")}\\*\\*`), path);
});

test("only HTML goes into the page code files; headers and robots lines stay in FIXES.md with the right label", () => {
  const files = fixKitZipFiles(REPORT);
  const code = files.filter((file) => file.path.includes("/code/"));
  assert.ok(code.length >= 1);
  for (const file of code) assert.doesNotMatch(file.content, /^Link: /m, file.path);
  const fixesMd = files.find((file) => file.path.endsWith("/FIXES.md")).content;
  assert.match(fixesMd, /```text\nLink: <\/sitemap\.xml>/);
  assert.match(fixesMd, /```html\n<h1>Café<\/h1>/);
  assert.equal(snippetLanguage('{ "@type": "Person" }'), "json");
  assert.equal(snippetLanguage("User-agent: *\nAllow: /"), "text");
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
  assert.deepEqual(sheetNames(["Title changed by JavaScript on the home page"]), ["Title changed by JavaScript on"]);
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
  assert.match(sheet, /<\/sheetData><autoFilter ref="A1:C2"\/><\/worksheet>/);
  assert.match(sheet, /<c r="C2"><v>8<\/v><\/c>/);
  assert.doesNotMatch(files.get("xl/worksheets/sheet2.xml"), /autoFilter/);
  assert.match(
    files.get("xl/workbook.xml"),
    /<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'Problems'!\$A\$1:\$C\$2<\/definedName><\/definedNames>/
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
  const brief = (await auditDemoSite("before")).repairBrief;
  assert.match(brief, /^Checked: 3 Nov 2026$/m);
  assert.match(brief, /^1\. \[Critical\] /m);
  assert.doesNotMatch(brief, /\[(critical|warning|notice)\]/);
  assert.doesNotMatch(brief, /```html\nLink: /);
  assert.match(brief, /```text\nLink: /);
  assert.doesNotMatch(brief, /False positives avoided: 0\b/);
});
