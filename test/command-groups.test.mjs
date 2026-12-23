import assert from "node:assert/strict";
import test from "node:test";
import { auditTarget, groupJumpResults, itemKind } from "../src/lib/command-groups.js";

const ITEMS = [
  { id: "new-audit", label: "New audit", hint: "Action", keywords: "run check" },
  { id: "section-home", label: "Home", hint: "Go to" },
  { id: "section-reports", label: "Reports", hint: "Go to" },
  {
    id: "client-falling.example",
    label: "falling.example",
    hint: "Client · score 70",
    keywords: "falling.example client"
  },
  { id: "report-r1", label: "fernway.example", hint: "Report · score 71" },
  { id: "report-r2", label: "kettlerow.example", hint: "Report · score 54" },
  { id: "site-s1", label: "fernway.example", hint: "Site" },
  { id: "site-pages-fernway.example", label: "fernway.example pages", hint: "Every page checked on this site" },
  { id: "docs", label: "Help center", hint: "Help" }
];

test("search opens with starting points grouped, recent first", () => {
  const groups = groupJumpResults(ITEMS, "", [{ id: "report-r2" }, { id: "gone" }]);
  assert.deepEqual(
    groups.map((group) => [group.title, group.items.map((item) => item.id)]),
    [
      ["Recent", ["report-r2"]],
      ["Actions", ["new-audit"]],
      ["Clients", ["client-falling.example"]],
      ["Reports", ["report-r1"]],
      ["Pages", ["section-home", "section-reports"]]
    ]
  );
});

test("typed words are grouped by kind, and a domain offers an audit of it", () => {
  const groups = groupJumpResults(ITEMS, "fernway.example");
  assert.deepEqual(
    groups.map((group) => [group.title, group.items.map((item) => item.label)]),
    [
      ["Actions", ["Run an audit of fernway.example"]],
      ["Reports", ["fernway.example"]],
      ["Sites", ["fernway.example"]],
      ["Pages", ["fernway.example pages"]]
    ]
  );
  assert.equal(groups[0].items[0].fill, "fernway.example");
  assert.deepEqual(groupJumpResults(ITEMS, "nothing here"), []);
});

test("kinds and audit targets", () => {
  assert.equal(itemKind({ id: "tab-problems" }), "report");
  assert.equal(itemKind({ id: "shortcuts" }), "help");
  assert.equal(itemKind({ id: "site-pages-a.example" }), "page");
  assert.equal(itemKind({ id: "site-a.example" }), "site");
  assert.equal(auditTarget("https://Shop.example.org/"), "Shop.example.org");
  assert.equal(auditTarget("falling"), "");
});

test("before typing, a site shown under Clients is not repeated under Reports", () => {
  const items = [
    { id: "client-a.example", label: "a.example", hint: "Client" },
    { id: "report-1", label: "a.example", hint: "Report" },
    { id: "report-2", label: "b.example", hint: "Report" },
    { id: "report-3", label: "b.example", hint: "Report" }
  ];
  const groups = groupJumpResults(items, "");
  assert.deepEqual(
    groups.map((group) => [group.title, group.items.map((item) => item.id)]),
    [
      ["Clients", ["client-a.example"]],
      ["Reports", ["report-2"]]
    ]
  );
});

test("before typing, every client up to five is listed, then a See all row", () => {
  const clients = (count) =>
    Array.from({ length: count }, (_, index) => ({ id: `client-c${index}.example`, label: `c${index}.example` }));
  const listed = (items) => groupJumpResults(items, "").find((group) => group.title === "Clients").items;
  assert.equal(listed(clients(4)).length, 4);
  const many = listed(clients(7));
  assert.deepEqual(
    many.map((item) => item.label),
    ["c0.example", "c1.example", "c2.example", "c3.example", "c4.example", "See all 7 clients"]
  );
  assert.equal(many.at(-1).path, "/beta/agency");
});

test("typed words list one report per site, the latest, and no site row that opens the same report", () => {
  const items = [
    { id: "report-3", label: "orbit.example", hint: "Report · 22 Dec", path: "/beta/reports/3" },
    { id: "report-2", label: "orbit.example", hint: "Report · 15 Dec", path: "/beta/reports/2" },
    { id: "report-1", label: "orbit.example", hint: "Report · 8 Dec", path: "/beta/reports/1" },
    { id: "site-orbit", label: "orbit.example", hint: "Site · latest report", path: "/beta/reports/3" }
  ];
  const groups = groupJumpResults(items, "orbit");
  assert.deepEqual(
    groups.map((group) => [group.title, group.items.map((item) => item.id)]),
    [["Reports", ["report-3"]]]
  );
});
