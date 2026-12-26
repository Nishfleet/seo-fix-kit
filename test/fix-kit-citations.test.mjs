import assert from "node:assert/strict";
import test from "node:test";

import { buildFixKitFiles } from "../shared/fix-kit-files.js";

const pack = {
  businessName: "Bright Dental",
  address: "1 High Street, Leeds",
  phone: "+44 113 000 0000",
  profile: { category: "Dentist" },
  citations: {
    missing: [{ name: "Yelp", status: "missing", tier: 1, submit: "https://biz.yelp.com/" }],
    unchecked: [],
    listed: []
  }
};

const citationRows = (report) => {
  const file = buildFixKitFiles(report).find((entry) => entry.path === "citations.csv");
  assert.ok(file, "the kit has a citations.csv");
  return file.content.trim().split("\n");
};

test("citations.csv fills the Description column from the home page's meta description", () => {
  const [header, row] = citationRows({
    url: "https://brightdental.example/",
    origin: "https://brightdental.example",
    pages: [
      {
        url: "https://brightdental.example/",
        rendered: { title: "Bright Dental", description: "Family dentist in Leeds, open six days a week" }
      }
    ],
    localSeoPack: pack
  });
  assert.match(header, /,Description$/);
  assert.match(
    row,
    /,Family dentist in Leeds, open six days a week$|,"Family dentist in Leeds, open six days a week"$/
  );
});

test("citations.csv falls back to the raw HTML meta description when the rendered page has none", () => {
  const [, row] = citationRows({
    url: "https://brightdental.example/",
    pages: [{ url: "https://brightdental.example/", rendered: {}, static: { description: "Gentle dental care" } }],
    localSeoPack: pack
  });
  assert.match(row, /,Gentle dental care$/);
});
