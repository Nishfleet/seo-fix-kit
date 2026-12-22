import assert from "node:assert/strict";
import test from "node:test";
import { renderPublic } from "./support/public-site.mjs";

const YEARLY_ON = {
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID: "pdt_pro_year",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID: "pdt_agency_year"
};

test("support, terms and llms.txt offer yearly billing once the yearly plans are on sale", async () => {
  for (const path of ["/support", "/terms", "/llms.txt", "/llms-full.txt"]) {
    const on = (await renderPublic(path, YEARLY_ON)).html;
    assert.doesNotMatch(on, /yearly billing is coming soon/i, path);
    assert.match(on, /monthly or yearly/i, path);
    const off = (await renderPublic(path)).html;
    assert.match(off, /yearly billing is coming soon/i, path);
  }
});
