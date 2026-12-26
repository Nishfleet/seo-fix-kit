import { rollbackFixes } from "../../../shared/fix-apply/engine.js";
import { normalizeShopDomain } from "../../../shared/fix-apply/shopify.js";
import { webflowHosts } from "../../../shared/fix-apply/webflow.js";
import { revokeWordPressAppPassword } from "../../../shared/fix-apply/wordpress.js";
import {
  adapterFor,
  customerSiteRequest,
  deleteConnectionRow,
  listConnections,
  loadConnection,
  providerAvailability,
  webflowClient,
  vendorRequest
} from "../../lib/fix-connections.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { hmacSha256Base64, timingSafeEqualText } from "../../lib/secret-box.js";
import { parseJson } from "../../lib/text.js";
import {
  endShopifyPlansForShop,
  shopifyOneTimePurchaseUpdated,
  shopifySubscriptionUpdated
} from "../billing/shopify-charges.js";
import { filterVisible } from "../../lib/team-sites.js";
import { cmsFixSession } from "./common.js";
import { setQueueStatus, finishApplication } from "./apply.js";

export async function listFixConnections(request, env) {
  const base = await cmsFixSession(request, env);
  if (base.response) return base.response;
  return jsonNoStore({
    ok: true,
    providers: providerAvailability(env),
    connections: filterVisible(base.access, await listConnections(env, base.access.ownerEmail), (row) => row.siteHost)
  });
}

const UNINSTALL_NOTES = {
  wordpress:
    "Deleting the SEO Fix Kit Connector plugin removes its saved check, the fields it kept itself and the app passwords it was given. Fields written into your SEO plugin stay unless you undo them here first.",
  shopify:
    "Uninstalling the Shopify app ends its billing and removes our access. Shopify keeps the titles and descriptions we wrote unless you undo them here first.",
  webflow: "Removing access in Webflow keeps the fields we wrote unless you undo them here first."
};

async function appliedForConnection(env, ownerEmail, connectionId) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_applications WHERE owner_email = ? AND connection_id = ? AND status IN ('applied', 'partially_applied', 'partially_rolled_back')
      ORDER BY created_at DESC LIMIT 200`
  )
    .bind(ownerEmail, connectionId)
    .all();
  return rows.results || [];
}

async function ownedConnection(request, env, params) {
  const base = await cmsFixSession(request, env);
  if (base.response) return base;
  let connection;
  try {
    connection = await loadConnection(env, base.access.ownerEmail, params.id);
  } catch (error) {
    return { response: jsonNoStore({ error: String(error?.message || error).slice(0, 300) }, 409) };
  }
  if (!connection) return { response: jsonNoStore({ error: "Connection not found." }, 404) };
  return { access: base.access, connection };
}

export async function getUninstallCheck(request, env, params) {
  const owned = await ownedConnection(request, env, params);
  if (owned.response) return owned.response;
  const rows = await appliedForConnection(env, owned.access.ownerEmail, owned.connection.id);
  const changes = rows.flatMap((row) =>
    parseJson(row.changes_json, []).map((change) => ({
      pageUrl: change.pageUrl,
      key: change.key,
      before: change.before ?? "",
      after: change.after ?? "",
      appliedAt: row.applied_at
    }))
  );
  return jsonNoStore({
    ok: true,
    provider: owned.connection.provider,
    siteHost: owned.connection.siteHost,
    applications: rows.length,
    changes: changes.slice(0, 500),
    note: UNINSTALL_NOTES[owned.connection.provider] || ""
  });
}

export async function revertAllFixes(request, env, params) {
  const owned = await ownedConnection(request, env, params);
  if (owned.response) return owned.response;
  const adapter = adapterFor(owned.connection.provider, env);
  if (!adapter) return jsonNoStore({ error: "Unknown CMS." }, 400);
  const totals = { applications: 0, restored: 0, changedSince: 0, failed: 0, publishHeld: "" };
  for (const row of await appliedForConnection(env, owned.access.ownerEmail, owned.connection.id)) {
    let result;
    try {
      result = await rollbackFixes(adapter, owned.connection, parseJson(row.changes_json, []), {
        publish: Boolean(row.published)
      });
    } catch (error) {
      return jsonNoStore(
        { ...totals, error: `Your CMS could not be reached: ${String(error?.message || error).slice(0, 300)}` },
        502
      );
    }
    totals.applications += 1;
    totals.restored += result.restored.length + result.alreadyRestored.length;
    totals.changedSince += result.changedSince.length;
    totals.failed += result.failed.length;
    totals.publishHeld ||= result.publishHeld || "";
    await finishApplication(env, row.id, result.ok ? "rolled_back" : "partially_rolled_back", {
      error: result.error || result.failed[0]?.error || "",
      result: {
        restored: result.restored.length,
        changedSince: result.changedSince.length,
        failed: result.failed.length,
        ...(result.publishHeld && { publishHeld: result.publishHeld })
      },
      rolledBackAt: new Date().toISOString()
    });
    await setQueueStatus(
      env,
      { access: owned.access, reportId: row.report_id },
      [...result.restored, ...result.alreadyRestored].flatMap((change) => change.issueIds || []),
      "open"
    );
    if (result.rateLimited) return jsonNoStore({ ok: false, ...totals, rateLimited: true, error: result.error }, 429);
  }
  return jsonNoStore({ ok: totals.failed === 0, ...totals });
}

export async function deleteFixConnection(request, env, params) {
  const base = await cmsFixSession(request, env);
  if (base.response) return base.response;
  let connection;
  try {
    connection = await loadConnection(env, base.access.ownerEmail, params.id);
  } catch {
    connection = null;
  }
  const revoked = connection ? await revokeAccess(env, connection) : false;
  const deleted = await deleteConnectionRow(env, base.access.ownerEmail, params.id);
  if (!deleted) return jsonNoStore({ error: "Connection not found." }, 404);
  return jsonNoStore({ ok: true, revoked });
}

async function revokeAccess(env, connection) {
  try {
    if (connection.provider === "wordpress")
      return (await revokeWordPressAppPassword(customerSiteRequest, connection)) > 0;
    if (connection.provider === "shopify") {
      const response = await vendorRequest(`https://${connection.meta.shop}/admin/api_permissions/current.json`, {
        method: "DELETE",
        headers: { "x-shopify-access-token": connection.credentials.accessToken }
      });
      return response.ok;
    }
    if (connection.provider === "webflow") {
      const client = webflowClient(env, connection.meta?.region === "eu" ? "eu" : "us");
      if (!client) return false;
      const response = await vendorRequest(`${webflowHosts(connection).app}/oauth/revoke_authorization`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_id: client.id,
          client_secret: client.secret,
          access_token: connection.credentials.accessToken
        })
      });
      return response.ok;
    }
    if (connection.provider === "hubspot" && connection.credentials.refreshToken) {
      const response = await vendorRequest(
        `https://api.hubapi.com/oauth/v1/refresh-tokens/${encodeURIComponent(connection.credentials.refreshToken)}`,
        { method: "DELETE" }
      );
      return response.ok;
    }
  } catch (error) {
    console.error("CMS access revoke failed", {
      provider: connection.provider,
      error: error?.message || String(error)
    });
  }
  return false;
}

export async function shopifyWebhook(request, env) {
  if (!env.SHOPIFY_API_SECRET) return json({ error: "Not configured." }, 503);
  const raw = await request.text();
  const expected = await hmacSha256Base64(env.SHOPIFY_API_SECRET, raw);
  if (!timingSafeEqualText(expected, request.headers.get("x-shopify-hmac-sha256") || "")) {
    return json({ error: "Bad signature." }, 401);
  }
  const topic = request.headers.get("x-shopify-topic") || "";
  const shop = normalizeShopDomain(request.headers.get("x-shopify-shop-domain") || "");
  if (shop && topic === "app_subscriptions/update") {
    await shopifySubscriptionUpdated(env, shop, parseJson(raw, {}));
  }
  if (shop && topic === "app_purchases_one_time/update") {
    await shopifyOneTimePurchaseUpdated(env, shop, parseJson(raw, {}));
  }
  if (shop && (topic === "app/uninstalled" || topic === "shop/redact")) {
    await endShopifyPlansForShop(env, shop);
    await env.WAITLIST_DB.prepare(
      `DELETE FROM fix_connections WHERE provider = 'shopify' AND json_extract(meta_json, '$.shop') = ?`
    )
      .bind(shop)
      .run();
  }
  return json({ ok: true });
}
