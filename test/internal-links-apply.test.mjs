import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  linkMention,
  opsFromLinkSuggestions,
  setContentLinks,
  unlinkTarget
} from "../shared/fix-apply/content-links.js";
import { applyFixes, rollbackFixes, verifyLive } from "../shared/fix-apply/engine.js";
import { validateOp } from "../shared/fix-apply/ops.js";
import { createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const SITE = "https://acme-widgets.example";

test("internal link suggestions apply in WordPress content, verify live, and undo", async () => {
  const wp = fakeWordPress(SITE);
  const before = wp.posts[12].content;
  const adapter = createWordPressAdapter({ request: wp.handle });
  const connection = {
    meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
    credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
  };
  const [op] = opsFromLinkSuggestions({
    findings: [
      { linkSuggestions: [{ source: `${SITE}/about`, target: `${SITE}/steel-widgets`, anchor: "steel widgets" }] }
    ]
  });
  const checked = validateOp(op, "acme-widgets.example");
  assert.equal(checked.ok, true, checked.error);
  const result = await applyFixes(adapter, connection, [checked.op]);
  assert.equal(result.ok, true, result.error);
  assert.match(
    wp.posts[12].content,
    /<a href="https:\/\/acme-widgets\.example\/steel-widgets" data-seofixkit-link="mention">steel widgets<\/a>/
  );
  assert.match(wp.posts[12].content, /<!-- wp:paragraph -->/, "block markup is kept");
  const live = await verifyLive(async (url) => (await wp.handle(url)).text(), result.changes);
  assert.equal(live.ok, true, JSON.stringify(live.results));
  const again = await applyFixes(adapter, connection, [checked.op]);
  assert.equal(again.changes?.length ?? 0, 0, "applying twice adds no second link");
  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(wp.posts[12].content, before);
});

test("links only plain text, never inside links, headings, attributes or comments, and refuse off-site targets", () => {
  const html =
    '<h2>Steel widgets</h2><!-- steel widgets --><p><a href="/x">steel widgets</a> <img alt="steel widgets"> Our Steel Widgets last.</p>';
  const { linked, html: next } = linkMention(html, "steel widgets", "/steel");
  assert.equal(linked, true);
  assert.equal(next.match(/href="\/steel"/g).length, 1);
  assert.ok(
    next.includes('Our <a href="/steel" data-seofixkit-link="mention">Steel Widgets</a> last.'),
    "keeps the page's own capitalisation"
  );
  assert.equal(linkMention("<p>steel widgetsmith</p>", "steel widgets", "/s").linked, false, "whole words only");
  assert.throws(() => setContentLinks("<p>nothing</p>", SITE, { [`${SITE}/s`]: "steel" }), /no longer appear/);
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: "link:https://other.example/x", value: "x" }).ok, false);
  assert.equal(validateOp({ pageUrl: `${SITE}/a`, key: `link:${SITE}/a`, value: "x" }).ok, false);
});

test("property: linking then unlinking a mention restores the original HTML", () => {
  const word = fc.stringMatching(/^[a-z]{3,8}$/);
  fc.assert(
    fc.property(fc.array(word, { minLength: 1, maxLength: 12 }), fc.nat(), (words, pick) => {
      const anchor = words[pick % words.length];
      const html = `<p>${words.join(" ")}</p>`;
      const result = linkMention(html, anchor, `${SITE}/t`);
      assert.equal(result.linked, true);
      assert.equal(unlinkTarget(result.html, `${SITE}/t`, SITE), html);
    })
  );
});
