import { bindings, defineConfig, exports, triggers } from "cf/config";

// Previews reject `triggers` ("Preview uploads from Build Output don't support
// the `triggers` field"), so the cron and queue consumers apply only to the real
// Worker; cf sets isPreview on `cf previews deploy`. Same shape as 0509's config.
// Previews run a PR's code, so they never get production data, email, queues or secrets. They deploy to their
// own Worker and staging D1/R2 named by PREVIEW_WORKER, PREVIEW_D1_ID and PREVIEW_R2_BUCKET (docs/operations.md).
const productionBindings = {
  WAITLIST_DB: bindings.d1({
    name: "seofixkit_waitlist",
    id: "887316c4-ca9d-4068-a7fa-1f530b479437"
  }),
  REPORTS: bindings.r2({
    name: "seofixkit-reports"
  }),
  EMAIL: bindings.sendEmail({}),
  AUDIT_QUEUE: bindings.queue({
    name: "seofixkit-audit-jobs"
  }),
  DATABASE_ID: bindings.text("887316c4-ca9d-4068-a7fa-1f530b479437"),
  BACKUP_BUCKET: bindings.r2({
    name: "seofixkit-backups"
  }),
  BACKUP_WORKFLOW: bindings.workflow({
    name: "d1-backup-workflow",
    worker: "seo-fix-kit",
    exportName: "D1BackupWorkflow"
  })
};

const previewBindings = () => ({
  WAITLIST_DB: bindings.d1({
    name: "seofixkit_preview",
    id: process.env.PREVIEW_D1_ID || "unset"
  }),
  REPORTS: bindings.r2({
    name: process.env.PREVIEW_R2_BUCKET || "unset"
  }),
  DATABASE_ID: bindings.text(process.env.PREVIEW_D1_ID || "unset"),
  PREVIEW_DEPLOYMENT: bindings.text("true")
});

export default defineConfig(({ isPreview }) => ({
  worker: {
    name: isPreview ? process.env.PREVIEW_WORKER || "seo-fix-kit-preview" : "seo-fix-kit",
    compatibilityDate: "2026-05-20",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "worker/index.js",
    workersDev: false,
    // Version URLs on, so a preview gets a link; workers.dev stays off (drive's shape).
    previewUrls: true,
    // Query strings stay out of logs and traces, since sign-in callbacks carry one-time values there.
    observability: {
      enabled: true,
      headSamplingRate: 1,
      redactQueryString: true
    },
    assets: {
      notFoundHandling: "404-page",
      runWorkerFirst: true
    },
    // seofixkit.com and www are attached outside this file: as the Worker's own custom domains, or to the
    // Pages front door in edge/ (server/front-door-cutover.mjs moves them either way). An empty list
    // leaves whatever is attached alone on deploy; listing them here would pull them back off Pages.
    domains: [],
    exports: {
      ...(isPreview
        ? {}
        : {
            D1BackupWorkflow: exports.workflow({
              name: "d1-backup-workflow",
              schedules: "0 0 * * *"
            })
          }),
      // Every Shopify Admin API call leaves from this object, created with locationHint "enam", so the
      // Shopify app IP allowlist can name AS13335 for the United States and Canada only. Previews can't
      // create Durable Object classes, so there Shopify calls go out directly.
      ...(isPreview ? {} : { ShopifyEgress: exports.durableObject({ storage: "sqlite" }) })
    },
    triggers: isPreview
      ? []
      : [
          // One trigger per lane in worker/lib/scheduled.js (CRON_LANES): each lane gets its
          // own CPU, wall and subrequest budget, and every lane still runs every 15 minutes.
          triggers.scheduled({ schedule: "*/15 * * * *" }),
          triggers.scheduled({ schedule: "1,16,31,46 * * * *" }),
          triggers.scheduled({ schedule: "2,17,32,47 * * * *" }),
          triggers.scheduled({ schedule: "3,18,33,48 * * * *" }),
          triggers.scheduled({ schedule: "4,19,34,49 * * * *" }),
          triggers.queue({
            deadLetterQueue: "seofixkit-audit-dlq",
            maxBatchSize: 1,
            maxConcurrency: 20,
            maxRetries: 2,
            name: "seofixkit-audit-jobs"
          }),
          triggers.queue({
            deadLetterQueue: "seofixkit-email-events-dlq",
            maxBatchSize: 10,
            maxRetries: 3,
            name: "seofixkit-email-events"
          })
        ],
    env: {
      DODO_SEOFIXKIT_BRAND_ID: bindings.text("brnd_0NfFwMVcHJSgp3RkhFpTi"),
      DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: bindings.text("pdt_0NfFwlntrooPljJUYoXK8"),
      DODO_SEOFIXKIT_ENVIRONMENT: bindings.text("live"),
      DODO_SEOFIXKIT_ADAPTIVE_CURRENCY_FEES_INCLUSIVE: bindings.text("true"),
      DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: bindings.text("pdt_0Nt9oJp7GlGEsXQgKk4my"),
      DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: bindings.text("pdt_0Nt9otZQKkcIfv06jACHf"),
      SEOFIXKIT_TEASER_REPORTS: bindings.text("true"),
      SEOFIXKIT_LAUNCH_DATE: bindings.text("2026-12-14"),
      // The commit and build time this bundle was built from, read by /api/health so the deploy smoke can
      // prove the new build serves. CI builds with GITHUB_SHA set; a local build reports "unknown".
      BUILD_SHA: bindings.text(process.env.BUILD_SHA || process.env.GITHUB_SHA || "unknown"),
      BUILD_TIME: bindings.text(process.env.BUILD_TIME || new Date().toISOString()),
      INTERNAL_EMAIL_DOMAINS: bindings.text(
        "0509.io,0509.in,inish.in,aiconverter.app,siterep.net,tinystudio.io,tinystudio.in,seofixkit.com"
      ),
      ...(isPreview ? previewBindings() : productionBindings),
      BROWSER: bindings.browser({}),
      ...(isPreview
        ? {}
        : { SHOPIFY_EGRESS: bindings.durableObject({ worker: "seo-fix-kit", exportName: "ShopifyEgress" }) }),
      ASSETS: bindings.assets(),
      VERSION_METADATA: bindings.versionMetadata(),
      ACCOUNT_ID: bindings.text("f670a698e17bf160c8e4679823e68916")
    }
  }
}));
