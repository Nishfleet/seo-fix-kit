import assert from "node:assert/strict";
import test from "node:test";
import { cleanIntakeAnswers, intakeHtml, portalLoginHtml } from "../shared/agency-kit.js";
import { normalizeUrl } from "../shared/audit-basics.js";
import { normalizeEmail as fulfillmentEmail } from "../shared/fulfillment.js";
import { checkedPageUrl } from "../shared/public-check/check-handoff.js";
import { publicUrlError } from "../shared/public-check/url.js";
import { unquoted } from "../shared/quoted-value.js";
import { publicUrlStatus } from "../shared/url-safety.js";
import { matchHelpDocs } from "../src/lib/help-search.js";
import { normalizeEmail } from "../worker/lib/text.js";
import { email } from "../worker/lib/validation.js";
import { helpIndexHtml } from "../worker/routes/help.js";

test("quotes and angle brackets wrapped around a value are left off, and nothing inside it is", () => {
  for (const wrapped of ['"a.com"', "'a.com'", "“a.com”", "‘a.com’", "„a.com“", "«a.com»", "<a.com>", ' <"a.com"> '])
    assert.equal(unquoted(wrapped), "a.com", wrapped);
  for (const plain of ["a.com/?q='x'", '"john doe"@a.com', "a.com/o'brien", "<a.com", "a.com”"])
    assert.equal(unquoted(plain), plain);
});

test("every reader of a web address or email ignores the quotes around it", () => {
  assert.equal(publicUrlStatus("“agency.example”").url, "https://agency.example/");
  assert.equal(publicUrlStatus('<"client.example">').url, "https://client.example/");
  assert.equal(normalizeUrl("<https://example.com/a>"), "https://example.com/a");
  assert.equal(publicUrlError("“https://example.com/”"), "");
  assert.equal(checkedPageUrl("'https://example.com/'"), "https://example.com/");
  for (const read of [normalizeEmail, fulfillmentEmail, (value) => email().parse(value)])
    assert.equal(read("<Me@Agency.example>"), "me@agency.example");
  assert.equal(normalizeEmail("“me@agency.example”"), "me@agency.example");
  const intake = cleanIntakeAnswers({
    site: "“shop.example”",
    businessName: "Shop",
    contactEmail: "<me@shop.example>",
    competitors: '"rival.example", <other.example>'
  });
  assert.equal(intake.answers.site, "https://shop.example/");
  assert.equal(intake.answers.contactEmail, "me@shop.example");
  assert.deepEqual(intake.answers.competitors, ["https://rival.example/", "https://other.example/"]);
});

test("the client portal's email fields let the server read a quoted address, with or without JavaScript", () => {
  const branding = { agencyName: "North", brandColor: "" };
  const options = { branding, origin: "https://x.example", action: "/a", minutes: 15 };
  for (const html of [portalLoginHtml(options), intakeHtml(options)]) assert.doesNotMatch(html, /type="email"/);
});

test("help search treats straight and typographic apostrophes as the same", () => {
  const shown = (query) => helpIndexHtml("https://x.example", query).match(/id="help-count"[^>]*>([^<]*)</)[1];
  assert.match(shown("plan's"), /article/);
  assert.equal(shown("plan’s"), shown("plan's"));
  const entries = [{ title: "Your plan’s limits", path: "/docs/limits", words: "Bing's" }];
  assert.equal(matchHelpDocs("plan's", entries).length, 1);
  assert.equal(matchHelpDocs("bing’s", entries).length, 1);
});
