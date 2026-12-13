import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path) => app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: createTestD1() }, ctx);

const jsonLd = (html) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]));

test("the About page names the founder in its title, copy and structured data", async () => {
  const response = await get("/about");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<title>About SEO Fix Kit and its founder, Nishant Arora/);
  assert.match(html, /<h2 id="founder">Who builds it<\/h2>/);
  assert.match(html, /built by its founder, Nishant Arora/);
  assert.match(html, /href="https:\/\/seofixkit\.com\/proof">case study<\/a>/);
  assert.match(html, /mailto:support@seofixkit\.com/);
  const about = jsonLd(html).find((item) => item["@type"] === "AboutPage");
  assert.ok(about, "AboutPage structured data");
  assert.equal(about.mainEntity["@id"], "https://seofixkit.com/#organization");
  assert.deepEqual(about.mainEntity.founder, {
    "@type": "Person",
    "@id": "https://seofixkit.com/about#founder",
    name: "Nishant Arora",
    jobTitle: "Founder"
  });
});
