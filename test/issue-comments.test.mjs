import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { cleanCommentBody, commentParts, mentionedEmails, portalDiscussionHtml } from "../shared/comments.js";
import { escapeHtml } from "../shared/html.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const now = () => new Date().toISOString();
const later = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const REPORT = {
  url: "https://client.example/",
  score: 62,
  summary: { critical: 1, warnings: 1, pagesScanned: 2 },
  findings: [
    { id: "missing-title", severity: "critical", title: "Missing title", why: "w", fix: "Add a title." },
    { id: "slow-lcp", severity: "warning", title: "Slow largest contentful paint", why: "w", fix: "Shrink it." }
  ]
};

function session(db, email, workspaceOwner = null) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    workspace_owner: workspaceOwner,
    created_at: now(),
    expires_at: later(1),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  return `sfk_beta_session=${token}`;
}

function member(db, email, role, name = "") {
  db.insert("team_members", {
    id: crypto.randomUUID(),
    owner_email: OWNER,
    member_email: email,
    member_name: name,
    role,
    status: "active",
    created_at: now(),
    updated_at: now()
  });
}

function world() {
  const db = createTestD1();
  db.insert("offer_entitlements", {
    id: "ent-1",
    owner_email: OWNER,
    offer_key: "agency_workspace",
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  db.insert("audit_reports", {
    id: "comment-report-0001",
    url: REPORT.url,
    origin: "https://client.example",
    score: REPORT.score,
    summary_json: "{}",
    report_json: JSON.stringify(REPORT),
    created_at: now(),
    updated_at: now(),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "client.example",
    expires_at: later(30)
  });
  member(db, "mate@example.com", "editor", "Mia Mate");
  member(db, "viewer@example.com", "viewer");
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const call = (cookie, method, path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  return { db, env, call, sent };
}

test("mentions only count real workspace people, once each, in order", () => {
  const people = ["a@x.com", "b@x.com"];
  assert.deepEqual(mentionedEmails("hey @b@x.com and @A@X.com, also @b@x.com.", people), ["b@x.com", "a@x.com"]);
  assert.deepEqual(mentionedEmails("mail a@x.com directly or @nobody@x.com", people), []);
  for (let i = 0; i < 300; i += 1) {
    const words = Array.from(
      { length: 8 },
      () =>
        ["@a@x.com", "@b@x.com", "@c@x.com", "hi", "a@x.com", "(@b@x.com)", "@a@x.com!"][Math.floor(Math.random() * 7)]
    );
    const body = words.join(" ");
    const found = mentionedEmails(body, people);
    assert.equal(new Set(found).size, found.length);
    assert.ok(found.every((email) => people.includes(email)));
    const parts = commentParts(body, { "a@x.com": "Ann", "b@x.com": "" });
    assert.equal(parts.map((part) => (part.mention ? `@${part.mention}` : part.text)).join(""), body);
    assert.ok(parts.filter((part) => part.mention).every((part) => people.includes(part.mention)));
  }
  assert.equal(cleanCommentBody(" a\r\n\r\n\r\n\u0007b "), "a\n\nb");
});

test("comment text survives rendering: plain parts plus mentions rebuild the body", () => {
  const body = "Ping @mate@example.com, then @other@example.com about it.";
  const parts = commentParts(body, { "mate@example.com": "Mia" });
  assert.deepEqual(parts, [
    { text: "Ping " },
    { mention: "mate@example.com", text: "@Mia" },
    { text: ", then @other@example.com about it." }
  ]);
});

test("teammates comment and mention each other; email, chat alert and activity log follow", async () => {
  const { db, call, sent } = world();
  db.insert("api_webhooks", {
    id: "hook-1",
    owner_email: OWNER,
    url: "https://hooks.slack.com/services/T1/B1/secret",
    events_json: JSON.stringify(["audit.completed"]),
    status: "active",
    created_at: now(),
    updated_at: now()
  });
  const owner = session(db, OWNER);
  const mate = session(db, "mate@example.com", OWNER);
  const viewer = session(db, "viewer@example.com", OWNER);
  const fetches = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url || input);
    if (/dns|resolve/i.test(url)) return Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] });
    fetches.push({ url, body: input instanceof Request ? await input.text() : init?.body });
    return new Response("ok", { status: 200 });
  };
  try {
    const listed = await (await call(mate, "GET", "/api/reports/comment-report-0001/comments")).json();
    assert.deepEqual(listed.comments, []);
    assert.deepEqual(
      listed.people.map((person) => person.email),
      [OWNER, "mate@example.com", "viewer@example.com"]
    );
    assert.equal(listed.canComment, true);
    assert.equal(listed.canManage, false);

    const bad = await call(mate, "POST", "/api/reports/comment-report-0001/comments", { issueId: "nope", body: "x" });
    assert.equal(bad.status, 400);

    const posted = await call(mate, "POST", "/api/reports/comment-report-0001/comments", {
      issueId: "missing-title",
      body: "@owner@example.com can you check? cc @mate@example.com @stranger@example.com"
    });
    assert.equal(posted.status, 200, await posted.clone().text());
    const payload = await posted.json();
    assert.deepEqual(payload.mentioned, [OWNER]);
    assert.equal(payload.comment.authorEmail, "mate@example.com");
    assert.equal(payload.comment.mine, true);

    const mail = sent.find((message) => message.to === OWNER);
    assert.equal(mail.subject, "You were mentioned: Missing title");
    assert.match(String(mail.text), /From: mate@example.com/);
    assert.match(mail.text, /\/beta\/reports\/comment-report-0001/);
    assert.ok(!sent.some((message) => message.to === "stranger@example.com"));

    const events = await db.prepare(`SELECT event_type FROM api_webhook_events`).all();
    assert.ok(events.results.some((row) => row.event_type === "comment.mentioned"));
    const slack = fetches.find((item) => new URL(item.url).hostname === "hooks.slack.com");
    assert.match(String(slack.body), /mate@example.com mentioned owner@example.com/);

    const log = await db
      .prepare(`SELECT actor, action, target FROM workspace_audit_log WHERE owner_email = ? ORDER BY created_at`)
      .bind(OWNER)
      .all();
    assert.ok(log.results.some((row) => row.action === "comment.added" && row.actor === "mate@example.com"));

    const blocked = await call(viewer, "POST", "/api/reports/comment-report-0001/comments", {
      issueId: "missing-title",
      body: "hello"
    });
    assert.equal(blocked.status, 403);

    const ownerView = await (await call(owner, "GET", "/api/reports/comment-report-0001/comments")).json();
    assert.equal(ownerView.comments.length, 1);
    assert.equal(ownerView.comments[0].mine, false);
    assert.equal(ownerView.canManage, true);

    const id = ownerView.comments[0].id;
    const ownerReply = await (
      await call(owner, "POST", "/api/reports/comment-report-0001/comments", {
        issueId: "missing-title",
        body: "On it"
      })
    ).json();
    const mateDelete = await call(mate, "DELETE", `/api/reports/comment-report-0001/comments/${ownerReply.comment.id}`);
    assert.equal(mateDelete.status, 403);
    const ownerDelete = await call(owner, "DELETE", `/api/reports/comment-report-0001/comments/${id}`);
    assert.equal(ownerDelete.status, 200);
    assert.deepEqual(
      (await ownerDelete.json()).comments.map((comment) => comment.body),
      ["On it"]
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("clients see only client-visible comments in the portal and can reply", async () => {
  const { db, call, sent, env } = world();
  const owner = session(db, OWNER);
  await call(owner, "POST", "/api/reports/comment-report-0001/comments", {
    issueId: "missing-title",
    body: "Internal only <b>note</b>"
  });
  await call(owner, "POST", "/api/reports/comment-report-0001/comments", {
    issueId: "slow-lcp",
    body: "We are shrinking the hero <img>",
    visibility: "client"
  });
  const added = await (
    await call(owner, "POST", "/api/agency/clients/client.example/portal-users", { email: "boss@client.example" })
  ).json();
  const base = new URL(added.portalUrl).pathname;
  const portal = (method, path, { cookie = "", form } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(cookie ? { cookie } : {}),
          ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {})
        },
        body: form ? new URLSearchParams(form).toString() : undefined
      }),
      env,
      ctx
    );
  await portal("POST", `${base}/login`, { form: { email: "boss@client.example" } });
  const link = sent.at(-1).text.match(/https?:\/\/\S+\/verify\/[a-f0-9]+/)[0];
  const cookie = (await portal("POST", new URL(link).pathname)).headers.get("set-cookie").split(";")[0];

  const page = await (await portal("GET", `${base}/reports/comment-report-0001`, { cookie })).text();
  assert.ok(page.includes('id="discussion"'));
  assert.ok(page.includes("We are shrinking the hero &lt;img&gt;"));
  assert.ok(!page.includes("Internal only"));

  const csrf = page.match(/name="csrf" value="([a-f0-9]+)"/)?.[1] || "";
  const forged = await portal("POST", `${base}/reports/comment-report-0001/comments`, {
    cookie,
    form: { issueId: "slow-lcp", body: "Posted from another site" }
  });
  assert.equal(forged.status, 403, "a comment needs the page's token");
  const before = sent.length;
  const reply = await portal("POST", `${base}/reports/comment-report-0001/comments`, {
    cookie,
    form: { csrf, issueId: "slow-lcp", body: "Thanks, when will it ship?" }
  });
  assert.equal(reply.status, 303);
  assert.match(reply.headers.get("location"), /#discussion$/);
  assert.equal(sent.length, before + 1);
  assert.equal(sent.at(-1).to, OWNER);
  assert.equal(sent.at(-1).subject, "New client comment: Slow largest contentful paint");
  assert.match(String(sent.at(-1).text), /From: boss@client.example/);

  const after = await (await portal("GET", `${base}/reports/comment-report-0001`, { cookie })).text();
  assert.ok(after.includes("Thanks, when will it ship?"));
  const team = await (await call(owner, "GET", "/api/reports/comment-report-0001/comments")).json();
  const clientComment = team.comments.find((comment) => comment.authorKind === "client");
  assert.equal(clientComment.authorEmail, "boss@client.example");

  const stranger = await portal("POST", `${base}/reports/comment-report-0001/comments`, {
    form: { issueId: "slow-lcp", body: "spam" }
  });
  assert.notEqual(stranger.status, 303);
  const team2 = await (await call(owner, "GET", "/api/reports/comment-report-0001/comments")).json();
  assert.ok(!team2.comments.some((comment) => comment.body === "spam"));
});

test("portal discussion escapes everything it prints", () => {
  const html = portalDiscussionHtml({
    comments: [{ issueId: "a", authorKind: "client", createdAt: "2026-12-06", body: "<script>x</script>" }],
    issues: [{ id: "a", title: "<b>T</b>" }],
    action: "/portal/x/reports/r/comments",
    agencyName: "<Agency>",
    escape: escapeHtml
  });
  assert.ok(!html.includes("<script>x"));
  assert.ok(!html.includes("<b>T</b>"));
  assert.ok(html.includes("&lt;Agency&gt;"));
});

test("the portal discussion problem picker looks like the comment box, not a grey bold control", () => {
  const html = portalDiscussionHtml({
    comments: [],
    issues: [{ id: "a", title: "Missing title" }],
    action: "/portal/x/reports/r/comments",
    agencyName: "Agency",
    escape: escapeHtml
  });
  const rule = html.match(/\.portal-comment-form select, \.portal-comment-form textarea \{([^}]*)\}/);
  assert.ok(rule, "select and textarea share one rule");
  for (const decl of [
    "background: #fff",
    "color: inherit",
    "font-weight: 400",
    "border: 1px solid var(--line)",
    "border-radius: 6px"
  ]) {
    assert.ok(rule[1].includes(decl), decl);
  }
});
