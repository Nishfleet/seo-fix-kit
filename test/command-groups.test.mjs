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
      ["Sites", ["fernway.example"]]
    ]
  );
  assert.equal(groups[0].items[0].fill, "fernway.example");
  assert.deepEqual(groupJumpResults(ITEMS, "nothing here"), []);
});

test("kinds and audit targets", () => {
  assert.equal(itemKind({ id: "tab-problems" }), "report");
  assert.equal(itemKind({ id: "shortcuts" }), "help");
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
