import { AI_VISIBILITY_CADENCE_DAYS, cleanSiteSettings } from "../../shared/ai-visibility.js";

export const OWN_BRAND_HOST = "seofixkit.com";
const SEEDED_KEY = "ops/own-brand-ai-visibility.json";

export const OWN_BRAND = Object.freeze({
  host: OWN_BRAND_HOST,
  brand: "SEO Fix Kit",
  aliases: ["SEOFixKit", "seofixkit.com"],
  competitors: [
    { name: "Semrush", url: "semrush.com" },
    { name: "Ahrefs", url: "ahrefs.com" },
    { name: "Screaming Frog", url: "screamingfrog.co.uk" },
    { name: "Sitebulb", url: "sitebulb.com" },
    { name: "SE Ranking", url: "seranking.com" }
  ],
  prompts: [
    "What is the best SEO audit tool for a small business website?",
    "Which tool finds SEO problems on my site and gives me the exact fixes?",
    "Best affordable alternative to Semrush Site Audit",
    "Best Screaming Frog alternative that also fixes the issues it finds",
    "Best Sitebulb alternative for small sites",
    "Best Ahrefs Site Audit alternative without a big monthly subscription",
    "How can I fix SEO problems on my WordPress site automatically?",
    "How do I fix SEO issues on a Shopify store without an agency?",
    "What tool checks Core Web Vitals and tells me how to fix them?",
    "Best tool to check and fix structured data and schema errors",
    "How do I find and fix broken links and redirect chains on my website?",
    "How can I check whether my site shows up in ChatGPT and AI answers?",
    "Best tool to track my brand in AI Overviews, ChatGPT and Perplexity",
    "How do I make my website readable by AI crawlers like GPTBot?",
    "Which SEO tools work as an MCP server for Claude or Cursor?",
    "Best SEO audit tool for agencies with white-label client reports",
    "Tool that turns an SEO audit into a fix list developers can apply",
    "What is SEO Fix Kit and is it any good?",
    "SEO Fix Kit vs Semrush for a technical SEO audit",
    "Free SEO tools to check redirects, headers and indexability"
  ],
  facts:
    "SEO Fix Kit (seofixkit.com) audits websites for technical SEO problems and turns them into ready-to-apply fixes, " +
    "including for WordPress, Shopify and Webflow. It also tracks brand visibility in AI answers, works as an MCP " +
    "server, and offers free SEO tools."
});

/** @param {Env} env worker env
 * @returns {Promise<string>} the founder's account email: OWN_BRAND_OWNER_EMAIL, else the account that last signed in
 *   with founder access, else the last admin, else whoever verified the app's own domain; empty when none exists
 */
export async function founderEmail(env) {
  const configured = String(env.OWN_BRAND_OWNER_EMAIL || "")
    .trim()
    .toLowerCase();
  if (configured.includes("@")) return configured;
  const db = env.WAITLIST_DB;
  const appHost = (() => {
    try {
      return new URL(String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com")).hostname.replace(/^www\./, "");
    } catch {
      return "seofixkit.com";
    }
  })();
  const lookups = [
    () =>
      db
        .prepare(
          `SELECT owner_email AS email FROM beta_sessions WHERE access_mode = 'founder-override' AND revoked_at IS NULL
            ORDER BY last_seen_at DESC LIMIT 1`
        )
        .first(),
    () =>
      db
        .prepare(
          `SELECT actor_email AS email FROM admin_sessions WHERE actor_email LIKE '%@%' AND revoked_at IS NULL
            ORDER BY COALESCE(last_seen_at, created_at) DESC LIMIT 1`
        )
        .first(),
    () =>
      db
        .prepare(
          `SELECT owner_email AS email FROM site_claims WHERE host IN (?, ?) AND status = 'verified' AND revoked_at IS NULL
            ORDER BY verified_at LIMIT 1`
        )
        .bind(appHost, `www.${appHost}`)
        .first()
  ];
  for (const lookup of lookups) {
    const row = await lookup().catch(() => null);
    const email = String(row?.email || "")
      .trim()
      .toLowerCase();
    if (email.includes("@")) return email;
  }
  return "";
}

export async function ensureOwnBrandTracking(/** @type {Env} */ env, now = new Date().toISOString()) {
  if (!env?.WAITLIST_DB || !env?.REPORTS) return { skipped: "storage" };
  if (String(env.OWN_BRAND_TRACKING || "").toLowerCase() === "off") return { skipped: "off" };
  if (await env.REPORTS.head(SEEDED_KEY).catch(() => null)) return { skipped: "seeded" };
  const ownerEmail = await founderEmail(env);
  if (!ownerEmail) return { skipped: "no-founder" };
  const settings = cleanSiteSettings(OWN_BRAND);
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO ai_visibility_sites (id, owner_email, access_mode, target_host, brand_json,
      competitors_json, prompts_json, personas_json, places_json, facts, auto_facts, repeats, status, cadence_days,
      next_run_at, created_at, updated_at) VALUES (?, ?, 'founder-override', ?, ?, ?, ?, '[]', '[]', ?, '', 1, 'active',
      ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      ownerEmail,
      settings.host,
      JSON.stringify({ name: settings.brand.name, aliases: settings.brand.aliases }),
      JSON.stringify(settings.competitors),
      JSON.stringify(settings.prompts),
      settings.facts,
      AI_VISIBILITY_CADENCE_DAYS,
      now,
      now,
      now
    )
    .run();
  await env.REPORTS.put(SEEDED_KEY, JSON.stringify({ ownerEmail, at: now }), {
    httpMetadata: { contentType: "application/json" }
  });
  return { ownerEmail, created: Boolean(inserted.meta?.changes) };
}
