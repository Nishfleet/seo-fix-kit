import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { EMAIL_LOOK, NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { accessLinkMessage } from "../worker/lib/account-emails.js";
import { wantsDrawnSignIn } from "../worker/lib/beta-shell.js";
import { NEW_LOOK_HEAD_SCRIPT, previewLook, withServerLook } from "../worker/lib/new-look.js";

const request = (path, cookie = "") =>
  new Request(`https://seofixkit.com${path}`, { headers: cookie ? { cookie } : {} });
const page = `<!doctype html><html lang="en"><head><meta name="theme-color" content="#0d1311" /><script>${NEW_LOOK_HEAD_SCRIPT}</script></head><body><main id="main"><h1>Pricing</h1></main></body></html>`;
const NOINDEX = '<meta name="robots" content="noindex, nofollow" />';
const STYLESHEET = '<link rel="stylesheet" href="/new-look-site.css" />';

test("once switched on, every visitor gets the new look on server pages, with no cookie and no way back to the old one", () => {
  assert.deepEqual(previewLook(request("/pricing"), true), { look: "new", cookie: null, switchedOn: true });
  assert.deepEqual(previewLook(request("/pricing?look=old"), true), { look: "new", cookie: null, switchedOn: true });
  assert.deepEqual(previewLook(request("/pricing", "sfk_look=new"), true), {
    look: "new",
    cookie: "clear",
    switchedOn: true
  });
  assert.deepEqual(previewLook(request("/pricing"), false), { look: "old", cookie: null });
});

test("a switched-on page can be indexed, while the preview stays out of search", () => {
  const live = withServerLook(page, { preview: false });
  assert.ok(live.includes(STYLESHEET));
  assert.match(live, /<html data-look="new"/);
  assert.ok(!live.includes("noindex"));

  const preview = withServerLook(page, { preview: true });
  assert.ok(preview.includes(STYLESHEET));
  assert.ok(preview.includes(NOINDEX));
});

test("once switched on, /beta no longer sends the sign-in form drawn in the old look", () => {
  assert.equal(wantsDrawnSignIn(request("/beta"), null, false), true);
  assert.equal(wantsDrawnSignIn(request("/beta"), null, true), false);
});

test("emails take their look from the same switch", () => {
  assert.equal(EMAIL_LOOK, NEW_LOOK_ON ? "new" : "");
  const options = {
    ownerEmail: "dana@northlight.example",
    accessUrl: "https://seofixkit.com/access/verify/9f3c1a7e2b6d4e80",
    code: "482913",
    expiresMinutes: 15
  };
  assert.equal(accessLinkMessage(options).html, accessLinkMessage({ ...options, look: EMAIL_LOOK }).html);
  assert.notEqual(
    accessLinkMessage({ ...options, look: "new" }).html,
    accessLinkMessage({ ...options, look: "" }).html
  );
});

test("the app, the Worker and the emails all read the one switch, and nothing else sets the look for everyone", () => {
  for (const file of ["src/lib/new-look.js", "worker/lib/new-look.js", "worker/lib/beta-shell.js"])
    assert.match(readFileSync(file, "utf8"), /from "\.\.\/\.\.\/shared\/new-look-switch\.js"/, file);
  assert.match(readFileSync("src/lib/new-look.js", "utf8"), /export const NEW_LOOK_ENABLED = NEW_LOOK_ON;/);
  for (const file of ["worker/lib/account-emails.js", "worker/lib/audit-emails.js", "worker/lib/client-reports.js"]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /look = ""/, file);
    assert.match(source, /look = EMAIL_LOOK/, file);
  }
});
