import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AGENT_DISCOVERY_FILES,
  addAgentReadinessRepairs,
  agentReadinessCheck,
  poppyManifest,
  summariseAgentProbes
} from "../shared/agent-readiness.js";

const served = (doc, url = "https://app.acme.com/.well-known/poppy.json") => ({
  ok: true,
  status: 200,
  url,
  contentType: "application/json",
  body: typeof doc === "string" ? doc : JSON.stringify(doc)
});

const good = {
  protocol_version: "1.0",
  organization: { domain: "app.acme.com", name: "Acme", logo_uri: "https://app.acme.com/logo.png" },
  auth: { issuer: "https://auth.acme.com" },
  agent: {
    protocols: [
      { type: "poppy", endpoint: "https://app.acme.com/poppy", description: "Orders and returns", access: "signed_in" }
    ]
  },
  apis: [{ type: "mcp", url: "https://app.acme.com/mcp", description: "Account tools" }]
};

test("the audit probes /.well-known/poppy.json and reads a valid Personal Agent Protocol file", () => {
  assert.ok(AGENT_DISCOVERY_FILES.some((file) => file.path === "/.well-known/poppy.json"));
  assert.deepEqual(poppyManifest(served(good)), {
    present: true,
    version: "1.0",
    domain: "app.acme.com",
    conversation: true,
    signedIn: true,
    mcp: true,
    openapi: false,
    web: false,
    issuer: "https://auth.acme.com",
    problems: []
  });
  assert.equal(poppyManifest(null).present, false);
  assert.equal(poppyManifest({ status: 404 }).present, false);
  assert.equal(poppyManifest(served("<html>app shell</html>")).present, false);
  assert.equal(poppyManifest(served(["not", "an", "object"])).present, false);
});

test("poppy.json problems that make personal agents refuse the file are listed", () => {
  const broken = poppyManifest(
    served(
      {
        protocol_version: "2.3",
        organization: { domain: "acme.com", logo_uri: "http://acme.com/logo.png" },
        agent: { protocols: [{ type: "poppy", endpoint: "http://app.acme.com/poppy" }] },
        apis: [{ type: "openapi", url: "/openapi.json" }]
      },
      "https://app.acme.com/.well-known/poppy.json?v=2"
    )
  );
  assert.deepEqual(broken.problems, [
    "protocol_version 2.3 isn't one personal agents support (1.0, 0.4 or 0.3)",
    "the file redirects away from /.well-known/poppy.json",
    "organization.domain acme.com doesn't match app.acme.com, the host serving the file",
    "organization.logo_uri isn't an https URL",
    "agent.protocols[0].endpoint isn't an https URL",
    "agent.protocols[0].description is missing (required from 1.0)",
    "apis[0].url isn't an https URL"
  ]);
  const draft = poppyManifest(
    served({
      protocol_version: "0.3",
      organization: { domain: "app.acme.com" },
      agent: { protocols: [{ type: "poppy", endpoint: "https://app.acme.com/poppy" }] }
    })
  );
  assert.deepEqual(draft.problems, [], "a description is only required from 1.0");
  assert.deepEqual(
    poppyManifest(served({ protocol_version: "1.0", organization: { domain: "app.acme.com" } })).problems,
    ["it lists none of agent, apis or web, so agents have nothing to use"]
  );
});

test("a valid poppy.json counts as an action layer for a SaaS site, and a broken one is a repair", () => {
  const page = {
    url: "https://app.acme.com/",
    status: 200,
    isHtml: true,
    static: { links: [{ href: "https://app.acme.com/docs" }, { href: "https://app.acme.com/pricing" }] }
  };
  const probe = (doc) =>
    agentReadinessCheck(
      {
        pages: [page],
        crawlerAccess: {
          agents: summariseAgentProbes({
            homeUrl: page.url,
            markdown: { ok: true, status: 200, contentType: "text/markdown", body: "# Acme" },
            files: { poppy: served(doc) }
          })
        }
      },
      { crawlerAccess: {}, discoveryFiles: { sitemapReady: true } }
    );
  const ready = probe(good);
  assert.equal(ready.kind, "saas");
  assert.equal(ready.level, 5);
  assert.ok(ready.present.includes("Personal Agent Protocol (Poppy)"));
  const issues = [];
  addAgentReadinessRepairs(probe({ ...good, protocol_version: "9" }), (item) => issues.push(item));
  const poppy = issues.find((item) => item.issueId === "agent-readiness-poppy");
  assert.ok(poppy);
  assert.match(poppy.proof, /protocol_version 9/);
  const clean = [];
  addAgentReadinessRepairs(ready, (item) => clean.push(item.issueId));
  assert.ok(!clean.includes("agent-readiness-poppy"));
});
