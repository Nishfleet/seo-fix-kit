import assert from "node:assert/strict";
import test from "node:test";
import {
  ISSUE_CATEGORIES,
  ISSUE_GROUPS,
  ISSUE_SORTS,
  affectedUrls,
  issueCategory,
  issueInArea,
  issuesCsv,
  visibleIssueList
} from "../shared/issue-list.js";

const titles = [
  "Broken internal links",
  "Missing meta description",
  "noindex tag",
  "LCP is 4.1s",
  "Images missing alt text",
  "Product schema missing price",
  "Mixed content",
  '=HYPERLINK("http://evil")',
  "Something unusual"
];
const severities = ["critical", "warning", "notice"];

function randomIssues(seed) {
  let state = seed;
  const next = (n) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % n;
  };
  return Array.from({ length: 1 + next(30) }, (_, index) => {
    const page = `/p${next(6)}`;
    return {
      id: `i${index}`,
      title: `${titles[next(titles.length)]} on ${page}`,
      severity: severities[next(3)],
      pageUrl: `https://example.com${page}`,
      evidence: `evidence ${next(100)}`,
      fix: "fix it"
    };
  });
}

test("issue list filters keep a subset in order and every sort is a permutation", () => {
  const categoryKeys = new Set(ISSUE_CATEGORIES.map((item) => item.key));
  for (let seed = 1; seed <= 200; seed += 1) {
    const issues = randomIssues(seed);
    for (const issue of issues) assert.ok(categoryKeys.has(issueCategory(issue)));
    assert.deepEqual(visibleIssueList(issues), issues);
    for (const { key } of ISSUE_SORTS) {
      const sorted = visibleIssueList(issues, { sort: key });
      assert.equal(sorted.length, issues.length);
      assert.deepEqual(new Set(sorted), new Set(issues));
    }
    const severity = severities[seed % 3];
    const category = issueCategory(issues[0]);
    const filtered = visibleIssueList(issues, { severity, category, query: "P1" });
    const positions = filtered.map((issue) => issues.indexOf(issue));
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b)
    );
    for (const issue of filtered) {
      assert.equal(issue.severity, severity);
      assert.equal(issueCategory(issue), category);
      assert.match(`${issue.title} ${issue.pageUrl}`.toLowerCase(), /p1/);
    }
    const urls = affectedUrls(issues[0], issues);
    assert.equal(new Set(urls).size, urls.length);
    assert.ok(urls.includes(issues[0].pageUrl));
  }
});

test("issues CSV has one row per issue and never starts a cell with a formula", () => {
  const issues = randomIssues(7);
  const csv = issuesCsv(issues);
  assert.ok(csv.startsWith("﻿Severity,"));
  const rows = csv.trim().split("\r\n");
  assert.equal(rows.length, issues.length + 1);
  for (const row of rows) assert.doesNotMatch(row, /(^|,)"?[=+@]/);
});

test("the Lens-ready group gathers image problems from every area, and each keeps its own area", () => {
  assert.deepEqual(
    ISSUE_GROUPS.map((group) => group.key),
    ["lens"]
  );
  const lens = [
    "Images missing alt attributes on /shop",
    "Image alt text is too long",
    "Image file names and alt text say nothing",
    "Images are not in an image sitemap",
    "Key images load only as CSS backgrounds",
    "Lazy-loaded images have no real src",
    "noimageindex keeps this page's images out of Google Images",
    "Broken images",
    "Licensable image markup is incomplete",
    "Image rights metadata is stripped from the files",
    "Product images are smaller than Google Shopping's new 500 x 500 minimum"
  ].map((title) => ({ title, severity: "warning" }));
  const other = [
    "Images are much larger than they display",
    "Images below the fold load straight away",
    "Title is missing"
  ].map((title) => ({ title, severity: "warning" }));
  for (const issue of lens) assert.equal(issueInArea(issue, "lens"), true, issue.title);
  for (const issue of other) assert.equal(issueInArea(issue, "lens"), false, issue.title);
  const areas = new Set(lens.map((issue) => issueCategory(issue)));
  assert.ok(areas.size > 1, "they come from more than one area");
  assert.ok(!areas.has("lens"), "lens is a group, never an area");
  const shown = visibleIssueList([...lens, ...other], { category: "lens" });
  assert.deepEqual(
    shown.map((issue) => issue.title),
    lens.map((issue) => issue.title)
  );
  assert.equal(issueInArea(lens[1], issueCategory(lens[1])), true, "the area filter still finds it");
});
