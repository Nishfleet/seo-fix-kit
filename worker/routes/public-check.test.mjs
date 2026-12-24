import assert from "node:assert/strict";
import test from "node:test";
import {} from "../../shared/audit-engine.js";
import {} from "../../shared/public-check/client.js";
import {} from "../../shared/public-check/check-handoff.js";
import { auditWhenBrowserFrees, runPublicCheck, validatePublicCheckUrl } from "./public-check.js";
test("public check URL validation rejects malformed and private targets", () => {
  assert.equal(validatePublicCheckUrl("").ok, false);
  assert.equal(validatePublicCheckUrl("not a url").ok, false);
  assert.equal(validatePublicCheckUrl("http://localhost:3000/").ok, false);
  assert.equal(validatePublicCheckUrl("http://10.0.0.5/").ok, false);
  assert.equal(validatePublicCheckUrl("http://127.0.0.1/").ok, false);
  assert.equal(validatePublicCheckUrl("http://[::1]/").ok, false);
  assert.equal(validatePublicCheckUrl("http://my-site.local/").ok, false);
  assert.equal(validatePublicCheckUrl("https://my-site.internal/").ok, false);
  assert.equal(validatePublicCheckUrl("ftp://example.com/").ok, false);
  assert.equal(validatePublicCheckUrl("ftp://example.com/file.pdf").ok, false);
  assert.equal(validatePublicCheckUrl("mailto:hello@example.com").ok, false);
  assert.equal(validatePublicCheckUrl("https://user:pass@example.com/").ok, false);

  const ok = validatePublicCheckUrl("example.com/about?q=1");
  assert.equal(ok.ok, true);
  assert.equal(ok.url, "https://example.com/about?q=1");

  const protocolRelative = validatePublicCheckUrl("//example.com/about");
  assert.equal(protocolRelative.ok, true);
  assert.equal(protocolRelative.url, "https://example.com/about");
});

test("the free check and live tools refuse a site on a non-standard port with a clear message", () => {
  assert.deepEqual(validatePublicCheckUrl("http://example.com:6379/"), {
    ok: false,
    error: "Use a website on a standard web port (80, 443, 8080 or 8443), not port 6379."
  });
  for (const url of [
    "example.com:8080/",
    "https://example.com:8443/",
    "http://example.com:80/",
    "https://example.com:443/"
  ])
    assert.equal(validatePublicCheckUrl(url).ok, true, url);
});

test("public check route returns 429 from an exhausted audit_usage bucket with zero audit-engine work", async () => {
  const sqlSeen = [];
  const exhaustedDb = {
    prepare(sql) {
      sqlSeen.push(sql);
      return {
        bind() {
          return {
            async run() {
              return { meta: { changes: 0 } };
            }
          };
        }
      };
    }
  };

  const engineBindingsRead = [];
  const engineBindingNames = [
    "BROWSER",
    "GOOGLE_PAGESPEED_API_KEY",
    "PAGESPEED_API_KEY",
    "SEOFIXKIT_PAGESPEED_DISABLED"
  ];
  const env = new Proxy(
    { WAITLIST_DB: exhaustedDb },
    {
      get(target, property) {
        if (engineBindingNames.includes(property)) engineBindingsRead.push(property);
        return target[property];
      }
    }
  );

  const request = new Request("https://seofixkit.com/api/public-check", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" },
    body: JSON.stringify({ url: "https://93.184.216.34/" })
  });

  const response = await runPublicCheck(request, env);
  assert.equal(response.status, 429, "an exhausted quota bucket must be rejected with HTTP 429");
  const payload = await response.json();
  assert.ok(payload.error, "rate-limit response carries visitor copy");
  assert.ok(
    typeof payload.resetAt === "string" && !Number.isNaN(Date.parse(payload.resetAt)),
    "rate-limit response carries the bucket reset time"
  );
  assert.ok(
    sqlSeen.some((sql) => sql.includes("INSERT INTO audit_usage") && sql.includes("ON CONFLICT(bucket)")),
    "the quota decision really went through the audit_usage table"
  );
  assert.deepEqual(engineBindingsRead, [], "the audit engine must never be constructed when the quota is exhausted");
});

test("a launch-day spike waits for a free browser before telling the visitor it is busy", async () => {
  const busy = () => Object.assign(new Error("busy"), { code: "BROWSER_BUSY" });
  let calls = 0;
  const report = await auditWhenBrowserFrees(async () => {
    calls += 1;
    if (calls < 3) throw busy();
    return { score: 90 };
  }, [1, 1]);
  assert.deepEqual(report, { score: 90 });
  assert.equal(calls, 3);

  calls = 0;
  await assert.rejects(
    auditWhenBrowserFrees(async () => {
      calls += 1;
      throw busy();
    }, [1, 1]),
    { code: "BROWSER_BUSY" }
  );
  assert.equal(calls, 3, "gives up after the last wait so the browser can retry on its own");

  calls = 0;
  await assert.rejects(
    auditWhenBrowserFrees(async () => {
      calls += 1;
      throw new Error("page timed out");
    }, [1, 1]),
    /page timed out/
  );
  assert.equal(calls, 1, "other errors are never retried");
});
