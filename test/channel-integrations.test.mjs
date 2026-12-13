import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { withScoreGains } from "../shared/audit-engine.js";
import { amazonTitleProblems, auditAmazonListing } from "../shared/amazon-listings.js";
import { auditEtsyListing } from "../shared/etsy-audit.js";
import { cleanGitLabSite, gitlabCommitActions } from "../shared/gitlab.js";
import { pinsByPage, pinterestClaimFindings, pinterestFacts } from "../shared/pinterest.js";
import { cleanTrackerConfig, trackerRequest, trackerResult } from "../shared/trackers.js";
import {
  checkYouTubeVideos,
  youtubeEmbedFindings,
  youtubeEmbedSummary,
  youtubeEmbedsByVideo,
  youtubeIdFromUrl
} from "../shared/youtube-embeds.js";
import { amazonListingAudit, linksBackTo, pinterestTopPages, youtubeChannelData } from "../worker/lib/channel-data.js";
import { guardedGitLabFetcher } from "../worker/lib/gitlab.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const REPORT_ID = "acme-report-0001";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const KEY = Buffer.alloc(32, 7).toString("base64url");
const reply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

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

function seed(db, { paid = true } = {}) {
  const report = JSON.parse(fs.readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  report.repairPlan = withScoreGains(report.repairPlan, report.findings);
  report.youtubeEmbeds = { videos: [{ id: "abcdefghijk", pages: [`${report.url}`], status: "ok" }] };
  db.insert("audit_reports", {
    id: REPORT_ID,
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
  if (paid)
    db.insert("fix_requests", {
      id: "fr-1",
      report_id: REPORT_ID,
      owner_email: OWNER,
      target_url: report.url,
      target_host: new URL(report.url).hostname,
      status: "paid",
      paid_at: iso(0),
      created_at: iso(0),
      updated_at: iso(0)
    });
  return report;
}

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

function call(db, path, { session, method = "GET", body, cookie = "", env = {} } = {}) {
  const cookies = [session ? `sfk_beta_session=${session}` : "", cookie].filter(Boolean).join("; ");
  return app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { ...(cookies ? { cookie: cookies } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    }),
    { WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: KEY, ...env },
    ctx
  );
}

test("GitLab tracker config: gitlab.com default, self-managed https host, private hosts refused", () => {
  assert.deepEqual(cleanTrackerConfig("gitlab", { token: "glpat-x", project: "acme/site" }).config, {
    site: "gitlab.com",
    token: "glpat-x",
    project: "acme/site"
  });
  assert.equal(
    cleanTrackerConfig("gitlab", { site: "https://git.acme.dev/", token: "t", project: "https://git.acme.dev/a/b/c" })
      .config.project,
    "a/b/c"
  );
  assert.match(cleanGitLabSite("localhost").error, /GitLab address/);
  assert.match(cleanGitLabSite("10.0.0.5").error, /Private|public/i);
  assert.match(cleanGitLabSite("gitlab.internal").error, /private/i);
  const { url, init } = trackerRequest(
    "gitlab",
    { site: "git.acme.dev", token: "t", project: "a/b" },
    { title: "Missing title", severity: "critical" }
  );
  assert.equal(url, "https://git.acme.dev/api/v4/projects/a%2Fb/issues");
  assert.equal(init.headers.authorization, "Bearer t");
  assert.match(JSON.parse(init.body).labels, /seo,priority::high/);
  assert.deepEqual(trackerResult("gitlab", 201, { iid: 7, web_url: "https://git.acme.dev/a/b/-/issues/7" }), {
    ok: true,
    url: "https://git.acme.dev/a/b/-/issues/7",
    key: "#7"
  });
});

test("self-managed GitLab hosts that resolve privately are refused before any request", async () => {
  let called = 0;
  const fetcher = guardedGitLabFetcher("git.acme.dev", {
    fetcher: async () => {
      called += 1;
      return reply({});
    },
    privateAddressResolver: async () => true
  });
  await assert.rejects(fetcher("https://git.acme.dev/api/v4/projects/1"), /private/);
  await assert.rejects(fetcher("https://evil.example/api"), /Refusing/);
  assert.equal(called, 0);
  const redirecting = guardedGitLabFetcher("git.acme.dev", {
    fetcher: async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/" } }),
    privateAddressResolver: async () => false
  });
  await assert.rejects(redirecting("https://git.acme.dev/api/v4/projects/1"), /redirect/);
});

test("GitLab: connect with a token, push issues, open a fix merge request with create and update actions", async () => {
  const db = createTestD1();
  const session = signIn(db);
  seed(db);
  const saved = await call(db, "/api/trackers", {
    session,
    method: "POST",
    body: { provider: "gitlab", config: { site: "", token: "glpat-secret", project: "acme/site" } }
  });
  assert.equal(saved.status, 200);
  const row = db.sqlite.prepare("SELECT config_sealed, label FROM tracker_connections").get();
  assert.ok(!row.config_sealed.includes("glpat-secret"), "token is sealed");
  assert.equal(row.label, "acme/site");

  const calls = [];
  const handler = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method || "GET";
    calls.push({ method, path: url.pathname, body: init.body ? JSON.parse(init.body) : null });
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer glpat-secret");
    const route = `${method} ${url.pathname}`;
    if (route === "POST /api/v4/projects/acme%2Fsite/issues")
      return reply({ iid: calls.length, web_url: `https://gitlab.com/acme/site/-/issues/${calls.length}` }, 201);
    if (route === "GET /api/v4/projects/acme%2Fsite")
      return reply({
        default_branch: "main",
        path_with_namespace: "acme/site",
        web_url: "https://gitlab.com/acme/site"
      });
    if (route === "GET /api/v4/projects/acme%2Fsite/repository/tree")
      return reply([
        { path: "public/robots.txt", type: "blob" },
        { path: "index.html", type: "blob" },
        { path: "public", type: "tree" }
      ]);
    if (route === "POST /api/v4/projects/acme%2Fsite/repository/commits") return reply({ id: "abc" }, 201);
    if (route === "POST /api/v4/projects/acme%2Fsite/merge_requests")
      return reply({ iid: 12, web_url: "https://gitlab.com/acme/site/-/merge_requests/12" }, 201);
    return reply({ message: "404 Not Found" }, 404);
  };
  await withFetch(handler, async () => {
    const pushed = await call(db, `/api/reports/${REPORT_ID}/tracker-push`, {
      session,
      method: "POST",
      body: { provider: "gitlab" }
    });
    assert.equal(pushed.status, 200);
    assert.ok((await pushed.json()).created.length > 0);
    const nothing = await call(db, `/api/reports/${REPORT_ID}/gitlab-mr`, { session, method: "POST", body: {} });
    assert.equal(nothing.status, 422, "no merge request when nothing changes in code");
    assert.equal((await nothing.json()).code, "NO_CODE_CHANGES");
    assert.ok(!calls.some((entry) => entry.path.endsWith("/repository/commits")), "no empty commit");
    const stored = JSON.parse(db.sqlite.prepare("SELECT report_json FROM audit_reports").get().report_json);
    db.sqlite
      .prepare("UPDATE audit_reports SET report_json = ?")
      .run(JSON.stringify({ ...stored, llmsTxt: { ok: false, status: 404 } }));
    const opened = await call(db, `/api/reports/${REPORT_ID}/gitlab-mr`, { session, method: "POST", body: {} });
    const payload = await opened.json();
    assert.equal(opened.status, 200, JSON.stringify(payload));
    assert.equal(payload.mergeRequest.iid, 12);
  });
  const commit = calls.find((entry) => entry.path.endsWith("/repository/commits"));
  assert.equal(commit.body.start_branch, "main");
  assert.match(commit.body.branch, /^seo-fix-kit\//);
  assert.ok(commit.body.actions.every((action) => ["create", "update"].includes(action.action)));
  assert.deepEqual(
    commit.body.actions.map((action) => [action.action, action.file_path]),
    [["create", "public/llms.txt"]]
  );
  assert.ok(
    commit.body.actions.every((action) => !action.file_path.startsWith("seo-fix-kit/")),
    "the merge request commits only real fixes"
  );
  const mr = calls.find((entry) => entry.path.endsWith("/merge_requests"));
  assert.equal(mr.body.target_branch, "main");
  assert.doesNotMatch(mr.body.description, /pull request/i);
  const listed = await (await call(db, `/api/reports/${REPORT_ID}/gitlab-mr`, { session })).json();
  assert.equal(listed.connected, "acme/site");
  assert.equal(listed.mergeRequests[0].iid, 12);
  assert.deepEqual(
    gitlabCommitActions(
      [
        { path: "a", content: "x" },
        { path: "b", content: "y" }
      ],
      new Set(["a"])
    ),
    [
      { action: "update", file_path: "a", content: "x" },
      { action: "create", file_path: "b", content: "y" }
    ]
  );
});

test("YouTube embeds: IDs from embed URLs, Data API statuses, oEmbed fallback and unknown on timeout", async () => {
  assert.equal(youtubeIdFromUrl("https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0"), "abcdefghijk");
  assert.equal(youtubeIdFromUrl("https://www.youtube.com/embed/videoseries?list=PL1"), "");
  const pages = [
    { url: "https://a.com/", rendered: { videoEmbeds: ["https://www.youtube.com/embed/AAAAAAAAAAA"] } },
    {
      url: "https://a.com/b",
      rendered: {
        videoEmbeds: ["https://www.youtube.com/embed/AAAAAAAAAAA", "https://www.youtube.com/embed/BBBBBBBBBBB"]
      },
      static: { videoEmbeds: ["https://youtu.be/CCCCCCCCCCC", "https://player.vimeo.com/video/1"] }
    }
  ];
  const byId = youtubeEmbedsByVideo(pages);
  assert.deepEqual([...byId.keys()], ["AAAAAAAAAAA", "BBBBBBBBBBB", "CCCCCCCCCCC"]);
  assert.deepEqual(byId.get("AAAAAAAAAAA"), ["https://a.com/", "https://a.com/b"]);

  let seen = "";
  const api = await checkYouTubeVideos(
    async (url) => {
      seen = url;
      return reply({
        items: [
          { id: "AAAAAAAAAAA", status: { privacyStatus: "public", embeddable: true, uploadStatus: "processed" } },
          { id: "BBBBBBBBBBB", status: { privacyStatus: "public", embeddable: false } }
        ]
      });
    },
    [...byId.keys()],
    { apiKey: "k" }
  );
  assert.match(seen, /youtube\/v3\/videos\?part=status&id=AAAAAAAAAAA%2CBBBBBBBBBBB%2CCCCCCCCCCCC&key=k/);
  assert.deepEqual(Object.fromEntries(api.statuses), {
    AAAAAAAAAAA: "ok",
    BBBBBBBBBBB: "not-embeddable",
    CCCCCCCCCCC: "missing"
  });
  const oembed = await checkYouTubeVideos(
    async (url) => {
      if (url.includes("AAAAAAAAAAA")) return reply({ title: "ok" });
      if (url.includes("BBBBBBBBBBB")) return reply({}, 401);
      throw new Error("timeout");
    },
    [...byId.keys()]
  );
  assert.equal(oembed.source, "oembed");
  assert.deepEqual([...oembed.statuses.values()], ["ok", "not-embeddable", "unknown"]);
  const summary = youtubeEmbedSummary(byId, api);
  assert.equal(summary.problems, 2);
  const findings = youtubeEmbedFindings(summary);
  assert.deepEqual(
    findings.map((finding) => finding.title),
    ["Embedded YouTube video can’t play here", "Embedded YouTube video is gone"]
  );
  assert.equal(findings[0].pageUrl, "https://a.com/b");
  assert.equal(youtubeEmbedFindings(youtubeEmbedSummary(byId, oembed)).at(-1).severity, "notice");
});

test("YouTube channel: uploads embedded nowhere, missing link-backs and YouTube search terms", async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push(url);
    assert.equal(init.headers.authorization, "Bearer yt-token");
    if (url.includes("/channels?"))
      return reply({
        items: [{ id: "UC1", snippet: { title: "Acme" }, contentDetails: { relatedPlaylists: { uploads: "UU1" } } }]
      });
    if (url.includes("/playlistItems?"))
      return reply({
        items: [
          { contentDetails: { videoId: "abcdefghijk" }, snippet: { title: "Embedded", description: "No link here" } },
          {
            contentDetails: { videoId: "zzzzzzzzzzz" },
            snippet: { title: "Lonely", description: "https://www.acme-widgets.example/x" }
          }
        ]
      });
    if (url.includes("youtubeanalytics"))
      return reply({
        rows: url.includes("abcdefghijk")
          ? [
              ["acme widget", 40],
              ["blue widget", 9]
            ]
          : []
      });
    return reply({}, 404);
  };
  const data = await youtubeChannelData(
    "yt-token",
    {
      url: "https://acme-widgets.example/",
      youtubeEmbeds: { videos: [{ id: "abcdefghijk", pages: ["https://acme-widgets.example/"] }] }
    },
    { analytics: true, fetcher }
  );
  assert.equal(data.uploads, 2);
  assert.deepEqual(data.notEmbedded, [{ id: "zzzzzzzzzzz", title: "Lonely" }]);
  assert.deepEqual(
    data.missingLinkBack.map((video) => video.id),
    ["abcdefghijk"]
  );
  assert.deepEqual(data.videos[0].searchTerms[0], { term: "acme widget", views: 40 });
  assert.ok(calls.some((url) => /insightTrafficSourceType%3D%3DYT_SEARCH/.test(url)));
  assert.equal(linksBackTo("see https://shop.acme-widgets.example/p", "www.acme-widgets.example"), true);
});

test("adding YouTube to Google asks only for the new scopes, incrementally", async () => {
  const db = createTestD1();
  const session = signIn(db);
  seed(db);
  const response = await call(db, "/api/google/connect?add=youtube,youtubeAnalytics", {
    session,
    method: "POST",
    env: { GOOGLE_OAUTH_CLIENT_ID: "cid", GOOGLE_OAUTH_CLIENT_SECRET: "sec", GOOGLE_TOKEN_KEY: KEY }
  });
  assert.equal(response.status, 200);
  const url = new URL((await response.json()).url);
  assert.equal(url.searchParams.get("include_granted_scopes"), "true");
  assert.match(url.searchParams.get("scope"), /youtube\.readonly/);
  assert.match(url.searchParams.get("scope"), /yt-analytics\.readonly/);
  const plain = await call(db, "/api/google/connect", {
    session,
    method: "POST",
    env: { GOOGLE_OAUTH_CLIENT_ID: "cid", GOOGLE_OAUTH_CLIENT_SECRET: "sec", GOOGLE_TOKEN_KEY: KEY }
  });
  assert.doesNotMatch(new URL((await plain.json()).url).searchParams.get("scope"), /youtube/);
});

test("Pinterest: domain claim finding only for sites that use Pinterest, and pins mapped to pages", async () => {
  const head = '<head><meta name="p:domain_verify" content="abc"/></head>';
  assert.deepEqual(pinterestFacts(`<html>${head}<a href="https://pinterest.com/acme">Pin</a></html>`, head), {
    verify: true,
    signals: true
  });
  const home = { url: "https://acme.com/", static: { pinterest: { verify: false, signals: true } } };
  assert.equal(
    pinterestClaimFindings({ home, emailDns: { ok: true, domain: "acme.com", pinterest: false } }).length,
    1
  );
  assert.equal(pinterestClaimFindings({ home, emailDns: { ok: true, pinterest: true } }).length, 0);
  assert.equal(pinterestClaimFindings({ home: { static: { pinterest: { signals: false } } } }).length, 0);
  const mapped = pinsByPage(
    [
      { id: "1", link: "https://www.acme.com/a?utm=x", metrics: { SAVE: 3, OUTBOUND_CLICK: 10, IMPRESSION: 100 } },
      { id: "2", link: "https://acme.com/a/", metrics: { SAVE: 5, OUTBOUND_CLICK: 1 } },
      { id: "3", link: "https://other.com/", metrics: { SAVE: 9 } }
    ],
    "www.acme.com"
  );
  assert.equal(mapped.offSite, 1);
  assert.deepEqual(mapped.pages[0], {
    url: "https://www.acme.com/a",
    pins: 2,
    impressions: 100,
    saves: 8,
    outboundClicks: 11,
    topPinId: "2"
  });
  const fetched = await pinterestTopPages("pin-token", "acme.com", {
    fetcher: async (url) => {
      if (url.includes("top_pins")) {
        assert.match(url, /sort_by=OUTBOUND_CLICK/);
        return reply({ pins: [{ pin_id: "9", metrics: { SAVE: 2, OUTBOUND_CLICK: 4 } }] });
      }
      return reply({ id: "9", link: "https://acme.com/post" });
    }
  });
  assert.equal(fetched.pages[0].url, "https://acme.com/post");
});

test("Etsy: listing scoring, and OAuth PKCE connect then audit with keystring:secret", async () => {
  const strong = auditEtsyListing(
    {
      listing_id: 1,
      title: "Ceramic mug, handmade speckled coffee cup",
      tags: Array.from({ length: 13 }, (_, index) => `ceramic mug ${index}`),
      images: Array(10).fill({}),
      videos: [{}],
      description: "x".repeat(200)
    },
    { properties: 4 }
  );
  assert.equal(strong.score, 100);
  const weak = auditEtsyListing(
    {
      listing_id: 2,
      title: "Gift gift gift for her birthday anniversary wedding mother sister friend teacher boss coworker christmas",
      tags: ["gift", "Gift", "mug"],
      images: [{}, {}],
      description: ""
    },
    { properties: 0 }
  );
  const titles = weak.findings.map((finding) => finding.title);
  for (const expected of [
    "Title is long",
    "Uses 3 of 13 tags",
    "One-word tags",
    "Duplicate tags",
    "No attributes filled in",
    "Only 2 photos",
    "No video"
  ])
    assert.ok(titles.includes(expected), expected);
  assert.ok(weak.score < 50);

  const db = createTestD1();
  const session = signIn(db);
  seed(db);
  const env = { ETSY_KEYSTRING: "ks", ETSY_SHARED_SECRET: "ss" };
  const dark = await call(db, "/api/channels/etsy/connect", { session, method: "POST", body: {} });
  assert.equal(dark.status, 503);
  const started = await call(db, "/api/channels/etsy/connect", {
    session,
    method: "POST",
    body: { reportId: REPORT_ID },
    env
  });
  const { url } = await started.json();
  const auth = new URL(url);
  assert.equal(auth.host, "www.etsy.com");
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
  assert.equal(auth.searchParams.get("scope"), "listings_r shops_r");
  const cookie = started.headers.get("set-cookie").split(";")[0];
  const handler = async (input, init = {}) => {
    const target = new URL(String(input));
    if (target.pathname === "/v3/public/oauth/token") {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("client_id"), "ks");
      assert.ok(form.get("code_verifier"));
      return reply({ access_token: "1.etsy", refresh_token: "1.refresh", expires_in: 3600 });
    }
    assert.equal(new Headers(init.headers).get("x-api-key"), "ks:ss");
    if (target.pathname === "/v3/application/users/me") return reply({ user_id: 1, shop_id: 55 });
    if (target.pathname === "/v3/application/shops/55/listings")
      return reply({ results: [{ listing_id: 9, title: "Mug", tags: [], images: [], description: "" }] });
    if (target.pathname.endsWith("/properties")) return reply({ count: 0, results: [] });
    return reply({}, 404);
  };
  await withFetch(handler, async () => {
    const back = await call(db, `/api/connect/etsy/callback?state=${auth.searchParams.get("state")}&code=c`, {
      cookie,
      env
    });
    assert.equal(back.status, 303);
    assert.match(back.headers.get("location"), /channel=etsy-connected/);
    const audit = await call(db, "/api/channels/etsy/audit", { session, env });
    const payload = await audit.json();
    assert.equal(audit.status, 200, JSON.stringify(payload));
    assert.equal(payload.summary.listings, 1);
    assert.equal(payload.listings[0].id, "9");
  });
  const sealed = db.sqlite.prepare("SELECT config_sealed FROM vendor_connections WHERE provider = 'etsy'").get();
  assert.ok(!sealed.config_sealed.includes("1.etsy"));
});

test("channels are paid only and dark without keys", async () => {
  const db = createTestD1();
  const session = signIn(db);
  seed(db, { paid: false });
  const status = await (await call(db, "/api/channels", { session })).json();
  assert.equal(status.eligible, false);
  assert.equal((await call(db, "/api/channels/pinterest/connect", { session, method: "POST", body: {} })).status, 402);
  assert.equal((await call(db, "/api/channels/amazon/audit", { session })).status, 402);
});

test("Amazon: title rules and Listings Items issues with an LWA access token", async () => {
  const titles = (title) => amazonTitleProblems(title).map((problem) => problem.title);
  assert.ok(titles("x".repeat(201)).includes("Title too long"));
  assert.ok(
    titles("Best Mug! Mug for coffee, Mug for tea and more stuff here").includes(
      "Title uses characters Amazon doesn’t allow"
    )
  );
  assert.ok(
    titles("Mug for coffee, Mug for tea, Mug ceramic large blue kitchen").includes("Words repeated more than twice")
  );
  assert.ok(
    !titles("Acme Ceramic Coffee Mug for the Office and the Home, 12 oz, Blue").includes(
      "Words repeated more than twice"
    )
  );
  assert.ok(
    titles("Acme Coffee Mug with FREE SHIPPING on every order today").includes("Promotional wording in the title")
  );
  const listing = auditAmazonListing(
    {
      sku: "S1",
      summaries: [
        {
          marketplaceId: "ATVPDKIKX0DER",
          asin: "B0",
          itemName: "Acme Ceramic Coffee Mug, 12 oz, Blue",
          status: ["BUYABLE"]
        }
      ],
      issues: [
        {
          code: "90220",
          message: "Missing image",
          severity: "ERROR",
          enforcements: { actions: [{ action: "LISTING_SUPPRESSED" }] }
        }
      ]
    },
    "ATVPDKIKX0DER"
  );
  assert.equal(listing.suppressed, true);
  assert.equal(listing.findings.find((finding) => finding.title === "Listing suppressed").severity, "critical");

  const urls = [];
  const audit = await amazonListingAudit(
    { accessToken: "Atza|x", sellerId: "A1SELLER", marketplaceId: "A1PA6795UKMFR9", region: "eu" },
    {
      fetcher: async (url, init) => {
        urls.push(url);
        assert.equal(init.headers["x-amz-access-token"], "Atza|x");
        assert.equal(init.headers.authorization, undefined);
        return reply(
          urls.length === 1
            ? { items: [{ sku: "A", summaries: [{ itemName: "Short" }] }], pagination: { nextToken: "n2" } }
            : {
                items: [
                  { sku: "B", summaries: [{ itemName: "Acme Ceramic Coffee Mug, 12 oz, Blue, dishwasher safe" }] }
                ]
              }
        );
      }
    }
  );
  assert.match(
    urls[0],
    /^https:\/\/sellingpartnerapi-eu\.amazon\.com\/listings\/2021-08-01\/items\/A1SELLER\?marketplaceIds=A1PA6795UKMFR9&includedData=summaries%2Cissues/
  );
  assert.match(urls[1], /pageToken=n2/);
  assert.equal(audit.summary.listings, 2);
});

test("Amazon connect uses Seller Central consent with the app ID and stores the seller ID", async () => {
  const db = createTestD1();
  const session = signIn(db);
  seed(db);
  const env = {
    AMAZON_SPAPI_CLIENT_ID: "amzn1.application-oa2-client.x",
    AMAZON_SPAPI_CLIENT_SECRET: "s",
    AMAZON_SPAPI_APP_ID: "amzn1.sp.solution.y"
  };
  const started = await call(db, "/api/channels/amazon/connect", {
    session,
    method: "POST",
    body: { marketplace: "DE" },
    env
  });
  const auth = new URL((await started.json()).url);
  assert.equal(auth.origin, "https://sellercentral.amazon.de");
  assert.equal(auth.pathname, "/apps/authorize/consent");
  assert.equal(auth.searchParams.get("application_id"), "amzn1.sp.solution.y");
  const cookie = started.headers.get("set-cookie").split(";")[0];
  await withFetch(
    async (input, init) => {
      assert.equal(String(input), "https://api.amazon.com/auth/o2/token");
      assert.equal(new URLSearchParams(init.body).get("code"), "spcode");
      return reply({ access_token: "Atza|a", refresh_token: "Atzr|r", expires_in: 3600 });
    },
    async () => {
      const back = await call(
        db,
        `/api/connect/amazon/callback?state=${auth.searchParams.get("state")}&spapi_oauth_code=spcode&selling_partner_id=A1SELLER`,
        { cookie, env }
      );
      assert.match(back.headers.get("location"), /channel=amazon-connected/);
    }
  );
  const listed = await (await call(db, "/api/channels", { session, env })).json();
  assert.equal(listed.connections.amazon.label, "Germany");
});
