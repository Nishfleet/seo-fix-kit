import assert from "node:assert/strict";
import test from "node:test";
import { adGroupsCsv } from "../shared/ad-copy.js";
import { negativesCsv } from "../shared/google-ads-audit.js";
import { adCopyDraft } from "../shared/paid-ads.js";

const lines = (csv) => csv.trim().split("\n");

test("Google Ads CSV exports defuse cells that start like a formula", () => {
  const negatives = negativesCsv([
    { keyword: '=HYPERLINK("https://evil.example")', matchType: "EXACT", campaigns: ["+Brand"] },
    { keyword: "-free", matchType: "PHRASE", campaigns: ["@search"] },
    { keyword: "cheap shoes", matchType: "PHRASE", campaigns: [] }
  ]);
  const rows = lines(negatives);
  assert.equal(rows[1], `'+Brand,"'=HYPERLINK(""https://evil.example"")",Negative Exact`);
  assert.equal(rows[2], "'@search,'-free,Negative Phrase");
  assert.equal(rows[3], ",cheap shoes,Negative Phrase");

  const ads = adGroupsCsv(
    [{ name: "=1+1", headlines: ["+33 Call now"], descriptions: ["@home"], path1: "-a", path2: "b" }],
    "https://shop.example/"
  );
  const cells = lines(ads)[1].split(",");
  assert.ok(cells.includes("'=1+1"));
  assert.ok(cells.includes("'+33 Call now"));
  assert.ok(cells.includes("'@home"));
  assert.ok(cells.includes("'-a"));

  const draft = adCopyDraft({ host: "=evil.example", keywords: ["=cmd|' /C calc'!A0"] });
  for (const cell of lines(draft.csv)[1].split(",")) assert.doesNotMatch(cell, /^"?[=+\-@]/);
});
