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

const has = (output, level, pattern) => output.notes.some((note) => note.level === level && pattern.test(note.text));

test("a move to another domain that keeps the path is written, on every platform", () => {
  for (const platform of PLATFORMS) {
    const output = run(
      platform,
      "/shoes https://newshop.example/shoes\nhttps://old.example/g https://new.example/g 302"
    );
    assert.equal(errorText(output), "", platform);
    const words = new Set(output.code.split(/["'\s;,$]+/));
    assert.ok(words.has("https://newshop.example/shoes"), platform);
    assert.ok(words.has("https://new.example/g"), platform);
    assert.ok(has(output, "info", /put them on the old domain/), platform);
  }
  const sameHost = run("apache", "http://shop.example/a https://shop.example/a");
  assert.match(errorText(sameHost), /redirects to itself\. These rules match the path only/);
});

test("no rule that belongs to a loop, or leads into one, reaches the file, and each loop is reported once", () => {
  for (const platform of PLATFORMS) {
    const output = run(platform, "/a /b\n/b /c\n/c /a\n/x /x\n/z /a\n/keep /kept-target");
    const errors = errorText(output).split("\n");
    assert.deepEqual(
      errors.filter((text) => text.startsWith("Redirect loop")),
      ["Redirect loop: /a → /b → /c → /a. Those rules are left out."],
      platform
    );
    assert.ok(errors.includes("/x redirects to itself."), platform);
    assert.ok(errors.includes("/z leads into a redirect loop, so it is left out."), platform);
    assert.ok(has(output, "warn", /^Left out 5 lines/), platform);
    assert.doesNotMatch(output.code, /\/[abcxz]\b/, platform);
    assert.match(output.code, /kept-target/, platform);
    assert.equal(run(platform, "/a /b\n/b /a").unusable, true, platform);
  }
});

test("a source with a query string is written in each platform's own query syntax", () => {
  const rules = "/product.php?id=7&ref=a.b /trail-shoes";
  assert.equal(
    run("nginx", rules).code,
    'if ($request_uri = "/product.php?id=7&ref=a.b") { return 301 /trail-shoes; }'
  );
  assert.equal(run("netlify", rules).code, "/product.php  id=7  ref=a.b  /trail-shoes  301");
  assert.ok(has(run("netlify", rules), "warn", /Cloudflare Pages can't match them/));
  const expected = {
    source: "/product.php",
    has: [
      { type: "query", key: "id", value: "7" },
      { type: "query", key: "ref", value: "a\\.b" }
    ],
    destination: "/trail-shoes",
    statusCode: 301
  };
  assert.deepEqual(JSON.parse(run("vercel", rules).code).redirects, [expected]);
  assert.match(run("nextjs", rules).code, /"source": "\/product\.php",\s+"has": \[/);
  assert.ok(!run("nextjs", rules).code.includes("product.php?"));
  for (const platform of ["netlify", "vercel", "nextjs"]) {
    assert.match(errorText(run(platform, "/p?flag /x")), /can't be matched/, platform);
    assert.match(errorText(run(platform, "/p?id=7 /p")), /keeps the query string/, platform);
  }
  for (const platform of ["apache", "nginx"]) assert.equal(errorText(run(platform, "/p?id=7 /p")), "", platform);
});

test("query rules come before the plain rule for the same path", () => {
  for (const platform of PLATFORMS) {
    const { code } = run(platform, "/p /plain-target\n/p?id=7 /query-target");
    assert.ok(code.indexOf("query-target") < code.indexOf("plain-target"), platform);
  }
});

test("Vercel and Next.js get the chosen status code, not a permanent flag", () => {
  for (const platform of ["vercel", "nextjs"]) {
    const { code } = run(platform, "/a /b 301\n/c /d 302\n/e /f 307\n/g /h 308");
    assert.doesNotMatch(code, /permanent/);
    assert.deepEqual(
      [...code.matchAll(/"statusCode": (\d+)/g)].map((match) => match[1]),
      ["301", "302", "307", "308"]
    );
  }
});

test("encoded and non-ASCII addresses are written the way each server matches them", () => {
  const rules = "/café /menu%20new\n/two%20words /naïve";
  assert.equal(
    run("apache", rules).code,
    "RewriteEngine On\nRewriteRule ^café$ /menu\\%20new [R=301,L,NE]\nRewriteRule ^two\\x{20}words$ /na\\%C3\\%AFve [R=301,L,NE]"
  );
  assert.match(run("nginx", rules).code, /location = "\/two words" \{ return 301 \/na%C3%AFve\$is_args\$args; \}/);
  assert.match(run("vercel", rules).code, /"source": "\/caf%C3%A9"/);
  assert.match(run("nextjs", rules).code, /"source": "\/caf%C3%A9"/);
  assert.match(errorText(run("nginx", "/café /a\n/caf%C3%A9 /b")), /redirected twice/);
});

test("Vercel and Next.js destinations keep colons and brackets as literal characters", () => {
  for (const platform of ["vercel", "nextjs"]) {
    const { code } = run(platform, "/a https://wiki.example:8443/A_(b):c?q=d:e");
    assert.match(code, /"destination": "https:\/\/wiki\.example:8443\/A_%28b%29%3Ac\?q=d:e"/, platform);
  }
});

test("a trailing slash is not a different page on Netlify or Next.js, and Next.js ignores letter case", () => {
  for (const platform of ["netlify", "nextjs"]) {
    assert.match(errorText(run(platform, "/blog /blog/")), /redirects to itself/, platform);
    assert.equal(errorText(run(platform, "/old /new\n/old/ /new")), "", platform);
  }
  assert.equal(run("netlify", "/old /new\n/old/ /new").code.split("\n").length, 2);
  assert.equal(JSON.parse(run("vercel", "/blog /blog/").code).redirects.length, 1);
  assert.match(run("nextjs", "/old/ /new").code, /"source": "\/old"/);
  assert.match(errorText(run("nextjs", "/Shop /shop")), /redirects to itself/);
  assert.equal(errorText(run("apache", "/Shop /shop")), "");
});

test("wildcards, extra words and unknown status codes are flagged instead of written", () => {
  for (const platform of PLATFORMS) {
    for (const line of ["/blog/* /news", "/my page /new", "/a /b 303", "/a /b 301 now"]) {
      const output = run(platform, line);
      assert.equal(output.unusable, true, `${platform} ${line}`);
      assert.ok(errorText(output), `${platform} ${line}`);
    }
  }
  assert.match(errorText(run("netlify", "/u/:id /new")), /placeholder/);
});

test("comma separated lines split on the commas and a comma inside a path survives", () => {
  assert.equal(run("netlify", "/a,/b,302\n/c, /d\n/e,f /g").code, "/a  /b  302\n/c  /d  301\n/e,f  /g  301");
});

test("the nginx file keeps the visitor's query string on a plain rule", () => {
  assert.equal(run("nginx", "/a /b").code, "location = /a { return 301 /b$is_args$args; }");
  assert.equal(run("nginx", "/a /b?x=1").code, "location = /a { return 301 /b?x=1; }");
});

test("a loop made by the query string being carried from hop to hop is found", () => {
  for (const platform of PLATFORMS) {
    const output = run(platform, "/a?id=1 /b\n/b /a\n/keep /kept-target");
    const carried = platform !== "apache" && platform !== "nginx";
    assert.equal(/Redirect loop: \/a\?id=1 → \/b → \/a\?id=1/.test(errorText(output)), carried, platform);
    assert.match(output.code, /kept-target/, platform);
  }
});

test("a protocol-relative address is rejected as a source and as a destination", () => {
  for (const platform of PLATFORMS) {
    assert.equal(run(platform, "/a //a").unusable, true, platform);
    assert.equal(run(platform, "//a /b").unusable, true, platform);
  }
});
