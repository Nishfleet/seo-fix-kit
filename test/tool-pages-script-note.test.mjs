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

test("live tools say beside the Check button that the check runs on our servers, in both looks, and the checklist says ticks are not kept", () => {
  const live = FREE_TOOLS.filter((item) => item.live);
  assert.equal(live.length, 6);
  for (const tool of live) {
    for (const newLook of [false, true]) {
      const found = notes(toolPageHtml(ORIGIN, tool, { newLook }));
      assert.equal(found.length, 1, `${tool.slug} ${newLook}`);
      assert.equal(
        found[0][1],
        "The check runs on our servers, but this form needs JavaScript to start it and show the result. Turn JavaScript on, then press Check."
      );
    }
  }
  for (const tool of FREE_TOOLS.filter((item) => item.checklist)) {
    for (const newLook of [false, true]) {
      const found = notes(toolPageHtml(ORIGIN, tool, { newLook }));
      assert.equal(found.length, 1, `${tool.slug} ${newLook}`);
      assert.match(found[0][1], /not counted or saved/);
    }
  }
});
