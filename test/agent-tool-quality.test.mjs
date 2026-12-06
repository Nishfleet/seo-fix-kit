import assert from "node:assert/strict";
import test from "node:test";
import {
  addAgentToolQualityRepairs,
  agentHeadLinks,
  agentToolQualityCheck,
  collectAgentTools,
  gradeTool,
  openApiTools,
  serviceDescUrl,
  webmcpPageTools
} from "../shared/agent-tool-quality.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const ok = (body, contentType = "application/json") => ({
  ok: true,
  status: 200,
  contentType,
  body: typeof body === "string" ? body : JSON.stringify(body)
});

test("a full description passes all six parts and a bare one fails them", () => {
  const full = gradeTool({
    name: "search_products",
    description:
      "Search the store's products by keyword. Use this when the user wants to find something to buy. Returns up to 20 products with name, price and URL. Read-only. Example: running shoes.",
    params: [{ name: "q", description: "Words to search for" }]
  });
  assert.deepEqual(full, { score: 6, missing: [], smells: [] });
  const bare = gradeTool({ name: "run", description: "Run", params: [{ name: "x", description: "" }] });
  assert.equal(bare.score, 0);
  assert.deepEqual(bare.smells, ["description only repeats the name", "vague name"]);
});

test("tools are read from MCP cards, A2A skills, OpenAPI and WebMCP markup", () => {
  const files = {
    mcpServerCard: ok({
      tools: [
        { name: "get_quote", description: "Quote", inputSchema: { properties: { zip: {} } } },
        { name: "search", description: "Search the help centre" }
      ]
    }),
    agentCard: ok({
      skills: [{ id: "book", name: "Book a table", description: "Book a table.", examples: ["Table for 2 at 7"] }]
    }),
    apiCatalog: ok({ linkset: [{ anchor: "https://a.example/api", "service-desc": [{ href: "/openapi.json" }] }] })
  };
  assert.equal(serviceDescUrl(files.apiCatalog, "https://a.example"), "https://a.example/openapi.json");
  assert.equal(
    serviceDescUrl(
      ok({ linkset: [{ "service-desc": [{ href: "https://evil.example/x.json" }] }] }),
      "https://a.example"
    ),
    ""
  );
  const openapi = ok({
    paths: {
      "/orders/{id}": {
        parameters: [{ name: "id", description: "Order number from the receipt" }],
        get: {
          operationId: "getOrder",
          summary: "Get one order",
          responses: { 200: { description: "The order with its items" } }
        }
      }
    }
  });
  assert.equal(openApiTools(openapi)[0].name, "getOrder");
  const html =
    '<form toolname="search" tooldescription="Search"><input name="q"><button type="submit">Go</button></form>' +
    '<form toolname="book_visit" tooldescription="Book a visit. Use this when the user asks for an appointment. Returns a confirmation number. Only weekdays. Example: Tuesday 10am" toolautosubmit><input name="day" toolparamdescription="Day of the week, like Tuesday"></form>' +
    '<script>document.modelContext.registerTool({ name: "add_to_cart", description: "Add to cart", inputSchema: { type: "object", properties: { sku: { type: "string" } } }, execute() {} })</script>';
  const declared = webmcpPageTools(html);
  assert.deepEqual(
    declared.map((tool) => [tool.source, tool.name]),
    [
      ["WebMCP form", "search"],
      ["WebMCP form", "book_visit"],
      ["WebMCP script", "add_to_cart"]
    ]
  );
  assert.equal(declared[2].paramsDescribed, false);
  const pages = [{ url: "https://a.example/", static: { agent: { declaredTools: declared } } }];
  const tools = [...collectAgentTools({ files, openapi }), ...collectAgentTools({ pages })];
  assert.equal(tools.length, 7);
  const check = agentToolQualityCheck(tools, {
    llmsTxtOk: true,
    homeLinks: agentHeadLinks("<link rel=stylesheet href=/a.css>")
  });
  assert.equal(check.status, "needs_review");
  assert.equal(check.llmsV2.linked, false);
  assert.ok(check.weak.some((tool) => tool.name === "search"));
  assert.ok(!check.weak.some((tool) => tool.name === "book_visit"));
  const issues = [];
  addAgentToolQualityRepairs(check, (item) => issues.push(item));
  assert.deepEqual(
    issues.map((item) => item.issueId),
    ["agent-tool-descriptions", "agent-tool-duplicate-names", "llms-txt-v2-link"]
  );
  assert.match(issues[0].snippet, /Use this when/);
  const linked = agentToolQualityCheck([], {
    llmsTxtOk: true,
    homeLinks: agentHeadLinks('<link rel="describedby" href="/llms.txt">', "https://a.example/")
  });
  assert.deepEqual([linked.status, linked.llmsV2.linked], ["passed", true]);
  assert.equal(agentToolQualityCheck([], {}).status, "unknown");
});

test("our own MCP server card passes the test we sell", async () => {
  const response = await app.fetch(
    new Request("https://seofixkit.com/.well-known/mcp/server-card.json"),
    { WAITLIST_DB: createTestD1() },
    ctx
  );
  const tools = collectAgentTools({ files: { mcpServerCard: ok(await response.text()) } });
  assert.ok(tools.length >= 20, `only ${tools.length} tools`);
  const check = agentToolQualityCheck(tools);
  assert.deepEqual(
    check.tools
      .filter((tool) => tool.score < 5)
      .map((tool) => `${tool.name} ${tool.score}/6 missing ${tool.missing.join(",")}`),
    [],
    "every SEO Fix Kit MCP tool says what it does plus when to use it, its inputs, output, limits or an example"
  );
  assert.ok(check.average >= 5.8, `our tools average ${check.average}/6; add when-to-use, returns and an example`);
  assert.deepEqual(check.duplicates, []);
});
