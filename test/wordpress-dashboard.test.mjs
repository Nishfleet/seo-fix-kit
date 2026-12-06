import assert from "node:assert/strict";
import test from "node:test";
import { WORDPRESS_PLUGIN_PHP } from "../shared/fix-apply/wordpress-plugin.js";
import {
  dashboardRanges,
  dashboardToken,
  setDashboardKey,
  wordpressDashboardData
} from "../worker/lib/wordpress-dashboard.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const env = (db) => ({ WAITLIST_DB: db, FIX_APPLY_ENCRYPTION_KEY: "dashboard-test-secret" });
const NOW = Date.parse("2026-12-06T12:00:00Z");

function world({ paid = true } = {}) {
  const db = createTestD1();
  db.insert("fix_connections", {
    id: "conn-wp-1",
    owner_email: "owner@example.com",
    provider: "wordpress",
    site_host: "acme-widgets.example",
    account_label: "editor",
    meta_json: "{}",
    credentials_sealed: "x",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  if (paid)
    db.insert("fix_requests", {
      id: "fr-1",
      report_id: "r1",
      owner_email: "owner@example.com",
      target_url: "https://acme-widgets.example/",
      target_host: "acme-widgets.example",
      status: "paid",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z"
    });
  const queries = [];
  const google = {
    googleConfigured: () => true,
    loadGoogleConnection: async () => ({ status: "active", scopes: "webmasters.readonly" }),
    accessTokenFor: async () => "token",
    grantedScopes: () => ({ searchConsole: true }),
    siteLinkFor: async () => ({ gscSiteUrl: "sc-domain:acme-widgets.example" }),
    querySearchAnalytics: async (accessToken, siteUrl, request) => {
      queries.push({ siteUrl, request });
      if (request.dimensions.includes("query")) return [{ keys: ["steel widgets"], clicks: 40, impressions: 900 }];
      if (request.dimensions.includes("page"))
        return [{ keys: ["https://acme-widgets.example/products/blue"], clicks: 25, impressions: 300 }];
      const current = request.startDate === dashboardRanges(NOW).current.startDate;
      return [{ clicks: current ? 120 : 100, impressions: 4000, ctr: 0.03, position: current ? 8.2 : 9.1 }];
    }
  };
  return { db, google, queries };
}

test("The WordPress dashboard widget gets this site's Search Console totals and top rows, with its site key only", async () => {
  const { db, google, queries } = world();
  const token = await dashboardToken(env(db), "conn-wp-1");
  const data = await wordpressDashboardData(
    env(db),
    { connectionId: "conn-wp-1", token, appOrigin: "https://seofixkit.com" },
    { now: NOW, google }
  );
  assert.deepEqual(data.current, { clicks: 120, impressions: 4000, ctr: 0.03, position: 8.2 });
  assert.equal(data.previous.clicks, 100);
  assert.deepEqual(data.queries, [{ key: "steel widgets", clicks: 40, impressions: 900 }]);
  assert.equal(data.pages[0].key, "https://acme-widgets.example/products/blue");
  assert.ok(queries.every((item) => item.siteUrl === "sc-domain:acme-widgets.example"));
  assert.deepEqual(dashboardRanges(NOW).current, { startDate: "2026-11-07", endDate: "2026-12-04" });

  await assert.rejects(
    wordpressDashboardData(env(db), { connectionId: "conn-wp-1", token: "0".repeat(64), appOrigin: "" }, { google }),
    (error) => error.status === 401
  );
  const unpaid = world({ paid: false });
  await assert.rejects(
    wordpressDashboardData(
      env(unpaid.db),
      { connectionId: "conn-wp-1", token: await dashboardToken(env(unpaid.db), "conn-wp-1"), appOrigin: "" },
      { google: unpaid.google }
    ),
    (error) => error.status === 402
  );

  const refused = await app.fetch(
    new Request("https://seofixkit.com/api/wordpress/dashboard?connection=conn-wp-1", {
      headers: { authorization: "Bearer nope" }
    }),
    env(db),
    {}
  );
  assert.equal(refused.status, 401);

  const fresh = await setDashboardKey(env(db), "conn-wp-1", true);
  assert.notEqual(fresh, token);
  const read = (key) =>
    wordpressDashboardData(env(db), { connectionId: "conn-wp-1", token: key, appOrigin: "" }, { now: NOW, google });
  assert.equal((await read(fresh)).current.clicks, 120);
  await assert.rejects(read(token), (error) => error.status === 401, "turning it on again retires the old key");
  await setDashboardKey(env(db), "conn-wp-1", false);
  await assert.rejects(read(fresh), (error) => error.status === 401, "turning the widget off revokes its key");
});

test("The plugin only fetches the widget from SEO Fix Kit, caches it, and skips the GA4 tag when another plugin adds one", () => {
  assert.match(WORDPRESS_PLUGIN_PHP, /0 === strpos\(\$url, 'https:\/\/seofixkit\.com\/'\)/);
  assert.match(WORDPRESS_PLUGIN_PHP, /set_transient\('seofixkit_dashboard_data', \$data, 6 \* HOUR_IN_SECONDS\)/);
  assert.match(WORDPRESS_PLUGIN_PHP, /defined\('GOOGLESITEKIT_VERSION'\)/);
  assert.match(WORDPRESS_PLUGIN_PHP, /preg_match\('\/\^G-\[A-Z0-9\]\{4,15\}\$\/'/);
});
