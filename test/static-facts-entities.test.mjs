import assert from "node:assert/strict";
import test from "node:test";
import { decodeEntities } from "../shared/audit/static-facts.js";

test("page text with an escaped entity decodes once, so &amp;lt; reads as &lt; and not as a tag", () => {
  assert.equal(decodeEntities("Use &amp;lt;h1&amp;gt; once"), "Use &lt;h1&gt; once");
  assert.equal(
    decodeEntities("&lt;b&gt; Tom &amp; Jerry &quot;live&quot; &#39;now&#39;"),
    `<b> Tom & Jerry "live" 'now'`
  );
});
