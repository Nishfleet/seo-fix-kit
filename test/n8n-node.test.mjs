import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";

const require = createRequire(import.meta.url);
const pkg = require("../integrations/n8n/package.json");
const { SeoFixKit, SeoFixKitApi, SeoFixKitTrigger, EVENTS, verifySignature } = require("../integrations/n8n/index.js");

function fakeContext({ params = {}, answers = {}, staticData = {}, body = {}, headers = {}, rawBody } = {}) {
  const calls = [];
  let status = 200;
  return {
    calls,
    staticData,
    status: () => status,
    getInputData: () => [{ json: {} }],
    getNodeParameter: (name, _item, fallback) => (name in params ? params[name] : fallback),
    getNodeWebhookUrl: () => "https://n8n.example/webhook/abc",
    getWorkflowStaticData: () => staticData,
    getRequestObject: () => ({ rawBody }),
    getResponseObject: () => ({ status: (code) => ((status = code), { send: () => {} }) }),
    getBodyData: () => body,
    getHeaderData: () => headers,
    continueOnFail: () => false,
    helpers: {
      returnJsonArray: (rows) => rows.map((json) => ({ json })),
      httpRequestWithAuthentication(credential, options) {
        calls.push({ credential, ...options });
        return Promise.resolve(answers[`${options.method} ${options.url}`] || {});
      }
    }
  };
}

test("the package is a loadable n8n community node with its credential", () => {
  assert.ok(pkg.keywords.includes("n8n-community-node-package"));
  for (const file of [...pkg.n8n.credentials, ...pkg.n8n.nodes]) require(`../integrations/n8n/${file}`);
  const credential = new SeoFixKitApi();
  assert.equal(credential.authenticate.properties.headers.Authorization, "=Bearer {{$credentials.apiKey}}");
  assert.equal(credential.test.request.url, "/v1/projects");
  assert.deepEqual(new SeoFixKit().description.credentials, [{ name: "seoFixKitApi", required: true }]);
});

test("Start Audit and Find Latest Audit call the REST API", async () => {
  const node = new SeoFixKit();
  const start = fakeContext({
    params: { operation: "startAudit", url: "https://shop.example/", maxPages: 25 },
    answers: { "POST https://seofixkit.com/v1/audits": { audit_id: "a1", audit: { status: "queued" } } }
  });
  const [[started]] = await node.execute.call(start);
  assert.deepEqual(start.calls[0].body, { url: "https://shop.example/", maxPages: 25 });
  assert.equal(start.calls[0].credential, "seoFixKitApi");
  assert.deepEqual(started.json, { status: "queued", audit_id: "a1" });

  const find = fakeContext({
    params: { operation: "findLatestAudit", site: "https://www.Shop.example/pricing" },
    answers: {
      "GET https://seofixkit.com/v1/audits": {
        audits: [
          { audit_id: "x", target_host: "other.example" },
          { audit_id: "a1", target_host: "shop.example", report_id: "r1" }
        ]
      }
    }
  });
  const [[found]] = await node.execute.call(find);
  assert.equal(found.json.audit_id, "a1");
  assert.equal(found.json.report_link, "https://seofixkit.com/beta/reports/r1");
});

test("the trigger subscribes to the chosen events, keeps the secret and unsubscribes", async () => {
  const trigger = new SeoFixKitTrigger();
  assert.ok(EVENTS.some((event) => event.value === "page.critical_change"));
  const context = fakeContext({
    params: { events: ["audit.completed", "page.critical_change"] },
    answers: { "POST https://seofixkit.com/v1/webhooks": { webhook: { id: "w1" }, signingSecret: "s3cret" } }
  });
  assert.equal(await trigger.webhookMethods.default.checkExists.call(context), false);
  assert.equal(await trigger.webhookMethods.default.create.call(context), true);
  assert.deepEqual(context.calls[0].body, {
    url: "https://n8n.example/webhook/abc",
    events: ["audit.completed", "page.critical_change"]
  });
  assert.deepEqual(context.staticData, { webhookId: "w1", signingSecret: "s3cret" });
  assert.equal(await trigger.webhookMethods.default.delete.call(context), true);
  assert.equal(context.calls[1].method, "DELETE");
  assert.equal(context.calls[1].url, "https://seofixkit.com/v1/webhooks/w1");
  assert.deepEqual(context.staticData, {});
});

test("deliveries pass only with a fresh, valid signature", async () => {
  const body = { event: "audit.completed", data: { report: { id: "r9" } } };
  const raw = JSON.stringify(body);
  const t = String(Math.floor(Date.now() / 1000));
  const sign = (secret, stamp) => crypto.createHmac("sha256", secret).update(`${stamp}.${raw}`).digest("hex");
  const trigger = new SeoFixKitTrigger();

  const good = fakeContext({
    staticData: { signingSecret: "s3cret" },
    body,
    rawBody: Buffer.from(raw),
    headers: { "x-seofixkit-signature": `t=${t},v1=${sign("s3cret", t)}` }
  });
  const accepted = await trigger.webhook.call(good);
  assert.equal(accepted.workflowData[0][0].json.report_link, "https://seofixkit.com/beta/reports/r9");

  const forged = fakeContext({
    staticData: { signingSecret: "s3cret" },
    body,
    rawBody: Buffer.from(raw),
    headers: { "x-seofixkit-signature": `t=${t},v1=${sign("wrong", t)}` }
  });
  assert.deepEqual(await trigger.webhook.call(forged), { noWebhookResponse: true });
  assert.equal(forged.status(), 401);

  const old = String(Number(t) - 3600);
  assert.equal(verifySignature("s3cret", `t=${old},v1=${sign("s3cret", old)}`, raw), false);
});

test("the package meets n8n's verified-node rules and publishes with provenance from CI", () => {
  assert.equal(pkg.dependencies, undefined, "verified community nodes may not have runtime dependencies");
  assert.match(pkg.name, /^n8n-nodes-/);
  assert.equal(pkg.repository.directory, "integrations/n8n");
  assert.match(pkg.repository.url, /github\.com\/Nishfleet\/seo-fix-kit\.git$/);
  const workflow = readFileSync(new URL("../.github/workflows/publish-npm.yml", import.meta.url), "utf8");
  assert.match(workflow, /- n8n\n/);
  assert.match(workflow, /inputs\.package == 'n8n' && 'n8n'/);
  assert.match(workflow, /npm publish --provenance/);
});

test("Add to Do-Not-Contact sends a CRM unsubscribe to the shared list, like the Zapier action", async () => {
  const node = new SeoFixKit();
  const operations = node.description.properties.find((property) => property.name === "operation").options;
  assert.ok(operations.some((option) => option.value === "addToDoNotContact"));
  const context = fakeContext({
    params: { operation: "addToDoNotContact", entry: "editor@blog.example", reason: "opted_out", dncSite: "" },
    answers: { "POST https://seofixkit.com/v1/outreach/do-not-contact": { ok: true, added: 1, count: 12 } }
  });
  const [[result]] = await node.execute.call(context);
  assert.deepEqual(context.calls[0].body, { entries: "editor@blog.example", reason: "opted_out" });
  assert.deepEqual(result.json, { added: 1, count: 12 });
  const zapier = readFileSync(new URL("../integrations/zapier/app.js", import.meta.url), "utf8");
  assert.match(zapier, /path: "\/v1\/outreach\/do-not-contact"/);
});
