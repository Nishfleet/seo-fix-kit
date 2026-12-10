import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { app } from "../worker/index.js";
import { requestAccessLink, verifyAccessCode } from "../worker/routes/access.js";
import { recipientLanguage } from "../worker/lib/email-language.js";
import { clientLocaleFor } from "../worker/lib/workspace-settings.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const now = () => new Date().toISOString();
const later = () => new Date(Date.now() + 86_400_000).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const sha = (value) => createHash("sha256").update(value).digest("hex");
const strings = JSON.parse(readFileSync(new URL("../shared/ui-strings.json", import.meta.url), "utf8"));
const dictionaries = {
  de: Object.fromEntries(strings.map((text) => [text, `DE ${text}`])),
  ar: Object.fromEntries(strings.map((text) => [text, `AR ${text}`]))
};

function world({ settings = null } = {}) {
  const db = createTestD1();
  const sessionToken = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: sha(sessionToken),
    owner_email: OWNER,
    created_at: now(),
    expires_at: later(),
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  if (settings) {
    db.insert("workspace_settings", { owner_email: OWNER, ...settings, created_at: now(), updated_at: now() });
  }
  /** @type {any[]} */
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: {
      send: async (/** @type {any} */ message) => {
        sent.push(message);
        return { messageId: `m${sent.length}` };
      }
    },
    REPORTS: {
      get: async (/** @type {string} */ key) => {
        const language = key.match(/^ui-translations\/(\w+)\.json$/)?.[1] || "";
        const dictionary = dictionaries[/** @type {"de" | "ar"} */ (language)];
        return dictionary ? { text: async () => JSON.stringify(dictionary) } : null;
      }
    }
  };
  const call = (/** @type {string} */ path, /** @type {any} */ body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: body ? "POST" : "GET",
        headers: { cookie: `sfk_beta_session=${sessionToken}`, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );
  const row = () =>
    db
      .prepare(
        `SELECT time_zone, locale, COALESCE(app_language, language) AS language FROM workspace_settings WHERE owner_email = ?`
      )
      .bind(OWNER)
      .first();
  return { db, env, sent, call, row };
}

const post = (/** @type {string} */ path, /** @type {any} */ body) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.9" },
    body: JSON.stringify(body)
  });

/** @param {ReturnType<typeof world>} context
 * @param {string} email
 * @param {any} [extra]
 */
async function signInEmail(context, email, extra = {}) {
  const response = await requestAccessLink(post("/api/access/request", { email, ...extra }), context.env);
  assert.equal(response.status, 200, await response.clone().text());
  const message = context.sent.at(-1);
  const code = String(message.text).match(/sign-in code is (\d{6})|code on the sign-in page: (\d{6})/);
  return { message, code: code?.[1] || code?.[2] || "" };
}

test("the app's language menu fills an empty email language and keeps the saved time zone and date format", async () => {
  const { call, row } = world({ settings: { time_zone: "Europe/Berlin", locale: "de-DE", language: null } });
  const filled = await (await call("/api/account/email-language", { language: "de" })).json();
  assert.equal(filled.language, "de");
  assert.deepEqual({ ...(await row()) }, { time_zone: "Europe/Berlin", locale: "de-DE", language: "de" });

  const kept = await (await call("/api/account/email-language", { language: "fr" })).json();
  assert.equal(kept.language, "de", "a different saved language is not replaced without asking");
  assert.equal((await row()).language, "de");

  const replaced = await (await call("/api/account/email-language", { language: "fr", replace: true })).json();
  assert.equal(replaced.language, "fr");
  assert.deepEqual({ ...(await row()) }, { time_zone: "Europe/Berlin", locale: "de-DE", language: "fr" });

  const regional = await (await call("/api/account/regional")).json();
  assert.equal(regional.language, "fr");
  assert.equal(regional.timeZone, "Europe/Berlin");
});

test("the email language endpoint creates a row for a new account and refuses unknown languages", async () => {
  const { call, row } = world();
  for (const language of ["xx", "", "<script>", "deutsch"]) {
    const response = await call("/api/account/email-language", { language, replace: true });
    assert.equal(response.status, 400, language);
  }
  assert.equal(await row(), null);
  assert.equal((await (await call("/api/account/email-language", { language: "ja" })).json()).language, "ja");
  assert.deepEqual({ ...(await row()) }, { time_zone: null, locale: null, language: "ja" });
});

test("the email language endpoint needs a session", async () => {
  const { env } = world();
  const response = await app.fetch(post("/api/account/email-language", { language: "de" }), env, ctx);
  assert.equal(response.status, 401);
});

test("a new account's sign-in email uses the app language, and the first sign-in saves it", async () => {
  const context = world();
  const email = "neu@example.de";
  const { message, code } = await signInEmail(context, email, { uiLanguage: "de" });
  assert.match(message.html, /<html lang="de"/);
  assert.equal(message.subject, "DE Your sign-in link for SEO Fix Kit");
  const before = await context.db
    .prepare(`SELECT language FROM workspace_settings WHERE owner_email = ?`)
    .bind(email)
    .first();
  assert.equal(before, null, "asking for a link saves nothing");

  const response = await verifyAccessCode(
    post("/api/access/verify-code", { email, code, uiLanguage: "de" }),
    context.env
  );
  assert.equal(response.status, 200, await response.clone().text());
  const saved = await context.db
    .prepare(
      `SELECT time_zone, locale, COALESCE(app_language, language) AS language FROM workspace_settings WHERE owner_email = ?`
    )
    .bind(email)
    .first();
  assert.deepEqual({ ...saved }, { time_zone: null, locale: null, language: "de" });
});

test("a sign-in request can't change or override an account's saved email language", async () => {
  const context = world({ settings: { time_zone: "Asia/Dubai", locale: "ar-AE", language: "ar" } });
  const { message, code } = await signInEmail(context, OWNER, { uiLanguage: "de" });
  assert.match(message.html, /<html lang="ar" dir="rtl"/);
  const response = await verifyAccessCode(
    post("/api/access/verify-code", { email: OWNER, code, uiLanguage: "de" }),
    context.env
  );
  assert.equal(response.status, 200);
  assert.deepEqual({ ...(await context.row()) }, { time_zone: "Asia/Dubai", locale: "ar-AE", language: "ar" });
});

test("an English or unknown app language leaves the sign-in email in English and saves nothing", async () => {
  for (const uiLanguage of ["en", "xx", "deu", 42]) {
    const context = world();
    const email = "plain@example.com";
    const { message, code } = await signInEmail(context, email, { uiLanguage });
    assert.match(message.html, /<html lang="en"/, String(uiLanguage));
    assert.equal(message.subject, "Your sign-in link for SEO Fix Kit");
    await verifyAccessCode(post("/api/access/verify-code", { email, code, uiLanguage }), context.env);
    const saved = await context.db
      .prepare(`SELECT language FROM workspace_settings WHERE owner_email = ?`)
      .bind(email)
      .first();
    assert.equal(saved, null, String(uiLanguage));
  }
});

test("the first sign-in fills only an empty language and keeps a saved time zone", async () => {
  const context = world({ settings: { time_zone: "Europe/Paris", locale: "fr-FR", language: "" } });
  const { code } = await signInEmail(context, OWNER, { uiLanguage: "fr" });
  await verifyAccessCode(post("/api/access/verify-code", { email: OWNER, code, uiLanguage: "fr" }), context.env);
  assert.deepEqual({ ...(await context.row()) }, { time_zone: "Europe/Paris", locale: "fr-FR", language: "fr" });
});

test("client reports and the portal ignore the app menu's language and follow the one saved in Billing", async () => {
  const context = world();
  await context.call("/api/account/email-language", { language: "de" });
  assert.equal((await context.row()).language, "de");
  assert.equal(await recipientLanguage(context.env, OWNER), "de", "the owner's own emails follow the menu");
  assert.equal((await clientLocaleFor(context.env, OWNER, "client.example")).language, "en");

  await context.call("/api/account/regional", { timeZone: "Europe/Berlin", locale: "de-DE", language: "de" });
  const saved = await clientLocaleFor(context.env, OWNER, "client.example");
  assert.equal(saved.language, "de", "an explicit Billing save still sets the clients' default");
  assert.equal(saved.locale, "de-DE");

  await context.call("/api/account/email-language", { language: "fr", replace: true });
  assert.equal(await recipientLanguage(context.env, OWNER), "fr", "the menu can still switch the owner's emails");
  assert.equal(
    (await clientLocaleFor(context.env, OWNER, "client.example")).language,
    "de",
    "clients keep the language saved in Billing"
  );
});

test("saving the Billing card for a new time zone after a menu switch keeps the clients' language", async () => {
  const context = world();
  await context.call("/api/account/regional", { timeZone: "Europe/Berlin", locale: "de-DE", language: "de" });
  await context.call("/api/account/email-language", { language: "fr", replace: true });
  const shown = await (await context.call("/api/account/regional")).json();
  assert.equal(shown.clientLanguage, "de", "the card shows the clients' language");
  assert.equal(shown.language, "fr", "the owner's own email language is the menu's");

  await context.call("/api/account/regional", { timeZone: "Europe/London", locale: "de-DE", language: "de" });
  assert.equal((await clientLocaleFor(context.env, OWNER, "client.example")).language, "de", "clients stay German");
  assert.equal(await recipientLanguage(context.env, OWNER), "fr", "the owner's emails keep the menu's language");
  assert.equal((await clientLocaleFor(context.env, OWNER, "client.example")).timeZone, "Europe/London");

  await context.call("/api/account/regional", { timeZone: "Europe/London", locale: "de-DE", language: "es" });
  assert.equal(
    (await clientLocaleFor(context.env, OWNER, "client.example")).language,
    "es",
    "the card governs clients"
  );
  assert.equal(await recipientLanguage(context.env, OWNER), "fr", "the menu still governs the owner's own emails");
  const after = await (await context.call("/api/account/regional")).json();
  assert.equal(after.clientLanguage, "es");
  assert.equal(after.language, "fr", "the card's note stays true after the save");
  assert.equal(after.appLanguage, "fr");
});

test("a save without a menu language sets the owner's language once, and later card saves keep it", async () => {
  const context = world();
  await context.call("/api/account/regional", { timeZone: "Europe/Berlin", locale: "de-DE", language: "de" });
  const shown = await (await context.call("/api/account/regional")).json();
  assert.equal(shown.appLanguage, "");
  assert.equal(await recipientLanguage(context.env, OWNER), "de", "with nothing else saved the owner follows the card");
  await context.call("/api/account/regional", { timeZone: "Europe/Berlin", locale: "de-DE", language: "es" });
  assert.equal((await clientLocaleFor(context.env, OWNER, "client.example")).language, "es");
  assert.equal(await recipientLanguage(context.env, OWNER), "de", "a later card save only changes what clients get");
});

test("the first Billing card save on a new account keeps the owner's emails on the app menu's language", async () => {
  const context = world();
  await context.call("/api/account/regional", {
    timeZone: "Europe/Berlin",
    locale: "de-DE",
    language: "de",
    appLanguage: "en"
  });
  assert.equal(
    (await clientLocaleFor(context.env, OWNER, "client.example")).language,
    "de",
    "clients get the card's language"
  );
  assert.equal(await recipientLanguage(context.env, OWNER), "en", "the owner's own emails stay on the menu's language");
  const shown = await (await context.call("/api/account/regional")).json();
  assert.equal(shown.appLanguage, "en");

  await context.call("/api/account/regional", {
    timeZone: "Europe/Berlin",
    locale: "de-DE",
    language: "es",
    appLanguage: "fr"
  });
  assert.equal(
    await recipientLanguage(context.env, OWNER),
    "en",
    "a later card save never replaces a saved menu language"
  );
  assert.equal((await clientLocaleFor(context.env, OWNER, "client.example")).language, "es");
});

test("an older account whose only language came from the card keeps it for its own emails after a time-zone save", async () => {
  const context = world({ settings: { time_zone: "Europe/Berlin", locale: "de-DE", language: "de" } });
  assert.equal(await recipientLanguage(context.env, OWNER), "de");
  const shown = await (await context.call("/api/account/regional")).json();
  assert.equal(shown.language, "de", "the card's note names the language the owner's emails use today");

  await context.call("/api/account/regional", {
    timeZone: "Europe/Paris",
    locale: "de-DE",
    language: "de",
    appLanguage: "en"
  });
  assert.equal(
    await recipientLanguage(context.env, OWNER),
    "de",
    "a browser in English doesn't move the owner's emails"
  );
  assert.equal((await context.row()).language, "de");
  const after = await (await context.call("/api/account/regional")).json();
  assert.equal(after.appLanguage, "de");
  assert.equal(after.clientLanguage, "de");
});
