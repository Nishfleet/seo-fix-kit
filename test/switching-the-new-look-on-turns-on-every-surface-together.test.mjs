import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { EMAIL_LOOK, NEW_LOOK_ON } from "../shared/new-look-switch.js";
import { accessLinkMessage } from "../worker/lib/account-emails.js";
import { emailLayout, emailText } from "../shared/email-layout.js";
import { wantsDrawnSignIn } from "../worker/lib/beta-shell.js";
import { homePage, signInPage } from "../server/prerender.mjs";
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

test("once switched on, the pages drawn before the app loads are drawn in the new look", () => {
  const template =
    '<!doctype html><html lang="en"><head><title>SEO Fix Kit</title></head><body><div id="root"></div></body></html>';
  const home = homePage(template, '<main class="nh">New home</main>', {
    newLook: true,
    homeStyles: ["/assets/NewHomePage-1.css"]
  });
  assert.match(home, /<html lang="en" data-theme="light" data-home="new" data-look="new">/);
  assert.ok(home.includes('<link rel="stylesheet" crossorigin href="/assets/NewHomePage-1.css"></head>'));
  assert.ok(home.includes('<div id="root"><main class="nh">New home</main></div>'));

  const oldHome = homePage(template, '<div class="landing">Old home</div>', {
    homeStyles: ["/assets/NewHomePage-1.css"]
  });
  assert.match(oldHome, /<html lang="en" data-theme="light">/);
  assert.ok(!oldHome.includes("NewHomePage-1.css"));

  assert.match(signInPage(template, "<form></form>", [], { newLook: true }), /<html lang="en" data-look="new">/);
  assert.doesNotMatch(signInPage(template, "<form></form>"), /data-look/);
  assert.equal(wantsDrawnSignIn(request("/beta"), null), true);
});

test("every email, through the shared layout and its blocks, takes its look from the same switch", () => {
  assert.equal(EMAIL_LOOK, NEW_LOOK_ON ? "new" : "");
  const options = {
    ownerEmail: "dana@northlight.example",
    accessUrl: "https://seofixkit.com/access/verify/9f3c1a7e2b6d4e80",
    code: "482913",
    expiresMinutes: 15
  };
  assert.equal(accessLinkMessage(options).html, accessLinkMessage({ ...options, look: EMAIL_LOOK }).html);
  assert.equal(emailLayout({ body: "<p>Hi</p>" }), emailLayout({ body: "<p>Hi</p>", look: EMAIL_LOOK }));
  assert.equal(emailText("Hi"), emailText("Hi", { look: EMAIL_LOOK }));
  assert.notEqual(
    accessLinkMessage({ ...options, look: "new" }).html,
    accessLinkMessage({ ...options, look: "" }).html
  );
});

test("the app, the Worker and the emails all read the one switch, and nothing else sets the look for everyone", () => {
  for (const file of ["src/lib/new-look.js", "worker/lib/new-look.js"])
    assert.match(readFileSync(file, "utf8"), /from "\.\.\/\.\.\/shared\/new-look-switch\.js"/, file);
  for (const file of ["server/prerender.mjs", "src/entry-server.jsx"])
    assert.match(readFileSync(file, "utf8"), /from "\.\.\/shared\/new-look-switch\.js"/, file);
  assert.match(readFileSync("src/lib/new-look.js", "utf8"), /export const NEW_LOOK_ENABLED = NEW_LOOK_ON;/);
  for (const file of [
    "shared/email-layout.js",
    "worker/lib/account-emails.js",
    "worker/lib/audit-emails.js",
    "worker/lib/client-reports.js"
  ]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /look = ""/, file);
    assert.match(source, /look = EMAIL_LOOK/, file);
  }
});

test("with the switch on, old-look tests sit out of every run except an old-look rehearsal", () => {
  const rehearsal = readFileSync(".github/workflows/new-look-rehearsal.yml", "utf8");
  if (/NEW_LOOK_ON = true;\$\/export const NEW_LOOK_ON = false;/.test(rehearsal))
    assert.doesNotMatch(rehearsal, /--grep-invert|--test-skip-pattern/, "the old-look rehearsal runs every test");
  const config = readFileSync("playwright.config.mjs", "utf8");
  assert.match(config, /NEW_LOOK_ON \? \[\/@old-look\/\]/, "e2e leaves old-look tests out only while the switch is on");
  const self = "switching-the-new-look-on-turns-on-every-surface-together.test.mjs";
  for (const file of readdirSync("test").filter((name) => name.endsWith(".test.mjs") && name !== self)) {
    const source = readFileSync(`test/${file}`, "utf8");
    const tagged = source.match(/@old-look",/g)?.length || 0;
    const skipped = source.match(/@old-look",\s*\{ skip: NEW_LOOK_ON \}/g)?.length || 0;
    assert.equal(skipped, tagged, `${file}: every old-look unit test skips itself while the switch is on`);
  }
  for (const file of readdirSync(".github/workflows").filter((name) => name !== "new-look-rehearsal.yml"))
    assert.doesNotMatch(readFileSync(`.github/workflows/${file}`, "utf8"), /@old-look/, file);
});
