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
