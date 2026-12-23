import assert from "node:assert/strict";
import test from "node:test";

import { redirects } from "../shared/free-tools/generators.js";

const PLATFORMS = ["apache", "nginx", "netlify", "vercel", "nextjs"];

const BAD_LINES = [
  { line: '"><img src=x', marker: '"><img' },
  { line: "relative-qq1 /new-page", marker: "relative-qq1" },
  { line: "/missing-qq2", marker: "/missing-qq2" },
  { line: "/semi /x;qq3", marker: "/x;qq3" },
  { line: "/brace /x}qq4", marker: "/x}qq4" },
  { line: "/script javascript:qq5", marker: "javascript:qq5" },
  { line: "/self-qq6 /self-qq6", marker: "/self-qq6" }
];

const run = (platform, rules) => redirects({ platform, rules, status: "301" });
const errorText = (output) =>
  output.notes
    .filter((note) => note.level === "error")
    .map((note) => note.text)
    .join("\n");

for (const platform of PLATFORMS) {
  test(`the ${platform} redirect file leaves out each line it flags as invalid and still names it in a note`, () => {
    for (const { line, marker } of BAD_LINES) {
      const output = run(platform, `/keep /kept-target\n${line}`);
      assert.ok(output.code.includes("/kept-target"), `${line}: good rule kept`);
      assert.ok(!output.code.includes(marker), `${line}: bad rule left out of\n${output.code}`);
      assert.ok(errorText(output).includes(marker), `${line}: named in an error note`);
      assert.ok(
        output.notes.some((note) => /Left out 1 line/.test(note.text)),
        `${line}: left-out note`
      );
    }
  });

  test(`the ${platform} redirect file keeps only the first rule for a path redirected twice`, () => {
    const output = run(platform, "/old /first\n/old /second");
    assert.ok(output.code.includes("/first"));
    assert.ok(!output.code.includes("/second"));
    assert.match(errorText(output), /\/old is redirected twice/);
  });
}

test("valid redirect lines, including absolute https destinations and query sources, are all written", () => {
  const output = run("apache", "/a /b\n/old?id=7 https://new.example/x\nhttps://site.example/c /d 302");
  assert.equal(errorText(output), "");
  assert.ok(!output.notes.some((note) => /Left out/.test(note.text)));
  assert.match(output.code, /RewriteRule \^a\$ \/b \[R=301,L\]/);
  assert.match(output.code, /RewriteCond %\{QUERY_STRING\} \^id=7\$\nRewriteRule \^old\$ https:\/\/new\.example\/x\? /);
  assert.match(output.code, /RewriteRule \^c\$ \/d \[R=302,L\]/);
});
