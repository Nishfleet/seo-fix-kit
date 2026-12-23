import { bindings, defineConfig, exports, triggers } from "cf/config";

/** @description A second Worker that watches seofixkit.com from outside the main Worker: its own cron, its own
 * alert path and its own state, so a bad deploy, a crash loop or a D1 outage on the main Worker can't silence it.
 * The D1 binding is only for writing alert rows the admin page lists; alerts never wait on it. */
export default defineConfig(({ isPreview }) => ({
  worker: {
    name: "seo-fix-kit-watchdog",
    compatibilityDate: "2026-05-20",
    entrypoint: "index.js",
    workersDev: false,
    previewUrls: false,
    observability: { enabled: true, headSamplingRate: 1 },
    domains: [],
    exports: {
      WatchdogState: exports.durableObject({ storage: "sqlite" })
    },
    triggers: isPreview ? [] : [triggers.scheduled({ schedule: "*/5 * * * *" })],
    env: {
      WATCHDOG_SITE: bindings.text("https://seofixkit.com"),
      WATCHDOG_EMAIL_TO: bindings.text("support@seofixkit.com"),
      WATCHDOG_EMAIL_FROM: bindings.text("support@seofixkit.com"),
      EMAIL: bindings.sendEmail({}),
      STATE: bindings.durableObject({ worker: "seo-fix-kit-watchdog", exportName: "WatchdogState" }),
      WAITLIST_DB: bindings.d1({
        name: "seofixkit_waitlist",
        id: "887316c4-ca9d-4068-a7fa-1f530b479437"
      })
    }
  }
}));
