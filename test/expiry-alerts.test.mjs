import assert from "node:assert/strict";
import test from "node:test";
import {
  certNameCovers,
  lookupCertExpiry,
  lookupDomainExpiry,
  newestCertExpiry,
  rdapBaseFor,
  rdapExpiration,
  resetExpiryCaches,
  runExpiryChecks,
  thresholdStep
} from "../worker/lib/expiry.js";
import { auditScheduleResponse } from "../worker/lib/serializers.js";
import { chatMessage } from "../worker/lib/slack.js";
import { expiryDetail } from "../src/lib/labels.js";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 86_400_000;
const START = Date.parse("2027-01-01T06:00:00.000Z");
const dayIso = (offset) => new Date(START + offset * DAY).toISOString();
const BOOTSTRAP = {
  services: [
    [["com", "net"], ["https://rdap.verisign.com/com/v1/"]],
    [["uk"], ["https://rdap.nominet.uk/uk/"]]
  ]
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const at =
  (host, path = "/", q = null) =>
  (url) =>
    url.host === host && url.pathname.startsWith(path) && (q === null || url.searchParams.get("q") === q);
const hostOf = (url) => new URL(String(url)).host;
const crtQuery = (url) => (hostOf(url) === "crt.sh" ? new URL(String(url)).searchParams.get("q") : null);

function fakeFetcher(routes) {
  const calls = [];
  const fetcher = async (url) => {
    calls.push(String(url));
    for (const [match, handler] of routes) {
      if (match(new URL(String(url)))) return handler(String(url));
    }
    return new Response("not found", { status: 404 });
  };
  return { fetcher, calls };
}

test("RDAP expiration is read from the events list", () => {
  assert.equal(
    rdapExpiration({
      events: [
        { eventAction: "registration", eventDate: "2010-03-02T00:00:00Z" },
        { eventAction: "expiration", eventDate: "2027-03-02T04:00:00Z" }
      ]
    }),
    "2027-03-02T04:00:00.000Z"
  );
  assert.equal(rdapExpiration({ events: [{ eventAction: "registration", eventDate: "2010-03-02T00:00:00Z" }] }), null);
  assert.equal(rdapExpiration({}), null);
  assert.equal(rdapExpiration({ events: [{ eventAction: "expiration", eventDate: "soon" }] }), null);
});

test("RDAP bootstrap picks the registry for the TLD and skips TLDs with no server", () => {
  assert.equal(rdapBaseFor(BOOTSTRAP.services, "example.com"), "https://rdap.verisign.com/com/v1/");
  assert.equal(rdapBaseFor(BOOTSTRAP.services, "shop.co.uk"), "https://rdap.nominet.uk/uk/");
  assert.equal(rdapBaseFor(BOOTSTRAP.services, "example.de"), "");
});

test("domain lookup handles missing expiration, ccTLDs without RDAP and outages", async () => {
  resetExpiryCaches();
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const { fetcher, calls } = fakeFetcher([
    [at("data.iana.org", "/rdap/dns.json"), () => json(BOOTSTRAP)],
    [
      at("rdap.verisign.com", "/com/v1/domain/good.com"),
      () => json({ events: [{ eventAction: "expiration", eventDate: "2027-03-02T00:00:00Z" }] })
    ],
    [at("rdap.verisign.com", "/com/v1/domain/noexp.com"), () => json({ events: [] })],
    [at("rdap.verisign.com", "/com/v1/domain/broken.com"), () => new Response("busy", { status: 503 })]
  ]);
  const now = dayIso(0);
  assert.deepEqual(await lookupDomainExpiry(env, "good.com", { fetcher, now }), {
    status: "ok",
    expiresAt: "2027-03-02T00:00:00.000Z"
  });
  assert.deepEqual(await lookupDomainExpiry(env, "noexp.com", { fetcher, now }), {
    status: "unknown",
    expiresAt: null
  });
  assert.deepEqual(await lookupDomainExpiry(env, "site.de", { fetcher, now }), { status: "unknown", expiresAt: null });
  assert.deepEqual(await lookupDomainExpiry(env, "missing.com", { fetcher, now }), {
    status: "unknown",
    expiresAt: null
  });
  assert.equal((await lookupDomainExpiry(env, "broken.com", { fetcher, now })).status, "failed");
  assert.equal(calls.filter((url) => hostOf(url) === "data.iana.org").length, 1);
  resetExpiryCaches();
  await lookupDomainExpiry(env, "good.com", { fetcher, now });
  assert.equal(calls.filter((url) => hostOf(url) === "data.iana.org").length, 1, "bootstrap comes from D1 cache");
});

test("wildcard certificates cover exactly one label", () => {
  assert.equal(certNameCovers("*.example.com", "www.example.com"), true);
  assert.equal(certNameCovers("*.example.com", "a.b.example.com"), false);
  assert.equal(certNameCovers("*.example.com", "example.com"), false);
  assert.equal(certNameCovers("www.example.com", "www.example.com"), true);
  assert.equal(certNameCovers("WWW.Example.com", "www.example.com"), true);
  assert.equal(certNameCovers("shop.example.com", "www.example.com"), false);
});

test("a renewed certificate in CT wins over the one about to expire", async () => {
  const now = dayIso(0);
  const entries = [
    { common_name: "www.example.com", name_value: "www.example.com", not_after: dayIso(5).slice(0, 19) },
    { common_name: "example.com", name_value: "example.com\n*.example.com", not_after: dayIso(85).slice(0, 19) },
    { common_name: "other.example.com", name_value: "other.example.com", not_after: dayIso(300).slice(0, 19) },
    { common_name: "www.example.com", name_value: "www.example.com", not_after: dayIso(-3).slice(0, 19) }
  ];
  assert.equal(newestCertExpiry(entries, "www.example.com", now), dayIso(85));
  const { fetcher, calls } = fakeFetcher([
    [at("crt.sh", "/", "www.example.com"), () => json([entries[0]])],
    [at("crt.sh", "/", "*.example.com"), () => json([entries[1]])]
  ]);
  assert.deepEqual(await lookupCertExpiry("www.example.com", { fetcher, now }), {
    status: "ok",
    expiresAt: dayIso(85)
  });
  assert.equal(calls.length, 2);
  const slow = fakeFetcher([[at("crt.sh"), () => Promise.reject(new DOMException("timed out", "TimeoutError"))]]);
  assert.equal((await lookupCertExpiry("www.example.com", { fetcher: slow.fetcher, now })).status, "failed");
});

test("threshold steps fire once each and reset after renewal", () => {
  const thresholds = [30, 14, 7, 1];
  const expiresAt = dayIso(20);
  let alerted = null;
  const fired = [];
  for (let day = 0; day <= 25; day += 1) {
    const step = thresholdStep({ expiresAt, alerted, thresholds, now: dayIso(day) });
    if (step.alert !== null) fired.push(step.alert);
    alerted = step.alerted;
  }
  assert.deepEqual(fired, [30, 14, 7, 1]);
  assert.equal(thresholdStep({ expiresAt: dayIso(400), alerted: 1, thresholds, now: dayIso(25) }).alerted, null);
  assert.equal(thresholdStep({ expiresAt: null, alerted: 7, thresholds, now: dayIso(25) }).alerted, 7);
});

function seedSchedule(db, id, host, owner = "owner@example.com") {
  db.seed("audit_schedules", {
    id,
    owner_email: owner,
    target_url: `https://${host}/`,
    target_host: host,
    status: "active",
    next_run_at: dayIso(7),
    created_at: dayIso(-30),
    updated_at: dayIso(-30)
  });
}

test("a 60-day run alerts each threshold exactly once and stays quiet for renewed certs", async () => {
  resetExpiryCaches();
  const db = createTestD1();
  const owner = "owner@example.com";
  db.seed("offer_entitlements", {
    id: "ent_1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: dayIso(-30),
    updated_at: dayIso(-30)
  });
  db.seed("audit_schedules", {
    id: "sch_free",
    owner_email: "free@example.com",
    target_url: "https://free.com/",
    target_host: "free.com",
    status: "active",
    next_run_at: dayIso(7),
    created_at: dayIso(-30),
    updated_at: dayIso(-30)
  });
  seedSchedule(db, "sch_lapsing", "www.lapsing.com");
  seedSchedule(db, "sch_renewed", "www.renewed.com");
  seedSchedule(db, "sch_cctld", "shop.example.de");
  db.seed("api_webhooks", {
    id: "wh_1",
    owner_email: owner,
    url: "https://hooks.example.net/seo",
    events_json: JSON.stringify(["site.expiring"]),
    status: "active",
    created_at: dayIso(-30),
    updated_at: dayIso(-30)
  });

  const domainExpiry = dayIso(45);
  const lapsingCert = dayIso(40);
  const renewedCert = dayIso(10);
  const webhookBodies = [];
  const { fetcher, calls } = fakeFetcher([
    [at("data.iana.org", "/rdap/dns.json"), () => json(BOOTSTRAP)],
    [
      at("rdap.verisign.com", "/com/v1/domain/lapsing.com"),
      () => json({ events: [{ eventAction: "expiration", eventDate: domainExpiry }] })
    ],
    [
      at("rdap.verisign.com", "/com/v1/domain/renewed.com"),
      () => json({ events: [{ eventAction: "expiration", eventDate: dayIso(900) }] })
    ],
    [
      at("crt.sh", "/", "www.lapsing.com"),
      () =>
        json([{ common_name: "www.lapsing.com", name_value: "www.lapsing.com", not_after: lapsingCert.slice(0, 19) }])
    ],
    [
      at("crt.sh", "/", "www.renewed.com"),
      () =>
        json([{ common_name: "www.renewed.com", name_value: "www.renewed.com", not_after: renewedCert.slice(0, 19) }])
    ],
    [
      at("crt.sh", "/", "*.renewed.com"),
      () => json([{ common_name: "renewed.com", name_value: "*.renewed.com", not_after: dayIso(95).slice(0, 19) }])
    ],
    [at("crt.sh"), () => json([])],
    [
      (url) => url.host === "www.lapsing.com" || url.host === "www.renewed.com",
      () => new Response("ok", { status: 200 })
    ],
    [at("shop.example.de"), () => new Response("ok", { status: 200 })]
  ]);
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    SEOFIXKIT_API_WEBHOOK_SECRET: "test-secret",
    SEOFIXKIT_WEBHOOK_MAX_ATTEMPTS: "1",
    EMAIL: { send: async (message) => (sent.push(message), { messageId: `m${sent.length}` }) }
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (hostOf(url) === "cloudflare-dns.com") return json({ Answer: [{ type: 1, data: "93.184.216.34" }] });
    if (hostOf(url) === "hooks.example.net") {
      webhookBodies.push(JSON.parse(String(init.body)));
      return new Response("ok", { status: 200 });
    }
    return fetcher(url, init);
  };
  try {
    for (let day = 0; day <= 60; day += 1) {
      const now = dayIso(day);
      await runExpiryChecks(env, { now, fetcher, privateAddressResolver: async () => false });
      await runExpiryChecks(env, { now: dayIso(day + 0.25), fetcher, privateAddressResolver: async () => false });
    }
  } finally {
    globalThis.fetch = realFetch;
  }

  const subjects = sent.map((message) => message.subject);
  const domainAlerts = subjects.filter((subject) => subject.split(" ")[0] === "lapsing.com");
  const certAlerts = subjects.filter((subject) => subject.startsWith("SSL certificate for www.lapsing.com"));
  assert.deepEqual(domainAlerts, [
    "lapsing.com expires in 30 days",
    "lapsing.com expires in 14 days",
    "lapsing.com expires in 7 days",
    "lapsing.com expires in 1 day"
  ]);
  assert.deepEqual(certAlerts, [
    "SSL certificate for www.lapsing.com expires in 14 days",
    "SSL certificate for www.lapsing.com expires in 7 days",
    "SSL certificate for www.lapsing.com expires in 1 day"
  ]);
  assert.equal(subjects.filter((subject) => /renewed|example\.de|free/.test(subject)).length, 0);
  assert.equal(sent.length, 7);

  const events = webhookBodies.filter((body) => body.event === "site.expiring");
  assert.equal(events.length, 7);
  assert.deepEqual(events.map((body) => `${body.data.kind}:${body.data.threshold_days}`).sort(), [
    "certificate:1",
    "certificate:14",
    "certificate:7",
    "domain:1",
    "domain:14",
    "domain:30",
    "domain:7"
  ]);

  const crtCalls = calls.filter((url) => crtQuery(url) === "www.lapsing.com").length;
  assert.ok(crtCalls <= 61, `crt.sh is asked at most once a day per host (${crtCalls})`);

  const [row] = db.rows("SELECT * FROM audit_schedules WHERE id = 'sch_cctld'");
  assert.equal(row.domain_expires_at, null);
  assert.equal(row.domain_alerted_days, null);
  assert.equal(
    db.rows("SELECT expiry_checked_at FROM audit_schedules WHERE id = 'sch_free'")[0].expiry_checked_at,
    null
  );
});

test("the sites row shows renewal dates and chat alerts read plainly", () => {
  const response = auditScheduleResponse({
    id: "sch_1",
    target_url: "https://www.example.com/",
    domain_expires_at: "2027-03-02T00:00:00.000Z",
    cert_expires_at: "2027-01-10T12:00:00.000Z"
  });
  assert.deepEqual(response.expiry, {
    domainExpiresAt: "2027-03-02T00:00:00.000Z",
    certExpiresAt: "2027-01-10T12:00:00.000Z",
    checkedAt: ""
  });
  assert.equal(expiryDetail(response), "Domain renews 2027-03-02 · SSL valid until 2027-01-10");
  assert.equal(expiryDetail({}), "");
  const message = chatMessage("discord", "site.expiring", {
    site: { url: "https://www.example.com/", host: "www.example.com" },
    kind: "domain",
    domain: "example.com",
    expires_at: "2027-03-02T00:00:00.000Z",
    days_left: 7
  });
  assert.equal(message.embeds[0].title, "Domain example.com expires in 7 days");
});
