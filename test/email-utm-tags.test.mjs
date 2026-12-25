import assert from "node:assert/strict";
import test from "node:test";
import { sendWorkerEmail } from "../worker/lib/email.js";
import { addEmailUtmTags, utmCampaignForTag } from "../worker/lib/email-utm.js";

const ENV = { SEOFIXKIT_APP_ORIGIN: "https://seofixkit.com" };
const UTM = "utm_source=email&utm_medium=email&utm_campaign=";

function sendingEnv() {
  const sent = [];
  return {
    sent,
    env: {
      ...ENV,
      SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
      EMAIL: {
        async send(message) {
          sent.push(message);
          return { messageId: "m1" };
        }
      }
    }
  };
}

test("a lifecycle email tags our own links in both the html and the text body", () => {
  const out = addEmailUtmTags(ENV, {
    tag: "win-back",
    html: '<a href="https://seofixkit.com/beta/sites">Open</a>',
    text: "Open your sites: https://seofixkit.com/beta/sites."
  });
  assert.equal(out.html, `<a href="https://seofixkit.com/beta/sites?${UTM.replace(/&/g, "&amp;")}win-back">Open</a>`);
  assert.equal(out.text, `Open your sites: https://seofixkit.com/beta/sites?${UTM}win-back.`);
});

test("the campaign is the tag base before ':' and dunning days keep their counter", () => {
  assert.equal(utmCampaignForTag("weekly-check:site-42"), "weekly-check");
  assert.equal(utmCampaignForTag("dunning-day-3"), "dunning-day-3");
  assert.equal(utmCampaignForTag("access-link"), "");
  assert.equal(utmCampaignForTag("account-recovery:cancelled"), "");
  assert.equal(utmCampaignForTag(""), "");
});

test("existing query params and hashes are kept and the utm goes before the hash", () => {
  const out = addEmailUtmTags(ENV, {
    tag: "audit-ready",
    html: '<a href="https://seofixkit.com/beta/reports/abc?tab=fixes&amp;view=all#repair">Go</a>',
    text: "https://seofixkit.com/beta#new-audit"
  });
  assert.equal(
    out.html,
    `<a href="https://seofixkit.com/beta/reports/abc?tab=fixes&amp;view=all&amp;${UTM.replace(/&/g, "&amp;")}audit-ready#repair">Go</a>`
  );
  assert.equal(out.text, `https://seofixkit.com/beta?${UTM}audit-ready#new-audit`);
});

test("a link that already carries a utm tag is left exactly as written", () => {
  const html = '<a href="https://seofixkit.com/pricing?utm_source=newsletter&amp;utm_campaign=bf">Pricing</a>';
  const text = "https://seofixkit.com/pricing?utm_source=newsletter&utm_campaign=bf";
  const out = addEmailUtmTags(ENV, { tag: "pro-upsell", html, text });
  assert.equal(out.html, html);
  assert.equal(out.text, text);
});

test("token, unsubscribe, sign-in and account links are never tagged", () => {
  const links = [
    "https://seofixkit.com/email/unsubscribe/0123456789abcdef0123456789abcdef",
    "https://seofixkit.com/api/access/verify?token=abc",
    "https://seofixkit.com/beta?code=123456",
    "https://seofixkit.com/beta/sites?sig=deadbeef",
    "https://seofixkit.com/account/recover?id=1",
    "https://seofixkit.com/auth/callback",
    "https://seofixkit.com/support/csat/abc?answer=yes",
    "https://seofixkit.com/feedback/abc",
    "https://seofixkit.com/invite/abc",
    "https://seofixkit.com/beta/share/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"
  ];
  for (const link of links) {
    const out = addEmailUtmTags(ENV, { tag: "plan-welcome", html: `<a href="${link}">x</a>`, text: link });
    assert.equal(out.text, link, link);
    assert.equal(out.html, `<a href="${link}">x</a>`, link);
  }
});

test("external links, custom domains and non-http links are left alone", () => {
  const html = [
    '<a href="https://client.example/page">Client</a>',
    '<a href="https://reports.agency.example/beta">Custom domain</a>',
    '<a href="mailto:hello@seofixkit.com">Mail</a>',
    '<a href="https://seofixkit.com.evil.example/beta">Lookalike</a>'
  ].join("");
  const text = "See https://search.google.com/search-console and mailto:hello@seofixkit.com";
  const out = addEmailUtmTags(ENV, { tag: "weekly-check", html, text });
  assert.equal(out.html, html);
  assert.equal(out.text, text);
});

test("white-label report links (/r/, /p/, /portal) are never tagged even in our own emails", () => {
  const text = [
    "https://seofixkit.com/r/abc123",
    "https://seofixkit.com/p/proposal-1",
    "https://seofixkit.com/portal",
    "https://seofixkit.com/intake/xyz"
  ].join("\n");
  assert.equal(addEmailUtmTags(ENV, { tag: "client-summary-review", text }).text, text);
});

test("client report sends, branded sends, sign-in and internal alerts are untouched", () => {
  const html = '<a href="https://seofixkit.com/beta/sites">Open</a>';
  const text = "https://seofixkit.com/beta/sites";
  for (const tag of [
    "client-report",
    "access-link",
    "account-recovery:cancelled",
    "email-change-confirm",
    "ops-alert",
    "ops-digest",
    "billing-alert",
    "team-invite"
  ]) {
    assert.deepEqual(addEmailUtmTags(ENV, { tag, html, text }), { html, text }, tag);
  }
  assert.deepEqual(addEmailUtmTags(ENV, { tag: "weekly-check", html, text, brand: { name: "Agency" } }), {
    html,
    text
  });
  assert.deepEqual(addEmailUtmTags(ENV, { tag: "weekly-check", html, text, sender: { from: "a@b.example" } }), {
    html,
    text
  });
});

test("a configured app origin counts as our own site", () => {
  const env = { SEOFIXKIT_APP_ORIGIN: "https://staging.seofixkit.dev/" };
  const out = addEmailUtmTags(env, { tag: "trial-ending", text: "https://staging.seofixkit.dev/beta/billing" });
  assert.equal(out.text, `https://staging.seofixkit.dev/beta/billing?${UTM}trial-ending`);
});

test("sendWorkerEmail tags the body but leaves the footer and the unsubscribe link alone", async () => {
  const { env, sent } = sendingEnv();
  const unsubscribeUrl = "https://seofixkit.com/email/unsubscribe/0123456789abcdef0123456789abcdef";
  await sendWorkerEmail(env, {
    to: "owner@example.com",
    subject: "Your plan",
    html: `<a href="https://seofixkit.com/beta/billing">Billing</a><a href="${unsubscribeUrl}">Stop</a>`,
    text: `Billing: https://seofixkit.com/beta/billing\nStop: ${unsubscribeUrl}`,
    tag: "renewal-notice",
    unsubscribeUrl
  });
  assert.equal(sent.length, 1);
  const [message] = sent;
  assert.match(
    message.html,
    /href="https:\/\/seofixkit\.com\/beta\/billing\?utm_source=email&amp;utm_medium=email&amp;utm_campaign=renewal-notice"/
  );
  assert.ok(message.html.includes(`href="${unsubscribeUrl}"`));
  assert.ok(message.text.includes(`Billing: https://seofixkit.com/beta/billing?${UTM}renewal-notice\n`));
  assert.ok(message.text.includes(`Stop: ${unsubscribeUrl}\n`));
  assert.ok(message.text.includes("SEO Fix Kit · https://seofixkit.com\n"));
  assert.equal(message.headers["List-Unsubscribe"], `<${unsubscribeUrl}>`);
});

test("sendWorkerEmail leaves a sign-in email exactly as built", async () => {
  const { env, sent } = sendingEnv();
  const link = "https://seofixkit.com/beta?access=abc";
  await sendWorkerEmail(env, {
    to: "owner@example.com",
    subject: "Sign in",
    html: `<a href="${link}">Sign in</a>`,
    text: `Sign in: ${link}`,
    tag: "access-link"
  });
  assert.ok(sent[0].html.includes(`href="${link}"`));
  assert.ok(sent[0].text.startsWith(`Sign in: ${link}\n`));
});

test("html entities are decoded once, so an escaped entity stays literal and other entities leave the link alone", () => {
  const literal = '<a href="https://seofixkit.com/beta/sites?q=a&amp;#39;b">Open</a>';
  assert.equal(
    addEmailUtmTags(ENV, { tag: "win-back", html: literal, text: "" }).html,
    `<a href="https://seofixkit.com/beta/sites?q=a&amp;${UTM.replace(/&/g, "&amp;")}win-back#39;b">Open</a>`
  );
  const quoted = '<a href="https://seofixkit.com/beta?x=&quot;y">Go</a>';
  assert.equal(addEmailUtmTags(ENV, { tag: "win-back", html: quoted, text: "" }).html, quoted);
});
