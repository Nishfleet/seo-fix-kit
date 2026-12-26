import assert from "node:assert/strict";
import test from "node:test";
import { decodeEntities } from "../shared/audit/static-facts.js";
import { hubspotTaskHtml } from "../shared/trackers.js";

test("page text is decoded exactly once, so an escaped entity stays as written on the page", () => {
  assert.equal(decodeEntities("Tom &amp; Jerry"), "Tom & Jerry");
  assert.equal(decodeEntities("Write &amp;lt;h1&amp;gt; once"), "Write &lt;h1&gt; once");
  assert.equal(decodeEntities("&quot;Best&quot; &#39;CRM&#39; &lt;2026&gt;"), `"Best" 'CRM' <2026>`);
});

test("tracker task links and text escape quotes as well as angle brackets", () => {
  const html = hubspotTaskHtml(`[Fix "titles"](https://seofixkit.com/r/a?x=1&y=2)\nIt's <b>late</b>`);
  assert.match(html, /<a href="https:\/\/seofixkit\.com\/r\/a\?x=1&amp;y=2">Fix &quot;titles&quot;<\/a>/);
  assert.doesNotMatch(html, /<b>/);
});
