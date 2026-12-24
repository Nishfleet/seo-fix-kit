import { isEmailConfigured } from "../../shared/fulfillment.js";
import { VERSION } from "../../shared/audit-basics.js";
import { rootSitemap } from "../../shared/root-sitemap.js";
import { indexNowKeyFileBody, indexNowKeyFilePaths } from "../../shared/index-now.js";
import { ownRobotsTxt } from "../../shared/ai-access-policy.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import { maintenanceOn } from "../lib/error-pages.js";
import { getCronHealth, getSyntheticHealth, recordOpsReport } from "../lib/reliability.js";
import { referralsOn } from "../lib/referrals.js";
import { lazy, originOf, route, textResponse } from "../lib/route-kit.js";
import { localizedSitemap } from "../routes/localized-pages.js";
import { llmsFullText } from "../routes/help.js";
import * as pages from "../routes/pages.js";
import * as status from "../routes/status.js";
import { refreshEngineHealth } from "../lib/ai-answer-engines.js";

const getDeepHealth = lazy(() => import("../routes/health.js"), "getDeepHealth");
const sendTestOpsAlert = lazy(() => import("../routes/admin.js"), "sendTestOpsAlert");

export const siteFeatures = (env) => ({ referrals: referralsOn(env) });

export function register(app) {
  app.get("/api/health", (c) =>
    jsonNoStore({
      ok: true,
      service: "seo-fix-kit",
      runtime: "cloudflare-worker",
      browserRun: Boolean(c.env.BROWSER),
      waitlistDb: Boolean(c.env.WAITLIST_DB),
      emailNotifications: isEmailConfigured(c.env),
      maintenance: maintenanceOn(c.env),
      version: VERSION,
      build: {
        sha: c.env.BUILD_SHA || "unknown",
        time: c.env.BUILD_TIME || "",
        versionId: c.env.VERSION_METADATA?.id || ""
      }
    })
  );
  /** @description What the Worker sees of a request (never the IP itself), so a front door in front of it can be
   * checked: host and scheme as received, the visitor's country and data centre, and whether a client IP arrived. */
  app.get("/api/edge-check", (c) => {
    const url = new URL(c.req.url);
    const cf = /** @type {{ country?: string, colo?: string, asn?: number } | undefined} */ (c.req.raw.cf);
    return jsonNoStore({
      host: url.hostname,
      https: url.protocol === "https:",
      country: cf?.country || null,
      colo: cf?.colo || null,
      asn: cf?.asn || null,
      clientIp: Boolean(c.req.header("cf-connecting-ip"))
    });
  });
  app.get("/api/status", route(status.getStatusJson));
  app.all("/api/deep-health", route(getDeepHealth));
  app.get("/api/health/synthetic", route(getSyntheticHealth));
  app.get("/api/health/cron", route(getCronHealth));
  app.post("/api/ops/report", route(recordOpsReport));
  app.post("/api/ops/test-alert", route(sendTestOpsAlert));

  app.get("/.well-known/api-catalog", (c) => {
    const origin = originOf(c);
    return textResponse(
      JSON.stringify({
        linkset: [
          {
            anchor: `${origin}/v1`,
            "service-desc": [{ href: `${origin}/openapi.json`, type: "application/openapi+json" }],
            "service-doc": [{ href: `${origin}/docs/api`, type: "text/html" }],
            "service-meta": [{ href: `${origin}/.well-known/mcp/server-card.json`, type: "application/json" }]
          }
        ]
      }),
      'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
      { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" }
    );
  });

  app.get("/.well-known/agents.json", (c) => {
    const origin = originOf(c);
    return textResponse(
      JSON.stringify({
        version: "0.1",
        site: origin,
        name: "SEO Fix Kit",
        description: "Google and AI search audits with evidence and a fix for every problem.",
        contact: "support@seofixkit.com",
        policies: { robots: `${origin}/robots.txt`, terms: `${origin}/terms`, llms: `${origin}/llms.txt` },
        agents: [
          {
            name: "SEO Fix Kit MCP server",
            description: "Run audits, read issues and fixes, and work with Search Console and Bing data.",
            protocol: "mcp",
            url: `${origin}/mcp`,
            card: `${origin}/.well-known/mcp/server-card.json`,
            authentication: "oauth2"
          },
          {
            name: "SEO Fix Kit agent desk",
            description: "Answers questions about SEO Fix Kit from its own docs and pages.",
            protocol: "a2a",
            url: `${origin}/a2a`,
            card: `${origin}/.well-known/agent-card.json`,
            authentication: "none"
          },
          {
            name: "SEO Fix Kit answers",
            description: "NLWeb-style answers from our docs, like /ask?query=pricing.",
            protocol: "nlweb",
            url: `${origin}/ask`,
            authentication: "none"
          },
          {
            name: "SEO Fix Kit API",
            description: "REST API for audits, issues and site data.",
            protocol: "openapi",
            url: `${origin}/openapi.json`,
            authentication: "bearer"
          }
        ]
      }),
      "application/json; charset=utf-8",
      { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" }
    );
  });

  app.get("/robots.txt", (c) => textResponse(ownRobotsTxt(originOf(c)), "text/plain; charset=utf-8"));
  // upstream: https://www.indexnow.org/documentation — the key file is served at the spec root and at the .well-known alias.
  for (const keyPath of indexNowKeyFilePaths()) {
    app.get(keyPath, () =>
      textResponse(indexNowKeyFileBody(), "text/plain; charset=utf-8", { "x-robots-tag": "noindex, nofollow" })
    );
  }
  app.get("/indexnow/:file", (c) => {
    const match = /^([A-Za-z0-9-]{8,128})\.txt$/.exec(c.req.param("file"));
    if (!match)
      return new Response("Not found", {
        status: 404,
        headers: secureHeaders({ "content-type": "text/plain; charset=utf-8" })
      });
    return textResponse(match[1], "text/plain; charset=utf-8", { "x-robots-tag": "noindex, nofollow" });
  });
  app.get("/sitemap.xml", async (c) => {
    const origin = originOf(c);
    return textResponse(
      await localizedSitemap(c.env, origin, rootSitemap(origin, siteFeatures(c.env))),
      "application/xml; charset=utf-8"
    );
  });
  app.get("/llms.txt", async (c) => {
    await refreshEngineHealth(c.env);
    return textResponse(pages.llmsText(originOf(c), c.env), "text/plain; charset=utf-8");
  });
  app.get("/llms-full.txt", (c) => textResponse(llmsFullText(originOf(c), c.env), "text/plain; charset=utf-8"));

  app.get("/status/feed.xml", async (c) =>
    textResponse(
      status.statusFeed(originOf(c), await status.statusHistory(c.env)),
      "application/atom+xml; charset=utf-8",
      {
        "cache-control": "public, max-age=300"
      }
    )
  );
}
