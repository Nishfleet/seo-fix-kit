import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { agenciesHtml } from "../worker/routes/company-pages.js";
import { EMAIL_DOMAIN_TOO_LONG } from "../worker/routes/free-fix-requests.js";
import { OFFER_KEYS } from "../shared/offers.js";
import { HOST_NAME_TOO_LONG_MESSAGE, publicUrlError } from "../shared/public-check/url.js";
import { createTestD1 } from "./support/d1.mjs";
import { visibleText } from "./support/public-site.mjs";

const ORIGIN = "https://seofixkit.com";
const FIX_KEY = "a".repeat(43);
const ctx = { waitUntil() {}, passThroughOnException() {} };
const noAssets = { fetch: async () => new Response("", { status: 404 }) };

function world() {
  const sent = [];
  const env = {
    WAITLIST_DB: createTestD1(),
    ASSETS: noAssets,
    EMAIL: { send: async (message) => sent.push(message) },
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    FIX_APPLY_ENCRYPTION_KEY: FIX_KEY
  };
  const post = (fields, { ip = "203.0.113.40", headers = {}, cookie = "" } = {}) =>
    app.fetch(
      new Request(`${ORIGIN}/agencies/free-fix`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "cf-connecting-ip": ip,
          origin: ORIGIN,
          ...(cookie ? { cookie } : {}),
          ...headers
        },
        body: new URLSearchParams(fields).toString()
      }),
      env,
      ctx
    );
  const rows = async () =>
    (await env.WAITLIST_DB.prepare("SELECT email, message, page_path FROM support_messages").all()).results;
  return { env, sent, post, rows };
}

const request = () => ({
  agencySite: "brightleaf.example.com",
  clientSite: "https://fernway.example.com/",
  email: "Sam@Brightleaf.example.com",
  note: "Yoast on this one.\nThanks",
  company: "",
  started: String(Date.now() - 9000)
});

const mainOf = (html) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));

test("a free fix request lands in the support queue and emails the team with the agency as reply-to", async () => {
  const { sent, post, rows } = world();
  const response = await post(request());
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/agencies?request=sent");
  assert.deepEqual(await rows(), [
    {
      email: "sam@brightleaf.example.com",
      message:
        "Free fix request\nAgency site: https://brightleaf.example.com/\nClient site: https://fernway.example.com/\nNote: Yoast on this one.\nThanks",
      page_path: "/agencies"
    }
  ]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "support@seofixkit.com");
  assert.equal(sent[0].replyTo, "sam@brightleaf.example.com");
  assert.equal(sent[0].subject, "Free fix request: fernway.example.com");
  assert.match(sent[0].text, /Page: \/agencies/);
});

test("a free fix request with missing or wrong fields shows an error under each field and keeps what was typed", async () => {
  const { sent, post, rows } = world();
  const response = await post({ ...request(), agencySite: "", clientSite: "localhost", email: "sam@", note: "Hi" });
  assert.equal(response.status, 400);
  assert.match(response.headers.get("x-robots-tag"), /noindex/);
  const html = await response.text();
  assert.match(html, /id="ff-agency"[^>]*aria-invalid="true" aria-describedby="ff-agency-error" autofocus/);
  assert.match(
    html,
    /<html data-look="new"/.test(html)
      ? /<p class="field-error" id="ff-agency-error">Enter your agency\u2019s website\.<\/p>/
      : /<p class="field-error" id="ff-agency-error">Enter your agency&#39;s website\.<\/p>/
  );
  assert.match(
    html,
    /<p class="field-error" id="ff-client-error">Enter a public website address, like example\.com\.<\/p>/
  );
  assert.match(html, /<p class="field-error" id="ff-email-error">Enter a work email we can reply to\.<\/p>/);
  assert.match(html, /id="ff-client"[^>]*value="localhost"/);
  assert.match(html, /id="ff-email"[^>]*value="sam@"/);
  assert.match(html, /<textarea class="field" id="ff-note" name="note" rows="3" maxlength="1000">Hi<\/textarea>/);
  assert.deepEqual(await rows(), []);
  assert.equal(sent.length, 0);
});

test("opening the free fix address itself, from a reload, a back step or a shared link, lands on the agencies form, not a missing page", async () => {
  const { env } = world();
  for (const cookie of ["", "sfk_look=new"]) {
    const response = await app.fetch(
      new Request(`${ORIGIN}/agencies/free-fix`, { headers: cookie ? { cookie } : {} }),
      env,
      ctx
    );
    assert.equal(response.status, 303, cookie);
    assert.equal(response.headers.get("location"), "/agencies#free-fix", cookie);
    assert.equal(response.headers.get("cache-control"), "no-store", cookie);
  }
});

test("a free fix page shown with errors says Error first in its title, and the plain page does not", async () => {
  const { env, post } = world();
  const titleOf = (html) => html.match(/<title>([^<]*)<\/title>/)[1];
  for (const cookie of ["", "sfk_look=new"]) {
    const invalid = await (await post({ ...request(), email: "" }, { cookie })).text();
    assert.equal(titleOf(invalid), "Error: Finished SEO fixes for agencies - SEO Fix Kit", cookie);
    const quick = await (await post({ ...request(), started: "" }, { cookie })).text();
    assert.match(titleOf(quick), /^Error: /, cookie);
    const plain = await (
      await app.fetch(new Request(`${ORIGIN}/agencies`, { headers: cookie ? { cookie } : {} }), env, ctx)
    ).text();
    assert.equal(titleOf(plain), "Finished SEO fixes for agencies - SEO Fix Kit", cookie);
  }
});

test("a free fix request with a host name no website can have is refused with the page check's message", async () => {
  const { post, rows } = world();
  const longLabel = `https://${"a".repeat(280)}.com`;
  const longName = `${Array.from({ length: 4 }, () => "b".repeat(62)).join(".")}.com`;
  assert.equal(publicUrlError(longLabel), HOST_NAME_TOO_LONG_MESSAGE);
  assert.equal(publicUrlError(longName), HOST_NAME_TOO_LONG_MESSAGE);
  assert.equal(publicUrlError(`${"c".repeat(63)}.com`), "");
  const response = await post({ ...request(), agencySite: longLabel, clientSite: longName });
  assert.equal(response.status, 400);
  const html = await response.text();
  const message = HOST_NAME_TOO_LONG_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  assert.match(html, new RegExp(`<p class="field-error" id="ff-agency-error">${message}</p>`));
  assert.match(html, new RegExp(`<p class="field-error" id="ff-client-error">${message}</p>`));
  assert.deepEqual(await rows(), []);
  const fine = await post({ ...request(), agencySite: `${"c".repeat(63)}.com` });
  assert.equal(fine.status, 303);
});

test("a free fix request whose email domain has a part over 63 characters is refused with the same rule as the site fields", async () => {
  const { post, rows } = world();
  const response = await post({ ...request(), email: `x@${"a".repeat(240)}.com` });
  assert.equal(response.status, 400);
  const message = EMAIL_DOMAIN_TOO_LONG.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "(?:'|&#39;|&#x27;|’)");
  assert.match(await response.text(), new RegExp(`<p class="field-error" id="ff-email-error">${message}</p>`));
  assert.deepEqual(await rows(), []);
  assert.match(EMAIL_DOMAIN_TOO_LONG, /63 characters/);
  assert.equal((await post({ ...request(), email: `x@${"a".repeat(63)}.com` })).status, 303);
});

test("a free fix request with errors in the new look comes back in the finished new-look page", async () => {
  const { post } = world();
  const html = await (await post({ ...request(), email: "" }, { cookie: "sfk_look=new" })).text();
  assert.match(html, /<html data-look="new" data-look-final/);
  assert.match(html, /id="ff-email-error"/);
});

test("free fix requests share the support limit of five an hour from one network, and the refusal takes focus so it is seen", async () => {
  const { post, rows } = world();
  for (let index = 0; index < 5; index += 1) assert.equal((await post(request(), { ip: "198.51.100.7" })).status, 303);
  const limited = await post(request(), { ip: "198.51.100.7" });
  assert.equal(limited.status, 429);
  assert.match(
    await limited.text(),
    /<p class="free-fix-error" id="free-fix-error" role="alert" tabindex="-1" autofocus>Too many messages from this network\. Email <a href="mailto:support@seofixkit\.com">support@seofixkit\.com<\/a> instead\.<\/p>/
  );
  assert.equal((await rows()).length, 5);
});

test("a free fix request that fills the hidden company field is dropped but looks sent", async () => {
  const { sent, post, rows } = world();
  const response = await post({ ...request(), company: "Acme" });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/agencies?request=sent");
  assert.deepEqual(await rows(), []);
  assert.equal(sent.length, 0);
});

test("a free fix request that comes back too fast is asked to send again, keeping what was typed, never told it was sent", async () => {
  const { sent, post, rows } = world();
  for (const fields of [
    { ...request(), started: String(Date.now() - 200) },
    { ...request(), started: "" },
    { ...request(), started: String(Date.now() + 60_000) }
  ]) {
    const response = await post(fields);
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("location"), null);
    const html = await response.text();
    assert.match(
      html,
      /<p class="free-fix-error" id="free-fix-error" role="alert" tabindex="-1" autofocus>That was quick\. Check the details, then press the button again\.<\/p>/
    );
    assert.match(html, /fernway\.example\.com/);
  }
  assert.deepEqual(await rows(), []);
  assert.equal(sent.length, 0);
});
const startedIn = (html) => html.match(/<input type="hidden" name="started" value="(\d+)" \/>/)?.[1];

test("a free fix request shown again with errors keeps the time the form first loaded, so fixing one field is not refused as too quick", async () => {
  const { post, rows } = world();
  const firstLoaded = String(Date.now() - 1600);
  const refused = await post({ ...request(), clientSite: "", started: firstLoaded });
  assert.equal(refused.status, 400);
  const shownAgain = startedIn(await refused.text());
  assert.equal(shownAgain, firstLoaded);
  const fixed = await post({ ...request(), started: shownAgain });
  assert.equal(fixed.status, 303);
  assert.equal((await rows()).length, 1);
});

test("a free fix form shown again after a missing, junk or future start time starts the clock now, so an instant resend is still too quick", async () => {
  const { post, rows } = world();
  for (const started of ["", "soon", "-5", String(Date.now() + 60_000)]) {
    const refused = await post({ ...request(), clientSite: "", started });
    assert.equal(refused.status, 400);
    const shownAgain = Number(startedIn(await refused.text()));
    assert.ok(Math.abs(Date.now() - shownAgain) < 1000, started);
    const resent = await post({ ...request(), started: String(shownAgain) });
    assert.equal(resent.status, 400, started);
    assert.match(await resent.text(), /That was quick\./);
  }
  assert.deepEqual(await rows(), []);
});

test("the free fix confirmation takes focus when the page loads, so it is in view and read out", async () => {
  const { env } = world();
  const sentPage = await (await app.fetch(new Request(`${ORIGIN}/agencies?request=sent`), env, ctx)).text();
  assert.match(sentPage, /<div class="free-fix-sent" role="status" tabindex="-1" autofocus>/);
  const preview = await (
    await app.fetch(new Request(`${ORIGIN}/agencies?request=sent`, { headers: { cookie: "sfk_look=new" } }), env, ctx)
  ).text();
  assert.match(preview, /<div class="free-fix-sent" role="status" tabindex="-1" autofocus>/);
});

test("a free fix request posted from another site is refused", async () => {
  const { post, rows } = world();
  assert.equal((await post(request(), { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await post(request(), { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  assert.deepEqual(await rows(), []);
});

test("after a free fix request the agencies page says what happens next in place of the form", async () => {
  const { env } = world();
  const sentPage = await (await app.fetch(new Request(`${ORIGIN}/agencies?request=sent`), env, ctx)).text();
  assert.doesNotMatch(sentPage, /<form class="free-fix-form"/);
  const text = visibleText(sentPage);
  assert.match(text, /Request sent\. We reply by email to the address you gave ?\./);
  assert.match(
    text,
    /create a free account and run a check on the client site\. We unlock that report for you, with every problem it found, the evidence and the fix files\./
  );
  assert.doesNotMatch(text, /automatic/i);
  const fresh = await (await app.fetch(new Request(`${ORIGIN}/agencies`), env, ctx)).text();
  assert.match(
    fresh,
    /<form class="free-fix-form" method="post" action="https:\/\/seofixkit\.com\/agencies\/free-fix" novalidate>/
  );
  assert.match(fresh, /<input class="field" id="ff-agency" name="agencySite"/);
  assert.match(fresh, /<input class="field" id="ff-client" name="clientSite"/);
  assert.match(fresh, /<input class="field" id="ff-email" name="email" type="email"/);
  assert.match(fresh, /<textarea class="field" id="ff-note" name="note"/);
  assert.match(fresh, /<input id="ff-company" name="company" tabindex="-1" autocomplete="off" \/>/);
  assert.match(
    fresh,
    /<a href="mailto:support@seofixkit\.com\?subject=Free%20fix%20request">support@seofixkit\.com<\/a>/
  );
});

test("the agencies page has one main action, to get one client site fixed free, in both looks", async () => {
  const { env } = world();
  for (const cookie of ["", "sfk_look=new"]) {
    const html = await (
      await app.fetch(new Request(`${ORIGIN}/agencies`, { headers: cookie ? { cookie } : {} }), env, ctx)
    ).text();
    const main = mainOf(html);
    const primaries = [...main.matchAll(/<(a|button) class="btn btn-primary[^"]*"([^>]*)>([^<]*)/g)];
    assert.ok(primaries.length >= 3, cookie);
    for (const [, tag, attrs, label] of primaries) {
      assert.equal(label.trim(), "Get one client site fixed free", `${cookie} ${attrs}`);
      if (tag === "a") assert.match(attrs, /href="https:\/\/seofixkit\.com\/agencies#free-fix"/);
      else assert.match(attrs, /type="submit"/);
    }
    assert.doesNotMatch(main, /btn-secondary/, cookie);
    assert.equal(main.match(/<form /g).length, 1, cookie);
    assert.equal(main.match(/id="ff-agency"/g).length, 1, cookie);
    assert.match(
      main,
      /<html data-look="new"/.test(html)
        ? /<section class="hero enter hero-split"><div class="hero-copy">[\s\S]*<\/div>\s*<section class="free-fix hero-aside" id="free-fix"/
        : /<section class="band free-fix" id="free-fix"/
    );
  }
});

test("a free fix request with a wrong field focuses that field, not the error at the top of the form", () => {
  const html = agenciesHtml(
    ORIGIN,
    {},
    {},
    {
      freeFix: { values: {}, errors: { email: "Enter a work email we can reply to." }, error: "Something went wrong." }
    }
  );
  assert.match(html, /<p class="free-fix-error" id="free-fix-error" role="alert" tabindex="-1">/);
  assert.match(html, /id="ff-email"[^>]*aria-invalid="true" aria-describedby="ff-email-error" autofocus/);
  assert.equal(html.match(/ autofocus/g).length, 1);
});

test("the agencies page states the free fix offer and the Agency price from plan data", () => {
  const priced = visibleText(agenciesHtml(ORIGIN, {}, { [OFFER_KEYS.AGENCY_WORKSPACE]: "$249/mo" }));
  assert.match(
    priced,
    /For the first 10 agencies, we fix one client site free\. Then Agency Workspace is \$249\/mo, cancel any time\./
  );
  const unpriced = visibleText(agenciesHtml(ORIGIN, {}, {}));
  assert.match(
    unpriced,
    /For the first 10 agencies, we fix one client site free\. Then it moves to the Agency Workspace plan/
  );
  assert.doesNotMatch(unpriced, /\$\d/);
});

test("the agencies page never says everything stays after the plugin is removed", () => {
  for (const env of [{}, { FIX_APPLY_ENCRYPTION_KEY: FIX_KEY }]) {
    const html = agenciesHtml(ORIGIN, env, {});
    assert.doesNotMatch(visibleText(html), /everything stays|all (of )?(your|the) (fixes|changes) stay/i);
    assert.doesNotMatch(html, /everything stays/i);
  }
  const live = visibleText(agenciesHtml(ORIGIN, { FIX_APPLY_ENCRYPTION_KEY: FIX_KEY }, {}));
  assert.match(
    live,
    /Structured data, and fields on sites with no SEO plugin, are kept by our plugin and go with it\./
  );
});

test("the agencies page names the SEO plugins it writes into only while WordPress fixes are switched on", () => {
  const live = visibleText(agenciesHtml(ORIGIN, { FIX_APPLY_ENCRYPTION_KEY: FIX_KEY }, {}));
  assert.match(
    live,
    /writes titles, meta descriptions, canonical URLs and social share tags into Yoast SEO, Rank Math, SEOPress or All in One SEO/
  );
  const off = visibleText(agenciesHtml(ORIGIN, {}, {}));
  assert.doesNotMatch(off, /writes titles, meta descriptions/);
  assert.doesNotMatch(off, /puts it into the client's own SEO plugin/);
});

test("the agencies page title and description name agencies and fixes", () => {
  const html = agenciesHtml(ORIGIN, {}, {});
  const title = html.match(/<title>([^<]*)<\/title>/)[1];
  const description = html.match(/<meta name="description" content="([^"]*)"/)[1];
  for (const text of [title, description]) {
    assert.match(text, /agencies/i);
    assert.match(text, /fix/i);
  }
  assert.match(html, /<h2>Why agencies use it<\/h2>/);
  assert.match(
    html,
    /<details class="fold"><summary>White-label reports, client sites, team seats and the audit widget<\/summary>/
  );
});

test("the agencies page says what the free unlock includes and labels the example report as made-up numbers", () => {
  const html = agenciesHtml(ORIGIN, { FIX_APPLY_ENCRYPTION_KEY: FIX_KEY }, {}, { newLook: true });
  const text = visibleText(html);
  assert.match(
    text,
    /We unlock that client site's report at no cost: every problem it found, the evidence and the fix files\./
  );
  assert.doesNotMatch(text, /recheck/i);
  const report = html.match(/<section class="client-report"[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(report, /class="client-figure">71 → 82/);
  assert.match(visibleText(report), /^Your logo reports\.youragency\.com Example with made-up numbers/);
  assert.match(visibleText(report), /Example report with made-up numbers, not a real client\./);
});

test("after a free fix request is sent, the confirmation's next step is a button to the sign-up form and the email fallback is gone, in both looks", async () => {
  const { env } = world();
  for (const cookie of ["", "sfk_look=new"]) {
    const headers = cookie ? { cookie } : {};
    const sent = mainOf(
      await (await app.fetch(new Request(`${ORIGIN}/agencies?request=sent`, { headers }), env, ctx)).text()
    );
    const box = sent.match(/<div class="free-fix-sent"[\s\S]*?<\/div>/)?.[0] ?? "";
    assert.match(
      box,
      /<a class="btn btn-primary" href="https:\/\/seofixkit\.com\/#get-started">Create a free account<\/a>/
    );
    assert.doesNotMatch(sent, /Prefer email\?/, cookie);
    assert.doesNotMatch(sent, /free-fix-offer|free-fix-steps|Tell us your agency/, cookie);
    const fresh = mainOf(await (await app.fetch(new Request(`${ORIGIN}/agencies`, { headers }), env, ctx)).text());
    assert.match(fresh, /Prefer email\? Write to/, cookie);
    assert.match(fresh, /class="free-fix-offer"[\s\S]*class="free-fix-steps"/, cookie);
    assert.doesNotMatch(fresh, /Create a free account<\/a>/, cookie);
  }
});

test("a free fix page shown with errors puts the address back to /agencies, so a reload does not post the form again", async () => {
  const { post, env } = world();
  for (const cookie of ["", "sfk_look=new"]) {
    const refused = await (await post({ ...request(), agencySite: "" }, { cookie })).text();
    assert.match(
      refused,
      /<script nonce="[^"]+">if\(location\.pathname!=="\/agencies"\)history\.replaceState\(history\.state,"","\/agencies"\+location\.hash\)<\/script>/,
      cookie
    );
    const plain = await (
      await app.fetch(new Request(`${ORIGIN}/agencies`, { headers: cookie ? { cookie } : {} }), env, ctx)
    ).text();
    assert.doesNotMatch(plain, /history\.replaceState/, cookie);
  }
});

test("once a free fix request is sent, no button still offers the form it replaced", async () => {
  const { env } = world();
  for (const cookie of ["", "sfk_look=new"]) {
    const headers = cookie ? { cookie } : {};
    const sent = await (await app.fetch(new Request(`${ORIGIN}/agencies?request=sent`, { headers }), env, ctx)).text();
    assert.match(sent, /Request sent\./, cookie);
    assert.doesNotMatch(sent, /Get one client site fixed free/, cookie);
    assert.match(sent, /Create a free account/, cookie);
  }
});
