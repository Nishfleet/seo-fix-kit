import assert from "node:assert/strict";
import test from "node:test";
import { runAutopilot } from "../worker/routes/autopilot.js";
import { buildAutopilotEmail } from "../worker/lib/autopilot-emails.js";
import { autopilotSite, REPORT, SITE } from "./support/autopilot-site.mjs";

const runPath = (runId, decision) => `/api/reports/${REPORT}/autopilot/runs/${runId}/${decision}`;

async function stagedSite(t) {
  const site = await autopilotSite(t);
  assert.equal(site.on.settings.askFirst, true, "a site turning Autopilot on for the first time asks first");
  const before = { home: site.wp.posts[11].fields.description, about: site.wp.posts[12].fields.description };
  const [result] = await runAutopilot(site.env);
  assert.equal(result.status, "awaiting_approval");
  assert.ok(result.staged >= 2);
  const view = await (await site.call(site.path)).json();
  const staged = view.runs[0];
  assert.equal(staged.status, "awaiting_approval");
  assert.equal(staged.detail.staged.length, result.staged);
  return { ...site, before, staged };
}

test("Autopilot on a new site stages its fixes and changes nothing until the owner approves", async (t) => {
  const { wp, db, env, call, path, before, staged } = await stagedSite(t);
  assert.equal(wp.posts[11].fields.description, before.home, "nothing written to the CMS yet");
  assert.equal(wp.posts[12].fields.description, before.about);
  assert.equal(db.rows("SELECT id FROM fix_applications").length, 0);
  const home = staged.detail.staged.find((row) => row.pageUrl === `${SITE}/` && row.key === "description");
  assert.equal(home.before || "", before.home || "", "the preview shows today's value");
  assert.ok(home.after && home.after !== before.home, "and the new one");
  assert.equal((await runAutopilot(env)).length, 0, "the audit is handled; the fixes wait for the owner");

  const approve = await call(runPath(staged.id, "approve"), { method: "POST", body: {} });
  assert.equal(approve.status, 200);
  const approved = await approve.json();
  assert.equal(approved.approved.status, "partly_kept", "approved fixes go through the live check");
  assert.equal(wp.posts[11].fields.description, home.after, "the approved fix is on the site");
  assert.equal(wp.posts[12].fields.description, "Old about text", "and one that didn't show live is undone");
  assert.equal(approved.runs.find((run) => run.id === staged.id).status, "approved");
  const again = await call(runPath(staged.id, "approve"), { method: "POST", body: {} });
  assert.equal(again.status, 409, "a second click can't apply them twice");
  assert.equal(db.rows("SELECT id FROM fix_applications").length, 1);

  const [application] = db.rows("SELECT id FROM fix_applications WHERE status = 'applied'");
  const undo = await call(`/api/reports/${REPORT}/cms-fixes/${application.id}/rollback`, { method: "POST" });
  assert.equal(undo.status, 200);
  assert.equal(wp.posts[11].fields.description || "", before.home || "", "Undo still puts the old value back");
  assert.equal((await (await call(path)).json()).settings.askFirst, true);
});

test("dismissed fixes never reach the site, and a page edited since staging is left alone", async (t) => {
  const first = await stagedSite(t);
  const dismiss = await first.call(runPath(first.staged.id, "dismiss"), { method: "POST", body: {} });
  assert.equal(dismiss.status, 200);
  assert.equal((await dismiss.json()).runs[0].status, "dismissed");
  assert.equal(first.wp.posts[11].fields.description, first.before.home);
  assert.equal((await first.call(runPath(first.staged.id, "approve"), { method: "POST", body: {} })).status, 409);
  assert.equal(first.db.rows("SELECT id FROM fix_applications").length, 0);
});

test("an approval leaves a page alone when someone edited it after Autopilot staged the fix", async (t) => {
  const { wp, call, staged } = await stagedSite(t);
  wp.posts[11].fields.description = "Written by hand after the audit";
  const approve = await call(runPath(staged.id, "approve"), { method: "POST", body: {} });
  assert.equal(approve.status, 200);
  const view = await approve.json();
  assert.equal(view.approved.status, "failed");
  assert.match(view.runs[0].detail.error, /changed in your CMS after Autopilot picked these fixes/);
  assert.equal(wp.posts[11].fields.description, "Written by hand after the audit");
});

test("sites that already had Autopilot on keep changing the site straight away", async (t) => {
  const { db, env, call, path, connectionId, wp } = await autopilotSite(t);
  await db.exec("UPDATE autopilot_sites SET ask_first = 0");
  const saved = await (
    await call(path, { method: "PUT", body: { enabled: true, connectionId, kinds: ["descriptions"] } })
  ).json();
  assert.equal(saved.settings.askFirst, false, "a save that doesn't mention it keeps the site's choice");
  const [result] = await runAutopilot(env);
  assert.equal(result.status, "partly_kept");
  assert.ok(wp.posts[11].fields.description);
});

test("the ask-first email says how many fixes are ready and that nothing changed yet", () => {
  const mail = buildAutopilotEmail(
    { site: "acme.example", staged: 4, reportUrl: "https://x/r" },
    { unsubscribeUrl: "https://x/u" }
  );
  assert.equal(mail.subject, "4 fixes are ready to approve on acme.example");
  assert.match(mail.text, /hasn't changed anything yet/);
  assert.match(mail.text, /Review and approve: https:\/\/x\/r/);
  assert.equal(
    buildAutopilotEmail({ site: "a.example", staged: 1, reportUrl: "r" }, { unsubscribeUrl: "u" }).subject,
    "1 fix is ready to approve on a.example"
  );
});

test("a viewer can see staged fixes but can't approve, dismiss or change Autopilot; an editor's approval is on the record", async (t) => {
  const { wp, db, path, connectionId, before, staged, teammate } = await stagedSite(t);
  const viewer = teammate("viewer@example.com", "viewer");
  const seen = await (await viewer(path)).json();
  assert.equal(seen.canDecide, false);
  assert.equal(seen.runs[0].status, "awaiting_approval");
  for (const decision of ["approve", "dismiss"])
    assert.equal((await viewer(runPath(staged.id, decision), { method: "POST", body: {} })).status, 403, decision);
  const put = await viewer(path, { method: "PUT", body: { enabled: false, connectionId } });
  assert.equal(put.status, 403);
  assert.equal(wp.posts[11].fields.description, before.home);

  const editor = teammate("editor@example.com", "editor");
  assert.equal((await (await editor(path)).json()).canDecide, true);
  const approved = await editor(runPath(staged.id, "approve"), { method: "POST", body: {} });
  assert.equal(approved.status, 200);
  const run = (await approved.json()).runs.find((item) => item.id === staged.id);
  assert.equal(run.detail.approvedBy, "editor@example.com");
  assert.ok(run.detail.approvedAt);
  const log = db.rows("SELECT actor, action, target FROM workspace_audit_log WHERE action LIKE 'autopilot.%'");
  assert.equal(log.length, 1);
  assert.equal(log[0].action, "autopilot.fixes_approved");
  assert.equal(log[0].actor, "editor@example.com");
});

test("staged fixes can't be approved once Autopilot is turned off or has paused itself", async (t) => {
  const off = await stagedSite(t);
  const turnedOff = await off.call(off.path, {
    method: "PUT",
    body: { enabled: false, connectionId: off.connectionId }
  });
  assert.equal((await turnedOff.json()).runs[0].status, "expired", "turning Autopilot off drops what was waiting");
  assert.equal((await off.call(runPath(off.staged.id, "approve"), { method: "POST", body: {} })).status, 409);
  assert.equal(off.wp.posts[11].fields.description, off.before.home);

  const paused = await stagedSite(t);
  await paused.db.exec("UPDATE autopilot_sites SET enabled = 0, paused_reason = 'Your Pro or Agency plan ended'");
  const refused = await paused.call(runPath(paused.staged.id, "approve"), { method: "POST", body: {} });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).code, "AUTOPILOT_OFF");
  assert.equal(paused.wp.posts[11].fields.description, paused.before.home);
  assert.equal(paused.db.rows("SELECT id FROM fix_applications").length, 0);
});

test("an approval that a CMS limit stopped keeps the fixes waiting, and a later approval applies them", async (t) => {
  const { wp, call, limited, before, staged, db } = await stagedSite(t);
  limited.on = true;
  const stopped = await call(runPath(staged.id, "approve"), { method: "POST", body: {} });
  assert.equal(stopped.status, 409);
  const body = await stopped.json();
  assert.equal(body.code, "AUTOPILOT_APPROVAL_NOT_APPLIED");
  assert.match(body.error, /API limit was reached, so nothing was changed\. Your fixes are still waiting/);
  assert.equal(wp.posts[11].fields.description, before.home);
  const [waiting] = db.rows("SELECT status, detail_json FROM autopilot_runs WHERE id = ?", staged.id);
  assert.equal(waiting.status, "awaiting_approval");
  assert.equal(JSON.parse(waiting.detail_json).approvedBy, undefined);
  assert.match(JSON.parse(waiting.detail_json).lastTry, /API limit/);

  limited.on = false;
  const retried = await call(runPath(staged.id, "approve"), { method: "POST", body: {} });
  assert.equal(retried.status, 200);
  assert.ok(wp.posts[11].fields.description && wp.posts[11].fields.description !== before.home);
});
