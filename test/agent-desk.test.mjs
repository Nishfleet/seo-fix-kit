import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { agentName, deskAnswer, deskIndex, deskSummary, nlwebResponse, searchDesk } from "../shared/agent-desk.js";
import { agentToolQualityCheck, collectAgentTools } from "../shared/agent-tool-quality.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@cafe.example";
const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");

const page = (path, title, bodyText, schema = []) => ({
  url: `https://cafe.example${path}`,
  status: 200,
  static: {
    title,
    description: "",
    bodyText,
    schemaJson: schema.map((item) => JSON.stringify(item)),
    schemaTypes: schema.map((item) => item["@type"])
  }
});

const REPORT = {
  url: "https://cafe.example/",
  pages: [
    page("/", "Northglen Cafe | Coffee and brunch", "Northglen Cafe serves coffee and brunch in Leeds.", [
      {
        "@type": "Restaurant",
        name: "Northglen Cafe",
        telephone: "+44 113 555 0100",
        openingHours: "Mo-Su 08:00-17:00",
        address: { streetAddress: "1 Mill Lane", addressLocality: "Leeds" }
      }
    ]),
    page(
      "/menu",
      "Menu",
      "Our brunch menu has vegan pancakes and gluten-free bread. Oat milk is free with any coffee."
    ),
    page(
      "/bookings",
      "Book a table",
      "Book a table for up to 8 people. Free cancellation up to 2 hours before your booking."
    )
  ]
};

test("the desk answers from the site's own pages and says so when nothing answers", () => {
  const index = deskIndex(REPORT);
  assert.equal(index.site.name, "Northglen Cafe");
  assert.equal(index.facts.telephone, "+44 113 555 0100");
  assert.equal(index.facts.address, "1 Mill Lane, Leeds");
  assert.equal(searchDesk(index, "Do you have vegan pancakes?")[0].url, "https://cafe.example/menu");
  const cancel = deskAnswer(index, "can I cancel my booking");
  assert.equal(cancel.answered, true);
  assert.match(cancel.text, /Free cancellation up to 2 hours/);
  assert.match(deskAnswer(index, "what time do you open").text, /Opening hours: Mo-Su 08:00-17:00/);
  const none = deskAnswer(index, "parking for lorries");
  assert.equal(none.answered, false);
  assert.match(none.text, /no page that answers/);
  const nlweb = nlwebResponse(index, "vegan", "q1");
  assert.equal(nlweb.results[0].schema_object["@type"], "WebPage");
  assert.equal(agentName(new Headers({ "user-agent": "Mozilla/5.0 ChatGPT-User/1.0" })), "ChatGPT");
  assert.equal(agentName({ "signature-agent": '"https://claude.ai"' }), "Claude");
  const summary = deskSummary([
    { agent: "ChatGPT", question: "Parking?", answered: 0 },
    { agent: "Claude", question: "parking?", answered: 0 },
    { agent: "Claude", question: "Vegan?", answered: 1 }
  ]);
  assert.deepEqual(summary.unanswered, [{ question: "Parking?", count: 2, agent: "ChatGPT" }]);
  assert.deepEqual(summary.agents[0], { agent: "Claude", count: 2 });
});

async function call(env, path, { method = "GET", body, session, headers = {} } = {}) {
  const init = { method, headers: { "cf-connecting-ip": "203.0.113.7", ...headers } };
  if (session) init.headers.cookie = `sfk_beta_session=${session}`;
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  const pending = [];
  const response = await app.fetch(new Request(`${ORIGIN}${path}`, init), env, {
    waitUntil: (promise) => pending.push(promise),
    passThroughOnException() {}
  });
  await Promise.all(pending);
  return response;
}

test("an owner turns the desk on, agents ask over /ask, A2A and MCP, and the owner sees what they asked", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const now = new Date().toISOString();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: sha256(token),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    last_seen_at: now,
    access_mode: "self-serve"
  });
  db.insert("audit_reports", {
    id: "cafe-report-0001",
    url: REPORT.url,
    origin: "https://cafe.example",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT),
    created_at: now,
    updated_at: now,
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "cafe.example"
  });
  const path = "/api/reports/cafe-report-0001/agent-desk";
  assert.equal((await call(env, path, { method: "POST", body: {}, session: token })).status, 402, "Pro only");
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: now,
    updated_at: now
  });
  assert.equal((await call(env, path, { method: "POST", body: {}, session: token })).status, 403, "verified only");
  db.insert("site_claims", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    host: "cafe.example",
    verification_token: "sfk-x",
    status: "verified",
    verification_method: "dns",
    created_at: now,
    updated_at: now,
    verified_at: now
  });
  const on = await (await call(env, path, { method: "POST", body: {}, session: token })).json();
  assert.equal(on.enabled, true);
  assert.equal(on.pages, 3);
  assert.match(on.cloudflareWorker, /agent-desk\/cafe\.example/);

  const desk = "/agent-desk/cafe.example";
  const ask = await call(env, `${desk}/ask?query=vegan%20pancakes`, { headers: { "user-agent": "PerplexityBot/1.0" } });
  assert.equal(ask.headers.get("access-control-allow-origin"), "*");
  assert.equal((await ask.json()).results[0].url, "https://cafe.example/menu");
  const card = await (await call(env, `${desk}/agent-card.json`)).json();
  assert.equal(card.url, `${ORIGIN}${desk}/a2a`);
  const a2a = await (
    await call(env, `${desk}/a2a`, {
      method: "POST",
      headers: { "user-agent": "Claude-User/1.0" },
      body: {
        jsonrpc: "2.0",
        id: 7,
        method: "message/send",
        params: { message: { role: "user", parts: [{ kind: "text", text: "Is there parking for lorries?" }] } }
      }
    })
  ).json();
  assert.equal(a2a.id, 7);
  assert.match(a2a.result.parts[0].text, /no page that answers/);
  const mcp = await call(env, `${desk}/mcp`, {
    method: "POST",
    headers: { accept: "application/json, text/event-stream", "user-agent": "ChatGPT-User/1.0" },
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "ask_site", arguments: { question: "Can I cancel my booking?" } }
    }
  });
  assert.match(await mcp.text(), /Free cancellation/);
  const serverCard = await call(env, `${desk}/mcp/server-card.json`);
  const graded = agentToolQualityCheck(
    collectAgentTools({
      files: {
        mcpServerCard: { ok: true, status: 200, contentType: "application/json", body: await serverCard.text() }
      }
    })
  );
  assert.equal(graded.total, 2);
  assert.deepEqual(graded.weak, [], "the desk's own tools pass our tool grade");

  const view = await (await call(env, path, { session: token })).json();
  assert.equal(view.summary.total, 3);
  assert.equal(view.summary.answered, 2);
  assert.deepEqual(view.summary.agents.map((row) => row.agent).sort(), ["ChatGPT", "Claude", "Perplexity"]);
  assert.equal(view.summary.unanswered[0].question, "Is there parking for lorries?");

  assert.equal((await call(env, "/agent-desk/other.example/ask?query=x")).status, 404);
  await call(env, path, { method: "DELETE", session: token });
  assert.equal((await call(env, `${desk}/ask?query=vegan`)).status, 404, "off means off");
});
