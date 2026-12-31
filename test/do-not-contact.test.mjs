import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import {
  PUBLIC_EMAIL_DOMAINS,
  doNotContactEntry,
  doNotContactHit,
  doNotContactKeys,
  optOutReply,
  optOutText,
  parseDoNotContact
} from "../shared/do-not-contact.js";
import { buildLinkOpportunities } from "../shared/link-opportunities.js";
import { DO_NOT_CONTACT_LIMIT } from "../shared/do-not-contact.js";
import { app } from "../worker/index.js";
import { addDoNotContact } from "../worker/lib/do-not-contact.js";
import { runOutreachMail, saveMailConnection, sendOutreach } from "../worker/lib/outreach-mail.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "owner@agency.example";
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

const label = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,8}[a-z0-9])?$/).filter((part) => part.slice(2, 4) !== "--");
const domain = fc
  .tuple(label, fc.constantFrom("com", "org", "dev", "net"))
  .map(([name, tld]) => `${name}.${tld}`)
  .filter((host) => !PUBLIC_EMAIL_DOMAINS.has(host));
const local = fc.stringMatching(/^[a-z0-9]([a-z0-9._+-]{0,10}[a-z0-9])?$/);
const email = fc
  .tuple(local, fc.option(label, { nil: null }), domain)
  .map(([user, sub, host]) => (sub ? `${user}@${sub}.${host}` : `${user}@${host}`));

test("an entry is stable: normalising it again gives the same entry", () => {
  fc.assert(
    fc.property(fc.oneof(email, domain, fc.string()), (value) => {
      const first = doNotContactEntry(value);
      if (!first) return true;
      assert.deepEqual(doNotContactEntry(first.entry), first);
      assert.deepEqual(doNotContactEntry(`  ${first.entry.toUpperCase()}; `), first);
      return true;
    })
  );
});

test("a public mail domain is never blocked whole, so one Gmail user can't block every Gmail user", () => {
  for (const host of PUBLIC_EMAIL_DOMAINS) {
    assert.equal(doNotContactEntry(host), null, host);
    assert.equal(doNotContactEntry(`@${host}`), null, host);
    assert.deepEqual(doNotContactEntry(`ed@${host}`), { kind: "email", entry: `ed@${host}` });
    assert.deepEqual(doNotContactKeys({ to: `ed@${host}` }), [`ed@${host}`]);
  }
});

test("a listed address or domain matches exactly the sends it should, and nothing else", () => {
  fc.assert(
    fc.property(email, domain, fc.array(fc.oneof(email, domain), { maxLength: 6 }), (to, prospect, listed) => {
      const entries = parseDoNotContact(listed).entries;
      const keys = doNotContactKeys({ to, domain: prospect });
      const hit = doNotContactHit(entries, { to, domain: prospect });
      assert.equal(
        Boolean(hit),
        entries.some((row) => keys.includes(row.entry))
      );
      assert.ok(doNotContactHit([{ entry: to }], { to, domain: prospect }));
      assert.ok(doNotContactHit(parseDoNotContact([to.split("@")[1]]).entries, { to, domain: prospect }));
      assert.ok(doNotContactHit(parseDoNotContact([prospect]).entries, { to, domain: prospect }));
      return true;
    })
  );
});

test("an import keeps each entry once, skips junk and never passes the limit", () => {
  const parsed = parseDoNotContact(
    'email,name\n"Ed@Blog.com",Ed\nhttps://www.News.co.uk/about; ed@blog.com, not-an-email@, gmail.com\nmailto:jo@x.io'
  );
  assert.deepEqual(
    parsed.entries.map((row) => row.entry),
    ["ed@blog.com", "news.co.uk", "jo@x.io"]
  );
  assert.ok(parsed.skipped >= 3);
  fc.assert(
    fc.property(fc.array(fc.oneof(email, domain), { maxLength: 40 }), (values) => {
      const { entries } = parseDoNotContact(values);
      assert.equal(new Set(entries.map((row) => row.entry)).size, entries.length);
      return true;
    })
  );
});

test("remove-me replies are spotted, and ordinary replies or our own subject are not", () => {
  for (const text of [
    "Please remove me from your list",
    "UNSUBSCRIBE",
    "Stop emailing me.",
    "Don't contact us again",
    "Please take me off your mailing list",
    "Not interested, please stop",
    "I'd like to opt out"
  ])
    assert.ok(optOutText(text), text);
  for (const text of [
    "Thanks, sounds great, send it over",
    "Not interested in a guest post, but happy to look at the guide",
    "We removed the dead link",
    "Who can I contact about this?"
  ])
    assert.ok(!optOutText(text), text);
  const own = "me@agency.example";
  const thread = (reply) => [{ from: own, subject: "How to unsubscribe from spam: a guide" }, reply];
  assert.equal(
    optOutReply(thread({ from: "ed@blog.com", subject: "Re: How to unsubscribe from spam: a guide" }), own),
    ""
  );
  assert.equal(
    optOutReply(thread({ from: "Ed <ed@blog.com>", subject: "Re: hi", snippet: "Please remove me." }), own),
    "ed@blog.com"
  );
  assert.equal(optOutReply(thread({ from: "mailer-daemon@x.com", snippet: "remove me" }), own), "");
});

function mailEnv(db) {
  return {
    WAITLIST_DB: db,
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url"),
    GOOGLE_OAUTH_CLIENT_ID: "id",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    MICROSOFT_ADS_CLIENT_ID: "id",
    MICROSOFT_ADS_CLIENT_SECRET: "secret"
  };
}

function gmailFetcher(sends) {
  return async (url) => {
    if (String(url).endsWith("/token")) return Response.json({ access_token: "token" });
    if (String(url).endsWith("/messages/send")) {
      sends.push(String(url));
      return Response.json({ id: `m${sends.length}`, threadId: `t${sends.length}` });
    }
    return new Response("{}", { status: 404 });
  };
}

test("sending is refused for a listed address, any address at a listed domain, and a listed prospect", async () => {
  const db = createTestD1();
  const env = mailEnv(db);
  await saveMailConnection(env, OWNER, "google", { refreshToken: "r", email: OWNER, canRead: false });
  const sends = [];
  const fetcher = gmailFetcher(sends);
  const write = (site, domain, to) =>
    sendOutreach(env, OWNER, site, { domain, to, subject: "Hi", body: "Hello" }, { fetcher });

  await addDoNotContact(env, OWNER, "ed@blog.net", { reason: "refused", site: "client-a.com" });
  const blocked = await write("client-b.com", "blog.net", "ed@blog.net");
  assert.equal(blocked.status, 409);
  assert.equal(blocked.code, "DO_NOT_CONTACT");
  assert.match(blocked.error, /ed@blog\.net is on your do-not-contact list \(said no, from client-a\.com\)/);

  await addDoNotContact(env, OWNER, ["news.org", "mag.io"]);
  assert.equal((await write("client-b.com", "other.com", "desk@uk.news.org")).code, "DO_NOT_CONTACT");
  assert.equal((await write("client-b.com", "mag.io", "mag.editor@gmail.com")).code, "DO_NOT_CONTACT");
  assert.equal(sends.length, 0);

  const allowed = await write("client-b.com", "blog.net", "jo@blog.net");
  assert.equal(allowed.ok, true);
  const again = await write("client-c.com", "blog.net", "jo@blog.net");
  assert.equal(again.ok, true);
  assert.equal(again.sent.contactedElsewhere.site, "client-b.com");
  assert.equal(sends.length, 2);
});

test("adding an entry cancels its scheduled follow-ups on every site, and leaves others alone", async () => {
  const db = createTestD1();
  const env = mailEnv(db);
  const now = Date.now();
  const row = (id, site, prospect, to) => ({
    id,
    owner_email: OWNER,
    site_domain: site,
    prospect_domain: prospect,
    to_email: to,
    subject: "Re: Hi",
    body: "Bump",
    step: 1,
    provider: "google",
    thread_id: "t",
    status: "scheduled",
    send_at: iso(now + DAY),
    created_at: iso(now)
  });
  db.insert("outreach_messages", row("a", "client-a.com", "blog.net", "ed@blog.net"));
  db.insert("outreach_messages", row("b", "client-b.com", "blog.net", "jo@blog.net"));
  db.insert("outreach_messages", row("c", "client-b.com", "other.com", "x@mail.blog.net"));
  db.insert("outreach_messages", row("d", "client-b.com", "keep.com", "ed@keep.com"));
  await addDoNotContact(env, OWNER, "blog.net");
  assert.deepEqual(
    db.rows("SELECT id, status FROM outreach_messages ORDER BY id").map((item) => `${item.id}:${item.status}`),
    ["a:cancelled", "b:cancelled", "c:cancelled", "d:scheduled"]
  );
});

test("a remove-me reply in Outlook lists the address, closes the prospect and stops other sites' follow-ups", async () => {
  const db = createTestD1();
  const env = mailEnv(db);
  const now = Date.parse("2026-12-10T10:00:00.000Z");
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    provider: "dodo",
    status: "active",
    created_at: iso(now - 40 * DAY),
    updated_at: iso(now - 40 * DAY)
  });
  await saveMailConnection(env, OWNER, "microsoft", { refreshToken: "r", email: OWNER, canRead: true });
  db.insert("outreach_prospects", {
    owner_email: OWNER,
    site_domain: "client-a.com",
    prospect_domain: "blog.net",
    status: "contacted",
    note: "",
    link_url: "",
    contacted_at: iso(now - 2 * DAY),
    created_at: iso(now - 2 * DAY),
    updated_at: iso(now - 2 * DAY)
  });
  const message = (id, site, step, status, sendAt) => ({
    id,
    owner_email: OWNER,
    site_domain: site,
    prospect_domain: "blog.net",
    to_email: "ed@blog.net",
    subject: "Hi",
    body: "Hello",
    step,
    provider: "microsoft",
    thread_id: `thread-${site}`,
    status,
    send_at: sendAt,
    sent_at: status === "sent" ? sendAt : null,
    created_at: iso(now - 2 * DAY)
  });
  db.insert("outreach_messages", message("first", "client-a.com", 0, "sent", iso(now - 2 * DAY)));
  db.insert("outreach_messages", message("later-a", "client-a.com", 1, "scheduled", iso(now + DAY)));
  db.insert("outreach_messages", message("later-b", "client-b.com", 1, "scheduled", iso(now + DAY)));
  const sends = [];
  const fetcher = async (url) => {
    const text = String(url);
    if (text.endsWith("/token")) return Response.json({ access_token: "token", refresh_token: "r" });
    if (text.includes("/messages?$filter=")) {
      assert.match(text, /\$select=from,subject,bodyPreview/);
      return Response.json({
        value: [
          { from: { emailAddress: { address: OWNER } }, subject: "Hi", bodyPreview: "Hello" },
          {
            from: { emailAddress: { address: "editor@blog.net" } },
            subject: "RE: Hi",
            bodyPreview: "Please remove me from your list."
          }
        ]
      });
    }
    sends.push(text);
    return Response.json({});
  };
  await runOutreachMail(env, { fetcher, now });
  assert.deepEqual(db.rows("SELECT entry, reason, source_site FROM outreach_do_not_contact ORDER BY entry"), [
    { entry: "ed@blog.net", reason: "opted_out", source_site: "client-a.com" },
    { entry: "editor@blog.net", reason: "opted_out", source_site: "client-a.com" }
  ]);
  assert.equal(db.rows("SELECT status FROM outreach_prospects")[0].status, "lost");
  assert.deepEqual(
    db.rows("SELECT id, status FROM outreach_messages ORDER BY id").map((item) => `${item.id}:${item.status}`),
    ["first:sent", "later-a:cancelled", "later-b:cancelled"]
  );
  assert.equal(sends.filter((url) => url.endsWith("/send")).length, 0);
});

test("link opportunities leave listed domains out and say when another site emailed one", () => {
  const base = {
    site: "client-a.com",
    linkGap: [
      { domain: "blog.net", linksTo: ["rival.com"] },
      { domain: "news.org", linksTo: ["rival.com"] },
      { domain: "mag.io", linksTo: ["rival.com"] }
    ],
    competitors: ["rival.com"],
    outreach: [{ prospect_domain: "mag.io", status: "contacted" }]
  };
  const result = buildLinkOpportunities({
    ...base,
    blocked: new Set(["news.org", "mag.io"]),
    elsewhere: new Map([["blog.net", { site: "client-b.com", sentAt: "2026-12-02T09:00:00.000Z" }]])
  });
  assert.deepEqual(
    result.opportunities.map((row) => row.domain),
    ["blog.net"]
  );
  assert.equal(result.opportunities[0].contactedFor.site, "client-b.com");
  assert.equal(result.summary.doNotContact, 1);
  assert.deepEqual(
    result.outreach.map((row) => row.domain),
    ["mag.io"]
  );
});

function session(db) {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now,
    expires_at: new Date(Date.now() + DAY).toISOString(),
    last_seen_at: now,
    access_mode: "founder-override"
  });
  return token;
}

test("the app list adds, imports, checks and removes entries, and is locked without a plan", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const token = session(db);
  const call = async (path, { method = "GET", body, cookie = `sfk_beta_session=${token}` } = {}) => {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method,
        headers: {
          "cf-connecting-ip": "203.0.113.7",
          origin: "https://seofixkit.com",
          ...(cookie ? { cookie } : {}),
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
    return { status: response.status, body: await response.json() };
  };
  const added = await call("/api/outreach/do-not-contact", {
    method: "POST",
    body: { entries: "ed@blog.net\nnews.org\nnonsense", site: "client-a.com" }
  });
  assert.equal(added.status, 200);
  assert.deepEqual([added.body.added, added.body.skipped, added.body.count], [2, 1, 2]);
  const listed = await call("/api/outreach/do-not-contact");
  assert.deepEqual(listed.body.entries.map((row) => [row.entry, row.reason, row.sourceSite]).sort(), [
    ["ed@blog.net", "imported", "client-a.com"],
    ["news.org", "imported", "client-a.com"]
  ]);
  const checked = await call("/api/outreach/do-not-contact/check?to=desk%40news.org&site=client-b.com");
  assert.equal(checked.body.blocked.entry, "news.org");
  const removed = await call(`/api/outreach/do-not-contact/${encodeURIComponent("news.org")}`, { method: "DELETE" });
  assert.equal(removed.body.removed, 1);
  assert.equal((await call("/api/outreach/do-not-contact/check?domain=news.org")).body.blocked, null);
  assert.equal((await call("/api/outreach/do-not-contact", { cookie: "" })).status, 401);
});

test("two adds at the same moment never pass the list limit", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  for (let index = 0; index < DO_NOT_CONTACT_LIMIT - 1; index += 1)
    db.insert("outreach_do_not_contact", {
      owner_email: "a@example.com",
      entry: `site${index}.com`,
      kind: "domain",
      reason: "manual",
      source_site: "",
      note: "",
      created_at: "2026-12-01T00:00:00.000Z"
    });
  const [one, two] = await Promise.all([
    addDoNotContact(env, "a@example.com", "one@blog.com"),
    addDoNotContact(env, "a@example.com", "two@blog.com")
  ]);
  assert.equal(db.rows("SELECT COUNT(*) AS n FROM outreach_do_not_contact")[0].n, DO_NOT_CONTACT_LIMIT);
  assert.deepEqual([one.ok, two.ok].sort(), [false, true], "the one that didn't fit is told the list is full");
});
