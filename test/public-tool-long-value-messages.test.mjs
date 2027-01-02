import { test } from "node:test";
import assert from "node:assert/strict";
import { hreflang, keywordDensity, robotsTest } from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";
import { renderOutput } from "../shared/free-tools/render.js";

const LONG = "x".repeat(200);
const path = (name) => `/${name}-${LONG}`;
const path60 = (value) => `${value.slice(0, 29)}…${value.slice(-30)}`;

function assertShortened(result, expected, copyable = []) {
  const messages = result.notes.map((note) => note.text);
  for (const part of expected)
    assert.ok(
      messages.some((text) => text.includes(part)),
      `no message includes ${part}: ${messages.join("\n")}`
    );
  for (const text of messages)
    assert.doesNotMatch(
      copyable.reduce((rest, whole) => rest.replaceAll(whole, ""), text),
      /x{61}/
    );
}

test("the robots.txt tester shortens a long path and a long ignored line, and keeps the answer", () => {
  const result = robotsTest({ robots: `User-agent: *\nDisallow: /a\n${LONG}`, path: path("a") });
  assert.match(result.preview.headline, /^Blocked: Googlebot may not crawl \/a-x+…x+$/);
  assert.ok(result.preview.headline.length < 110);
  assertShortened(result, ["is not a robots.txt rule"]);
});

test("redirect loop, chain and duplicate messages shorten long paths and keep them whole in the file", () => {
  const loop = redirects({ rules: `${path("a")} ${path("b")}\n${path("b")} ${path("a")}\n${path("c")} ${path("a")}` });
  assertShortened(loop, ["Redirect loop: /a-", "leads into a redirect loop"]);
  const chain = redirects({ rules: `${path("a")} ${path("b")}\n${path("b")} ${path("c")}\n${path("a")} /other` });
  assertShortened(chain, ["Chain: /a-", `straight at ${path("c")}.`, "is redirected twice"], [path("c")]);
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
  const advised = [`Write /old-${LONG}.`, `Did you mean https://example.com/${LONG}?`];
  assertShortened(
    redirects({ rules }),
    ["has no destination", "has extra text", "or an https:// address", "uses a wildcard", ...advised],
    advised
  );
});

test("hreflang messages shorten long codes, addresses and lines", () => {
  const entries = [
    `de | ${LONG}`,
    `en https://example.com/${LONG}`,
    `https://example.com/${LONG} | fr`,
    `https://example.com/${LONG} | nope nope`,
    `it | https://example.com/${LONG} extra`,
    `es | https://exmaple.con/${LONG}`
  ].join("\n");
  const advised = [
    `Put | between code and URL: en | https://example.com/${LONG}`,
    `Put the language code first: fr | https://example.com/${LONG}`
  ];
  assertShortened(
    hreflang({ entries, xDefault: `https://example.com/${LONG} extra` }),
    ["must be a full URL", "Add a language code", "has extra text after the URL", ...advised],
    advised
  );
});

test("a very long hreflang code is shortened on screen and held whole in its title", () => {
  const html = renderOutput(hreflang({ entries: `${LONG} | https://example.com/` }));
  assert.ok(html.includes(`<span class="note-clip" title="${LONG}">${path60(LONG)}</span>” is not a valid`));
});

const SHOP = "https://www.shop.example/collections/summer-outdoor-furniture-and-garden-accessories/products";
const texts = (rules) => redirects({ rules }).notes.map((note) => note.text);

test("a redirect chain keeps both ends of each path and gives the target to use in full", () => {
  const messages = texts(`${SHOP}/teak-chair ${SHOP}/oak-chair\n${SHOP}/oak-chair ${SHOP}/pine-chair`);
  const chain = messages.find((text) => text.startsWith("Chain: "));
  const [list, advice] = chain.slice("Chain: ".length).split(". Point ");
  const steps = list.split(" → ");
  assert.equal(new Set(steps).size, 3, chain);
  assert.match(steps[0], /^\/collections\/.+….+\/teak-chair$/);
  assert.match(steps[1], /^\/collections\/.+….+\/oak-chair$/);
  assert.equal(advice, `${steps[0]} straight at ${SHOP}/pine-chair.`);
});

test("redirect loops and chains never read as identical paths when they differ only in the middle", () => {
  const [a, b, c] = ["teak", "oak", "pine"].map((wood) => `/${"x".repeat(60)}/${wood}/${"y".repeat(60)}`);
  assert.ok(texts(`${a} ${b}\n${b} ${a}`).includes(`Redirect loop: ${a} → ${b} → ${a}. Those rules are left out.`));
  assert.ok(texts(`${a} ${b}\n${b} ${c}`).includes(`Chain: ${a} → ${b} → ${c}. Point ${path60(a)} straight at ${c}.`));
});

test("a shortened path keeps its end, so a sentence's full stop never follows an ellipsis", () => {
  const messages = [
    ...texts(`${path("a")} ${path("b")}\n${path("b")} ${path("a")}`),
    ...texts(`${path("a")} ${path("a")}`)
  ];
  assert.ok(messages.some((text) => text.startsWith("Redirect loop: ")));
  for (const text of messages) assert.doesNotMatch(text, /…\./);
});

test("a long quoted value on screen keeps both ends and holds the whole value in its title", () => {
  const value = `${SHOP}/teak-chair`;
  const html = renderOutput({ notes: [{ level: "error", text: `“${value}” has two addresses on one line.` }] });
  const [, title, shown] = html.match(/<span class="note-clip" title="([^"]*)">([^<]*)<\/span>/);
  assert.equal(title, value);
  assert.match(shown, /^https:\/\/www\.shop\.example\/.+….+\/teak-chair$/);
});

const shownText = (html) => html.replace(/<[^>]*>/g, " ");

test("the keyword density tables shorten a very long word and hold it whole in its title", () => {
  const word = "x".repeat(3000);
  const html = renderOutput(keywordDensity({ text: `${word} ${word} shoes` }));
  assert.doesNotMatch(shownText(html), /x{61}/);
  assert.match(html, new RegExp(`<th scope="row"><span class="note-clip" title="${word}">x{29}…x{30}</span></th>`));
});

test("a verdict's details shorten a very long address and leave an ordinary long one whole", () => {
  const verdict = (value) =>
    renderOutput({
      notes: [],
      preview: { kind: "verdict", ok: true, headline: "Indexable", details: [{ label: "Canonical", value }] }
    });
  const long = `https://example.com/${"x".repeat(3000)}`;
  const html = verdict(long);
  assert.ok(html.includes(`title="${long}"`));
  assert.doesNotMatch(shownText(html), /x{61}/);
  const ordinary = `https://example.com/${"x".repeat(200)}`;
  assert.ok(shownText(verdict(ordinary)).replace(/ /g, "").includes(ordinary));
});
