import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../worker/index.js";
import { agenciesHtml } from "../worker/routes/company-pages.js";
import { pricingHtml } from "../worker/routes/pages.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { agencyBookingTarget, agencyBookingUrl } from "../shared/agency-booking.js";
import { OFFER_KEYS, PLAN_LIST_PRICES } from "../shared/offers.js";

const ORIGIN = "https://seofixkit.com";
const CAL = "https://cal.com/seofixkit/15min";
const CALENDLY = "https://calendly.com/seofixkit/15min";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const noAssets = { fetch: async () => new Response("", { status: 404 }) };
const BUTTON = "Book a 15-minute call";

const agencyCard = (html) => {
  const start = html.indexOf("<h2>Agency Workspace</h2>");
  assert.ok(start > 0, "the pricing page has an Agency Workspace card");
  return html.slice(start, html.indexOf("</article>", start));
};

const PLAN_ENV = {
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
};
const products = Object.fromEntries(
  [OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE].map((key) => [
    key,
    {
      price: {
        type: "recurring_price",
        price: PLAN_LIST_PRICES[key].amountMinor,
        currency: PLAN_LIST_PRICES[key].currency,
        payment_frequency_interval: "Month"
      }
    }
  ])
);

const pages = (env) => ({
  agencies: agenciesHtml(ORIGIN, env),
  pricing: pricingHtml(ORIGIN, publicPlans({ ...PLAN_ENV, ...env }, { products }))
});

const book = (env, query = "") =>
  app.fetch(new Request(`${ORIGIN}/agencies/book${query}`), { ASSETS: noAssets, ...env }, ctx);

test("without AGENCY_BOOKING_URL neither page shows the call button and /agencies/book is not found", async () => {
  const { agencies, pricing } = pages({});
  agencyCard(pricing);
  assert.ok(!agencies.includes(BUTTON));
  assert.ok(!agencies.includes("/agencies/book"));
  assert.ok(!pricing.includes(BUTTON));
  assert.ok(!pricing.includes("/agencies/book"));
  assert.equal((await book({}, "?sites=1-5")).status, 404);
});

test("a link that is not https on cal.com or calendly.com shows nothing", async () => {
  const bad = [
    "",
    "   ",
    "not a url",
    "http://cal.com/seofixkit/15min",
    "https://evil.example/seofixkit/15min",
    "https://cal.com.evil.example/seofixkit",
    "https://evilcal.com/seofixkit",
    "https://app.calendly.com.evil.example/x",
    "https://user:pass@cal.com/seofixkit",
    "https://cal.com:8443/seofixkit",
    "https://cal.com/",
    "https://calendly.com",
    "javascript:alert(1)//cal.com/x"
  ];
  for (const AGENCY_BOOKING_URL of bad) {
    assert.equal(agencyBookingUrl({ AGENCY_BOOKING_URL }), "", AGENCY_BOOKING_URL);
    const { agencies, pricing } = pages({ AGENCY_BOOKING_URL });
    assert.ok(!agencies.includes(BUTTON), AGENCY_BOOKING_URL);
    assert.ok(!pricing.includes(BUTTON), AGENCY_BOOKING_URL);
    assert.equal((await book({ AGENCY_BOOKING_URL })).status, 404, AGENCY_BOOKING_URL);
  }
  assert.equal(agencyBookingUrl({ AGENCY_BOOKING_URL: 42 }), "");
});

test("with a Cal.com link both pages show the button, opening a new tab with the two optional questions", () => {
  const { agencies, pricing } = pages({ AGENCY_BOOKING_URL: CAL });
  for (const html of [agencies, agencyCard(pricing)]) {
    assert.ok(html.includes(BUTTON));
    assert.match(
      html,
      /<form class="agency-call" method="get" action="https:\/\/seofixkit\.com\/agencies\/book" target="_blank"/
    );
    assert.match(html, /How many client sites do you run\?<select[^>]* name="sites"/);
    assert.match(html, /Which SEO tool do you use now\?<input[^>]* name="tool"/);
    assert.ok(!/name="(sites|tool)"[^>]*required/.test(html), "answers are optional");
    assert.doesNotMatch(html, /cal\.com\/seofixkit/, "the booking link is not in the page");
  }
  assert.match(agencies, /<section class="band" id="book-call">/);
  assert.equal(pricing.split(BUTTON).length - 1, 1, "only the Agency card has the button");
  assert.ok(agencies.includes('id="agency-call-sites"'));
  assert.ok(pricing.includes('id="pricing-agency-call-sites"'));
});

test("/agencies/book sends the answers to Cal.com in notes and to Calendly in a1", async () => {
  const cal = await book({ AGENCY_BOOKING_URL: CAL }, "?sites=6-25&tool=Semrush");
  assert.equal(cal.status, 303);
  assert.equal(cal.headers.get("cache-control"), "no-store");
  const calTarget = new URL(cal.headers.get("location"));
  assert.equal(`${calTarget.origin}${calTarget.pathname}`, CAL);
  assert.equal(calTarget.searchParams.get("notes"), "Client sites: 6-25\nSEO tool now: Semrush");

  const calendly = await book(
    { AGENCY_BOOKING_URL: `${CALENDLY}?month=2027-01#x` },
    "?sites=More+than+100&tool=Ahrefs"
  );
  const calendlyTarget = new URL(calendly.headers.get("location"));
  assert.equal(`${calendlyTarget.origin}${calendlyTarget.pathname}`, CALENDLY);
  assert.equal(calendlyTarget.searchParams.get("month"), "2027-01");
  assert.equal(calendlyTarget.searchParams.get("a1"), "Client sites: More than 100\nSEO tool now: Ahrefs");
  assert.equal(calendlyTarget.hash, "");
});

test("the button works without answers, and odd answers never change where it goes", async () => {
  const plain = await book({ AGENCY_BOOKING_URL: CAL });
  assert.equal(plain.status, 303);
  assert.equal(plain.headers.get("location"), CAL);

  const odd = await book(
    { AGENCY_BOOKING_URL: CAL },
    `?sites=9000&tool=${encodeURIComponent(`https://evil.example/\r\nLocation: x ${"y".repeat(200)}`)}&next=https://evil.example`
  );
  const target = new URL(odd.headers.get("location"));
  assert.equal(target.origin, "https://cal.com");
  assert.equal(target.pathname, "/seofixkit/15min");
  assert.deepEqual([...target.searchParams.keys()], ["notes"]);
  const notes = target.searchParams.get("notes");
  assert.ok(notes.startsWith("SEO tool now: https://evil.example/ Location: x "));
  assert.ok(!/[\r\n]/.test(notes));
  assert.ok(notes.length <= "SEO tool now: ".length + 80);
  assert.equal(agencyBookingTarget(CAL, { sites: "", tool: "   " }), CAL);
});

test("the booking form may land on the booking hosts under the page CSP", async () => {
  const response = await app.fetch(
    new Request(`${ORIGIN}/agencies`),
    { ASSETS: noAssets, AGENCY_BOOKING_URL: CAL },
    ctx
  );
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-security-policy"),
    /form-action [^;]*https:\/\/cal\.com https:\/\/calendly\.com/
  );
  assert.ok((await response.text()).includes(BUTTON));
});
