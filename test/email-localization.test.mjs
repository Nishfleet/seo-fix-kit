import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { OFFER_KEYS } from "../shared/offers.js";
import {
  buildApiKeyExpiring,
  buildCancelled,
  buildCancelScheduled,
  buildCheckoutReminder,
  buildDataAllowanceAlert,
  buildDiscountDecision,
  buildInactiveNudge,
  buildLaunchAnnouncement,
  buildPaused,
  buildPauseEnding,
  buildPaymentFailed,
  buildProUpsell,
  buildRecovered,
  buildReferralReward,
  buildRenewalNotice,
  buildRoadmapShipped,
  buildSupportCsat,
  buildTrialEnding,
  buildWeeklyTasks,
  buildWelcome,
  buildWinBack,
  localizeEmail
} from "../worker/lib/lifecycle-emails.js";
import * as lifecycle from "../worker/lib/lifecycle-emails.js";
import { teamDueMessage } from "../worker/lib/team-emails.js";
import {
  accessLinkMessage,
  emailChangeConfirmMessage,
  emailChangeNoticeMessage,
  localizedAccessLinkMessage
} from "../worker/lib/account-emails.js";
import { buildPaymentNotificationEmail, buildStatusNotificationEmail } from "../shared/fulfillment.js";
import { sendWorkerEmail } from "../worker/lib/email.js";
import { notifyPaymentSucceeded } from "../worker/routes/billing/fix-request-notifications.js";
import { sendTeamEmail } from "../worker/lib/team-emails.js";
import { requestEmailChange, sendEmailChangeCode } from "../worker/lib/email-change.js";
import { buildAuditEmail, sendAuditCompletedEmail } from "../worker/lib/audit-emails.js";
import { buildFirstAuditNudge } from "../worker/lib/activation-emails.js";
import { AUTOPILOT_PAUSED, buildAutopilotEmail } from "../worker/lib/autopilot-emails.js";
import { buildFeedbackAsk } from "../worker/lib/feedback-emails.js";
import { buildDeletionEmail, deleteAccount } from "../worker/lib/account-deletion.js";
import { createTestD1 } from "./support/d1.mjs";
import { NEW_LOOK_ON } from "../shared/new-look-switch.js";

const ORIGIN = "https://seofixkit.com";
const strings = JSON.parse(readFileSync(new URL("../shared/ui-strings.json", import.meta.url), "utf8"));
const GERMAN = Object.fromEntries(strings.map((text) => [text, `DE ${text}`]));
const PRO = OFFER_KEYS.MONITORING;
const AGENCY = OFFER_KEYS.AGENCY_WORKSPACE;
const WHEN = "2026-12-12T10:00:00Z";

const BUILDS = {
  buildCheckoutReminder: [
    (t) => buildCheckoutReminder({ appOrigin: ORIGIN, host: "acme.dev", reportId: "r1", unsubscribeUrl: "u", t }),
    (t) => buildCheckoutReminder({ appOrigin: ORIGIN, reportId: "r1", unsubscribeUrl: "u", t }),
    (t) => buildCheckoutReminder({ appOrigin: ORIGIN, offerKey: PRO, unsubscribeUrl: "u", t }),
    (t) => buildCheckoutReminder({ appOrigin: ORIGIN, offerKey: AGENCY, unsubscribeUrl: "u", t })
  ],
  buildWelcome: [
    (t) => buildWelcome({ appOrigin: ORIGIN, offerKey: PRO, t }),
    (t) => buildWelcome({ appOrigin: ORIGIN, offerKey: PRO, aiTracking: true, t }),
    (t) => buildWelcome({ appOrigin: ORIGIN, offerKey: AGENCY, t })
  ],
  buildLaunchAnnouncement: [
    (t) => buildLaunchAnnouncement({ appOrigin: ORIGIN, launchDate: "", unsubscribeUrl: "u", t }),
    (t) =>
      buildLaunchAnnouncement({
        appOrigin: ORIGIN,
        launchDate: "2026-12-01",
        now: new Date("2026-12-02T00:00:00Z"),
        unsubscribeUrl: "u",
        t
      })
  ],
  buildPaymentFailed: [
    (t) =>
      buildPaymentFailed({
        appOrigin: ORIGIN,
        offerKey: PRO,
        amountMinor: 2900,
        currency: "EUR",
        failedAt: "2026-12-05T09:30:00Z",
        t
      }),
    (t) => buildPaymentFailed({ appOrigin: ORIGIN, offerKey: PRO, stillActive: true, t }),
    (t) =>
      buildPaymentFailed({
        appOrigin: ORIGIN,
        offerKey: AGENCY,
        followUpDay: 3,
        amountMinor: 24900,
        currency: "USD",
        failedAt: "2026-12-05T09:30:00Z",
        t
      }),
    (t) =>
      buildPaymentFailed({
        appOrigin: ORIGIN,
        offerKey: PRO,
        followUpDay: 7,
        amountMinor: 2900,
        currency: "EUR",
        failedAt: "2026-12-05T09:30:00Z",
        t
      }),
    (t) => buildPaymentFailed({ appOrigin: ORIGIN, offerKey: PRO, shopify: true, t })
  ],
  buildRecovered: [
    (t) =>
      buildRecovered({
        appOrigin: ORIGIN,
        offerKey: PRO,
        amountMinor: 2900,
        currency: "EUR",
        paidAt: "2026-12-05T09:30:00Z",
        t
      }),
    (t) => buildRecovered({ appOrigin: ORIGIN, offerKey: PRO, resumed: true, t })
  ],
  buildPaused: [
    (t) => buildPaused({ appOrigin: ORIGIN, offerKey: PRO, resumeAt: WHEN, t }),
    (t) => buildPaused({ appOrigin: ORIGIN, offerKey: PRO, t })
  ],
  buildPauseEnding: [(t) => buildPauseEnding({ appOrigin: ORIGIN, offerKey: AGENCY, resumeAt: WHEN, t })],
  buildRenewalNotice: [
    (t) =>
      buildRenewalNotice({
        appOrigin: ORIGIN,
        offerKey: PRO,
        interval: "year",
        renewsAt: WHEN,
        amountMinor: 29000,
        currency: "EUR",
        t
      }),
    (t) => buildRenewalNotice({ appOrigin: ORIGIN, offerKey: PRO, interval: "month", renewsAt: WHEN, t }),
    (t) => buildRenewalNotice({ appOrigin: ORIGIN, offerKey: AGENCY, interval: "month", amount: "$49.00", t })
  ],
  buildTrialEnding: [
    (t) => buildTrialEnding({ appOrigin: ORIGIN, endsAt: WHEN, amountMinor: 2900, currency: "EUR", t }),
    (t) => buildTrialEnding({ appOrigin: ORIGIN, endsAt: WHEN, interval: "year", plan: "Agency", shopify: true, t })
  ],
  buildApiKeyExpiring: [(t) => buildApiKeyExpiring({ appOrigin: ORIGIN, label: "CI deploys", expiresAt: WHEN, t })],
  buildCancelScheduled: [
    (t) => buildCancelScheduled({ appOrigin: ORIGIN, offerKey: PRO, endsAt: WHEN, t }),
    (t) => buildCancelScheduled({ appOrigin: ORIGIN, offerKey: PRO, t }),
    (t) => buildCancelScheduled({ appOrigin: ORIGIN, offerKey: AGENCY, endsAt: WHEN, endedNow: true, t })
  ],
  buildDiscountDecision: [
    (t) => buildDiscountDecision({ appOrigin: ORIGIN, approved: true, organisation: "Hope Trust", t }),
    (t) => buildDiscountDecision({ appOrigin: ORIGIN, approved: false, t })
  ],
  buildCancelled: [
    (t) => buildCancelled({ appOrigin: ORIGIN, offerKey: PRO, eventId: "e1", t }),
    (t) => buildCancelled({ appOrigin: ORIGIN, offerKey: PRO, reasonKnown: true, t })
  ],
  buildProUpsell: [
    (t) => buildProUpsell({ appOrigin: ORIGIN, host: "acme.dev", unsubscribeUrl: "u", t }),
    (t) => buildProUpsell({ appOrigin: ORIGIN, host: "acme.dev", unsubscribeUrl: "u", aiTracking: true, t }),
    (t) => buildProUpsell({ appOrigin: ORIGIN, unsubscribeUrl: "u", t })
  ],
  buildWinBack: [
    (t) => buildWinBack({ appOrigin: ORIGIN, unsubscribeUrl: "u", t }),
    (t) => buildWinBack({ appOrigin: ORIGIN, unsubscribeUrl: "u", reason: "missing", t }),
    (t) => buildWinBack({ appOrigin: ORIGIN, unsubscribeUrl: "u", reason: "done", t }),
    (t) =>
      buildWinBack({
        appOrigin: ORIGIN,
        unsubscribeUrl: "u",
        reason: "price",
        discount: { percent: 30, expiresAt: WHEN },
        t
      })
  ],
  buildInactiveNudge: [(t) => buildInactiveNudge({ appOrigin: ORIGIN, offerKey: PRO, unsubscribeUrl: "u", t })],
  buildReferralReward: [(t) => buildReferralReward({ appOrigin: ORIGIN, t })],
  buildSupportCsat: [(t) => buildSupportCsat({ appOrigin: ORIGIN, token: "tok", t })],
  buildRoadmapShipped: [
    (t) =>
      buildRoadmapShipped({
        appOrigin: ORIGIN,
        title: "Bulk export",
        changelogDate: "2026-12-01",
        unsubscribeUrl: "u",
        t
      })
  ],
  buildWeeklyTasks: [
    (t) =>
      buildWeeklyTasks({
        appOrigin: ORIGIN,
        host: "acme.dev",
        reportId: "r1",
        tasks: [
          { title: "Add a meta description", fix: "Write one sentence.", scoreGain: 4 },
          { title: "Compress images", fix: "", scoreGain: 0 },
          { title: "Fix broken links", fix: "Update the links.", scoreGain: 2 }
        ],
        unsubscribeUrl: "u",
        t
      }),
    (t) =>
      buildWeeklyTasks({
        appOrigin: ORIGIN,
        tasks: [{ title: "Add a title", fix: "", scoreGain: 1 }],
        unsubscribeUrl: "u",
        t
      }),
    (t) =>
      buildWeeklyTasks({
        appOrigin: ORIGIN,
        host: "acme.dev",
        reportId: "r1",
        tasks: [{ title: "Add a title", fix: "", scoreGain: 1 }],
        progress: { fixed: 3, since: WHEN, scoreBefore: 61, scoreNow: 70 },
        unsubscribeUrl: "u",
        t
      }),
    (t) =>
      buildWeeklyTasks({
        appOrigin: ORIGIN,
        tasks: [{ title: "Add a title", fix: "", scoreGain: 1 }],
        progress: { fixed: 1, since: "", scoreBefore: 70, scoreNow: 70 },
        unsubscribeUrl: "u",
        t
      })
  ],
  buildDataAllowanceAlert: [
    (t) => buildDataAllowanceAlert({ appOrigin: ORIGIN, threshold: 80, spentUsd: 8, totalUsd: 10, t }),
    (t) => buildDataAllowanceAlert({ appOrigin: ORIGIN, threshold: 100, spentUsd: 10.5, totalUsd: 10, t })
  ],
  teamDueMessage: [
    (t) =>
      teamDueMessage({ overdue: [{ title: "Fix it", dueOn: "2026-12-01" }], appOrigin: ORIGIN, unsubscribeUrl: "u", t })
  ]
};

const OWNER_WRITTEN_LINES = /^- (\d\. |Fix it)/;

test("every exported lifecycle email builder is covered here", () => {
  const exported = Object.keys(lifecycle).filter((name) => /^build[A-Z]/.test(name));
  assert.deepEqual(exported.filter((name) => !BUILDS[name]).sort(), []);
});

for (const [name, builds] of Object.entries(BUILDS)) {
  test(`${name} goes out in German when every string has a German entry`, async () => {
    for (const [index, build] of builds.entries()) {
      const label = `${name} #${index + 1}`;
      const english = await localizeEmail(build, null, "de");
      assert.equal(english.language, undefined, label);
      const german = await localizeEmail(build, GERMAN, "de", "de-DE");
      assert.equal(german.language, "de", `${label} resolves every string from ui-strings.json`);
      assert.ok(german.subject.startsWith("DE "), `${label} subject: ${german.subject}`);
      assert.ok(german.preheader.startsWith("DE "), `${label} preheader: ${german.preheader}`);
      for (const line of german.text.split("\n")) {
        if (!line || OWNER_WRITTEN_LINES.test(line)) continue;
        assert.match(line, /^(- )?DE /, `${label} line is German: ${line}`);
        assert.doesNotMatch(
          line,
          /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/,
          `${label} date is German: ${line}`
        );
      }
    }
  });
}

test("dates and amounts inside lifecycle emails use the recipient's locale", async () => {
  const renewal = (t) =>
    buildRenewalNotice({
      appOrigin: ORIGIN,
      offerKey: PRO,
      interval: "year",
      renewsAt: WHEN,
      amountMinor: 29000,
      currency: "EUR",
      t
    });
  const german = await localizeEmail(renewal, GERMAN, "de", "de-DE");
  assert.equal(german.subject, "DE Your yearly DE Pro plan renews on 12. Dezember 2026");
  assert.match(german.text, /DE Amount: 290,00\s€\nDE Renews on: 12\. Dezember 2026\nDE Plus any tax that applies\./);
  const english = await localizeEmail(renewal, null, "en");
  assert.equal(english.subject, "Your yearly Pro plan renews on 12 Dec 2026");
  assert.match(english.text, /^Amount: €290\.00$/m, "a renewal has no checkout, so the amount is the cost alone");
  assert.doesNotMatch(english.text + english.html, /checkout/);
  assert.match(english.html, /<p class="sfk-[^"]*"[^>]*>Plus any tax that applies\.<\/p>/);
  const british = await localizeEmail(renewal, null, "en", "en-GB");
  assert.equal(british.subject, "Your yearly Pro plan renews on 12 Dec 2026");
  const american = await localizeEmail(renewal, null, "en", "en-US");
  assert.equal(american.subject, "Your yearly Pro plan renews on Dec 12, 2026");

  const partial = { ...GERMAN };
  delete partial["Plus any tax that applies."];
  const fallback = await localizeEmail(renewal, partial, "de", "de-DE");
  assert.equal(fallback.language, undefined, "one missing string sends the whole email in English");
  assert.equal(fallback.subject, "Your yearly Pro plan renews on 12 Dec 2026");

  const pause = await localizeEmail(
    (t) => buildPauseEnding({ appOrigin: ORIGIN, offerKey: PRO, resumeAt: WHEN, t }),
    {
      ...GERMAN,
      Pro: "Pro",
      "Your pause ends on {0}. Then {1} turns back on and billing restarts at your usual price.":
        "{1} läuft ab dem {0} wieder."
    },
    "de",
    "de-DE"
  );
  assert.equal(pause.language, "de");
  assert.match(
    pause.text,
    /^Pro läuft ab dem 12\. Dezember 2026 wieder\.$/m,
    "a German date keeps its slot when reordered"
  );
});

test("pattern entries resolve, and only strings with no exact or pattern entry count as missing", async () => {
  const build = (t) => buildPaymentFailed({ appOrigin: ORIGIN, offerKey: PRO, t });
  const german = await localizeEmail(build, GERMAN, "de");
  assert.equal(german.subject, "DE Your DE Pro payment didn't go through");
  const reordered = { ...GERMAN, "Your {0} payment didn't go through": "Zahlung für {0} fehlgeschlagen" };
  assert.equal((await localizeEmail(build, reordered, "de")).subject, "Zahlung für DE Pro fehlgeschlagen");
  const withoutPattern = { ...GERMAN };
  delete withoutPattern["Your {0} payment didn't go through"];
  const english = await localizeEmail(build, withoutPattern, "de");
  assert.equal(english.language, undefined);
  assert.equal(english.subject, "Your Pro payment didn't go through");
});

const FIX_REQUEST = {
  id: "fr1",
  report_id: "r1",
  target_url: "https://acme.dev/",
  target_host: "acme.dev",
  due_at: WHEN,
  next_update_at: WHEN,
  paid_at: "2026-12-05T09:30:00Z",
  delivery_url: "https://seofixkit.com/d/1",
  final_report_id: "r2",
  customer_note: "Theme updated."
};

const ACCOUNT_BUILDS = {
  accessLinkMessage: (t) =>
    accessLinkMessage({ ownerEmail: "sam@acme.dev", accessUrl: "https://x/a", code: "123456", expiresMinutes: 15, t }),
  emailChangeConfirmMessage: (t) =>
    emailChangeConfirmMessage({ origin: ORIGIN, newEmail: "new@acme.dev", link: "https://x/c", t }),
  "emailChangeNoticeMessage asked": (t) =>
    emailChangeNoticeMessage({ oldEmail: "old@acme.dev", newEmail: "new@acme.dev", done: false, at: WHEN, t }),
  "emailChangeNoticeMessage done": (t) =>
    emailChangeNoticeMessage({ oldEmail: "old@acme.dev", newEmail: "new@acme.dev", done: true, at: WHEN, t }),
  "Fix Pack payment": (t) =>
    buildPaymentNotificationEmail({
      appOrigin: ORIGIN,
      fixRequest: FIX_REQUEST,
      payment: { amount: 4900, currency: "eur", paymentId: "pay_1" },
      offerKey: OFFER_KEYS.FIX_PACK,
      recipientType: "owner",
      t
    }),
  "Repair Sprint payment": (t) =>
    buildPaymentNotificationEmail({
      appOrigin: ORIGIN,
      fixRequest: FIX_REQUEST,
      payment: { amount: 34900, currency: "usd", paymentId: "pay_2" },
      offerKey: OFFER_KEYS.REPAIR_SPRINT,
      recipientType: "owner",
      t
    }),
  "Fix Pack delivered": (t) =>
    buildStatusNotificationEmail({
      appOrigin: ORIGIN,
      fixRequest: FIX_REQUEST,
      recipientType: "owner",
      status: "delivered",
      beforeAfter: { beforeScore: 52, afterScore: 71, beforeFindings: 9, afterFindings: 3 },
      t
    }),
  "Fix Pack started": (t) =>
    buildStatusNotificationEmail({
      appOrigin: ORIGIN,
      fixRequest: { ...FIX_REQUEST, delivery_url: "", final_report_id: "", customer_note: "" },
      recipientType: "owner",
      status: "in_progress",
      t
    })
};

for (const [name, build] of Object.entries(ACCOUNT_BUILDS)) {
  test(`${name} email goes out in German when every string has a German entry`, async () => {
    const german = await localizeEmail(build, GERMAN, "de", "de-DE");
    assert.equal(german.language, "de", `${name} resolves every string from ui-strings.json`);
    assert.ok(german.subject.startsWith("DE "), german.subject);
    assert.ok(german.preheader.startsWith("DE "), german.preheader);
    for (const line of german.text.split("\n")) {
      if (!line || /^https:\/\//.test(line) || /^DE Note: Theme updated\.$/.test(line)) continue;
      assert.match(line, /^DE /, `${name} line is German: ${line}`);
      assert.doesNotMatch(line, /December/, `${name} date is German: ${line}`);
    }
    const english = await localizeEmail(build, null, "de");
    assert.equal(english.language, undefined);
    assert.doesNotMatch(english.text, /DE /);
  });
}

test("the sign-in email keeps the code bold, and adds an English line when it goes out in another language", async () => {
  const german = {
    ...GERMAN,
    "You asked to sign in as {0}. The link works once and expires in {1} minutes.":
      "Anmeldung als {0}, {1} Minuten gültig."
  };
  const env = {
    WAITLIST_DB: {
      prepare: () => ({ bind: () => ({ first: async () => ({ language: "de" }) }) })
    },
    REPORTS: {
      get: async (key) => (key === "ui-translations/de.json" ? { text: async () => JSON.stringify(german) } : null)
    }
  };
  const options = { ownerEmail: "sam@acme.dev", accessUrl: "https://x/a", code: "123456", expiresMinutes: 15 };
  const message = await localizedAccessLinkMessage(env, options);
  assert.equal(message.language, "de");
  assert.match(
    message.html,
    /Anmeldung als <strong style="font-weight:600">sam@acme\.dev<\/strong>, 15 Minuten gültig\./
  );
  assert.match(message.text, /\n\nIn English: your sign-in code is 123456\./);
  assert.match(message.html, /In English: your sign-in code is 123456\./);
  const english = await localizedAccessLinkMessage({ ...env, REPORTS: { get: async () => null } }, options);
  assert.equal(english.language, undefined);
  assert.equal(english.subject, "Your sign-in link for SEO Fix Kit");
  assert.doesNotMatch(english.text, /In English/);
  assert.match(
    english.html,
    /sign in as <strong style="font-weight:600">sam@acme\.dev<\/strong>\. The link works once/
  );
});

const ARABIC = Object.fromEntries(strings.map((text) => [text, `AR ${text}`]));
const ENGLISH_LAYOUT = /(?<![A-Z]{2} )(Or paste this link into your browser|For help, email)/;

/** @param {string} language
 * @param {Record<string, string>} dictionary
 */
function senderEnv(language, dictionary) {
  /** @type {any[]} */
  const sent = [];
  const env = {
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    EMAIL: {
      send: async (/** @type {any} */ message) => {
        sent.push(message);
        return { messageId: `m${sent.length}` };
      }
    },
    REPORTS: {
      get: async (/** @type {string} */ key) =>
        key === `ui-translations/${language}.json` ? { text: async () => JSON.stringify(dictionary) } : null
    },
    WAITLIST_DB: {
      prepare: (/** @type {string} */ sql) => {
        const statement = {
          bind: () => statement,
          first: async () =>
            /FROM workspace_settings/.test(sql) ? { language } : /COUNT\(\*\)/.test(sql) ? { n: 0 } : null,
          all: async () => ({ results: [] }),
          run: async () => ({ meta: { changes: 1 } })
        };
        return statement;
      }
    }
  };
  return { env, sent };
}

/** @param {{ html: string, text: string }} message
 * @param {string} prefix
 * @param {string} label
 */
function assertLayoutTranslated(message, prefix, label) {
  assert.doesNotMatch(message.html, ENGLISH_LAYOUT, `${label} HTML has no English layout line`);
  assert.doesNotMatch(message.text, ENGLISH_LAYOUT, `${label} text has no English footer`);
  assert.ok(
    message.html.includes(`${prefix} For help, email <a href="mailto:support@seofixkit.com"`),
    `${label} HTML footer is translated and keeps the support link`
  );
  assert.ok(message.text.endsWith(`\n${prefix} For help, email support@seofixkit.com.`), `${label} text footer`);
  if (message.html.includes('class="sfk-btn-a"')) {
    assert.ok(
      message.html.includes(`${prefix} Or paste this link into your browser: <a`) ||
        message.html.includes(
          `${prefix} Or paste this link into your browser: <span style="display:block;margin:8px 0 0">${prefix}`
        ),
      `${label} button line`
    );
  }
}

test("the layout's own lines go out in the recipient's language for every localized email", async () => {
  const builds = [
    ...Object.entries({ ...BUILDS, ...OWNER_BUILDS }).flatMap(([name, list]) =>
      list.map((build, index) => [`${name} #${index + 1}`, build])
    ),
    ...Object.entries(ACCOUNT_BUILDS)
  ];
  for (const [label, build] of builds) {
    const { env, sent } = senderEnv("de", GERMAN);
    const german = await localizeEmail(build, GERMAN, "de", "de-DE");
    assert.equal(german.language, "de", label);
    await sendWorkerEmail(env, { to: "sam@acme.dev", ...german });
    assert.match(sent[0].html, /^<!doctype html><html lang="de" xmlns=/, label);
    assertLayoutTranslated(sent[0], "DE", label);

    const english = await localizeEmail(build, null, "de");
    await sendWorkerEmail(env, { to: "sam@acme.dev", ...english });
    assert.match(sent[1].html, /<html lang="en" xmlns=/, label);
    assert.doesNotMatch(sent[1].html, /DE /, `${label} English email has no German layout line`);
    assert.ok(sent[1].text.endsWith("\nFor help, email support@seofixkit.com."), label);
  }
});

test("a dictionary without the layout lines sends the whole email in English", async () => {
  const build = ACCOUNT_BUILDS.accessLinkMessage;
  for (const key of ["For help, email {0}.", "Or paste this link into your browser:"]) {
    const partial = { ...GERMAN };
    delete partial[key];
    const message = await localizeEmail(build, partial, "de");
    assert.equal(message.language, undefined, key);
    const { env, sent } = senderEnv("de", partial);
    await sendWorkerEmail(env, { to: "sam@acme.dev", ...message });
    assert.match(sent[0].html, /<html lang="en" xmlns=/);
    assert.doesNotMatch(sent[0].html, /DE /);
  }
});

for (const offerKey of [OFFER_KEYS.FIX_PACK, OFFER_KEYS.REPAIR_SPRINT]) {
  test(`the ${offerKey} payment email to an Arabic account is right-to-left and fully Arabic`, async () => {
    const { env, sent } = senderEnv("ar", ARABIC);
    await notifyPaymentSucceeded(
      env,
      { ...FIX_REQUEST, report_id: "", owner_email: "sam@acme.dev", is_test: 1 },
      { amount: 4900, currency: "eur", paymentId: "pay_1" },
      { offerKey }
    );
    assert.equal(sent.length, 1);
    assert.match(sent[0].html, /^<!doctype html><html lang="ar" dir="rtl" xmlns=/);
    assert.match(sent[0].html, /class="sfk-card" dir="rtl"/);
    assert.ok(sent[0].subject.startsWith("AR "), sent[0].subject);
    assertLayoutTranslated(sent[0], "AR", offerKey);
  });
}

test("team, email-change and sign-in emails to an Arabic account are right-to-left and fully Arabic", async () => {
  const team = senderEnv("ar", ARABIC);
  assert.equal(
    await sendTeamEmail(
      team.env,
      "kim@acme.dev",
      (t) => teamDueMessage({ overdue: [{ title: "Fix it", dueOn: "2026-12-01" }], appOrigin: ORIGIN, t }),
      "sam@acme.dev"
    ),
    true
  );
  const change = senderEnv("ar", ARABIC);
  const changeDb = createTestD1();
  const at = new Date().toISOString();
  changeDb.insert("workspace_settings", {
    owner_email: "sam@acme.dev",
    language: "ar",
    created_at: at,
    updated_at: at
  });
  change.env.WAITLIST_DB = changeDb;
  const asked = { userEmail: "sam@acme.dev", newEmail: "new@acme.dev", sessionHash: "session-1" };
  assert.equal((await sendEmailChangeCode(change.env, asked)).ok, true);
  const code = String(change.sent[0].text).match(/\b(\d{6})\b/)?.[1];
  const result = await requestEmailChange(change.env, { ...asked, code, origin: ORIGIN });
  assert.equal(result.ok, true);
  assert.equal(change.sent.length, 3);
  const signIn = senderEnv("ar", ARABIC);
  const message = await localizedAccessLinkMessage(signIn.env, {
    ownerEmail: "sam@acme.dev",
    accessUrl: "https://x/a",
    code: "123456",
    expiresMinutes: 15
  });
  await sendWorkerEmail(signIn.env, { to: "sam@acme.dev", ...message });
  for (const [index, sent] of [...team.sent, ...change.sent, ...signIn.sent].entries()) {
    assert.match(sent.html, /^<!doctype html><html lang="ar" dir="rtl" xmlns=/, `email ${index + 1}`);
    assert.ok(sent.subject.startsWith("AR "), sent.subject);
    assertLayoutTranslated(sent, "AR", `email ${index + 1}`);
  }
});

const FINDINGS = [
  { title: "Missing meta description", severity: "critical", fix: "Write one sentence.", pageUrl: "https://acme.dev/" },
  { title: "Missing meta description", severity: "critical", fix: "", pageUrl: "https://acme.dev/pricing" },
  { title: "Broken internal links", severity: "warning", fix: "Update the links.", pageUrl: "https://acme.dev/" },
  { title: "Slow images over HTTPS", severity: "notice", fix: "", pageUrl: "https://acme.dev/" }
];
const CHANGE = { title: "/pricing now says noindex", after: "Robots meta tag says noindex" };
const delta = ({ scoreDelta = 0, fixed = 0, added = 0, critical = [], criticalCount = critical.length } = {}) => ({
  status: "ready",
  summary: { scoreDelta, fixedIssuesCount: fixed, newIssuesCount: added, persistentIssuesCount: 3 },
  fixedIssues: [{ title: "Broken internal links" }, { title: "Missing meta description" }].slice(0, fixed),
  newIssues: [{ title: "Slow images over HTTPS" }, { title: "Missing meta description" }].slice(0, added),
  pageChanges: { critical, criticalCount }
});
const audit =
  ({ score = 82, findings = FINDINGS, reportDelta = null, scheduled = true, locked = false, ...rest } = {}) =>
  (t) =>
    buildAuditEmail({
      report: { id: "r1", url: "https://acme.dev/", score, findings, summary: { pagesScanned: 4 }, reportDelta },
      job: { schedule_id: scheduled ? "s1" : null, target_url: "https://acme.dev/" },
      appOrigin: ORIGIN,
      unsubscribeUrl: "u",
      locked,
      t,
      ...rest
    });
const servedErrorAudit =
  ({ scheduled = true, nextStep = "Point the domain at your site, then run the audit again." } = {}) =>
  (t) =>
    buildAuditEmail({
      report: {
        id: "r1",
        url: "https://acme.dev/",
        score: 0,
        findings: [],
        servedError: { code: "PARKED", kind: "parked", title: "That domain is parked", nextStep },
        reportDelta: { status: "skipped_served_error" }
      },
      job: { schedule_id: scheduled ? "s1" : null, target_url: "https://acme.dev/" },
      appOrigin: ORIGIN,
      unsubscribeUrl: "u",
      t
    });
const autopilot = (run) => (t) =>
  buildAutopilotEmail(
    { site: "acme.dev", detail: { kept: [] }, reportUrl: `${ORIGIN}/beta/reports/r1`, ...run },
    { unsubscribeUrl: "u", t }
  );

const OWNER_BUILDS = {
  buildAuditEmail: [
    audit({ scheduled: false, autoSchedule: { next_run_at: WHEN }, regional: { timeZone: "Europe/Berlin" } }),
    audit({ scheduled: false, findings: [], score: 100, summary: undefined, autoSchedule: { next_run_at: WHEN } }),
    audit({ findings: [], score: 100 }),
    audit({ locked: true }),
    audit({ reportDelta: delta({ critical: [CHANGE] }), overdueCount: 1 }),
    audit({ reportDelta: delta({ critical: [CHANGE, CHANGE], criticalCount: 2 }), overdueCount: 3 }),
    audit({ reportDelta: delta({ critical: [CHANGE] }), locked: true }),
    audit({ reportDelta: delta({ critical: [CHANGE, CHANGE], criticalCount: 2 }), locked: true }),
    audit({ score: 100, reportDelta: delta({ scoreDelta: 5, fixed: 2 }) }),
    audit({ score: 91, reportDelta: delta({ scoreDelta: 3, fixed: 1 }) }),
    audit({ reportDelta: delta({ scoreDelta: 4, fixed: 1 }) }),
    audit({ reportDelta: delta({ scoreDelta: 6, fixed: 2, added: 1 }) }),
    audit({ reportDelta: delta({ scoreDelta: -2, added: 1 }) }),
    audit({ reportDelta: delta({ scoreDelta: -3, added: 2 }) }),
    audit({ reportDelta: delta() }),
    audit({ reportDelta: delta(), scheduled: false, findings: [] }),
    servedErrorAudit(),
    servedErrorAudit({ scheduled: false, nextStep: "" })
  ],
  buildFirstAuditNudge: [
    (t) => buildFirstAuditNudge({ appOrigin: ORIGIN, unsubscribeUrl: "u", t }),
    (t) => buildFirstAuditNudge({ appOrigin: ORIGIN, teaser: true, t })
  ],
  buildAutopilotEmail: [
    autopilot({ applied: 1, kept: 1, rolledBack: 0, detail: { kept: [{ pageUrl: "/a", key: "title" }] } }),
    autopilot({
      applied: 6,
      kept: 6,
      rolledBack: 0,
      detail: {
        kept: ["title", "og:title", "description", "og:description", "alt:/x.png", "jsonLd"].map((key) => ({
          pageUrl: "/a",
          key
        }))
      }
    }),
    autopilot({
      applied: 3,
      kept: 2,
      rolledBack: 1,
      detail: {
        kept: [
          { pageUrl: "/b", key: "alt:/y.png" },
          { pageUrl: "/b", key: "title" }
        ],
        rolledBack: [{ pageUrl: "/c", key: "description" }]
      }
    }),
    autopilot({
      applied: 4,
      kept: 1,
      rolledBack: 3,
      paused: AUTOPILOT_PAUSED,
      detail: {
        kept: [{ pageUrl: "/a", key: "title" }],
        rolledBack: ["description", "og:title", "jsonLd"].map((key) => ({ pageUrl: "/a", key }))
      }
    })
  ],
  buildFeedbackAsk: [
    (t) =>
      buildFeedbackAsk({
        appOrigin: ORIGIN,
        host: "acme.dev",
        firstScore: 61,
        latestScore: 84,
        token: "tok",
        unsubscribeUrl: "u",
        t
      })
  ],
  buildDeletionEmail: [
    (t) => buildDeletionEmail({ paymentRecordsKept: 0, storedFilesFailed: 0, t }),
    (t) => buildDeletionEmail({ paymentRecordsKept: 1, storedFilesFailed: 0, t }),
    (t) => buildDeletionEmail({ paymentRecordsKept: 3, storedFilesFailed: 2, t })
  ]
};

const REPORT_CONTENT =
  /^(- |\d\. )(\/pricing now says noindex|Missing meta description|Broken internal links|Slow images)/;
const ENGLISH_DATES =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/;

for (const [name, builds] of Object.entries(OWNER_BUILDS)) {
  test(`${name} goes out in German when every string has a German entry`, async () => {
    for (const [index, build] of builds.entries()) {
      const label = `${name} #${index + 1}`;
      const english = await localizeEmail(build, null, "de");
      assert.equal(english.language, undefined, label);
      assert.doesNotMatch(english.text, /DE /, label);
      const german = await localizeEmail(build, GERMAN, "de", "de-DE");
      assert.equal(german.language, "de", `${label} resolves every string from ui-strings.json`);
      assert.ok(german.subject.startsWith("DE "), `${label} subject: ${german.subject}`);
      assert.ok(german.preheader.startsWith("DE "), `${label} preheader: ${german.preheader}`);
      for (const line of german.text.split("\n")) {
        if (!line || REPORT_CONTENT.test(line)) continue;
        assert.match(line, /^(- |\d\. )?DE /, `${label} line is German: ${line}`);
        assert.doesNotMatch(line, ENGLISH_DATES, `${label} date is German: ${line}`);
      }
    }
  });
}

test("the report email keeps findings as written, translates locked areas, and dates the next check in the locale", async () => {
  const first = await localizeEmail(
    audit({ scheduled: false, autoSchedule: { next_run_at: WHEN }, regional: { timeZone: "Europe/Berlin" } }),
    GERMAN,
    "de",
    "de-DE"
  );
  assert.equal(first.subject, "DE Your acme.dev report is ready: score 82");
  assert.match(first.text, /^1\. Missing meta description$/m);
  assert.match(first.text, /Samstag, 12\. Dezember, 11:00 MEZ/);
  assert.match(first.html, /· DE 2 pages/);
  const locked = await localizeEmail(audit({ locked: true }), GERMAN, "de", "de-DE");
  assert.match(locked.text, /^\d\. DE DE [^:\n]+: \d+ problems?/m);
  assert.doesNotMatch(locked.text, /Missing meta description/);
  const critical = await localizeEmail(audit({ reportDelta: delta({ critical: [CHANGE] }) }), GERMAN, "de");
  assert.match(critical.text, /^- \/pricing now says noindex \(Robots meta tag\)$/m);

  const english = await localizeEmail(
    audit({ scheduled: false, autoSchedule: { next_run_at: WHEN }, regional: { timeZone: "Europe/Berlin" } }),
    null,
    "en",
    "en-GB"
  );
  assert.match(english.text, /again on Saturday 12 Dec, 11:00 CET/);

  const partial = { ...GERMAN };
  delete partial["Your {0} report is ready: score {1}"];
  const fallback = await localizeEmail(audit({ scheduled: false }), partial, "de", "de-DE");
  assert.equal(fallback.language, undefined, "one missing pattern sends the whole email in English");
  assert.equal(fallback.subject, "Your acme.dev report is ready: score 82");
  const reordered = { ...GERMAN, "Your {0} report is ready: score {1}": "Bericht für {0}: {1} Punkte" };
  assert.equal(
    (await localizeEmail(audit({ scheduled: false }), reordered, "de")).subject,
    "Bericht für acme.dev: 82 Punkte"
  );
});

function germanEnv(db, sent) {
  const overlay = JSON.stringify(GERMAN);
  return {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) },
    REPORTS: {
      get: async (key) => (key === "ui-translations/de.json" ? { text: async () => overlay } : null),
      head: async () => null,
      put: async () => {},
      delete: async () => {}
    }
  };
}

test("a German workspace gets its weekly check in German, with lang=de", async () => {
  const db = createTestD1();
  const sent = [];
  const env = germanEnv(db, sent);
  const now = new Date().toISOString();
  db.insert("workspace_settings", { owner_email: "sam@acme.dev", language: "de", created_at: now, updated_at: now });
  const result = await sendAuditCompletedEmail(env, {
    job: { owner_email: "sam@acme.dev", schedule_id: "s1", target_url: "https://acme.dev/" },
    report: { id: "r1", url: "https://acme.dev/", score: 82, findings: FINDINGS },
    appOrigin: ORIGIN
  });
  assert.equal(result.sent, true, JSON.stringify(result));
  assert.equal(sent[0].subject, "DE Your acme.dev report is ready: score 82");
  assert.match(sent[0].html, /<html lang="de"/);
});

test("the account-deleted email uses the language read before the settings are deleted", async () => {
  const db = createTestD1();
  const sent = [];
  const now = new Date().toISOString();
  db.insert("workspace_settings", {
    owner_email: "leaving@acme.dev",
    language: "de",
    created_at: now,
    updated_at: now
  });
  db.seed("site_claims", { id: "claim-1", owner_email: "leaving@acme.dev", host: "acme.dev" });
  const result = await deleteAccount(germanEnv(db, sent), "leaving@acme.dev");
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.confirmationSent, true);
  assert.equal(db.rows(`SELECT 1 FROM workspace_settings WHERE owner_email = ?`, "leaving@acme.dev").length, 0);
  assert.equal(sent.at(-1).subject, "DE Your SEO Fix Kit account was deleted");
  assert.match(sent.at(-1).html, /<html lang="de"/);
});

test("receipts, to-do lists and due dates read the way a person writes them", () => {
  const receipt = buildPaymentNotificationEmail({
    appOrigin: ORIGIN,
    fixRequest: FIX_REQUEST,
    payment: { amount: 4900, currency: "eur", paymentId: "pay_1" },
    offerKey: OFFER_KEYS.FIX_PACK,
    recipientType: "owner"
  });
  assert.match(receipt.html, />€49\.00</);
  assert.doesNotMatch(receipt.html, /EUR 49/);
  assert.doesNotMatch(receipt.html, />https?:\/\/[^<]*<\/td>/, "the Site row shows the host, not a full URL");

  const weekly = buildWeeklyTasks({
    appOrigin: ORIGIN,
    host: "acme.dev",
    reportId: "r1",
    tasks: [{ title: "Add a meta description", fix: "Write one sentence.", scoreGain: 4 }],
    unsubscribeUrl: "u"
  });
  assert.doesNotMatch(weekly.html, /✓/, "fixes still to do carry no done tick");

  const due = teamDueMessage({
    appOrigin: ORIGIN,
    overdue: [{ title: "Fix it", host: "acme.dev", dueOn: "2026-12-01" }],
    dueSoon: []
  });
  assert.match(due.text, / · due 1 Dec 2026/);
});

test(
  "emails agree with themselves: counts, dates, plurals, labels and links @old-look",
  { skip: NEW_LOOK_ON },
  async () => {
    const en = async (build) => localizeEmail(build, null, "en");
    const twice = await en(audit({ reportDelta: delta({ critical: [CHANGE, CHANGE], criticalCount: 2 }) }));
    assert.equal(twice.text.match(/now says noindex \(/g)?.length, 1, "identical change lines are listed once");
    assert.match(twice.html, />Critical changes<\/div><div[^>]*>2</);
    assert.doesNotMatch(twice.html, />Still open</);
    const perfect = await en(audit({ score: 100, reportDelta: delta({ scoreDelta: 5, fixed: 2 }) }));
    assert.doesNotMatch(perfect.text, /Every check passes/, "not while problems are still open");
    const clean = await en(audit({ reportDelta: delta(), scheduled: false, findings: [] }));
    assert.doesNotMatch(clean.text, /still clean/);
    const noZone = await en(audit({ scheduled: false, autoSchedule: { next_run_at: WHEN } }));
    assert.match(noZone.text, /again on Saturday 12 Dec, 10:00 UTC/);
    assert.match(noZone.html, /12&nbsp;Dec,&nbsp;10:00&nbsp;UTC/);
    const locked = await en(audit({ locked: true }));
    assert.match(locked.text, /^1\. [A-Z][^:\n]+: \d+ problems?/m);
    const parked = await en(servedErrorAudit({ scheduled: false, nextStep: "" }));
    assert.equal(parked.subject, "That domain is parked, so acme.dev wasn’t scored");
    assert.match(parked.text, /^Next step: /m);

    const weekly = await en(BUILDS.buildWeeklyTasks[1]);
    assert.match(weekly.text, /This is the fix .* Do it first/);
    assert.match(weekly.text, /About \+1 point\./);
    assert.match(weekly.html, />1\.<\/td>/);
    const renewal = await en(BUILDS.buildRenewalNotice[1]);
    assert.equal(renewal.subject, "Your monthly Pro plan renews automatically");
    const scheduled = await en(BUILDS.buildCancelScheduled[1]);
    assert.match(
      scheduled.text,
      /until the end of the period you paid for\.\n\nAfter that/,
      "plain-text paragraphs are separated by a blank line"
    );
    assert.match((await en(BUILDS.buildCancelScheduled[2])).text, /ended on 12 Dec 2026/);
    const trial = await en(BUILDS.buildTrialEnding[0]);
    assert.equal(trial.text.match(/trial ends on/g)?.length, 1);

    const receipt = await en(ACCOUNT_BUILDS["Fix Pack payment"]);
    assert.match(receipt.html, />Date<\/td><td[^>]*>5&nbsp;Dec&nbsp;2026</);
    const started = await en(ACCOUNT_BUILDS["Fix Pack started"]);
    assert.match(started.text, /Expected by: 12 Dec 2026/);
    assert.doesNotMatch(started.text, /Next update by|\(UTC\)/);
    const done = await en(ACCOUNT_BUILDS["Fix Pack delivered"]);
    assert.doesNotMatch(done.html, /Expected by|Next update by|>Delivery</);
    assert.equal(done.html.match(/Open delivery notes/g)?.length, 1);

    const deleted = await en(OWNER_BUILDS.buildDeletionEmail[2]);
    assert.match(deleted.text, /2 stored report files just/);
    assert.match(deleted.html, /href="mailto:support@seofixkit\.com"/);
    const confirm = await en(ACCOUNT_BUILDS.emailChangeConfirmMessage);
    assert.doesNotMatch(confirm.html, /nothing changes\. https/);
    assert.match((await en(ACCOUNT_BUILDS["emailChangeNoticeMessage done"])).text, /Changed: 12 Dec 2026, 10:00 UTC/);
    for (const message of [confirm, await en(ACCOUNT_BUILDS.accessLinkMessage), deleted]) {
      assert.match(message.html, /letter-spacing:0\.06em/, "account emails carry an eyebrow");
    }
    const csat = await en(BUILDS.buildSupportCsat[0]);
    assert.equal(csat.html.match(/class="sfk-btn-a"/g)?.length, 1, "yes is the main button");
    assert.equal(csat.html.match(/class="sfk-btn2-a"/g)?.length, 1, "no sits beside it as a secondary button");
    assert.match(
      csat.html,
      /Or paste this link into your browser: <span[^>]*>Yes, it’s solved:<br \/><a[^>]*answer=yes/
    );
    assert.match(
      csat.html,
      /<span[^>]*>No, not yet:<br \/><a[^>]*answer=no/,
      "each fallback link sits on its own line"
    );
    assert.match(csat.html, /letter-spacing:0\.06em[^>]*>Support</, "the eyebrow doesn't repeat the brand");
    const autopilot = await en(OWNER_BUILDS.buildAutopilotEmail[2]);
    assert.match(autopilot.html, /letter-spacing:0\.06em[^>]*>Autopilot</);
    assert.match(autopilot.text, /Put back to the old value:\n- meta description on \/c/);
    assert.match((await en(OWNER_BUILDS.buildFirstAuditNudge[1])).text, /when you want it\. Unlock/);
    assert.match(
      (await en(ACCOUNT_BUILDS["Fix Pack delivered"])).html,
      />Your Fix Pack is done</,
      "one-sentence headings have no full stop"
    );

    assert.match(
      (await en(ACCOUNT_BUILDS["emailChangeNoticeMessage asked"])).text,
      /sign out your other sessions in Billing → Sign-in and security\./
    );
    const served = await en(servedErrorAudit());
    assert.match(
      served.html,
      />That domain is parked, so acme\.dev wasn’t scored</,
      "heading says what the subject says"
    );
    assert.match(served.html, /font-size:16px;line-height:26px[^>]*>Nothing on the site was graded/);
    assert.match(parked.text, /^Next step: Open the site/m);
    const overdue = await en(audit({ reportDelta: delta({ critical: [CHANGE] }), overdueCount: 3 }));
    assert.match(overdue.html, /background:#f5f4ef[^>]*>3 assigned fixes are overdue/, "overdue is not a success tint");
    assert.equal(perfect.subject, "acme.dev scored 100");
    assert.match(perfect.text, /^acme\.dev scored 100\. Here’s what’s still open\.$/m);
    assert.doesNotMatch(perfect.text, /perfect/);
    const allClear = await en(
      audit({
        score: 100,
        findings: [],
        reportDelta: {
          ...delta({ scoreDelta: 5, fixed: 2 }),
          summary: { scoreDelta: 5, fixedIssuesCount: 2, newIssuesCount: 0, persistentIssuesCount: 0 }
        }
      })
    );
    assert.equal(allClear.subject, "acme.dev scored a perfect 100");
    assert.match(autopilot.html, /font-size:16px;line-height:26px;margin:0 0 14px">1 change didn/);
    const weeklyThree = await en(BUILDS.buildWeeklyTasks[0]);
    assert.equal(weeklyThree.subject, "This week's three fixes for acme.dev");
    assert.equal(weekly.subject, "This week's fix for your site");
    assert.doesNotMatch(weeklyThree.text, /counts as an audit email/);
    assert.match(weeklyThree.text, /^Stop tips and offers like this: u$/m);
    const team = await en(BUILDS.teamDueMessage[0]);
    assert.match(team.text, /^- Fix it · due 1 Dec 2026$/m);
    assert.doesNotMatch(
      team.html,
      /class="sfk-bad" style="color:#b42318;font-size:12px;font-weight:650;letter-spacing/
    );
    const allowance = await en(BUILDS.buildDataAllowanceAlert[0]);
    assert.ok(allowance.text.split("\n")[2].split(" ").length < 25, "the allowance line is short");
    assert.match(receipt.html, /class="sfk-muted sfk-rule sfk-dl" width="140"/, "labels share one column width");
    const sprint = await en(ACCOUNT_BUILDS["Repair Sprint payment"]);
    assert.match(sprint.text, /^Amount: \$349\.00$/m);
    const failed = await en(BUILDS.buildPaymentFailed[0]);
    assert.match(failed.text, /^Amount: €29\.00\nFailed on: 5 Dec 2026$/m);
    assert.match(failed.html, />Failed on<\/td>/);
    assert.equal(renewal.text.match(/once a year/g)?.length, 1, "the once-a-year line is said once");
    const agencyCheckout = await en(BUILDS.buildCheckoutReminder[3]);
    assert.match(agencyCheckout.text, /You didn't finish your Agency Workspace checkout\./);
    assert.doesNotMatch(agencyCheckout.text, /\ba Agency/);
    assert.match(receipt.text, /^Next: we start your repair pass and email you when work begins/m);
    const endedPaused = await en(BUILDS.buildCancelScheduled[2]);
    assert.equal(endedPaused.subject, "Your Agency Workspace plan has ended");
    assert.doesNotMatch(endedPaused.text, /cancellation is confirmed|to confirm you cancelled/);
    assert.match(endedPaused.text, /confirm your paused plan ended/);
    const cancelled = await en(BUILDS.buildCancelled[0]);
    assert.doesNotMatch(cancelled.text, /Pick a reason below/);
    assert.match(cancelled.text, /Tell us with the button below/);
    assert.doesNotMatch((await en(BUILDS.buildTrialEnding[0])).text, /Keep going and nothing changes/);
    const paused = await en(OWNER_BUILDS.buildAutopilotEmail[3]);
    assert.equal(paused.subject, "Autopilot is paused on acme.dev");
    assert.match(
      paused.html,
      />Autopilot is paused on acme\.dev<\/p><p[^>]*>More than half of last run/,
      "reason first"
    );
    assert.match(paused.html, /href="https:\/\/seofixkit\.com\/beta\/reports\/r1"[^>]*>Turn Autopilot back on</);
    assert.match(paused.text, /^Autopilot is paused on acme\.dev\n\nMore than half/);
    assert.doesNotMatch(paused.subject, /kept 1 of 4/);
    assert.match((await en(BUILDS.buildRecovered[0])).text, /^Amount: €29\.00\nPaid on: 5 Dec 2026$/m);
    assert.doesNotMatch((await en(BUILDS.buildRecovered[1])).text, /Paid on/);
    assert.equal(
      (await en(BUILDS.buildRecovered[0])).preheader,
      "€29.00 paid on 5 Dec 2026. Everything is unlocked again.",
      "the recovered preheader leads with the amount and date, like a receipt"
    );
    assert.equal((await en(BUILDS.buildRecovered[1])).preheader, "Everything is unlocked again.");
    const lastReminder = await en(BUILDS.buildPaymentFailed[3]);
    assert.match(lastReminder.subject, /^Last reminder/);
    assert.match(
      lastReminder.text,
      /can also fix it\.\n\nUntil then the plan stays on hold, so features that need it stay locked\.\n\nUpdate payment details/,
      "the last reminder says what happens next"
    );
    assert.doesNotMatch((await en(BUILDS.buildPaymentFailed[2])).text, /stays on hold/);
    for (const reminder of [BUILDS.buildPaymentFailed[2], BUILDS.buildPaymentFailed[3]])
      assert.match((await en(reminder)).text, /^Amount: [$€][\d.,]+\nFailed on: 5 Dec 2026$/m);
    assert.doesNotMatch(twice.html, />Fixed<\/div>|>New<\/div>/, "zero rows hide beside critical changes");
    const moved = await en(audit({ reportDelta: delta({ scoreDelta: 6, fixed: 2 }) }));
    assert.match(moved.html, />82 <span[^>]*>out of 100 \(\+6\)<\/span>/);
    assert.match(moved.html, />Fixed<\/div>/);
    assert.doesNotMatch(moved.html, />New<\/div>/);
    const movedNew = await en(audit({ reportDelta: delta({ scoreDelta: 6, fixed: 2 }), look: "new" }));
    assert.match(movedNew.html, />82 <span[^>]*>out of 100 \(\+6\)<\/span>/);
    const flat = await en(audit({ reportDelta: delta() }));
    assert.match(flat.html, />Fixed<\/div>/, "with no change at all the zero rows stay");
    assert.match(
      flat.html,
      />82<\/div><div class="sfk-muted"[^>]*><span style="white-space:nowrap">out of 100<\/span><\/div>/
    );
    const four = await en(audit({ reportDelta: delta({ scoreDelta: 6, fixed: 2, added: 1 }) }));
    assert.match(
      four.html,
      />82<\/div><div class="sfk-muted"[^>]*><span style="white-space:nowrap">out of 100<\/span> <span style="white-space:nowrap">\(\+6\)<\/span><\/div>/,
      "with four stats the score note sits on its own line and never breaks inside a phrase"
    );
    assert.doesNotMatch(four.html, /out of 100 \(\+6\)/);
    assert.match(paused.text, /^You get this because Autopilot paused itself on acme\.dev\./m);
    assert.doesNotMatch(paused.text, /Autopilot is on for/);
    assert.match(autopilot.text, /You get this because Autopilot is on for acme\.dev\./);
    for (const build of [BUILDS.buildPaymentFailed[0], BUILDS.buildPaymentFailed[2], BUILDS.buildPaymentFailed[3]]) {
      const { html } = await en(build);
      assert.match(
        html,
        /payment[^<]*<\/p><table[^>]*>.*?>Failed on<\/td>.*?<\/table><p class="sfk-ink"/,
        "the amount and date sit right under the heading, as on receipts"
      );
    }
    for (const build of [BUILDS.buildPaymentFailed[0], BUILDS.buildPaymentFailed[2], BUILDS.buildPaymentFailed[3]])
      assert.match((await en(build)).html, /^<p class="sfk-bad"/, "a failed payment uses the red eyebrow");
    assert.match(
      (await en(BUILDS.buildRecovered[0])).html,
      /back on<\/p><table[^>]*>.*?>Paid on<\/td>.*?<\/table><p class="sfk-ink"/,
      "the recovered amount and date sit right under the heading"
    );
    const yearlyRenewal = await en(BUILDS.buildRenewalNotice[0]);
    assert.match(
      yearlyRenewal.text,
      /^Your yearly Pro plan renews on 12 Dec 2026\n\nAmount: €290\.00\nRenews on: 12 Dec 2026\nPlus any tax that applies\.\n\nYour Pro plan renews automatically for another year\.\n\nTo stop/
    );
    assert.equal(
      yearlyRenewal.text.match(/12 Dec 2026/g)?.length,
      2,
      "the date is in the subject line and the details only"
    );
    assert.match(
      yearlyRenewal.html,
      /12&nbsp;Dec&nbsp;2026<\/p><table[^>]*>.*?>Renews on<\/td>.*?<\/table><p class="sfk-muted"[^>]*>Plus any tax that applies\.<\/p><p class="sfk-ink"/
    );
    for (const [name, build] of [
      ["welcome", BUILDS.buildWelcome[0]],
      ["paused", BUILDS.buildPaused[0]],
      ["sign-in", ACCOUNT_BUILDS.accessLinkMessage],
      ["Fix Pack payment", ACCOUNT_BUILDS["Fix Pack payment"]],
      ["Fix Pack delivered", ACCOUNT_BUILDS["Fix Pack delivered"]]
    ]) {
      const { text } = await en(build);
      assert.doesNotMatch(
        text,
        /[.:]\n(?![-\d]|\n|[A-Z][\w ]+: )[A-Z]/,
        `${name} text keeps a blank line between paragraphs`
      );
    }
    assert.equal(endedPaused.preheader, "You won't be charged again.", "an ended plan doesn't say it stays on");
    assert.equal(scheduled.preheader, "You won't be charged again.");
    assert.equal((await en(BUILDS.buildCancelScheduled[0])).preheader, "Your plan stays on until 12 Dec 2026.");
    assert.equal(receipt.preheader, "€49.00 paid on 5 Dec 2026 for acme.dev.");
    assert.equal(sprint.preheader, "$349.00 paid on 5 Dec 2026 for acme.dev.");
    assert.equal(twice.preheader, "Score 82.", "no zero counts beside critical changes");
    assert.equal(moved.preheader, "Score 82 (+6 since last check). Fixed: 2");
    assert.equal(four.preheader, "Score 82 (+6 since last check). Fixed: 2 · New: 1");
    assert.equal(flat.preheader, "Score 82. Fixed: 0 · New: 0", "with no change at all the zero counts stay");
    const oneRecord = await en(OWNER_BUILDS.buildDeletionEmail[1]);
    assert.match(oneRecord.text, /We kept your payment record, which/);
    assert.match(
      deleted.html,
      /<a class="sfk-muted" href="mailto:support@seofixkit\.com" style="color:#666b68;text-decoration:underline">/
    );
  }
);
