import assert from "node:assert/strict";
import test from "node:test";
import { autopilotPicks, shouldPause, splitVerified } from "../shared/autopilot.js";
import { runAutopilot } from "../worker/routes/autopilot.js";
import { buildAutopilotEmail } from "../worker/lib/autopilot-emails.js";
import { autopilotSite as setUp, REPORT, SITE } from "./support/autopilot-site.mjs";

/** @description These runs change the site straight away, the way sites that turned Autopilot on before "ask first" still work. */
const autopilotSite = (t, options = {}) => setUp(t, { askFirst: false, ...options });

test("Autopilot picks only safe, allowed changes and pauses when most don't stick", () => {
  const row = (pageUrl, key, after, changed = true) => ({ pageUrl, key, before: "", after, changed, issueIds: ["i"] });
  const { picks, skipped } = autopilotPicks(
    [
      row("/a", "description", "A clear description of page A for searchers."),
      row("/a", "title", "Page A title that reads well"),
      row("/a", "alt:/x.jpg", "Steel widget"),
      row("/a", "og:title", "Page A title that reads well"),
      row("/b", "robotsTxt", "User-agent: *"),
      row("/b", "jsonLd", '{"@type":"Organization"}'),
      row("/c", "description", "short"),
      row("/d", "description", "Already right text here", false)
    ],
    { kinds: ["titles", "descriptions", "alt"] }
  );
  assert.deepEqual(
    picks.map((pick) => `${pick.pageUrl} ${pick.key}`),
    ["/a description", "/a title", "/a alt:/x.jpg"]
  );
  assert.deepEqual(
    skipped.map((item) => item.reason),
    [
      "page change limit",
      "not a change Autopilot makes",
      "turned off in Autopilot",
      "suggested text too short",
      "already right"
    ]
  );
  const changes = [
    { pageUrl: "/a", key: "title" },
    { pageUrl: "/b", key: "title" }
  ];
  const split = splitVerified(changes, { results: [{ pageUrl: "/a", key: "title", ok: true }] });
  assert.deepEqual(split.kept, [changes[0]]);
  assert.deepEqual(split.failed, [changes[1]]);
  assert.equal(shouldPause({ applied: 2, rolledBack: 2 }), false, "too few to judge");
  assert.equal(shouldPause({ applied: 4, rolledBack: 3 }), true);
  const mail = buildAutopilotEmail(
    {
      site: "acme.example",
      applied: 3,
      kept: 2,
      rolledBack: 1,
      detail: { kept: [{ pageUrl: "/a", key: "alt:/x" }] },
      reportUrl: "https://x/r"
    },
    { unsubscribeUrl: "https://x/u" }
  );
  assert.equal(mail.subject, "Autopilot kept 2 of 3 fixes on acme.example");
  assert.match(mail.text, /image alt text on \/a/);
});

test("Autopilot applies the latest audit's fixes, checks them live, undoes what didn't stick and reports back", async (t) => {
  const { wp, call, path, connectionId, env, limited } = await autopilotSite(t);

  limited.on = true;
  const [busy] = await runAutopilot(env);
  assert.equal(busy.status, "rate_limited", "a CMS limit is not a report with nothing to fix");
  const cms = (step, body) =>
    call(`/api/reports/${REPORT}/cms-fixes/${step}`, { method: "POST", body: { connectionId, ...body } });
  const preview = await cms("preview");
  assert.equal(preview.status, 429);
  assert.deepEqual(await preview.json(), {
    error:
      "WordPress's API limit was reached, even after waiting. Nothing was changed. Wait a minute, then preview again.",
    code: "CMS_RATE_LIMITED",
    rateLimited: true
  });
  const apply = await cms("apply", { ops: [{ pageUrl: `${SITE}/about`, key: "title", value: "About | Acme" }] });
  assert.equal(apply.status, 429);
  assert.equal((await apply.json()).rateLimited, true);
  limited.on = false;

  const [result] = await runAutopilot(env);
  assert.equal(result.status, "partly_kept");
  assert.ok(result.kept >= 1);
  assert.ok(result.rolledBack >= 1);
  assert.ok(wp.posts[11].fields.description, "the home page fix stays");
  assert.equal(wp.posts[12].fields.description, "Old about text", "the change that didn't show live is undone");

  const view = await (await call(path)).json();
  assert.deepEqual(
    view.runs.map((run) => run.status),
    ["partly_kept", "rate_limited"]
  );
  const pages = (rows) => rows.filter((row) => row.key === "description").map((row) => row.pageUrl);
  assert.deepEqual(pages(view.runs[0].detail.kept), [`${SITE}/`]);
  assert.deepEqual(pages(view.runs[0].detail.rolledBack), [`${SITE}/about`]);
  assert.equal((await runAutopilot(env)).length, 0, "nothing new until the next audit");
});

test("Autopilot keeps changes it couldn't undo on the record, with Undo, and says so", async (t) => {
  const { wp, call, path, env, db, limited } = await autopilotSite(t, { limitOnVerify: true });
  const [result] = await runAutopilot(env);
  assert.equal(result.status, "partly_kept");
  assert.equal(result.rolledBack, 0);
  assert.ok(result.leftChanged >= 1);
  assert.notEqual(wp.posts[12].fields.description, "Old about text", "the limit kept the undo from landing");
  const view = await (await call(path)).json();
  assert.deepEqual(view.runs[0].detail.rolledBack, []);
  assert.deepEqual(
    view.runs[0].detail.leftChanged.filter((row) => row.key === "description").map((row) => row.pageUrl),
    [`${SITE}/about`]
  );
  const applications = db.rows(
    "SELECT id, status, changes_json, error, applied_at, verify_json, verified_at FROM fix_applications"
  );
  const pages = (row) => JSON.parse(row.changes_json).map((change) => change.pageUrl);
  const keptRow = applications.find((row) => row.status === "applied");
  const leftover = applications.find((row) => row.status === "partially_rolled_back");
  assert.equal(applications.length, 2, "the kept fixes and the leftovers are separate changes");
  assert.equal(JSON.parse(keptRow.changes_json).length, result.kept);
  assert.equal(JSON.parse(leftover.changes_json).length, result.leftChanged);
  assert.ok(pages(leftover).includes(`${SITE}/about`));
  const fields = (row) => JSON.parse(row.changes_json).map((change) => `${change.pageUrl} ${change.key}`);
  assert.ok(!fields(keptRow).some((field) => fields(leftover).includes(field)));
  assert.match(
    leftover.error,
    new RegExp(`${result.leftChanged} changes? didn't show on the live page and couldn't be undone.*API limit`)
  );

  const checked = (row) => JSON.parse(row.verify_json);
  const checkedFields = (row) => checked(row).results.map((item) => `${item.pageUrl} ${item.key}`);
  assert.deepEqual(checkedFields(keptRow), fields(keptRow), "each record's live check covers only its own changes");
  assert.deepEqual(checkedFields(leftover), fields(leftover));
  assert.equal(checked(keptRow).ok, true, "the kept fixes all show live");
  assert.equal(checked(leftover).ok, false);
  assert.ok(keptRow.applied_at, "kept fixes keep their applied date");
  assert.equal(leftover.applied_at, keptRow.applied_at, "leftovers still live share the applied date");
  assert.ok(leftover.verified_at);

  limited.on = false;
  const keptBefore = wp.posts[11].fields.description;
  const retry = await call(`/api/reports/${REPORT}/cms-fixes/${leftover.id}/rollback`, { method: "POST" });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).application.status, "rolled_back");
  assert.equal(wp.posts[12].fields.description, "Old about text", "Try undo again puts the leftovers back");
  assert.equal(wp.posts[11].fields.description, keptBefore, "and leaves the fix Autopilot kept alone");
  assert.equal(db.rows("SELECT status FROM fix_applications WHERE id = ?", keptRow.id)[0].status, "applied");
});

test("Autopilot emails when the CMS stops it part way and pages stay changed", () => {
  const mail = buildAutopilotEmail(
    {
      site: "acme.example",
      applied: 4,
      kept: 0,
      rolledBack: 0,
      leftChanged: 2,
      unfinished: true,
      detail: { error: "WordPress's API limit was reached on /b, even after waiting." },
      reportUrl: "https://x/r"
    },
    { unsubscribeUrl: "https://x/u" }
  );
  assert.equal(mail.subject, "Autopilot couldn't finish on acme.example");
  assert.match(mail.text, /2 pages still have the new values\. Open the report and use Undo what was applied/);
  const kept = buildAutopilotEmail(
    {
      site: "acme.example",
      applied: 3,
      kept: 2,
      rolledBack: 0,
      leftChanged: 1,
      detail: { kept: [] },
      reportUrl: "https://x/r"
    },
    { unsubscribeUrl: "https://x/u" }
  );
  assert.equal(kept.subject, "Autopilot kept 2 of 3 fixes on acme.example");
  assert.match(kept.text, /1 change didn't show on the live page and couldn't be undone/);
});

test("Autopilot says it couldn't finish, instead of 'Didn't run', when a limit leaves pages changed", async (t) => {
  const { call, path, env, db } = await autopilotSite(t, { limitAfterWrites: 1 });
  const [result] = await runAutopilot(env);
  assert.equal(result.status, "left_changed");
  assert.ok(result.leftChanged >= 1);
  const view = await (await call(path)).json();
  assert.equal(view.runs[0].status, "left_changed");
  assert.match(view.runs[0].detail.error, /API limit was reached/);
  assert.equal(db.rows("SELECT status FROM fix_applications")[0].status, "partially_applied");
  assert.equal((await runAutopilot(env)).length, 0, "the report is handled; the owner decides about Undo");
});

test("Autopilot waits while site changes are paused, and skips fix kinds not yet released to the site", async (t) => {
  const { wp, env } = await autopilotSite(t);
  const pause = (controls) =>
    env.WAITLIST_DB.prepare(
      `INSERT INTO fix_apply_controls (id, controls_json, updated_at) VALUES (1, ?, '2026-12-26T00:00:00Z')
        ON CONFLICT(id) DO UPDATE SET controls_json = excluded.controls_json`
    )
      .bind(JSON.stringify(controls))
      .run();

  await pause({ paused: true });
  const [held] = await runAutopilot(env);
  assert.equal(held.status, "paused");
  assert.equal(wp.posts[11].fields.description, undefined, "nothing is written while paused");

  await pause({ rollouts: { description: { sites: [], percent: 0 } } });
  const [skipped] = await runAutopilot(env);
  assert.notEqual(skipped.status, "paused");
  assert.equal(wp.posts[11].fields.description, undefined, "a held fix kind is left out");
  assert.equal(wp.posts[12].fields.description, "Old about text");
});

test("Autopilot does not undo over a change made to the same field while it was checking the page", async (t) => {
  const { wp, env, db } = await autopilotSite(t);
  const live = globalThis.fetch;
  let applied = false;
  globalThis.fetch = async (input, init) => {
    if (!applied && String(input instanceof Request ? input.url : input).includes("sfk_verify")) {
      applied = true;
      await db
        .prepare(
          `INSERT INTO fix_applications (id, owner_email, report_id, connection_id, provider, site_host, status,
          changes_json, published, created_at, updated_at, applied_at) SELECT 'newer', owner_email, report_id,
          connection_id, provider, site_host, 'applied', changes_json, published, ?, ?, ? FROM fix_applications`
        )
        .bind(...Array(3).fill(new Date(Date.now() + 1000).toISOString()))
        .run();
    }
    return live(input, init);
  };
  t.after(() => (globalThis.fetch = live));
  const [result] = await runAutopilot(env);
  assert.equal(result.rolledBack, 0);
  assert.ok(result.leftChanged >= 1);
  assert.notEqual(wp.posts[12].fields.description, "Old about text");
  assert.match(
    String(db.rows("SELECT error FROM fix_applications WHERE status = 'partially_rolled_back'")[0].error),
    /A newer change from .* also set the .+ on \/.*Undo that one first/
  );
});
