import assert from "node:assert/strict";
import test from "node:test";
import { keyPageUrls } from "../shared/key-page-watch.js";
import { buildKeyPageEmail, runKeyPageWatch } from "../worker/lib/key-page-watch.js";
import { createTestD1 } from "./support/d1.mjs";

const HOUR = 3_600_000;
const iso = (ms) => new Date(ms).toISOString();

function seed(db, owner, offer, host) {
  db.insert("offer_entitlements", {
    id: `ent-${owner}`,
    owner_email: owner,
    offer_key: offer,
    status: "active",
    source: "dodo",
    created_at: iso(0),
    updated_at: iso(0)
  });
  db.insert("audit_schedules", {
    id: `sch-${owner}`,
    owner_email: owner,
    target_url: `https://${host}/`,
    target_host: host,
    next_run_at: iso(Date.now() + 7 * 24 * HOUR),
    created_at: iso(0),
    updated_at: iso(0)
  });
}

function site() {
  const state = { noindex: false, fails: 0, calls: 0 };
  const fetcher = async (url) => {
    state.calls += 1;
    if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /\n", { status: 200 });
    if (state.fails > 0) {
      state.fails -= 1;
      return new Response("busy", { status: 503, headers: { "content-type": "text/html" } });
    }
    const robots = state.noindex ? '<meta name="robots" content="noindex">' : "";
    return new Response(
      `<!doctype html><html><head><title>Home of ${new URL(url).host}</title>${robots}</head><body><h1>Hi</h1></body></html>`,
      { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
    );
  };
  return { state, fetcher };
}

const schedule = (db, owner) => db.sqlite.prepare("SELECT * FROM audit_schedules WHERE owner_email = ?").get(owner);

test("Agency key pages are checked hourly, Pro daily, and a real noindex alerts once while a blip does not", async () => {
  const db = createTestD1();
  seed(db, "agency@example.com", "agency_workspace", "agency.example");
  seed(db, "pro@example.com", "proof_monitoring", "pro.example");
  seed(db, "free@example.com", "fix_pack", "free.example");
  const { state, fetcher } = site();
  let clock = Date.now();
  const run = () => runKeyPageWatch({ WAITLIST_DB: db }, { fetcher, privateAddressResolver: null, now: () => clock });

  assert.deepEqual((await run()).sort(), ["baseline", "baseline"], "first run records a baseline for both paid plans");
  assert.equal(schedule(db, "free@example.com").key_pages_checked_at, null, "no plan, no monitoring");

  clock += HOUR;
  assert.deepEqual(await run(), ["unchanged"], "an hour later only the Agency site is due");

  clock += HOUR;
  state.fails = 1;
  assert.deepEqual(await run(), ["unchanged"], "a one-off 503 is re-checked before anyone is told");

  clock += HOUR;
  state.noindex = true;
  assert.deepEqual(await run(), ["alerted"]);
  const change = JSON.parse(schedule(db, "agency@example.com").key_pages_change_json);
  assert.equal(change.critical[0].kind, "noindex");
  assert.match(change.critical[0].title, /now says noindex/);

  clock += HOUR;
  assert.deepEqual(await run(), ["unchanged"], "the same noindex is not alerted twice");

  clock += 21 * HOUR;
  assert.deepEqual((await run()).sort(), ["alerted", "unchanged"], "a day later the Pro site is checked and alerted");
});

test("key pages are the start URL plus the report's own pages on the same site, at most ten", () => {
  const pages = [
    { url: "https://a.example/" },
    { url: "https://a.example/pricing" },
    { url: "https://cdn.other.example/x" },
    { url: "https://a.example/logo.png", isHtml: false },
    ...Array.from({ length: 20 }, (_, index) => ({ url: `https://www.a.example/p${index}` }))
  ];
  const urls = keyPageUrls("https://a.example/", pages);
  assert.equal(urls.length, 10);
  assert.deepEqual(urls.slice(0, 3), ["https://a.example/", "https://a.example/pricing", "https://www.a.example/p0"]);
});

test("the alert email names the broken page and how often we check", () => {
  const message = buildKeyPageEmail({
    host: "a.example",
    changes: {
      criticalCount: 1,
      critical: [{ title: "/pricing now says noindex", before: "indexable", after: "Robots meta tag says noindex" }]
    },
    cadence: "every hour",
    appOrigin: "https://seofixkit.com",
    unsubscribeUrl: "https://seofixkit.com/email/unsubscribe/x"
  });
  assert.equal(message.subject, "a.example: /pricing now says noindex");
  assert.match(message.text, /every hour/);
});

test("the same page with and without www is watched once", () => {
  const pages = [
    { url: "https://www.a.example/" },
    { url: "https://www.a.example/pricing" },
    { url: "https://a.example/pricing" }
  ];
  assert.deepEqual(keyPageUrls("https://a.example/", pages), ["https://a.example/", "https://www.a.example/pricing"]);
});
