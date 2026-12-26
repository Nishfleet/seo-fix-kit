import assert from "node:assert/strict";
import test from "node:test";
import {
  apiOperations,
  apiReferenceHtml,
  commonErrors,
  exampleJson,
  requestOf,
  responseExample,
  schemaExample
} from "../worker/routes/api-reference.js";
import { LANGUAGES, requestFromCurl, requestSnippet } from "../shared/api-reference/snippets.js";

const ORIGIN = "https://seofixkit.com";
const operation = (id) => apiOperations().find((item) => item.operationId === id);

test("every operation's curl example reads back as the same request, so the other languages match it", () => {
  for (const item of apiOperations()) {
    const request = requestOf(item, ORIGIN);
    const curl = requestSnippet("curl", request);
    assert.deepEqual(requestFromCurl(curl, { text: request.text }), request, item.operationId);
    const javascript = requestSnippet("javascript", request);
    const python = requestSnippet("python", request);
    assert.ok(javascript.includes(`fetch("${request.url}"`), item.operationId);
    assert.ok(python.includes(`requests.${request.method}(\n    "${request.url}",`), item.operationId);
    assert.equal(javascript.includes(`method: "${request.method.toUpperCase()}"`), request.method !== "get");
    assert.equal(javascript.includes("JSON.stringify("), request.body !== undefined, item.operationId);
    assert.equal(python.includes("json="), request.body !== undefined, item.operationId);
  }
  assert.deepEqual(
    LANGUAGES.map(({ id }) => id),
    ["curl", "javascript", "python"]
  );
});

test("request snippets send the key from the environment and turn the JSON body into each language's own literals", () => {
  const request = {
    method: "post",
    url: "https://seofixkit.com/v1/things",
    body: { name: "it's", on: true, off: false, none: null, list: [1, { a: "b" }] }
  };
  const curl = requestSnippet("curl", request);
  assert.match(curl, /^curl -X POST "https:\/\/seofixkit\.com\/v1\/things" \\$/m);
  assert.match(curl, /-H "Authorization: Bearer \$SEOFIXKIT_KEY"/);
  const [, data] = curl.split("\n  -d ");
  assert.deepEqual(data.split("\n").slice(0, 4), [
    `'{`,
    `    "name": "it'\\''s",`,
    `    "on": true,`,
    `    "off": false,`
  ]);
  assert.deepEqual(requestFromCurl(curl).body, request.body);
  assert.equal(
    requestSnippet("javascript", request),
    [
      'const response = await fetch("https://seofixkit.com/v1/things", {',
      '  method: "POST",',
      "  headers: {",
      "    Authorization: `Bearer ${process.env.SEOFIXKIT_KEY}`,",
      '    "content-type": "application/json"',
      "  },",
      "  body: JSON.stringify({",
      '    "name": "it\'s",',
      '    "on": true,',
      '    "off": false,',
      '    "none": null,',
      '    "list": [',
      "      1,",
      "      {",
      '        "a": "b"',
      "      }",
      "    ]",
      "  })",
      "});",
      "const data = await response.json();"
    ].join("\n")
  );
  const python = requestSnippet("python", request);
  assert.match(python, /^import os\nimport requests\n\nresponse = requests\.post\(/);
  assert.match(python, /headers=\{"Authorization": f"Bearer \{os\.environ\['SEOFIXKIT_KEY'\]\}"\},/);
  assert.match(python, /"on": True,\n {8}"off": False,\n {8}"none": None,/);
  assert.match(python, /\n {4}\},\n\)\nresponse\.raise_for_status\(\)\ndata = response\.json\(\)$/);
  const text = requestSnippet("python", { method: "get", url: "https://x.test/a", text: true });
  assert.ok(text.endsWith("data = response.text"));
  assert.ok(
    requestSnippet("javascript", { method: "get", url: "https://x.test/a", text: true }).endsWith("response.text();")
  );
  assert.throws(() => requestSnippet("ruby", request), /Unknown language/);
});

test("the response example is the spec's own sample when it has one, and a placeholder shape when it does not", () => {
  const tagRules = operation("getTagRules");
  const sample = tagRules.responses["200"].content["application/json"].example;
  assert.deepEqual(responseExample(tagRules), { status: "200", example: sample });

  const report = responseExample(operation("getAuditReport"));
  assert.equal(report.example.ok, true);
  assert.equal(report.example.report.id, "string");
  assert.equal(report.example.report.score, 0);
  assert.equal("teaser" in report.example, false, "optional teaser fields stay out of the full-report example");

  assert.equal(responseExample(operation("listAgencyClients")), null, "a schema with no fields gets no example");
  assert.equal(
    apiOperations().every((item) => {
      const found = responseExample(item);
      return found === null || /^2/.test(found.status);
    }),
    true
  );
});

test("placeholder examples come from the schema alone and never make up realistic values", () => {
  assert.deepEqual(
    schemaExample({
      type: "object",
      properties: {
        name: { type: "string" },
        site: { type: "string", format: "uri" },
        count: { type: "integer" },
        share: { type: ["number", "null"] },
        live: { type: "boolean" },
        kind: { type: "string", enum: ["page", "site"] },
        fixed: { const: "v1" },
        tags: { type: "array", items: { type: "string" } },
        blank: { type: "object" },
        either: { oneOf: [{ type: "null" }, { type: "integer" }] }
      }
    }),
    {
      name: "string",
      site: "uri",
      count: 0,
      share: 0,
      live: true,
      kind: "page",
      fixed: "v1",
      tags: ["string"],
      blank: {},
      either: 0
    }
  );
  const node = { type: "object", properties: { child: { $ref: "#/components/schemas/Node" } } };
  assert.doesNotThrow(() => schemaExample(node));
  assert.equal(schemaExample(undefined), undefined);
});

test("example JSON keeps short values on one line and still parses back to the same data", () => {
  const value = { ok: true, site: "string", rules: [{ id: 0, tag: "string", match: "url", keywords: 0 }], none: [] };
  const text = exampleJson(value);
  assert.deepEqual(JSON.parse(text), value);
  assert.equal(text.split("\n")[1], '  "ok": true,');
  assert.equal(exampleJson({ ok: true }), '{"ok": true}');
  assert.equal(exampleJson({ text: "a:b, c" }), '{"text": "a:b, c"}');
});

test("the API reference shows each request and response as copyable code in folds, and lists shared errors once", () => {
  const html = apiReferenceHtml(ORIGIN);
  const operations = apiOperations();
  const pres = html.match(/<pre class="api-code"/g).length;
  const wrapped = html.match(/<div class="code-wrap"[^>]*><pre class="api-code"/g).length;
  assert.equal(wrapped, pres, "every code block sits in a copy wrapper");
  assert.equal((html.match(/<div class="code-wrap" data-request/g) || []).length, operations.length);
  const examples = operations.filter((item) => responseExample(item)).length;
  assert.ok(examples > operations.length / 2, `${examples} of ${operations.length} operations show a response`);
  assert.equal((html.match(/<summary>Response <code>2\d\d<\/code><\/summary>/g) || []).length, examples);
  assert.equal(
    (html.match(/<details class="api-fold" open><summary>Parameters \(\d+\)<\/summary><table/g) || []).length,
    (html.match(/<table class="api-params">/g) || []).length
  );
  assert.doesNotMatch(html, /style="/);

  const common = commonErrors(operations);
  const unauthorized = common.get("401-Unauthorized");
  assert.equal(unauthorized.everywhere, true);
  assert.equal((html.match(/id="err-401"/g) || []).length, 1);
  assert.equal(
    (html.match(/href="#err-401"/g) || []).length,
    0,
    "an error every endpoint shares is not repeated on each"
  );
  assert.equal((html.match(/The API key is missing, invalid or revoked\./g) || []).length, 1);
  for (const { anchor } of common.values()) assert.match(html, new RegExp(`id="${anchor}"`));
  assert.match(html, /<script type="module" src="\/api-reference\.js"><\/script>/);
});

test("every documented parameter has a description that says what it does rather than listing values, none ends in a stray bar, and object parameters list their fields", () => {
  const html = apiReferenceHtml(ORIGIN, { newLook: true });
  const plain = (value = "") =>
    value
      .split("<")
      .map((part, index) => (index === 0 ? part : part.slice(part.indexOf(">") + 1)))
      .join("")
      .trim();
  const bareList = (value) => /^[\w.-]+(?:,\s*[\w.-]+)+\.?$/.test(value) || /^must be true\.?$/i.test(value);
  const fieldsOf = (article, name) =>
    [
      ...article.matchAll(
        new RegExp(
          `<code class="api-param-name">${name}</code>[\\s\\S]*?<ul class="api-param-children">([\\s\\S]*?)</ul></li>`,
          "g"
        )
      )
    ].map(([, list]) =>
      [...list.matchAll(/<code class="api-param-name">([^<]*)<\/code>/g)].map(([, field]) => field)
    )[0] ?? [];
  const missing = [];
  const stray = [];
  const bare = [];
  const unlisted = [];
  let total = 0;
  let objects = 0;
  for (const article of html.split('<article class="api-op" id="').slice(1)) {
    const id = article.slice(0, article.indexOf('"'));
    const top = article.replace(/<ul class="api-param-children">[\s\S]*?<\/ul>/g, "");
    const rows = top.matchAll(
      /<li><p class="api-param-head"><code class="api-param-name">([^<]*)<\/code>[\s\S]*?<\/p>(?:<p class="api-param-text">([\s\S]*?)<\/p>)?<\/li>/g
    );
    for (const [, name, text] of rows) {
      total += 1;
      if (!plain(text)) missing.push(`${id} ${name}`);
      else if (/\|\s*\.?$/.test(plain(text))) stray.push(`${id} ${name}`);
      else if (bareList(plain(text))) bare.push(`${id} ${name}: ${plain(text)}`);
    }
    const item = operation(id);
    const body = item.requestBody?.content?.["application/json"]?.schema;
    const fields = Object.entries(body?.properties || {}).map(([name, schema]) => [name, schema]);
    for (const [name, schema] of [
      ...item.parameters.map((parameter) => [parameter.name, parameter.schema]),
      ...fields
    ]) {
      const shape = schema?.properties
        ? schema
        : schema?.items?.properties
          ? schema.items
          : schema?.oneOf?.find((option) => option.properties || option.items?.properties);
      const properties = shape?.properties || shape?.items?.properties;
      if (!properties) continue;
      objects += 1;
      const expected = Object.keys(properties);
      if (fieldsOf(article, name).join() !== expected.join()) unlisted.push(`${id} ${name}`);
    }
  }
  assert.ok(total > 500, `${total} parameters found`);
  assert.ok(objects >= 10, `${objects} object parameters found`);
  assert.deepEqual(missing, []);
  assert.deepEqual(stray, []);
  assert.deepEqual(bare, []);
  assert.deepEqual(unlisted, []);
  const legacy = apiReferenceHtml(ORIGIN);
  const cells = [...legacy.matchAll(/<tr><th><code>[^<]*<\/code><\/th><td>[^<]*<\/td><td>([\s\S]*?)<\/td><\/tr>/g)];
  assert.equal(cells.length, total);
  assert.deepEqual(
    cells.filter(([, text]) => !plain(text)),
    []
  );
  assert.deepEqual(
    cells.filter(([, text]) => bareList(plain(text))),
    []
  );
  const crawl = cells.find(([cell]) => cell.includes("<code>crawl_settings</code>"));
  assert.ok(crawl, "createAudit lists crawl_settings");
  assert.match(crawl[1], /<ul class="api-param-children"><li><code>include<\/code>/);
});
