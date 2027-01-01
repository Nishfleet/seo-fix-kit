import assert from "node:assert/strict";
import test from "node:test";
import { words } from "../shared/words.js";
import { defaultValues, toolBySlug } from "../shared/free-tools/catalog.js";

const run = (slug, values) => {
  const tool = toolBySlug(slug);
  return tool.generate({ ...defaultValues(tool), ...values }, undefined, null);
};
const messages = (result) => [...result.notes.map((note) => note.text), result.preview?.summary ?? ""];

test("a closing quote is not counted as part of a word", () => {
  assert.deepEqual(words("‘trail’ 'road' the dogs' bones, don't, rock'n'roll, ’90s"), [
    "trail",
    "road",
    "the",
    "dogs",
    "bones",
    "don't",
    "rock'n'roll",
    "90s"
  ]);
});

test("keyword density counts a phrase whose words are quoted", () => {
  const result = run("keyword-density", {
    text: "Buy ‘trail’ shoes. Our 'trail' shoes last. Trail shoes win.",
    keyword: "trail shoes"
  });
  assert.match(result.preview.summary, /^“trail shoes” appears 3 times/);
  assert.deepEqual(
    result.preview.tables[0].rows.filter((row) => row.phrase.startsWith("trail")).map((row) => [row.phrase, row.count]),
    [["trail", 3]]
  );
});

test("word counting leaves the quote off the longest word", () => {
  const rows = run("word-counter", { text: "A ‘waterproofing’ test." }).preview.rows;
  assert.equal(rows.find((row) => row.label === "Longest word").value, "waterproofing");
});

const doubled = /““|””|“["'‘]|["'’]”/;

const LINE_TOOLS = [
  ["keyword-density", "keyword", "trail shoes"],
  ["llms-txt", "links", "https://example.com/a"],
  ["robots-txt", "sitemaps", "example.com/a"],
  ["robots-txt", "disallow", "a b"],
  ["hreflang", "entries", "https://example.com/a"],
  ["redirects", "rules", "https://example.com/a"],
  ["sitemap-generator", "urls", "example.com/a"],
  ["disavow", "entries", "not a domain"],
  ["schema", "sameAs", "example.com/a"]
];

for (const [slug, field, typed] of LINE_TOOLS)
  test(`${slug} messages about ${field} do not double the quote marks around a quoted value`, () => {
    for (const [open, close] of ["“”", '""', "‘’", "''"]) {
      const value = `${open}${typed}${close}`;
      assert.deepEqual(
        messages(run(slug, { [field]: value })).filter((text) => doubled.test(text)),
        [],
        value
      );
    }
    for (const [open, close] of ["“”", '""'])
      for (const value of [`${open}${typed}${close} | ‘Title’ — desc`, `Guide | ${open}${typed}${close}`])
        assert.deepEqual(
          messages(run(slug, { [field]: value })).filter((text) => doubled.test(text)),
          [],
          value
        );
  });

test("a message keeps the quote marks a value needs in its middle", () => {
  const [note] = run("sitemap-generator", { urls: 'the "best" shoes' }).notes;
  assert.match(note.text, /^“the "best" shoes” must be a full URL/);
  const [half] = run("sitemap-generator", { urls: '"><img src=x' }).notes;
  assert.match(half.text, /^“"><img src=x” must be a full URL/);
});
