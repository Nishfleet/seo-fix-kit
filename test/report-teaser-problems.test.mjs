import assert from "node:assert/strict";
import test from "node:test";
import { ISSUE_CATEGORIES, issueCategory } from "../shared/issue-list.js";
import { teaseReport, teaserSummary } from "../shared/report-teaser.js";

test("locked problems group the same problem across pages, so the count matches the unlocked list", () => {
  const summary = teaserSummary({
    findings: [
      { id: "a", severity: "critical", title: "Missing meta description on home", pageUrl: "https://a.example/" },
      {
        id: "b",
        severity: "critical",
        title: "Missing meta description on /pricing",
        pageUrl: "https://a.example/pricing"
      },
      { id: "c", severity: "critical", title: "Missing H1 on /pricing", pageUrl: "https://a.example/pricing" },
      { id: "d", severity: "notice", title: "Apple touch icon missing on home", pageUrl: "https://a.example/" }
    ],
    repairPlan: [
      { title: "Missing meta description on home", scoreGain: 16 },
      { title: "Missing H1 on /pricing", scoreGain: 12 }
    ]
  });
  assert.equal(summary.total, 4);
  assert.equal(summary.problems.length, 3);
  assert.deepEqual(
    summary.problems.map(({ severity, pages, scoreGain }) => [severity, pages, scoreGain]),
    [
      ["critical", 2, 16],
      ["critical", 1, 12],
      ["notice", 1, 1]
    ]
  );
});

test("a locked report names each problem but holds back its page, evidence and fix", () => {
  const teaser = teaseReport({
    id: "r1",
    url: "https://agency.example/",
    findings: [
      {
        id: "a",
        severity: "warning",
        title: "Missing meta description on /about/",
        pageUrl: "https://agency.example/about/",
        evidence: "No description tag",
        fix: "Add one"
      },
      {
        id: "b",
        severity: "warning",
        title: "Missing meta description on /team/",
        pageUrl: "https://agency.example/team/",
        evidence: "No description tag",
        fix: "Add one"
      }
    ]
  });
  assert.deepEqual(
    teaser.locked.problems.map(({ title, pages }) => ({ title, pages })),
    [{ title: "Missing meta description", pages: 2 }]
  );
  const json = JSON.stringify(teaser);
  for (const hidden of ["/about/", "/team/", "No description tag", "Add one"])
    assert.ok(!json.includes(hidden), hidden);
});

test("a locked problem whose name would show a page, a link or quoted page text stays unnamed", () => {
  const titles = [
    "Broken link to https://agency.example/old-offer",
    "/pricing lost its title",
    "Redirect chain (/a → /b → /c)",
    'Anchor text over-optimization risk: "cheap seo london"',
    "Get added to “Best plumbers in Leeds”",
    "Missing H1 on /team/"
  ];
  const summary = teaserSummary({
    findings: titles.map((title, index) => ({ id: `f${index}`, severity: "warning", title }))
  });
  const shown = [...summary.problems.map((row) => row.title), ...summary.locked.map((row) => row.title)];
  assert.deepEqual(
    shown.filter((title) => title && title !== "Missing H1"),
    []
  );
  assert.equal(summary.problems.find((row) => row.title === "Missing H1")?.pages, 1);
});

test("plain problem names, including ones with numbers and apostrophes, are still shown", () => {
  const summary = teaserSummary({
    findings: [
      { id: "a", severity: "critical", title: "Page shows content but answers with HTTP 404" },
      { id: "b", severity: "notice", title: "Your llms.txt isn't linked the way llms.txt v2 asks" },
      { id: "c", severity: "warning", title: "HTML is over Google's 2 MB limit" }
    ]
  });
  assert.deepEqual(summary.problems.map((row) => row.title).sort(), [
    "HTML is over Google's 2 MB limit",
    "Page shows content but answers with HTTP 404",
    "Your llms.txt isn't linked the way llms.txt v2 asks"
  ]);
});

test("a locked report files each problem under the area the unlocked report uses", () => {
  const titles = ["Hero image is lazy-loaded on home", "Images have no width and height", "Missing meta description"];
  const summary = teaserSummary({
    findings: titles.map((title, index) => ({ id: String(index), severity: "warning", title }))
  });
  assert.deepEqual(
    summary.problems.map(({ area }) => area),
    titles.map((title) => ISSUE_CATEGORIES.find((category) => category.key === issueCategory({ title })).label)
  );
});
