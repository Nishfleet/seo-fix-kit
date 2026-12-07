import assert from "node:assert/strict";
import test from "node:test";
import { edgeFixMap, edgeWorkerScript } from "../shared/fix-apply/edge.js";
import { applyFixes, previewFixes, rollbackFixes, verifyLive } from "../shared/fix-apply/engine.js";
import { blocksGooglebotRoot, validateOp } from "../shared/fix-apply/ops.js";
import {
  SHOPIFY_ROBOTS_FILE,
  SHOPIFY_THEME_EDIT_BLOCKED,
  createShopifyAdapter,
  robotsFromLiquid,
  robotsLiquid
} from "../shared/fix-apply/shopify.js";
import { suggestedRobotsTxt, suggestedSiteOps } from "../shared/fix-apply/site-tools.js";
import { createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { buildPlatformSeoAudit } from "../shared/platform-seo-audit.js";
import { fakeWordPress } from "./support/fake-wordpress.mjs";

const SITE = "https://acme-widgets.example";
const ROBOTS_URL = `${SITE}/robots.txt`;
const NEW_ROBOTS = "User-agent: *\nDisallow: /cart\n\nSitemap: https://acme-widgets.example/sitemap.xml\n";
const WP = {
  meta: { restRoot: `${SITE}/wp-json/`, pluginInstalled: true },
  credentials: { userLogin: "editor", appPassword: "abcd efgh ijkl" }
};
const check = (op) => validateOp(op, "acme-widgets.example");

test("robots.txt changes that would stop Google crawling the whole site are refused", () => {
  assert.equal(blocksGooglebotRoot("User-agent: *\nDisallow: /"), true);
  assert.equal(blocksGooglebotRoot("User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /"), false);
  assert.equal(blocksGooglebotRoot("User-agent: Googlebot\nDisallow: /*"), true);
  assert.equal(blocksGooglebotRoot("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow:"), false);
  assert.equal(blocksGooglebotRoot("User-agent: *\nDisallow: /admin"), false);
  const refused = check({ pageUrl: ROBOTS_URL, key: "robotsTxt", value: "User-agent: *\r\nDisallow: /\r\n" });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /stop Google/);
  const ok = check({ pageUrl: ROBOTS_URL, key: "robotsTxt", value: "User-agent: *  \r\nDisallow: /cart" });
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.op.value, "User-agent: *\nDisallow: /cart\n");
  assert.equal(check({ pageUrl: `${SITE}/about`, key: "robotsTxt", value: NEW_ROBOTS }).ok, false);
  assert.equal(
    check({ pageUrl: ROBOTS_URL, key: "crawlCleanup", value: "Feeds, attachments" }).op.value,
    "attachments, feeds"
  );
  assert.equal(check({ pageUrl: ROBOTS_URL, key: "crawlCleanup", value: "everything" }).ok, false);
});

test("WordPress: robots.txt and crawl cleanup go into the plugin's site settings, verify live and undo", async () => {
  const wp = fakeWordPress(SITE);
  wp.site.robotsTxt = "User-agent: *\nDisallow:\n";
  const adapter = createWordPressAdapter({ request: wp.handle });
  const ops = [
    check({ pageUrl: ROBOTS_URL, key: "robotsTxt", value: NEW_ROBOTS }).op,
    check({ pageUrl: ROBOTS_URL, key: "crawlCleanup", value: "attachments, replytocom" }).op
  ];
  const preview = await previewFixes(adapter, WP, ops);
  assert.equal(preview.unsupported.length, 0, preview.unsupported[0]?.reason);
  assert.equal(preview.rows[0].target.label, "Site settings");
  const result = await applyFixes(adapter, WP, ops);
  assert.equal(result.ok, true, result.error);
  assert.equal(wp.site.robotsTxt, NEW_ROBOTS);
  assert.deepEqual(wp.site.crawlCleanup, ["attachments", "replytocom"]);
  const verified = await verifyLive(async (url) => (url === ROBOTS_URL ? NEW_ROBOTS : ""), result.changes);
  assert.equal(verified.ok, true, JSON.stringify(verified.results));
  const back = await rollbackFixes(adapter, WP, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(wp.site.robotsTxt, "User-agent: *\nDisallow:\n");
  assert.deepEqual(wp.site.crawlCleanup, []);

  wp.site.physicalRobots = true;
  await assert.rejects(applyFixes(adapter, WP, [ops[0]]), /robots\.txt file on the server/);
});

test("Shopify: robots.txt becomes the theme's robots.txt.liquid, and undo deletes a file that wasn't there", async () => {
  const files = {};
  const calls = [];
  const adapter = createShopifyAdapter({
    request: async (url, init) => {
      const { query, variables } = JSON.parse(init.body);
      calls.push(query);
      if (/themes\(first: 1, roles: \[MAIN\]\)/.test(query)) {
        const content = files[SHOPIFY_ROBOTS_FILE];
        return Response.json({
          data: {
            themes: {
              nodes: [
                {
                  id: "gid://shopify/OnlineStoreTheme/1",
                  files: { nodes: content ? [{ filename: SHOPIFY_ROBOTS_FILE, body: { content } }] : [] }
                }
              ]
            }
          }
        });
      }
      assert.equal(variables.themeId, "gid://shopify/OnlineStoreTheme/1");
      if (/themeFilesUpsert/.test(query)) files[variables.files[0].filename] = variables.files[0].body.value;
      if (/themeFilesDelete/.test(query)) delete files[variables.files[0]];
      return Response.json({ data: { result: { userErrors: [] } } });
    },
    themeWrites: true
  });
  const connection = { meta: { shop: "acme.myshopify.com" }, credentials: { accessToken: "t" } };
  const op = check({ pageUrl: ROBOTS_URL, key: "robotsTxt", value: NEW_ROBOTS }).op;
  const result = await applyFixes(adapter, connection, [op]);
  assert.equal(result.ok, true, result.error);
  assert.equal(robotsFromLiquid(files[SHOPIFY_ROBOTS_FILE]), NEW_ROBOTS);
  assert.ok(files[SHOPIFY_ROBOTS_FILE].startsWith("{% raw %}"), "the rules are served as plain text, not Liquid");
  assert.equal(result.changes[0].before, null);
  const back = await rollbackFixes(adapter, connection, result.changes);
  assert.equal(back.ok, true, back.error);
  assert.equal(files[SHOPIFY_ROBOTS_FILE], undefined);
  assert.equal(robotsFromLiquid(robotsLiquid("a{% endraw %}b\n")), "ab\n");
  assert.ok(calls.some((query) => /themeFilesDelete/.test(query)));
});

test("Shopify: until theme writes are approved, robots.txt is a copy-paste edit and a refusal never says reconnect", async () => {
  const calls = [];
  const request = async (url, init) => {
    const { query } = JSON.parse(init.body);
    calls.push(query);
    return Response.json({
      errors: [
        {
          message: "Access denied for themeFilesUpsert field. Requires an approved exemption.",
          extensions: { code: "ACCESS_DENIED" }
        }
      ]
    });
  };
  const connection = { meta: { shop: "acme.myshopify.com" }, credentials: { accessToken: "t" } };
  const op = check({ pageUrl: ROBOTS_URL, key: "robotsTxt", value: NEW_ROBOTS }).op;

  const gated = createShopifyAdapter({ request });
  const preview = await previewFixes(gated, connection, [op]);
  assert.equal(preview.rows.length, 0);
  const [hand] = preview.unsupported;
  assert.equal(hand.reason, SHOPIFY_THEME_EDIT_BLOCKED);
  assert.equal(robotsFromLiquid(hand.copyText), NEW_ROBOTS, "the merchant gets the exact file to paste");
  assert.equal(hand.editUrl, "https://acme.myshopify.com/admin/themes/current/editor");
  assert.ok(!calls.some((query) => /themeFiles/.test(query)), "nothing is written to the theme");

  const approved = createShopifyAdapter({ request, themeWrites: true });
  const message = await applyFixes(approved, connection, [op]).then(
    (result) => JSON.stringify(result),
    (error) => error.message
  );
  assert.match(message, /hasn't approved theme edits/);
  assert.doesNotMatch(message, /reconnect/i, "reconnecting can't fix a missing exemption");
});

test("Edge worker serves an approved robots.txt and leaves crawl cleanup to the CMS", () => {
  const ops = [
    { pageUrl: ROBOTS_URL, key: "robotsTxt", value: NEW_ROBOTS },
    { pageUrl: ROBOTS_URL, key: "crawlCleanup", value: "feeds" }
  ];
  const map = edgeFixMap(ops, "acme-widgets.example");
  assert.deepEqual(map.pages["/robots.txt"], { robotsTxt: NEW_ROBOTS });
  assert.equal(map.skipped[0].reason, "needs the CMS");
  const script = edgeWorkerScript(ops, { siteHost: "acme-widgets.example" });
  assert.match(script, /fields\?\.robotsTxt/);
  assert.match(script, /text\/plain; charset=utf-8/);
});

test("Suggestions: a missing robots.txt, blocked answer bots and WordPress crawl waste each get one row", () => {
  const blocked = {
    origin: SITE,
    crawlerAccess: {
      sitemaps: [`${SITE}/sitemap.xml`],
      blockedSearch: [],
      blockedAnswerBots: [{ agent: "OAI-SearchBot", product: "ChatGPT search" }]
    }
  };
  const missing = suggestedRobotsTxt(blocked, { status: 404 });
  assert.equal(missing.value, `User-agent: *\nDisallow:\n\nSitemap: ${SITE}/sitemap.xml\n`);
  const live = "User-agent: OAI-SearchBot\nDisallow: /\n\nUser-agent: *\nDisallow:\n";
  const added = suggestedRobotsTxt(blocked, { status: 200, body: live });
  assert.match(added.value, /User-agent: OAI-SearchBot\nAllow: \/\n$/);
  assert.equal(check({ ...added }).ok, true);
  assert.equal(suggestedRobotsTxt(blocked, { status: 200, body: added.value }), null, "already added");
  assert.equal(suggestedRobotsTxt(blocked, { status: 503 }), null, "an outage is not a missing file");

  const page = (url, links) => ({
    url,
    finalUrl: url,
    rendered: { finalUrl: url, generator: "WordPress 6.9", links: links.map((href) => ({ href, text: "x" })) }
  });
  const report = {
    origin: SITE,
    pages: [
      page(`${SITE}/`, [
        `${SITE}/steel-widget/attachment/widget-photo/`,
        `${SITE}/steel-widget/feed/`,
        `${SITE}/feed/`,
        `${SITE}/steel-widget/?replytocom=12#respond`
      ])
    ]
  };
  report.platformSeoAudit = buildPlatformSeoAudit(report);
  const cleanup = report.platformSeoAudit.checks.wordpressCrawlCleanup;
  assert.deepEqual(cleanup.feeds, [`${SITE}/steel-widget/feed/`], "the main feed is fine");
  assert.equal(cleanup.attachments.length, 1);
  assert.equal(cleanup.replytocom.length, 1);
  assert.ok(report.platformSeoAudit.repairOpportunities.some((item) => /crawl waste/.test(item.title)));
  const row = suggestedSiteOps(report).find((op) => op.key === "crawlCleanup");
  assert.deepEqual(row, {
    pageUrl: ROBOTS_URL,
    key: "crawlCleanup",
    value: "attachments, feeds, replytocom",
    issueIds: ["suggest-crawl-cleanup"]
  });
});

test("Shopify app cost: weight and main-thread time are charged to the app that injected them", async () => {
  const { shopifyAppName } = await import("../shared/platform-seo-audit.js");
  assert.equal(
    shopifyAppName(
      "https://cdn.shopify.com/extensions/c7477707-4967-4f1b-b14f-c43437ae7fe4/judgeme-reviews-118/assets/widget.js"
    ),
    "Judgeme Reviews"
  );
  assert.equal(
    shopifyAppName("https://cdn.shopify.com/extensions/f836e57e-be90-416d-9e2d-5b8e1764d6e7/0.0.0/assets/quiz.js"),
    "App extension f836e57e (quiz)"
  );
  assert.equal(shopifyAppName("https://static.klaviyo.com/onsite/js/klaviyo.js"), "Klaviyo");
  assert.equal(shopifyAppName("https://cdn.shopify.com/s/files/1/0001/t/3/assets/theme.js"), "");
  const resources = (kb) => [
    { url: "https://cdn.shopify.com/s/files/1/0001/t/3/assets/theme.js", type: "script", sizeBytes: 90_000 },
    { url: "https://static.klaviyo.com/onsite/js/klaviyo.js", type: "script", sizeBytes: kb * 1024 },
    { url: "https://cdn.judge.me/widget.css", type: "stylesheet", sizeBytes: 10 * 1024 }
  ];
  const page = (path) => ({
    url: `https://shop.example${path}`,
    rendered: {
      finalUrl: `https://shop.example${path}`,
      generator: "Shopify",
      scripts: [{ src: "https://cdn.shopify.com/s/files/1/0001/t/3/assets/theme.js" }],
      scriptMainThread: [
        { url: "https://static.klaviyo.com/onsite/js/klaviyo.js", ms: 180 },
        { url: "https://cdn.shopify.com/s/files/1/0001/t/3/assets/theme.js", ms: 400 }
      ]
    },
    resourceWaterfall: { resources: resources(120) }
  });
  const audit = buildPlatformSeoAudit({ pages: [page("/"), page("/products/lamp")] });
  assert.equal(audit.summary.shopifyApps, 2);
  assert.equal(audit.checks.shopifyApps.status, "needs_review");
  assert.deepEqual(
    audit.checks.shopifyApps.apps.map((app) => [app.name, app.perPageKb, app.perPageMs]),
    [
      ["Klaviyo", 120, 180],
      ["Judge.me", 10, 0]
    ]
  );
  const repair = audit.repairOpportunities.find((item) => item.title === "Shopify apps are slowing your store");
  assert.match(repair.proof, /Heaviest: Klaviyo \(120 KB, 180 ms main thread per page\), Judge\.me \(10 KB per page\)/);
});
