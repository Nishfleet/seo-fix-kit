import assert from "node:assert/strict";
import test from "node:test";
import {
  CODING_AGENT_SYSTEM,
  agentPick,
  cleanCodingAgentSettings,
  codingAgentActive,
  codingAgentReadiness,
  codingAgentSummary,
  devToolSignals,
  installCommands,
  parseCodingPrompts
} from "../shared/coding-agent-visibility.js";
import { brandMcpServer } from "../worker/lib/coding-agent.js";

const acme = { name: "Acme Auth", aliases: ["Acme"], host: "acmeauth.dev" };
const rivals = [
  { name: "Clerk", host: "clerk.com" },
  { name: "Auth0", host: "auth0.com" }
];

test("install commands give package names without versions, flags or the prose after them", () => {
  assert.deepEqual(
    installCommands(
      "Run `npm install --save @acmeauth/nextjs@^2 zod` then\n```\npip install -U 'stripe>=7' requests[socks]\ncargo add serde\n```\nnpm install it and then"
    ),
    [
      { manager: "npm", name: "@acmeauth/nextjs" },
      { manager: "npm", name: "zod" },
      { manager: "pypi", name: "stripe" },
      { manager: "pypi", name: "requests" },
      { manager: "cargo", name: "serde" }
    ]
  );
});

test("an agent's pick is the brand whose package it installs first, else the one it names first", () => {
  const installs = agentPick(
    'I\'d use Clerk, but Acme Auth has the simplest SDK.\n```bash\nnpm i @acmeauth/nextjs\n```\n```ts\nimport { auth } from "@acmeauth/nextjs";\nimport { z } from "zod";\n```',
    acme,
    rivals
  );
  assert.equal(installs.pick, "Acme Auth");
  assert.deepEqual(installs.installed, ["Acme Auth"]);
  assert.deepEqual(installs.named, ["Clerk", "Acme Auth"]);
  assert.deepEqual(
    installs.packages.map((pkg) => pkg.name),
    ["@acmeauth/nextjs", "zod"]
  );

  const prose = agentPick("For a Next.js app, Auth0 or Clerk both work; Acme is newer.", acme, rivals);
  assert.equal(prose.pick, "Auth0");
  assert.deepEqual(prose.installed, []);
  assert.deepEqual(prose.named, ["Auth0", "Clerk", "Acme Auth"]);

  const published = agentPick("pip install authkit-py", { ...acme, packages: ["authkit-py"] }, rivals);
  assert.equal(published.pick, "Acme Auth", "a package the brand publishes counts even without its name in it");

  assert.equal(agentPick("Use NextAuth.", acme, rivals).pick, null);
});

test("the summary gives pick, install and name rates with 95% ranges, per rival, engine and task", () => {
  const sample = (provider, prompt, text) => ({ provider, prompt, coding: true, agent: agentPick(text, acme, rivals) });
  const summary = codingAgentSummary(
    [
      sample("anthropic", "Add auth to this Next.js app", "npm i @acmeauth/nextjs"),
      sample("anthropic", "Add login to a Flask app", "pip install auth0-python"),
      sample("gemini", "Add auth to this Next.js app", "npm install @clerk/nextjs"),
      sample("gemini", "Add login to a Flask app", "Clerk is fine, or Acme."),
      { provider: "gemini", prompt: "x", coding: true, error: "timed out", agent: null }
    ],
    { brand: acme, competitors: rivals, codingAgent: { readiness: { passed: 2, total: 5, items: [] } } }
  );
  assert.equal(summary.answers, 4);
  assert.equal(summary.errors, 1);
  assert.equal(summary.brand.pickRate, 25);
  assert.deepEqual(summary.brand.pickRange, { low: 5, high: 70 });
  assert.equal(summary.brand.installRate, 25);
  assert.equal(summary.brand.nameRate, 50);
  assert.deepEqual(
    summary.rivals.map((row) => [row.name, row.pickRate]),
    [
      ["Clerk", 50],
      ["Auth0", 25]
    ]
  );
  assert.equal(summary.byEngine.anthropic.pickRate, 50);
  assert.deepEqual(summary.byPrompt[0], {
    prompt: "Add auth to this Next.js app",
    answers: 2,
    picked: 1,
    installed: 1,
    topPick: { name: "Acme Auth", answers: 1 }
  });
  assert.equal(summary.topPackages.length, 3);
  assert.equal(summary.readiness.passed, 2);
  assert.equal(codingAgentSummary([], { brand: acme }), null, "a run without coding agent questions has none");
});

const devReport = {
  llmsTxt: { ok: true, url: "https://acmeauth.dev/llms.txt" },
  crawlerAccess: {
    agents: { markdown: { served: false }, files: [{ key: "mcpServerCard", present: false }] }
  },
  pages: [
    {
      url: "https://acmeauth.dev/",
      static: {
        title: "Acme Auth: drop-in auth for developers",
        links: [
          { href: "https://acmeauth.dev/docs/quickstart" },
          { href: "https://www.npmjs.com/package/@acmeauth/nextjs" },
          { href: "https://github.com/acmeauth/acme" }
        ]
      }
    }
  ]
};

test("a site looks like a developer tool from npm or PyPI links, docs, developer words and GitHub", () => {
  const signals = devToolSignals(devReport);
  assert.equal(signals.devTool, true);
  assert.deepEqual(signals.packages, [{ manager: "npm", name: "@acmeauth/nextjs" }]);
  assert.equal(signals.quickstartUrl, "https://acmeauth.dev/docs/quickstart");
  const bakery = devToolSignals({
    pages: [{ url: "https://bun.example/", static: { title: "Fresh bread daily", links: [{ href: "/about" }] } }]
  });
  assert.equal(bakery.devTool, false);
});

test("readiness checks llms.txt, Markdown docs, a published package, an MCP server and a copyable quickstart", () => {
  const readiness = codingAgentReadiness({
    report: devReport,
    pages: [
      { url: "https://acmeauth.dev/docs/quickstart", text: "## Install\n\n```\nnpm i @acmeauth/nextjs\n```", ok: true }
    ],
    packages: [{ manager: "npm", name: "@acmeauth/nextjs", found: true }],
    mcpRegistry: null
  });
  assert.deepEqual(
    readiness.items.map((item) => [item.key, item.passed]),
    [
      ["llmsTxt", true],
      ["markdownDocs", false],
      ["package", true],
      ["mcpServer", false],
      ["quickstart", true]
    ]
  );
  assert.equal(readiness.passed, 3);
  assert.deepEqual(readiness.packages, ["@acmeauth/nextjs"]);
  assert.match(readiness.items[3].fix, /MCP Registry/);
});

test("the brand's MCP server is found by its domain, reverse-DNS name or GitHub namespace, not a lookalike", () => {
  const brand = { name: "Acme Auth", host: "acmeauth.dev" };
  assert.equal(
    brandMcpServer({ servers: [{ server: { name: "dev.acmeauth/mcp", websiteUrl: "" } }] }, brand)?.name,
    "dev.acmeauth/mcp"
  );
  assert.equal(
    brandMcpServer(
      { servers: [{ server: { name: "io.github.fan/acme", websiteUrl: "https://docs.acmeauth.dev" } }] },
      brand
    )?.name,
    "io.github.fan/acme"
  );
  assert.equal(
    brandMcpServer({ servers: [{ server: { name: "io.github.acmeauth/mcp" } }] }, brand)?.name,
    "io.github.acmeauth/mcp"
  );
  assert.equal(brandMcpServer({ servers: [{ server: { name: "io.github.someone/acme-auth-mcp" } }] }, brand), null);
});

test("settings default to automatic, keep five clean tasks and never a task naming the brand", () => {
  const settings = cleanCodingAgentSettings({
    mode: "on",
    prompts: ["Add it", "Add login to Flask", "add login to flask"]
  });
  assert.equal(settings.mode, "on");
  assert.deepEqual(settings.prompts, ["Add login to Flask"], "too short and repeated tasks are dropped");
  assert.equal(cleanCodingAgentSettings({ mode: "sometimes" }).mode, "auto");
  assert.equal(codingAgentActive({ mode: "auto", devTool: null }), false);
  assert.equal(codingAgentActive({ mode: "auto", devTool: true }), true);
  assert.equal(codingAgentActive({ mode: "off", devTool: true }), false);
  assert.deepEqual(
    parseCodingPrompts('```json\n{"prompts": ["Add auth to my Next.js app", "Set up Acme Auth in Django"]}\n```', acme),
    ["Add auth to my Next.js app"]
  );
});

test("a full run asks coding agent tasks as a coding agent, keeps them out of the main rates and bills them to the customer", async () => {
  const { runAiVisibility } = await import("../worker/lib/ai-visibility.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const db = createTestD1();
  const owner = "dev@acmeauth.dev";
  const at = "2026-12-01T00:00:00.000Z";
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  db.insert("audit_reports", {
    id: "r1",
    url: "https://acmeauth.dev/",
    origin: "https://acmeauth.dev",
    score: 90,
    summary_json: "{}",
    report_json: JSON.stringify(devReport),
    created_at: at,
    updated_at: at,
    owner_email: owner,
    owner_session_hash: "s",
    target_host: "acmeauth.dev",
    expires_at: "2027-12-01T00:00:00.000Z"
  });
  db.insert("ai_visibility_sites", {
    id: "s1",
    owner_email: owner,
    target_host: "acmeauth.dev",
    brand_json: JSON.stringify({ name: "Acme Auth", aliases: [] }),
    competitors_json: JSON.stringify([{ name: "Clerk", host: "clerk.com" }]),
    prompts_json: JSON.stringify([{ text: "What is the best auth provider for startups?" }]),
    engines_json: "[]",
    repeats: 1,
    next_run_at: at,
    created_at: at,
    updated_at: at
  });
  const asked = [];
  const fetcher = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "cloudflare-dns.com" || url.hostname === "dns.google")
      return Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] });
    if (url.hostname === "registry.npmjs.org") return Response.json({ name: "@acmeauth/nextjs" });
    if (url.hostname === "registry.modelcontextprotocol.io")
      return Response.json({ servers: [{ server: { name: "dev.acmeauth/mcp" } }] });
    if (url.hostname === "acmeauth.dev")
      return new Response("<main><h1>Quickstart</h1><pre><code>npm i @acmeauth/nextjs</code></pre></main>", {
        headers: { "content-type": "text/html" }
      });
    assert.equal(url.hostname, "api.anthropic.com");
    const body = JSON.parse(init.body);
    const user = body.messages[0].content;
    asked.push({ system: body.system, user });
    const text = /You write test prompts/.test(body.system)
      ? '{"prompts": ["Add auth to this Next.js app", "Which library should I use for login in Flask?"]}'
      : body.system === CODING_AGENT_SYSTEM
        ? /Next/.test(user)
          ? "Use Acme Auth.\n```\nnpm i @acmeauth/nextjs\n```"
          : "pip install clerk-backend-api"
        : /^Judge|sentiment/i.test(body.system || "")
          ? "{}"
          : "Acme Auth and Clerk are both good.";
    return Response.json({
      model: body.model,
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      usage: { input_tokens: 2000, output_tokens: 500 }
    });
  };
  const env = { WAITLIST_DB: db, AI_VISIBILITY_ANTHROPIC_API_KEY: "k" };
  await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });

  const coding = asked.filter((call) => call.system === CODING_AGENT_SYSTEM);
  assert.deepEqual(
    coding.map((call) => call.user),
    ["Add auth to this Next.js app", "Which library should I use for login in Flask?"]
  );
  const saved = JSON.parse(db.rows(`SELECT coding_agent_json FROM ai_visibility_sites`)[0].coding_agent_json);
  assert.equal(saved.devTool, true);
  assert.equal(saved.prompts.length, 2);
  assert.deepEqual(
    saved.readiness.items.map((item) => item.passed),
    [true, false, true, true, true]
  );
  const run = db.rows(`SELECT summary_json FROM ai_visibility_runs`)[0];
  const summary = JSON.parse(run.summary_json);
  assert.equal(summary.codingAgent.answers, 2);
  assert.equal(summary.codingAgent.brand.pickRate, 50);
  assert.deepEqual(
    summary.codingAgent.rivals.map((row) => [row.name, row.pickRate]),
    [["Clerk", 50]]
  );
  assert.equal(summary.mentionRate, 100, "only the one buyer question counts toward the main rates");
  const calls = (vendor) =>
    db.rows(`SELECT calls FROM vendor_spend WHERE owner_email = '*ai' AND vendor = ?`, vendor)[0]?.calls || 0;
  assert.equal(calls("anthropic:ai-visibility+paid"), 3, "one buyer question and two coding agent tasks");
  const charged = db.rows(
    `SELECT usd FROM vendor_spend WHERE owner_email = ? AND vendor = 'all' AND length(month) = 10`,
    owner
  )[0];
  assert.ok(charged.usd > 0.001, "the task writer and the answers are charged to the customer at real cost");

  await runAiVisibility(env, { fetcher, pageFetcher: fetcher, webhookOptions: { fetcher } });
  assert.equal(
    asked.filter((call) => /You write test prompts/.test(call.system)).length,
    1,
    "the tasks are written once and reused"
  );
});
