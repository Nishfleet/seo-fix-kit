import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { app } from "../worker/index.js";
import { ISSUE_AREAS, ISSUE_LIBRARY, issueLibraryFor } from "../shared/issue-library.js";
import { ISSUE_SLUGS, issueSlugFor } from "../shared/issue-match.js";
import { ROOT_PUBLIC_PATHS } from "../shared/audit-engine.js";
import { structuredDataProblems } from "../shared/site-audit-rules.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: createTestD1() }, ctx);

async function findingTitles() {
  const titles = new Set();
  const dir = new URL("../shared/", import.meta.url);
  for (const file of (await readdir(dir, { recursive: true })).filter((name) => name.endsWith(".js"))) {
    const source = await readFile(new URL(file, dir), "utf8");
    for (const match of source.matchAll(
      /finding\(\s*["`](?:critical|warning|notice)["`],\s*(["`])((?:(?!\1).){3,160})\1/gs
    ))
      titles.add(match[2]);
    for (const match of source.matchAll(/\btitle:\s*(["`])((?:(?!\1).){3,160})\1/g)) titles.add(match[2]);
  }
  return [...titles].map((title) => title.replace(/\$\{[^}]*\}/g, "x"));
}

test("every issue page renders as HTML and Markdown with valid schema, and is in the sitemap", async () => {
  assert.deepEqual([...ISSUE_SLUGS].sort(), ISSUE_LIBRARY.map((entry) => entry.slug).sort());
  const areas = new Set(ISSUE_AREAS.map((area) => area.id));
  const index = await (await get("/issues")).text();
  assert.ok(ROOT_PUBLIC_PATHS.includes("/issues"));
  for (const entry of ISSUE_LIBRARY) {
    const path = `/issues/${entry.slug}`;
    assert.ok(areas.has(entry.area), path);
    assert.ok(index.includes(`${path}"`), `${path} is listed`);
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), `${path} is in the sitemap`);
    const response = await get(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.deepEqual(structuredDataProblems(blocks), [], path);
    assert.ok((await (await get(`${path}.md`)).text()).startsWith(`# ${entry.name}\n`), path);
  }
  assert.match(await (await get("/llms.txt")).text(), /\/issues\]/);
});

test("report findings link to the issue page that explains them, and every page explains real findings", async () => {
  const titles = await findingTitles();
  const used = new Set(titles.map(issueSlugFor).filter(Boolean));
  const core = ["Missing H1", "Missing meta description", "Missing or weak title", "Long title", "Noindex found"];
  for (const slug of ISSUE_SLUGS.filter((slug) => !used.has(slug))) {
    assert.ok(
      core.some((title) => issueSlugFor(title) === slug),
      `${slug} matches no finding the engine can raise`
    );
  }
  assert.equal(issueSlugFor("Missing H1 on /about"), "missing-h1");
  assert.equal(issueSlugFor("False positive guarded on /login: Missing canonical URL"), "missing-canonical");
  assert.equal(issueSlugFor("Ecommerce product pages are missing Product schema"), "product-markup");
  assert.equal(issueSlugFor("AI Answer Readiness: optional llms.txt is not reachable"), "llms-txt");
  assert.equal(issueLibraryFor("Reddit threads to answer"), null);
  const covered = titles.filter((title) => issueSlugFor(title)).length;
  assert.ok(covered >= 180, `only ${covered} of ${titles.length} finding titles have an explanation page`);
});
