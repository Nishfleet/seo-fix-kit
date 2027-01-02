import assert from "node:assert/strict";
import test from "node:test";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";

test("the listen button a script reveals sits after the other report actions, so none of them moves", () => {
  const html = buildWhiteLabelReportHtml({
    report: { url: "https://one.example", score: 70, findings: [] },
    share: { id: "one" }
  });
  const actions = html.match(/<div class="actions print-hidden">([\s\S]*?)<\/div>/)[1];
  const controls = [...actions.matchAll(/<(?:button|a)\b[^>]*>/g)].map(([tag]) => tag);
  assert.ok(controls.length >= 4, "print, client link, PDF and listen are all drawn");
  assert.match(controls.at(-1), /data-listen/);
});
