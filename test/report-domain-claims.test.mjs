import assert from "node:assert/strict";
import test from "node:test";
import { renderPublic, visibleText } from "./support/public-site.mjs";

const LISTED_PLANS = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};
const OFF = { ...LISTED_PLANS };
const ON = { ...LISTED_PLANS, SEOFIXKIT_REPORT_DOMAIN_CNAME_TARGET: "reports.seofixkit.com" };
const LOOKS = [{ headers: { cookie: "sfk_look=old" } }, { headers: { cookie: "sfk_look=new" } }];
const PAGES = [
  "/agencies",
  "/pricing",
  "/llms.txt",
  "/docs/agency-white-label",
  "/docs/plans",
  "/docs/billing",
  "/docs/client-reporting",
  "/docs/teammates",
  "/docs"
];

test("public pages sell report domains only while they are switched on", async () => {
  for (const path of PAGES) {
    for (const look of LOOKS) {
      const text = visibleText((await renderPublic(path, OFF, look)).html);
      assert.doesNotMatch(
        text,
        /report domains?\b|logo(,| and) colours and domain|logo and domain/i,
        `${path} ${look.headers.cookie}`
      );
    }
  }
  const agencies = visibleText((await renderPublic("/agencies", OFF)).html);
  assert.match(agencies, /Your logo and colours on client reports, share links and PDFs\./);
  const article = visibleText((await renderPublic("/docs/report-domains", OFF)).html);
  assert.match(article, /Report domains aren.t switched on yet/);
  assert.doesNotMatch(article, /includes \d+ report domains/);
});

test("the report domain copy comes back when the feature is on", async () => {
  const agencies = visibleText((await renderPublic("/agencies", ON)).html);
  assert.match(
    agencies,
    /logo, colours and domain on client reports, share links and PDFs, on up to \d+ report domains/
  );
  for (const look of LOOKS) {
    assert.match(
      visibleText((await renderPublic("/pricing", ON, look)).html),
      /Custom report domains/,
      look.headers.cookie
    );
  }
  const white = visibleText((await renderPublic("/docs/agency-white-label", ON)).html);
  assert.match(white, /Use your own report domain/);
  assert.doesNotMatch(visibleText((await renderPublic("/docs/report-domains", ON)).html), /switched on yet/);
});
