import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { LINK_KEYS } from "../shared/fix-apply/ops.js";
import { linkMention, linkTextTo, setContentLinks } from "../shared/fix-apply/content-links.js";

const PAGE = "https://shop.example/a";
const TARGET = "https://shop.example/boots";
const connection = { siteHost: "shop.example", meta: {}, credentials: {} };

function site(html) {
  const page = { html };
  const adapter = {
    provider: "mock",
    label: "Mock",
    supportedKeys: () => [LINK_KEYS],
    resolve: async () => ({ ok: true, target: { id: 1, label: "a" } }),
    read: async (_connection, _target, keys) =>
      Object.fromEntries(keys.map((key) => [key, linkTextTo(page.html, key.slice(5), PAGE)])),
    write: async (_connection, _target, values) => {
      for (const [key, value] of Object.entries(values))
        page.html = setContentLinks(page.html, PAGE, { [key.slice(5)]: value });
    }
  };
  return { page, adapter };
}

const ops = [{ pageUrl: PAGE, key: `link:${TARGET}`, value: "winter boots" }];

test("undo removes our link and keeps one the owner added to the same page", async () => {
  const { page, adapter } = site("<p>Our winter boots are warm.</p>");
  const applied = await applyFixes(adapter, connection, ops);
  assert.equal(applied.ok, true);
  assert.match(page.html, /data-seofixkit-link="mention">winter boots</);
  page.html += `<p><a href="${TARGET}">see the range</a></p>`;
  const undone = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(undone.ok, true);
  assert.equal(page.html, `<p>Our winter boots are warm.</p><p><a href="${TARGET}">see the range</a></p>`);
});

test("undo leaves a link whose words the owner changed", async () => {
  const { page, adapter } = site("<p>Our winter boots are warm.</p>");
  const applied = await applyFixes(adapter, connection, ops);
  assert.equal(applied.ok, true);
  assert.match(page.html, /data-seofixkit-link="mention">winter boots</);
  page.html = page.html.replace(">winter boots<", ">snow boots<");
  const edited = page.html;
  const undone = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(undone.changedSince.length, 1);
  assert.equal(page.html, edited);
});

test("a > inside an attribute never gets a link written into the tag", () => {
  const html = '<img alt="cold > winter boots"><p>Our winter boots.</p>';
  const result = linkMention(html, "winter boots", TARGET);
  assert.ok(result.html.startsWith('<img alt="cold > winter boots"><p>Our <a href='));
});
