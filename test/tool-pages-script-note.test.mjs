import assert from "node:assert/strict";
import test from "node:test";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import { toolPageHtml } from "../worker/routes/tools.js";

const ORIGIN = "https://seofixkit.com";
const notes = (html) => [...html.matchAll(/<noscript><p class="[^"]*no-script-note">([^<]*)<\/p><\/noscript>/g)];

test("every free tool that works in the browser says once that it needs JavaScript, in both looks", () => {
  const inBrowser = FREE_TOOLS.filter((tool) => !tool.live && !tool.checklist);
  assert.equal(inBrowser.length, 14);
  for (const tool of inBrowser) {
    for (const newLook of [false, true]) {
      const found = notes(toolPageHtml(ORIGIN, tool, { newLook }));
      assert.equal(found.length, 1, `${tool.slug} ${newLook}`);
      assert.equal(
        found[0][1],
        "This tool runs in your browser, so it needs JavaScript. Turn JavaScript on, then edit a field to update the result."
      );
    }
  }
});

test("live tools keep their own note beside the Check button, and the checklist needs none", () => {
  for (const tool of FREE_TOOLS.filter((item) => item.live)) {
    const found = notes(toolPageHtml(ORIGIN, tool, { newLook: true }));
    assert.equal(found.length, 1, tool.slug);
    assert.match(found[0][1], /^This check runs in your browser, so it needs JavaScript\./);
  }
  for (const tool of FREE_TOOLS.filter((item) => item.checklist)) {
    assert.equal(notes(toolPageHtml(ORIGIN, tool, { newLook: true })).length, 0, tool.slug);
  }
});
