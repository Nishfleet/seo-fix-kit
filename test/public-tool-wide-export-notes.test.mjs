import assert from "node:assert/strict";
import { test } from "node:test";
import { keywordDensity, sitemapXml } from "../shared/free-tools/generators.js";

const HEADER = ["Address", "Content Type", "Status Code", ...Array.from({ length: 29 }, (_, i) => `Measure ${i}`)];
const LONG = "a".repeat(300);
const SHORTENED = `${"a".repeat(29)}…${"a".repeat(30)}`;
const row = (address) => HEADER.map((_, i) => (i ? LONG : address)).join("\t");
const texts = (result) => result.notes.map((note) => note.text);

test("a wide export names three columns and counts the rest wherever columns are listed", () => {
  const result = sitemapXml({ urls: [HEADER.join("\t"), row("https://a.example/p")].join("\n") });
  assert.equal(result.tables[0].first, "Address, Content Type, Status Code and 29 more");
  assert.ok(
    texts(result).includes(
      "Some columns of your paste were left out: Content Type, Status Code, Measure 0 and 28 more."
    )
  );
});

test("four columns or fewer are all named", () => {
  const result = sitemapXml({ urls: "Address\tOne\tTwo\tThree\nhttps://a.example/p\t1\t2\t3" });
  assert.equal(result.tables[0].first, "Address, One, Two, Three");
});

test("long headings, sample values and example rows are shortened", () => {
  const wide = sitemapXml({ urls: `Address\t${LONG}\nhttps://a.example/p\t1\n\t${LONG}` });
  assert.equal(wide.tables[0].first, `Address, ${SHORTENED}`);
  const sampled = sitemapXml({ urls: `Address\tNote\n${LONG}\t1` });
  assert.deepEqual(sampled.tables[0].samples, [SHORTENED, "1"]);
  const example = texts(wide).find((text) => text.includes("such as"));
  assert.ok(example.length < 140, example);
});

test("a sitemap over many hosts names three of them and counts the rest", () => {
  const urls = Array.from({ length: 9 }, (_, i) => `https://h${i}.example/`).join("\n");
  assert.ok(
    texts(sitemapXml({ urls })).some((text) =>
      text.startsWith("URLs come from 9 hosts (h0.example, h1.example, h2.example and 6 more).")
    )
  );
});

test("a long search phrase is shortened in the keyword summary", () => {
  const result = keywordDensity({ text: "one two three", keyword: LONG });
  assert.ok(JSON.stringify(result).includes(`\\"${SHORTENED}\\" appears`));
});
