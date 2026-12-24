import assert from "node:assert/strict";
import test from "node:test";
import { auditTarget, groupJumpResults, itemKind, pageItems } from "../src/lib/command-groups.js";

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
      ["Go to", ["section-home", "section-reports"]]
    ]
  );
});

test("typed words are grouped by kind, and a domain offers an audit of it", () => {
  const groups = groupJumpResults(ITEMS, "fernway.example");
  assert.deepEqual(
    groups.map((group) => [group.title, group.items.map((item) => item.label)]),
    [
      ["Actions", ["Run an audit of fernway.example"]],
      ["Sites", ["fernway.example", "Latest report"]]
    ]
  );
  assert.equal(groups[0].items[0].fill, "fernway.example");
  assert.deepEqual(groupJumpResults(ITEMS, "nothing here"), []);
});

test("kinds and audit targets", () => {
  assert.equal(itemKind({ id: "tab-problems" }), "report");
  assert.equal(itemKind({ id: "shortcuts" }), "help");
  assert.equal(itemKind({ id: "page-r1-/pricing" }), "page");
  assert.equal(itemKind({ id: "section-home" }), "section");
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
    { id: "site-orbit", label: "orbit.example", hint: "Site · score 53", path: "/beta/sites/orbit.example" }
  ];
  const groups = groupJumpResults(items, "orbit");
  assert.deepEqual(
    groups.map((group) => [group.title, group.items.map((item) => item.id)]),
    [["Sites", ["site-orbit", "report-3"]]]
  );
});

test("a site that is also a client and has reports is one result, with its report and client as sub-lines", () => {
  const items = [
    {
      id: "client-orbitbikes.example",
      label: "orbitbikes.example",
      hint: "Client · score 53 · awaiting approval",
      host: "orbitbikes.example",
      path: "/beta/agency?client=orbitbikes.example"
    },
    {
      id: "report-9",
      label: "orbitbikes.example",
      hint: "Report · score 53 · 22 Dec",
      host: "orbitbikes.example",
      path: "/beta/reports/9"
    },
    {
      id: "site-orbitbikes.example",
      label: "orbitbikes.example",
      hint: "Site · score 53",
      host: "orbitbikes.example",
      path: "/beta/sites/orbitbikes.example"
    },
    { id: "client-other.example", label: "Other Co", hint: "Client", host: "other.example", path: "/x" }
  ];
  const groups = groupJumpResults(items, "orbit");
  assert.deepEqual(
    groups.map((group) => group.title),
    ["Sites"]
  );
  const rows = groups[0].items;
  assert.deepEqual(
    rows.map((item) => [item.label, item.hint, item.sub || "", item.path]),
    [
      ["orbitbikes.example", "Site · score 53", "", "/beta/sites/orbitbikes.example"],
      ["Latest report", "score 53 · 22 Dec", "orbitbikes.example", "/beta/reports/9"],
      ["Client", "awaiting approval", "orbitbikes.example", "/beta/agency?client=orbitbikes.example"]
    ]
  );
  assert.equal(rows.filter((item) => item.label === "orbitbikes.example").length, 1, "the host is named once");
  assert.match(rows[1].ariaLabel, /^orbitbikes\.example, latest report/);
  const named = groupJumpResults(items, "other")[0].items;
  assert.deepEqual(
    named.map((item) => item.label),
    ["Other Co"]
  );
});

test("typed words list real pages from the latest reports, capped at eight, and no generic pages link", () => {
  const pages = Array.from({ length: 11 }, (_, index) => ({
    host: "orbitbikes.example",
    path: `/collections/oak-shelf-${index}`,
    score: 40 + index,
    reportId: "r9",
    reportPath: "/beta/reports/r9"
  }));
  const groups = groupJumpResults(ITEMS, "oak", [], pages);
  const listed = groups.find((group) => group.title === "Pages").items;
  assert.equal(listed.length, 8);
  assert.equal(listed[0].label, "/collections/oak-shelf-0");
  assert.equal(listed[0].hint, "orbitbikes.example · score 40");
  assert.equal(listed[0].path, "/beta/reports/r9?page=%2Fcollections%2Foak-shelf-0#pages");
  assert.ok(groups.flatMap((group) => group.items).every((item) => !/ pages$/.test(item.label)));
  assert.deepEqual(
    groupJumpResults(ITEMS, "", [], pages).find((group) => group.title === "Pages"),
    undefined
  );
  assert.deepEqual(pageItems(null), []);
});
