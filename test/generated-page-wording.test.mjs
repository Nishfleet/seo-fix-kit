import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { lowerFirst } from "../shared/acquisition-pages.js";
import { CHECK_CATALOGUE, checkName } from "../shared/check-catalogue.js";
import { GLOSSARY } from "../shared/glossary.js";
import { ISSUE_LIBRARY } from "../shared/issue-library.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const LOOKS = { "old look": "", "new look": "sfk_look=new" };
const ctx = { waitUntil() {}, passThroughOnException() {} };
const env = { WAITLIST_DB: createTestD1(), ASSETS: { fetch: async () => new Response("", { status: 404 }) } };

const load = async (path, cookie) => {
  const response = await app.fetch(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), env, ctx);
  assert.equal(response.status, 200, path);
  return response.text();
};

const decode = (text) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const wordsOf = (html) => {
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  const labels = [...main.matchAll(/aria-label="([^"]*)"/g)].map((match) => match[1]);
  return decode([main.replace(/<[^>]+>/g, " "), ...labels].join(" ")).replace(/\s+/g, " ");
};

const bareNames = [
  ...GLOSSARY.map((entry) => [`/glossary/${entry.slug}`, entry.term]),
  ...ISSUE_LIBRARY.map((entry) => [`/issues/${entry.slug}`, entry.name])
];

test("sentences on glossary and issue pages never drop a term into a slot that needs an article", async () => {
  const broken = [];
  for (const [look, cookie] of Object.entries(LOOKS))
    for (const [path, name] of bareNames) {
      const words = wordsOf(await load(path, cookie)).toLowerCase();
      const names = [name, name.replace(/\s*\([^)]*\)/g, "")].map((text) => lowerFirst(text).toLowerCase());
      for (const text of names)
        for (const slot of ["to get", "flags", "that report"])
          if (words.includes(`${slot} ${text}`)) broken.push(`${look} ${path}: "${slot} ${text}"`);
    }
  assert.deepEqual(broken, []);
});

test("check names on public pages and downloads read as whole phrases, with no unfilled blanks", async () => {
  const templates = CHECK_CATALOGUE.map((check) => check.title).filter((title) => title.includes("…"));
  assert.ok(templates.length > 0);
  for (const title of templates) assert.doesNotMatch(checkName(title), /…/, title);

  const blank = (text) => templates.filter((title) => text.includes(title));
  for (const path of ["/checks.md", "/checks.json"]) {
    const text = (await load(path, "")).replace(/\\"/g, '"');
    assert.deepEqual(blank(text), [], path);
  }
  for (const [look, cookie] of Object.entries(LOOKS))
    for (const path of ["/checks", "/issues", ...ISSUE_LIBRARY.map((entry) => `/issues/${entry.slug}`)]) {
      const words = wordsOf(await load(path, cookie));
      assert.deepEqual(blank(words), [], `${look} ${path}`);
    }
});

test("no published check name carries template code or an unfilled blank", async () => {
  const code = /\$\{|`|…|\s\?\s/;
  const listed = JSON.parse(await load("/checks.json", "")).checks.map((check) => check.title);
  const lines = (await load("/checks.md", "")).split("\n").filter((line) => line.startsWith("- "));
  const names = [...CHECK_CATALOGUE.map((check) => checkName(check.title)), ...listed, ...lines];
  assert.deepEqual(
    names.filter((name) => code.test(name)),
    []
  );
  for (const [look, cookie] of Object.entries(LOOKS))
    assert.doesNotMatch(wordsOf(await load("/checks", cookie)), /\$\{|`|\.length\b/, look);
});
