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
    "organization.name is missing",
    "organization.logo_uri isn't an https URL",
    "agent.protocols[0].endpoint isn't an https URL",
    "agent.protocols[0].description is missing (required from 1.0)",
    "apis[0].url isn't an https URL"
  ]);
  const draft = poppyManifest(
    served({
      protocol_version: "0.3",
      organization: { domain: "app.acme.com", name: "Acme" },
      supported_versions: { "1.0": "/.well-known/poppy-1.0.json" },
      agent: { protocols: [{ type: "poppy", endpoint: "https://app.acme.com/poppy" }] }
    })
  );
  assert.deepEqual(draft.problems, [], "a description is only required from 1.0");
  assert.deepEqual(
    poppyManifest(served({ protocol_version: "1.0", organization: { domain: "app.acme.com", name: "Acme" } })).problems,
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

test("poppy.json follows the 1.0 spec on versions, ports, endpoints and the issuer", () => {
  const draft = poppyManifest(
    served({
      protocol_version: "0.4",
      organization: { domain: "app.acme.com", name: "Acme" },
      supported_versions: { 0.3: "http://app.acme.com/old.json", "1.0": "https://cdn.other.com/poppy.json" },
      web: { browser_session_endpoint: "http://app.acme.com/session" },
      tasks: { endpoint: "ftp://app.acme.com/tasks" }
    })
  );
  assert.deepEqual(draft.problems, [
    'protocol_version 0.4 is a pre-1.0 draft that 1.0 agents won\'t read; move to 1.0 or map "1.0" in supported_versions to a 1.0 file',
    'supported_versions["0.3"] isn\'t an https URL on app.acme.com',
    'supported_versions["1.0"] isn\'t an https URL on app.acme.com',
    "web.browser_session_endpoint isn't an https URL",
    "tasks.endpoint isn't an https URL"
  ]);
  const port = (domain) =>
    poppyManifest(
      served(
        { ...good, organization: { ...good.organization, domain } },
        "https://app.acme.com:8443/.well-known/poppy.json"
      )
    ).problems;
  assert.deepEqual(port("app.acme.com"), [
    "organization.domain app.acme.com doesn't match app.acme.com:8443, the host serving the file"
  ]);
  assert.deepEqual(port("app.acme.com:8443"), []);
  const metadata = (body, status = 200) => ({ status, body: JSON.stringify(body) });
  assert.deepEqual(
    poppyManifest(
      served(good),
      metadata({ resource: "https://app.acme.com", authorization_servers: ["https://auth.acme.com"] })
    ).problems,
    []
  );
  assert.deepEqual(
    poppyManifest(served(good), metadata({ resource: "https://app.acme.com/", authorization_servers: [] })).problems,
    [
      "/.well-known/oauth-protected-resource resource must be exactly https://app.acme.com",
      "/.well-known/oauth-protected-resource authorization_servers doesn't list auth.issuer"
    ]
  );
  assert.deepEqual(poppyManifest(served(good), metadata({}, 404)).problems, [
    "auth.issuer is set, but /.well-known/oauth-protected-resource doesn't answer"
  ]);
  assert.deepEqual(
    poppyManifest(
      served({
        ...good,
        auth: { issuer: "https://auth.acme.com", disabled: true },
        extensions: { "mediated-sign-in": [{ version: "1" }] }
      })
    ).problems,
    [
      "auth.disabled is true, but agent.protocols offers signed_in access",
      "auth.disabled is true, but extensions offers mediated-sign-in"
    ]
  );
  assert.deepEqual(
    summariseAgentProbes({
      files: {
        poppy: served(good),
        poppyResource: metadata({ resource: "https://app.acme.com", authorization_servers: [] })
      }
    }).poppy.problems,
    ["/.well-known/oauth-protected-resource authorization_servers doesn't list auth.issuer"]
  );
});
