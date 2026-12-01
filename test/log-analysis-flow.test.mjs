import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import fc from "fast-check";
import {
  analyzeLogs,
  CRAWLER_RANGE_SOURCES,
  ipInRanges,
  parseCidr,
  parseIp,
  parseLogLine
} from "../shared/log-file-analysis.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const GOOGLE_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

const ipv4 = fc.tuple(fc.nat(255), fc.nat(255), fc.nat(255), fc.nat(255)).map((parts) => parts.join("."));
const pathArb = fc
  .array(fc.stringMatching(/^[a-z0-9-]{1,8}$/), { maxLength: 4 })
  .chain((parts) =>
    fc.option(fc.stringMatching(/^[a-z]=[0-9]{1,3}$/)).map((query) => `/${parts.join("/")}${query ? `?${query}` : ""}`)
  );
const statusArb = fc.integer({ min: 100, max: 599 });
const uaArb = fc.stringMatching(/^[A-Za-z0-9 ;/.()+:-]{0,60}$/);
const timeArb = fc.date({
  min: new Date("2020-01-01T00:00:00Z"),
  max: new Date("2030-01-01T00:00:00Z"),
  noInvalidDate: true
});

function clf({ ip, path, status, ua, time }) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const d = new Date(Math.floor(time.getTime() / 1000) * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${pad(d.getUTCDate())}/${months[d.getUTCMonth()]}/${d.getUTCFullYear()}:${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0000`;
  return `${ip} - - [${stamp}] "GET ${path} HTTP/1.1" ${status} 512 "-" "${ua}"`;
}

test("combined-format log lines parse back to exactly what was written", () => {
  fc.assert(
    fc.property(fc.record({ ip: ipv4, path: pathArb, status: statusArb, ua: uaArb, time: timeArb }), (line) => {
      const parsed = parseLogLine(clf(line));
      assert.equal(parsed.ip, line.ip);
      assert.equal(parsed.path, line.path);
      assert.equal(parsed.status, line.status);
      assert.equal(parsed.userAgent, line.ua);
      assert.equal(parsed.time, new Date(Math.floor(line.time.getTime() / 1000) * 1000).toISOString());
    })
  );
});

test("Cloudflare JSON log lines parse, and garbage never throws", () => {
  const parsed = parseLogLine(
    JSON.stringify({
      ClientIP: "66.249.66.1",
      ClientRequestURI: "/pricing?x=1",
      EdgeResponseStatus: 200,
      ClientRequestUserAgent: GOOGLE_UA,
      EdgeStartTimestamp: 1764547200000000000
    })
  );
  assert.deepEqual(parsed, {
    ip: "66.249.66.1",
    time: "2025-12-01T00:00:00.000Z",
    method: "GET",
    path: "/pricing?x=1",
    status: 200,
    userAgent: GOOGLE_UA
  });
  fc.assert(
    fc.property(fc.string(), (text) => {
      const result = parseLogLine(text);
      assert.ok(result === null || typeof result.path === "string");
    })
  );
});

test("an IPv4 address is in a CIDR range exactly when its leading bits match", () => {
  const toNumber = (ip) => ip.split(".").reduce((value, part) => value * 256 + Number(part), 0);
  fc.assert(
    fc.property(ipv4, ipv4, fc.integer({ min: 0, max: 32 }), (ip, base, bits) => {
      const mask = bits === 0 ? 0 : 2 ** 32 - 2 ** (32 - bits);
      const expected = Math.floor(toNumber(ip) / 2 ** (32 - bits)) === Math.floor(toNumber(base) / 2 ** (32 - bits));
      assert.equal(ipInRanges(ip, [parseCidr(`${base}/${bits}`)]), expected, `mask ${mask}`);
    })
  );
});

test("IPv6 addresses compare the same however they are written", () => {
  const groups = fc.array(fc.integer({ min: 0, max: 0xffff }), { minLength: 8, maxLength: 8 });
  fc.assert(
    fc.property(groups, (parts) => {
      const full = parts.map((part) => part.toString(16).padStart(4, "0")).join(":");
      const short = parts.map((part) => part.toString(16)).join(":");
      const compressed = short.replace(/(^|:)0(:0)+(:|$)/, "::");
      assert.equal(parseIp(full).value, parseIp(short).value);
      assert.equal(parseIp(compressed).value, parseIp(full).value);
      assert.ok(ipInRanges(compressed, [parseCidr(`${full}/128`)]));
      assert.equal(ipInRanges(full, [parseCidr("1.2.3.0/24")]), false);
    })
  );
  assert.ok(ipInRanges("2001:4860:4801:10::1", [parseCidr("2001:4860:4801:10::/64")]));
  assert.equal(parseIp("1::2::3"), null);
  assert.equal(parseIp("256.1.1.1"), null);
});

test("every crawler request is counted once, as served or as fake, and statuses add up", () => {
  const googleRange = [parseCidr("66.249.64.0/19")];
  const entry = fc.record({
    ip: fc.oneof(ipv4, fc.constant("66.249.66.1")),
    path: pathArb,
    status: statusArb,
    ua: fc.constantFrom(GOOGLE_UA, "GPTBot/1.2", "Mozilla/5.0 Safari", "ChatGPT-User/1.0"),
    time: timeArb
  });
  fc.assert(
    fc.property(fc.array(entry, { maxLength: 40 }), fc.boolean(), (entries, withRanges) => {
      const result = analyzeLogs(entries.map(clf).join("\n"), { ranges: withRanges ? { googlebot: googleRange } : {} });
      const crawlerLines = entries.filter((item) => item.ua !== "Mozilla/5.0 Safari").length;
      const counted = result.bots.reduce((sum, bot) => sum + bot.hits + bot.spoofed, 0);
      assert.equal(counted, crawlerLines);
      for (const bot of result.bots) {
        assert.equal(
          Object.values(bot.statuses).reduce((a, b) => a + b, 0),
          bot.hits
        );
        assert.equal(bot.verified + bot.spoofed + bot.unchecked, bot.hits + bot.spoofed);
        if (!withRanges) assert.equal(bot.spoofed, 0);
      }
      assert.equal(result.summary.linesParsed, entries.length);
    })
  );
});

function signIn(db) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  return token;
}

function seed(db) {
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  db.insert("audit_reports", {
    id: "acme-report-0001",
    url: report.url,
    origin: report.origin,
    score: report.score,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: new URL(report.url).hostname,
    expires_at: iso(-29)
  });
}

const post = (db, body, session) =>
  app.fetch(
    new Request(`${ORIGIN}/api/reports/acme-report-0001/log-analysis`, {
      method: "POST",
      headers: { "content-type": "text/plain", ...(session ? { cookie: `sfk_beta_session=${session}` } : {}) },
      body
    }),
    { WAITLIST_DB: db },
    ctx
  );

test("uploading an access log reports Googlebot errors, missed pages and fake Googlebots for the owner only", async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  globalThis.fetch = async (input) => {
    const url = typeof input === "string" ? input : input.url;
    if (url === CRAWLER_RANGE_SOURCES.googlebot) {
      return new Response(
        JSON.stringify({ prefixes: [{ ipv4Prefix: "66.249.64.0/19" }, { ipv6Prefix: "2001:4860:4801::/48" }] }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      );
    }
    if (url.startsWith("https://cloudflare-dns.com/") || url.startsWith("https://dns.google/")) {
      return new Response(JSON.stringify({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] }), {
        status: 200,
        headers: { "content-type": "application/dns-json" }
      });
    }
    return new Response("not found", { status: 404 });
  };

  const db = createTestD1();
  seed(db);
  const session = signIn(db);
  const time = new Date("2026-11-20T10:00:00Z");
  const later = new Date("2026-11-28T10:00:00Z");
  const log = [
    clf({ ip: "66.249.66.1", path: "/", status: 200, ua: GOOGLE_UA, time }),
    clf({ ip: "66.249.66.1", path: "/old-page", status: 404, ua: GOOGLE_UA, time }),
    clf({ ip: "66.249.66.2", path: "/about", status: 200, ua: GOOGLE_UA, time: later }),
    clf({ ip: "203.0.113.9", path: "/pricing", status: 200, ua: GOOGLE_UA, time }),
    clf({ ip: "198.51.100.4", path: "/", status: 403, ua: "Mozilla/5.0 (compatible; OAI-SearchBot/1.0)", time }),
    clf({ ip: "198.51.100.5", path: "/", status: 200, ua: "Mozilla/5.0 Safari", time }),
    "not a log line"
  ].join("\n");

  assert.equal((await post(db, log)).status, 401);

  const response = await post(db, log, session);
  assert.equal(response.status, 200);
  const { analysis } = await response.json();
  assert.equal(analysis.summary.linesRead, 7);
  assert.equal(analysis.summary.linesParsed, 6);
  assert.equal(analysis.summary.googlebotHits, 3);
  assert.equal(analysis.summary.spoofedGooglebotHits, 1);
  assert.equal(analysis.summary.windowDays, 8);
  assert.deepEqual(analysis.googlebot.notCrawled, ["/pricing"]);
  assert.deepEqual(
    analysis.findings.map((finding) => [finding.severity, finding.title]),
    [
      ["warning", "Googlebot gets errors on URLs it crawls"],
      ["warning", "Googlebot did not crawl pages from your audit"],
      ["notice", "Fake Googlebot traffic"],
      ["warning", "AI answer crawlers are being refused"]
    ]
  );
  assert.match(analysis.findings[0].evidence, /\/old-page \(404, 1 hit\)/);
  const oai = analysis.bots.find((bot) => bot.name === "OAI-SearchBot");
  assert.equal(oai.unchecked, 1);

  const empty = await post(db, "   ", session);
  assert.equal(empty.status, 400);
  const garbage = await post(db, "hello\nworld", session);
  assert.equal(garbage.status, 422);
  assert.match((await garbage.json()).error, /access logs/);
});
