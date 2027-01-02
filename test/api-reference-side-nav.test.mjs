import assert from "node:assert/strict";
import test from "node:test";
import { apiOperations, apiReferenceHtml, apiSideNavHtml, splitDescription } from "../worker/routes/api-reference.js";

const ORIGIN = "https://seofixkit.com";
const preview = () => apiReferenceHtml(ORIGIN, { newLook: true });
const sideNav = (html) =>
  html.slice(html.indexOf('<nav class="side-nav side-api"'), html.indexOf("</nav>", html.indexOf("side-api")));
const articles = (html) => [...html.matchAll(/<article class="api-op" id="([^"]+)">([\s\S]*?)<\/article>/g)];

test("the preview's endpoint list names every operation once, under the group its section sits in", () => {
  const html = preview();
  const nav = sideNav(html);
  const linked = [
    ...nav
      .slice(nav.indexOf("<details data-filter-group"))
      .matchAll(/<li data-filter-item="[^"]*"><a href="#([^"]+)">/g)
  ].map((match) => match[1]);
  assert.deepEqual(
    [...linked].sort(),
    apiOperations()
      .map((operation) => operation.operationId)
      .sort()
  );
  const sections = new Map(
    [...html.matchAll(/<section class="band" id="([^"]+)">([\s\S]*?)<\/section>/g)].map(([, id, body]) => [
      id,
      articles(body).map((match) => match[1])
    ])
  );
  for (const group of nav.matchAll(/<details data-filter-group data-group="([^"]+)">([\s\S]*?)<\/details>/g)) {
    const [, slug, inner] = group;
    const ids = sections.get(slug) || [];
    assert.ok(ids.length > 0, slug);
    const listed = [...inner.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(listed, ids, slug);
    assert.match(inner, new RegExp(`<span class="side-count">${ids.length}</span>`), slug);
  }
});

test("endpoint groups start closed, carry a filter box, and each item can be found by its method and path", () => {
  const nav = apiSideNavHtml([
    {
      name: "Audits",
      slug: "tag-audits",
      operations: [{ operationId: "getAudit", method: "get", path: "/v1/audits/{id}", summary: "Read an <audit>" }]
    }
  ]);
  assert.match(nav, /^<nav class="side-nav side-api" aria-label="API sections">/);
  assert.match(nav, /<div class="list-filter"><input type="search" placeholder="Find an endpoint"/);
  assert.match(
    nav,
    /<details data-filter-group data-group="tag-audits"><summary>Audits<span class="side-count">1<\/span><\/summary>/
  );
  assert.doesNotMatch(nav, /<details[^>]* open/);
  assert.match(
    nav,
    /<li data-filter-item="get \/v1\/audits\/\{id\} seo\.getAudit\(…\) seo\.get_audit\(…\) , audit results, get results"><a href="#getAudit"><span>GET<\/span>Read an &lt;audit&gt;<\/a><\/li>/
  );
  assert.match(nav, /<a href="#start">Start here<\/a>.*<a href="#errors">Common errors<\/a>/);
});

test("every in-page link on the preview points at an element on the page", () => {
  const html = preview();
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
  const missing = [...html.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]).filter((id) => !ids.has(id));
  assert.deepEqual([...new Set(missing)], []);
});

test("in the preview each endpoint shows its heading and first sentence, its details in a closed fold, its request in an open fold and its response folded inside that", () => {
  const html = preview();
  const ops = articles(html);
  assert.equal(ops.length, apiOperations().length);
  for (const [, id, body] of ops) {
    assert.match(
      body,
      /^<h3>[\s\S]*?<\/h3><p><strong>[^<]+\.<\/strong>[\s\S]*?<\/p><details class="api-fold api-more"><summary>Details[^<]*<\/summary>/,
      id
    );
    const more = body.slice(body.indexOf('<details class="api-fold api-more">'), body.indexOf("</details>"));
    assert.match(more, /<p class="api-sdk">/, id);
    assert.doesNotMatch(more, /<pre/, id);
    const examples = body.slice(body.indexOf('<details class="api-fold api-examples" open>'));
    assert.match(
      examples,
      /^<details class="api-fold api-examples" open><summary>Examples?<\/summary><h4>Request<\/h4><div class="code-wrap" data-request/,
      id
    );
    const response = examples.match(/<details class="api-fold api-response">[\s\S]*?<\/details>/g) || [];
    assert.ok(response.length <= 1, id);
    if (response.length)
      assert.match(
        response[0],
        /^<details class="api-fold api-response"><summary><span>Response <code>\d{3}<\/code><\/span><\/summary><div class="code-wrap">/,
        id
      );
    assert.doesNotMatch(body, /<h4>Response/, id);
    assert.equal((body.match(/<details/g) || []).length, 2 + response.length, id);
  }
  assert.doesNotMatch(html, /class="api-nav"/);
});

test("the normal look keeps its open folds, section chips and no side list", () => {
  const html = apiReferenceHtml(ORIGIN);
  assert.doesNotMatch(html, /side-api|api-more|class="side-layout"/);
  assert.match(html, /<ul class="api-nav">/);
  assert.match(html, /<details class="api-fold" open><summary>Parameters \(\d+\)<\/summary>/);
});

test("a long description keeps its first sentence on show and the rest for the fold", () => {
  assert.deepEqual(splitDescription("Short and whole. Stays together."), ["Short and whole. Stays together.", ""]);
  const long = `Sends \`a. B\` along, e.g. Fred's way. ${"More words here. ".repeat(20)}`.trim();
  const [lead, rest] = splitDescription(long);
  assert.equal(lead, "Sends `a. B` along, e.g. Fred's way.");
  assert.equal(`${lead} ${rest}`, long);
  for (const operation of apiOperations()) {
    const [first, second] = splitDescription(operation.description);
    assert.equal(second ? `${first} ${second}` : first, operation.description, operation.operationId);
    assert.equal((first.match(/`/g) || []).length % 2, 0, operation.operationId);
  }
});
