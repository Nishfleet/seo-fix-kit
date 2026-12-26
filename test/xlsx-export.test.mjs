import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import test from "node:test";
import { readFileSync } from "node:fs";
import { helpArticle } from "../shared/help-articles.js";
import { problemPoints } from "../shared/fix-patterns.js";
import { issueSheets } from "../shared/issue-list.js";
import { columnName, sheetNames, xlsxWorkbook } from "../shared/xlsx.js";

function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map();
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extra = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extra;
    const data = bytes.subarray(start, start + size);
    files.set(name, new TextDecoder().decode(method === 8 ? inflateRawSync(data) : data));
    offset = start + size;
  }
  return files;
}

test("column names and sheet names follow Excel's rules", () => {
  assert.deepEqual([0, 25, 26, 701, 702].map(columnName), ["A", "Z", "AA", "ZZ", "AAA"]);
  assert.deepEqual(sheetNames(["Missing [title]: home/page?", "missing  title  home page", "", "x".repeat(40)]), [
    "Missing title home page",
    "missing title home page 2",
    "Sheet 3",
    `${"x".repeat(30)}…`
  ]);
});

test("a long sheet name is cut at a word with an ellipsis, stays within 31 characters and stays unique", () => {
  const names = sheetNames([
    "Canonical tag points to the staging site",
    "Hero image is lazy-loaded, so it paints late",
    "Blog posts marked noindex by mistake on purpose",
    "Blog posts marked noindex by mistake in the feed",
    "Short name"
  ]);
  assert.deepEqual(names, [
    "Canonical tag points to the…",
    "Hero image is lazy-loaded, so…",
    "Blog posts marked noindex by…",
    "Blog posts marked noindex… 2",
    "Short name"
  ]);
  for (const name of names) {
    assert.ok(name.length <= 31, name);
    assert.doesNotMatch(name, /[[\]:*?/\\]|^'|'$/, name);
  }
  assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length);
});

test("a workbook has one sheet per issue type and keeps text as text", () => {
  const issues = [
    { severity: "critical", title: "Missing title", finalUrl: "https://a.example/", fix: "Add one" },
    { severity: "critical", title: "Missing title", finalUrl: "https://a.example/b", fix: "Add one" },
    { severity: "warning", title: '=HYPERLINK("x") & <b>', finalUrl: "https://a.example/c", evidence: 'a "quote"' }
  ];
  const sheets = issueSheets(issues, problemPoints({ findings: issues }));
  assert.deepEqual(
    sheets.map((sheet) => sheet.name),
    ["Problems", "Missing title", '=HYPERLINK("x") & <b>']
  );
  assert.equal(sheets[1].rows.length, 3);
  const files = unzip(xlsxWorkbook(sheets, new Date("2026-12-06T00:00:00Z")));
  assert.ok(files.has("[Content_Types].xml"));
  assert.match(files.get("xl/workbook.xml"), /<sheet name="Missing title" sheetId="2" r:id="rId2"\/>/);
  assert.match(files.get("xl/workbook.xml"), /name="=HYPERLINK\(&quot;x&quot;\) &amp; &lt;b&gt;"/);
  const third = files.get("xl/worksheets/sheet3.xml");
  assert.match(third, /t="inlineStr"[^>]*><is><t xml:space="preserve">a &quot;quote&quot;<\/t>/);
  assert.doesNotMatch(third, /<f>/);
  assert.match(files.get("xl/worksheets/sheet2.xml"), /<c r="E2" s="5"><v>16<\/v><\/c>/);
});

test("both Excel downloads of a report's problems open on a tab with the same name, and the help names the real buttons", () => {
  const [first] = issueSheets([{ severity: "critical", title: "Missing title", finalUrl: "https://a.example/" }]);
  const view = readFileSync(new URL("../src/pages/report/ReportView.jsx", import.meta.url), "utf8");
  const exporter = readFileSync(new URL("../src/components/TableExport.jsx", import.meta.url), "utf8");
  assert.match(view, /label="problems"/, "the in-app list export is labelled problems");
  assert.match(exporter, /String\(label \|\| "Sheet 1"\)\.replace\(\/\^\.\/, \(first\) => first\.toUpperCase\(\)\)/);
  assert.equal(first.name, "Problems", "the report workbook uses the same tab name as Download this list (Excel)");
  const body = helpArticle("excel-export").body.join("\n");
  assert.doesNotMatch(body, /All issues/);
  for (const name of ["Download report (Excel)", "Download report (PDF)", "Download this list (Excel)"]) {
    assert.ok(body.includes(`**${name}**`), `${name} is named in the help`);
    assert.ok(view.includes(name), `${name} is a real button`);
  }
  assert.match(body, /\*\*Problems\*\* sheet/);
});

test("a number that isn't finite leaves its cell empty, not the text NaN", () => {
  const files = unzip(xlsxWorkbook([{ name: "Data", rows: [["Clicks"], [NaN], [Infinity], [7]] }]));
  const all = [...files.values()].join("");
  assert.doesNotMatch(all, />(NaN|Infinity)</);
  assert.match(all, /<v>7<\/v>/);
});
