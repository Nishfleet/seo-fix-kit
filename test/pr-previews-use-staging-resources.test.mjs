import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const PRODUCTION_DB = "887316c4-ca9d-4068-a7fa-1f530b479437";

/** @param {boolean} isPreview */
async function configFor(isPreview) {
  const { default: config } = await import("../cloudflare.config.ts");
  return typeof config === "function" ? config({ isPreview }) : config;
}

test("a PR preview deploys to its own Worker with no production data, email, queue or backups", async () => {
  const preview = await configFor(true);
  const serialized = JSON.stringify(preview);
  assert.notEqual(preview.worker.name, "seo-fix-kit");
  assert.ok(!serialized.includes(PRODUCTION_DB), "no production D1 id");
  for (const name of [
    "seofixkit-reports",
    "seofixkit-backups",
    "seofixkit-audit-jobs",
    "seofixkit-email-events",
    "d1-backup-workflow"
  ]) {
    assert.ok(!serialized.includes(name), `no ${name}`);
  }
  for (const binding of ["EMAIL", "AUDIT_QUEUE", "BACKUP_BUCKET", "BACKUP_WORKFLOW", "SHOPIFY_EGRESS"]) {
    assert.equal(preview.worker.env[binding], undefined, `no ${binding}`);
  }
  assert.deepEqual(preview.worker.triggers, []);
});

test("the production Worker keeps its data, email, queue and backup bindings", async () => {
  const production = await configFor(false);
  assert.equal(production.worker.name, "seo-fix-kit");
  assert.ok(JSON.stringify(production.worker.env.WAITLIST_DB).includes(PRODUCTION_DB));
  for (const binding of ["REPORTS", "EMAIL", "AUDIT_QUEUE", "BACKUP_BUCKET", "BACKUP_WORKFLOW"]) {
    assert.ok(production.worker.env[binding], `${binding} is bound`);
  }
});

test("the production Worker reads bounce and complaint events from the email events queue", async () => {
  const { EMAIL_EVENTS_QUEUE } = await import("../worker/lib/email-guard.js");
  const production = await configFor(false);
  const consumer = production.worker.triggers.find((trigger) => JSON.stringify(trigger).includes(EMAIL_EVENTS_QUEUE));
  assert.ok(consumer, `a queue consumer for ${EMAIL_EVENTS_QUEUE}`);
  assert.match(JSON.stringify(consumer), /seofixkit-email-events-dlq/);
});

test("CI deploys a preview only once staging resources are named", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const job = ci.slice(ci.indexOf("\n  preview:"), ci.indexOf("\n  deploy:"));
  for (const name of ["PREVIEW_WORKER", "PREVIEW_D1_ID", "PREVIEW_R2_BUCKET"]) {
    assert.match(job, new RegExp(`vars\\.${name} != ''`));
  }
});
