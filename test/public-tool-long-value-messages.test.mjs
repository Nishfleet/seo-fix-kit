import { test } from "node:test";
import assert from "node:assert/strict";
import { hreflang, redirects, robotsTest } from "../shared/free-tools/generators.js";

const LONG = "x".repeat(200);
const path = (name) => `/${name}-${LONG}`;

function assertShortened(result, expected) {
  const messages = result.notes.map((note) => note.text);
  for (const part of expected)
    assert.ok(
      messages.some((text) => text.includes(part)),
      `no message includes ${part}: ${messages.join("\n")}`
    );
  for (const text of messages) assert.doesNotMatch(text, /x{61}/);
}

test("the robots.txt tester shortens a long path and a long ignored line, and keeps the answer", () => {
  const result = robotsTest({ robots: `User-agent: *\nDisallow: /a\n${LONG}`, path: path("a") });
  assert.match(result.preview.headline, /^Blocked: Googlebot may not crawl \/a-x+…$/);
  assert.ok(result.preview.headline.length < 110);
  assertShortened(result, ["is not a robots.txt rule"]);
});

test("redirect loop, chain and duplicate messages shorten long paths and keep them whole in the file", () => {
  const loop = redirects({ rules: `${path("a")} ${path("b")}\n${path("b")} ${path("a")}\n${path("c")} ${path("a")}` });
  assertShortened(loop, ["Redirect loop: /a-", "leads into a redirect loop"]);
  const chain = redirects({ rules: `${path("a")} ${path("b")}\n${path("b")} ${path("c")}\n${path("a")} /other` });
  assertShortened(chain, ["Chain: /a-", "straight at /c-", "is redirected twice"]);
  assert.ok(chain.code.includes(path("c")));
  assertShortened(redirects({ rules: `${path("a")} ${path("a")}` }), ["redirects to itself"]);
});

test("redirect line errors shorten long values", () => {
  const rules = [
    path("a"),
    `${path("b")} /new more-${LONG}`,
    `old-${LONG} /new`,
    `/old new-${LONG}`,
    `${path("c")}* /new`,
    `https://example.com/ /new-${LONG}`,
    `htp://example.com/${LONG} /new`
  ].join("\n");
  assertShortened(redirects({ rules }), [
    "has no destination",
    "has extra text",
    "has no leading /",
    "or an https:// address",
    "uses a wildcard",
    "Did you mean https://example.com/"
  ]);
});

test("hreflang messages shorten long codes, addresses and lines", () => {
  const entries = [
    `${LONG} | https://example.com/`,
    `de | ${LONG}`,
    `${LONG} | page`,
    `en https://example.com/${LONG}`,
    `https://example.com/${LONG} | fr`,
    `https://example.com/${LONG} | nope nope`,
    `it | https://example.com/${LONG} extra`,
    `es | https://exmaple.con/${LONG}`
  ].join("\n");
  assertShortened(hreflang({ entries, xDefault: `https://example.com/${LONG} extra` }), [
    "is not a valid language code",
    "must be a full URL",
    "Put | between code and URL",
    "Put the language code first",
    "Add a language code",
    "has extra text after the URL"
  ]);
});
