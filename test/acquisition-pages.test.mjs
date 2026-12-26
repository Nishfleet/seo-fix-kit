import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { COMPARISONS } from "../shared/acquisition-pages.js";
import { ROOT_PUBLIC_PATHS } from "../shared/audit-engine.js";
import { createTestD1 } from "./support/d1.mjs";
import { WEBHOOK_RETRY_DELAYS_MINUTES } from "../worker/lib/webhooks.js";
import { WEBHOOK_MANUAL_SENDS_PER_HOUR } from "../worker/routes/webhook-deliveries.js";

const ctx = { waitUntil() {}, passThroughOnException() {} };
const get = (path, cookie = "") =>
  app.fetch(
    new Request(`https://seofixkit.com${path}`, cookie ? { headers: { cookie } } : {}),
    { WAITLIST_DB: createTestD1() },
    ctx
  );

test("docs, changelog and every comparison page render and are in the sitemap", async () => {
  const paths = ["/docs", "/changelog", ...COMPARISONS.map((item) => `/vs/${item.slug}`)];
  for (const path of paths) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, /<h1/, path);
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), `${path} is in the sitemap`);
  }
  assert.match(await (await get("/docs")).text(), /id="api"/);
});

test("comparison pages, the free check, pricing and agencies link on to plans and the case study", async () => {
  const nextLinks = (html) =>
    [
      ...(html.match(/<ul class="next-links">([\s\S]*?)<\/ul>/)?.[1] || "").matchAll(
        /href="https:\/\/seofixkit\.com([^"]+)"/g
      )
    ].map((match) => match[1]);
  for (const path of [...COMPARISONS.map((item) => `/vs/${item.slug}`), "/check"]) {
    assert.deepEqual(nextLinks(await (await get(path)).text()), ["/pricing", "/proof"], path);
  }
  assert.deepEqual(nextLinks(await (await get("/agencies")).text()), ["/proof"], "/agencies");
  for (const cookie of ["", "sfk_look=new"]) {
    const html = await (await get("/pricing", cookie)).text();
    if (/<html data-look="new"/.test(html)) {
      assert.deepEqual(nextLinks(html), [], "the new look ends pricing on its case study, not a next-steps list");
      assert.match(
        html.match(/<section class="band case-band"[\s\S]*?<\/section>/)?.[0] || "",
        /<a href="https:\/\/seofixkit\.com\/proof">Read the case study<\/a>/,
        cookie
      );
    } else {
      assert.deepEqual(nextLinks(html), ["/proof"], "/pricing");
    }
  }
  for (const path of ["/docs", "/proof"]) {
    assert.deepEqual(nextLinks(await (await get(path)).text()), [], path);
  }
  for (const cookie of ["", "sfk_look=new"]) {
    const html = await (await get("/vs", cookie)).text();
    assert.deepEqual(
      nextLinks(html),
      /<html data-look="new"/.test(html) ? COMPARISONS.map((item) => `/vs/${item.slug}#switching`) : [],
      `/vs ${cookie}`
    );
  }
});

test("every help article renders as HTML and Markdown, is searchable, and is in the sitemap and llms files", async () => {
  const { HELP_ARTICLES, HELP_CATEGORIES } = await import("../shared/help-articles.js");
  const { SUPPORT_ANSWERS } = await import("../shared/support-answers.js");
  const { structuredDataProblems } = await import("../shared/site-audit-rules.js");
  const { REFERRAL_PERCENT } = await import("../worker/lib/referrals.js");
  const slugs = new Set(HELP_ARTICLES.map((article) => article.slug));
  const categories = new Set(HELP_CATEGORIES.map((category) => category.id));
  const llms = await (await get("/llms.txt")).text();
  const full = await (await get("/llms-full.txt")).text();
  for (const article of HELP_ARTICLES) {
    const path = `/docs/${article.slug}`;
    assert.ok(categories.has(article.category), path);
    for (const slug of article.related || []) assert.ok(slugs.has(slug), `${path} relates to ${slug}`);
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("link"), /<\/llms\.txt>.*\.md>; rel="alternate"/);
    const html = await response.text();
    for (const [, href] of html.matchAll(/href="https:\/\/seofixkit\.com(\/docs\/[^"#.]+)"/g)) {
      assert.ok(slugs.has(href.slice(6)), `${path} links to ${href}`);
    }
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.deepEqual(structuredDataProblems(blocks), [], path);
    const markdown = await get(`${path}.md`);
    assert.match(markdown.headers.get("content-type"), /text\/markdown/);
    assert.ok((await markdown.text()).startsWith(`# ${article.title}\n`), path);
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), `${path} is in the sitemap`);
    assert.ok(llms.includes(`/docs/${article.slug}.md`), `${path} is in llms.txt`);
    assert.ok(full.includes(`# ${article.title}`), `${path} is in llms-full.txt`);
  }
  assert.notEqual((await get("/docs/not-a-page")).status, 200);
  for (const path of ["/docs", "/blog", "/changelog", "/vs/screaming-frog"]) assert.ok(llms.includes(`${path}]`), path);
  const search = await (await get("/docs?q=webhook%20signature")).text();
  const cards = [...search.matchAll(/data-help-card[^>]*>\s*<a href="[^"]*\/docs\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(cards, ["webhooks"]);
  const affiliate = SUPPORT_ANSWERS.find((answer) => answer.keywords.includes("affiliate"));
  assert.ok(slugs.has(affiliate.link.replace("/docs/", "")));
  assert.match(affiliate.answer, new RegExp(`${REFERRAL_PERCENT}%`));
  assert.doesNotMatch(affiliate.answer, /30%/);
});

test("the blog index, every post and the RSS feed render, and posts carry complete article schema", async () => {
  const { BLOG_POSTS } = await import("../shared/blog-posts.js");
  const { structuredDataProblems } = await import("../shared/site-audit-rules.js");
  for (const path of ["/blog", ...BLOG_POSTS.map((post) => `/blog/${post.slug}`)]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), `${path} is in the sitemap`);
    const html = await response.text();
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (match) => match[1]
    );
    assert.deepEqual(structuredDataProblems(blocks), [], path);
  }
  const feed = await get("/blog/feed.xml");
  assert.match(feed.headers.get("content-type"), /rss/);
  assert.equal(((await feed.text()).match(/<item>/g) || []).length, BLOG_POSTS.length);
});

test("every limit the help center quotes matches the code that enforces it", async () => {
  const { readFile } = await import("node:fs/promises");
  const { helpArticle } = await import("../shared/help-articles.js");
  const { PAID_API_CHECK_LIMITS } = await import("../worker/routes/public-check.js");
  const { GSC_LIMITS } = await import("../worker/routes/search-console-api.js");
  const { REFERRAL_PERCENT } = await import("../worker/lib/referrals.js");
  const { READ_ONLY_GRACE_DAYS, PAUSE_MONTHS, DUNNING_FOLLOW_UP_DAYS } = await import("../worker/lib/retention.js");
  const constant = async (file, name) => {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    const match = source.match(new RegExp(`const ${name} = ([^;\\n]+)`));
    assert.ok(match, `${name} in ${file}`);
    return match[1];
  };
  const number = async (file, name) => Number(await constant(file, name));
  const text = (slug) => JSON.stringify(helpArticle(slug));
  const words = ["zero", "once", "two"];
  const claims = [
    ["billing", `stay readable for ${READ_ONLY_GRACE_DAYS} days`],
    ["key-page-watch", `up to ${await number("shared/key-page-watch.js", "KEY_PAGE_LIMIT")} key pages`],
    ["ip-allowlist", `up to ${await number("shared/ip-allowlist.js", "MAX_ALLOWLIST_ENTRIES")} addresses or ranges`],
    [
      "ip-allowlist",
      `up to ${Number((await constant("worker/lib/ip-allowlist.js", "CACHE_MS")).replace(/_/g, "")) / 1000} seconds`
    ],
    ["excel-export", `up to ${(await constant("shared/xlsx.js", "MAX_ROWS")).replace(/_/g, "")} rows`],
    ["send-to-trackers", `up to ${await number("shared/trackers.js", "TRACKER_PUSH_LIMIT")} per click`],
    ["callrail", `import the last ${await number("shared/callrail.js", "CALLRAIL_FIRST_SYNC_DAYS")} days`],
    ["site-migration", `the Wayback Machine, up to ${await number("shared/migration-kit.js", "MIGRATION_URL_LIMIT")}`],
    ["bigquery-export", `up to ${await number("worker/lib/bigquery.js", "ROWS_PER_RUN")} rank or AI answer rows`],
    ["billing", `pick ${PAUSE_MONTHS.slice(0, -1).join(", ")} or ${PAUSE_MONTHS.at(-1)} months`],
    ["billing", `remind you on day ${DUNNING_FOLLOW_UP_DAYS.join(" and day ")}`],
    ["referrals", `${REFERRAL_PERCENT}% off their first Fix Pack`],
    [
      "api-keys",
      `Page checks: ${PAID_API_CHECK_LIMITS.keyHour} an hour and ${PAID_API_CHECK_LIMITS.keyDay} a day per key`
    ],
    [
      "api-keys",
      `${GSC_LIMITS.queryHour} queries an hour, ${GSC_LIMITS.inspectDay} URL inspections and ${GSC_LIMITS.opportunitiesDay} opportunity reports a day`
    ],
    ["add-sites-in-bulk", `Up to ${await number("worker/lib/site-claims.js", "BULK_SITE_MAX_ROWS")} rows per upload`],
    [
      "share-report",
      `a password (${await number("worker/routes/shares/bodies.js", "REPORT_SHARE_PASSWORD_MIN_LENGTH")} characters or more)`
    ],
    [
      "monitoring-and-alerts",
      `After ${words[await number("worker/lib/uptime.js", "FAILS_BEFORE_DOWN")]} failed checks`
    ],
    [
      "webhooks",
      `within ${(await number("worker/lib/webhooks.js", "WEBHOOK_DELIVERY_TIMEOUT_MS")) / 1000} seconds. A timeout, 408, 429 or 5xx is retried ${words[(await number("worker/lib/webhooks.js", "WEBHOOK_DELIVERY_MAX_ATTEMPTS")) - 1]}`
    ],
    [
      "webhooks",
      `then again after ${WEBHOOK_RETRY_DELAYS_MINUTES.slice(0, -1).join(", ")} and ${WEBHOOK_RETRY_DELAYS_MINUTES.at(-1)} minutes`
    ],
    ["webhooks", `limited to ${WEBHOOK_MANUAL_SENDS_PER_HOUR} an hour for each endpoint`],
    [
      "repair-queue",
      `${await number("worker/lib/fix-pack-delivery.js", "RERUN_AFTER_DAYS")} or more days after payment (within ${await number("worker/lib/fix-pack-delivery.js", "RERUN_FOR_DAYS")} days)`
    ],
    [
      "plans",
      `AI visibility on ${JSON.parse((await constant("worker/lib/ai-visibility.js", "AI_VISIBILITY_OFFERS")).replace(/^Object\.freeze\(|\)$/g, "").replace(/(\w+):/g, '"$1":')).proof_monitoring} sites`
    ]
  ];
  for (const [slug, claim] of claims) assert.ok(text(slug).includes(claim), `${slug}: "${claim}"`);
  assert.ok((await number("worker/lib/uptime.js", "CHECK_EVERY_MINUTES")) <= 15);
  assert.ok(text("monitoring-and-alerts").includes("about every 15 minutes"));
});

test("integrations, glossary, templates, comparisons and alternatives render, link up and carry clean schema", async () => {
  const { GROWTH_PATHS } = await import("../shared/growth-paths.js");
  const { GLOSSARY, GLOSSARY_BY_SLUG } = await import("../shared/glossary.js");
  const { TEMPLATES } = await import("../shared/templates.js");
  const { structuredDataProblems } = await import("../shared/site-audit-rules.js");
  for (const entry of GLOSSARY)
    for (const key of entry.related || []) assert.ok(GLOSSARY_BY_SLUG.has(key), `${entry.slug} -> ${key}`);
  assert.ok(GLOSSARY.length >= 60);
  for (const path of GROWTH_PATHS) {
    assert.ok(ROOT_PUBLIC_PATHS.includes(path), `${path} is in the sitemap`);
    const response = await get(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.equal((html.match(/<h1/g) || []).length, 1, path);
    const description = (html.match(/<meta name="description" content="([^"]*)"/)?.[1] || "").replace(
      /&[a-z#0-9]+;/g,
      "'"
    );
    assert.ok(
      description.length >= 50 && description.length <= 170,
      `${path} description is ${description.length} chars`
    );
    assert.match(html, new RegExp(`<link rel="canonical" href="https://seofixkit.com${path}"`), path);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.deepEqual(structuredDataProblems(blocks), [], path);
    for (const [, href] of html.matchAll(/href="https:\/\/seofixkit\.com(\/[^"#?]*)/g)) {
      if (/^\/(integrations|glossary|alternatives|vs)\//.test(href) || /^\/templates\/[^/]+$/.test(href))
        assert.ok(ROOT_PUBLIC_PATHS.includes(href), `${path} links to unknown page ${href}`);
    }
  }
  for (const item of TEMPLATES) {
    const response = await get(`/templates/${item.slug}/${item.filename}`);
    assert.equal(response.status, 200, item.slug);
    assert.match(response.headers.get("content-disposition"), /attachment/);
    assert.equal(await response.text(), item.content);
  }
  const assets = { fetch: async () => new Response("", { status: 404 }) };
  for (const path of ["/glossary/not-a-term", "/templates/seo-fix-tracker/other.csv", "/alternatives/nobody"]) {
    const response = await app.fetch(
      new Request(`https://seofixkit.com${path}`),
      { WAITLIST_DB: createTestD1(), ASSETS: assets },
      ctx
    );
    assert.equal(response.status, 404, path);
  }
});

test("pricing and the case study show only quotes the customer allowed and the founder approved", async () => {
  const db = createTestD1();
  const insert = `INSERT INTO customer_feedback (token, owner_email, asked_at, answered_at, recommend_score, quote,
    publish_ok, display_name, approved_at, first_score, latest_score) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const now = "2026-12-05T10:00:00Z";
  await db
    .prepare(insert)
    .bind("a", "a@x.test", now, now, 10, "Fixed in an afternoon <b>", 1, "Priya, acme.dev", now, 62, 94)
    .run();
  await db.prepare(insert).bind("b", "b@x.test", now, now, 9, "Not approved yet", 1, "Sam", null, 50, 90).run();
  await db.prepare(insert).bind("c", "c@x.test", now, now, 9, "No permission", 0, "Lee", now, 50, 90).run();
  for (const path of ["/pricing", "/proof"]) {
    const html = await (await app.fetch(new Request(`https://seofixkit.com${path}`), { WAITLIST_DB: db }, ctx)).text();
    assert.match(html, /Fixed in an afternoon &lt;b&gt;/, path);
    assert.match(html, /Score 62 → 94/, path);
    assert.doesNotMatch(html, /Not approved yet|No permission/, path);
  }
  assert.doesNotMatch(await (await get("/pricing")).text(), /What customers say/);
});

test("every in-app help link opens a real help article", async () => {
  const { readFile, readdir } = await import("node:fs/promises");
  const { helpArticle } = await import("../shared/help-articles.js");
  const files = (await readdir(new URL("../src", import.meta.url), { recursive: true })).filter((file) =>
    file.endsWith(".jsx")
  );
  const used = [];
  for (const file of files) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), "utf8");
    for (const match of source.matchAll(/<HelpLink article="([^"]+)"/g)) used.push(`${file}: ${match[1]}`);
    for (const match of source.matchAll(/href="\/docs\/([a-z0-9-]+)"/g)) used.push(`${file}: ${match[1]}`);
  }
  assert.ok(used.length >= 15, used.join("\n"));
  const ownPages = new Set(["api"]);
  for (const entry of used) {
    const slug = entry.split(": ")[1];
    assert.ok(ownPages.has(slug) || helpArticle(slug), entry);
  }
});

test("help and support answers say plainly when an owner switch keeps a feature off", async () => {
  const on = {
    WAITLIST_DB: createTestD1(),
    SEOFIXKIT_REFERRALS: "true",
    DODO_SEOFIXKIT_API_KEY: "key",
    DODO_SEOFIXKIT_ENVIRONMENT: "test_mode",
    DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
    GOOGLE_SITEMAP_SCOPE_READY: "true"
  };
  const fetchWith = (env, path) => app.fetch(new Request(`https://seofixkit.com${path}`), env, ctx);
  const offReferrals = await (await get("/docs/referrals")).text();
  assert.match(offReferrals, /Referrals aren(’|'|&#39;)t open yet/);
  assert.match(await (await get("/docs/referrals.md")).text(), /Referrals aren't open yet/);
  assert.doesNotMatch(await (await fetchWith(on, "/docs/referrals")).text(), /open yet/);
  assert.match(await (await get("/docs/google-search-console")).text(), /isn(’|'|&#39;)t switched on yet/);
  assert.doesNotMatch(await (await fetchWith(on, "/docs/google-search-console")).text(), /switched on yet/);
  const affiliate = async (env) =>
    (await (await fetchWith(env, "/api/support/answers")).json()).answers.find((entry) => entry.id === "affiliates");
  assert.match((await affiliate({ WAITLIST_DB: createTestD1() })).answer, /^Not yet/);
  assert.match((await affiliate(on)).answer, /^Yes/);
  assert.match(await (await get("/docs/company-sso")).text(), /isn(’|'|&#39;)t switched on yet/);
  const sso = { WAITLIST_DB: createTestD1(), GOOGLE_SSO_CLIENT_ID: "id", GOOGLE_SSO_CLIENT_SECRET: "secret" };
  assert.doesNotMatch(await (await fetchWith(sso, "/docs/company-sso")).text(), /switched on yet/);
  assert.equal((await affiliate(on)).whenOff, undefined);
});
