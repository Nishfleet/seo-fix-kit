import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { ALT_MAX_CHARS, draftAltChecks } from "../shared/draft-alt-checks.js";

test("draft alt checks flag missing, long, file-name, stuffed and repeated alt text, and leave decorative images alone", () => {
  const html = [
    '<img src="a.jpg">',
    '<img alt="">',
    `<img alt="${"a long description ".repeat(7)}">`,
    "<img alt='DSC 0042'>",
    '<img alt="pxl_20261201_093000.jpg">',
    '<img alt="crm, best crm, cheap crm, crm software">',
    '<img alt="Team using the CRM dashboard">',
    '<img alt="team using the crm dashboard">',
    '<img alt="Q&amp;A session">'
  ].join("");
  const result = draftAltChecks(html, "crm software");
  assert.equal(result.images, 9);
  assert.equal(result.decorative, 1);
  assert.equal(result.missing, 1);
  assert.equal(result.tooLong.length, 1);
  assert.deepEqual(result.fileNames, ["DSC 0042", "pxl_20261201_093000.jpg"]);
  assert.deepEqual(result.stuffed, ["crm, best crm, cheap crm, crm software"]);
  assert.deepEqual(result.duplicates, ["team using the crm dashboard"]);
  assert.equal(result.keywordInAlt, true);
  assert.equal(result.ok, false);
});

test("a clean draft passes, and with no images there is nothing to judge", () => {
  const clean = draftAltChecks('<p>Hi</p><img alt="Red trail shoe from the side"><img alt="">', "trail shoe");
  assert.equal(clean.ok, true);
  assert.equal(clean.keywordInAlt, true);
  assert.equal(draftAltChecks('<img alt="A dog">', "trail shoe").keywordInAlt, false);
  const empty = draftAltChecks("<p>No pictures</p>", "trail shoe");
  assert.deepEqual([empty.images, empty.keywordInAlt, empty.ok], [0, null, true]);
});

test("property: every image is counted once, and short plain-word alt text never fails", () => {
  fc.assert(
    fc.property(fc.array(fc.stringMatching(/^[A-Za-z]{3,10}( [A-Za-z]{3,10}){0,4}$/), { maxLength: 8 }), (alts) => {
      const unique = [...new Set(alts.map((alt) => alt.toLowerCase()))];
      const result = draftAltChecks(unique.map((alt) => `<img alt="${alt}">`).join(""), "");
      assert.equal(result.images, unique.length);
      assert.ok(unique.every((alt) => alt.length <= ALT_MAX_CHARS));
      assert.equal(result.ok, true);
    })
  );
});
