import assert from "node:assert/strict";
import test from "node:test";
import { addAgentJobRepairs, agentFormFacts, agentJobsCheck, formKind } from "../shared/agent-jobs.js";
import { sellsGoods, siteKind } from "../shared/agent-readiness.js";

const page = (url, html, extra = {}) => ({
  url,
  status: 200,
  static: {
    links: [...html.matchAll(/<a href="([^"]+)">([^<]*)<\/a>/g)].map((m) => ({
      href: new URL(m[1], url).href,
      rawHref: m[1],
      text: m[2]
    })),
    schemaJson: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]),
    schemaTypes: extra.schemaTypes || [],
    bodyText: html.replace(/<[^>]+>/g, " "),
    agent: { jobs: agentFormFacts(html) }
  }
});

test("forms are sorted into the jobs agents do", () => {
  assert.equal(formKind('<form action="/cart/add"><input name="id"><button>Add to cart</button></form>'), "buy");
  assert.equal(
    formKind('<form><input type="date" name="day"><input name="party size"><button>Reserve</button></form>'),
    "book"
  );
  assert.equal(
    formKind(
      '<form><input type="email" name="e"><input type="password" name="p"><button>Start free trial</button></form>'
    ),
    "signup"
  );
  assert.equal(formKind('<form><input type="email"><input type="password"><button>Log in</button></form>'), "login");
  assert.equal(
    formKind('<form><input type="email" name="e"><button>Subscribe to our newsletter</button></form>'),
    "newsletter"
  );
  assert.equal(
    formKind('<form><input name="email"><textarea name="msg"></textarea><button>Send</button></form>'),
    "contact"
  );
  assert.equal(formKind('<form role="search"><input name="q"></form>'), "search");
});

test("a booking an agent can't finish lists each failing step, and a clean one passes", () => {
  const home = page(
    "https://cafe.example/",
    '<a href="/book">Book a table</a><a href="/contact">Contact</a><a href="mailto:hi@cafe.example">Email</a>'
  );
  const book = page(
    "https://cafe.example/book",
    '<form action="/book"><input name="day"><input name="guests" placeholder="Guests"><div class="g-recaptcha"></div><button></button></form><iframe src="https://www.opentable.com/widget/reservation"></iframe>'
  );
  const contact = page(
    "https://cafe.example/contact",
    '<form><label for="m">Message</label><textarea id="m" name="m"></textarea><input aria-label="Email" name="e"><button>Send</button></form>'
  );
  const check = agentJobsCheck({ pages: [home, book, contact] }, { kind: "content" });
  assert.deepEqual(
    check.jobs.map((row) => [row.job, row.ready]),
    [
      ["book", false],
      ["contact", true]
    ]
  );
  const booking = check.jobs[0];
  assert.deepEqual(
    booking.steps.filter((step) => !step.passed).map((step) => step.key),
    ["captcha", "named", "facts", "policy"]
  );
  assert.deepEqual(booking.widgets, ["OpenTable"]);
  const issues = [];
  addAgentJobRepairs(check, (item) => issues.push(item));
  assert.deepEqual(
    issues.map((item) => item.issueId),
    ["agent-job-book"]
  );
  assert.match(issues[0].proof, /unnamed day; submit button has no text/);
  assert.match(issues[0].fix, /CAPTCHA/);

  const fixed = page(
    "https://cafe.example/book",
    '<form action="/book" toolname="book_table" tooldescription="Book a table"><input name="day" aria-label="Day"><button>Reserve</button></form><p>Free cancellation up to 2 hours before.</p><script type="application/ld+json">{"@type":"Restaurant","openingHours":"Mo-Su 08:00-22:00"}</script>'
  );
  assert.equal(agentJobsCheck({ pages: [home, fixed, contact] }).status, "passed");
});

test("blocked agents and a store without return policies fail the buy job", () => {
  const product = page(
    "https://shop.example/p/saw",
    '<form action="/cart/add"><input type="hidden" name="id" value="1"><button>Add to cart</button></form><script type="application/ld+json">{"@type":"Product","offers":{"price":"20","availability":"InStock"}}</script>',
    { schemaTypes: ["Product"] }
  );
  const home = page("https://shop.example/", '<a href="/p/saw">Saw</a>');
  const check = agentJobsCheck({ pages: [home, product] }, { kind: "store", firewall: [{ agent: "ChatGPT-User" }] });
  const buy = check.jobs.find((row) => row.job === "buy");
  assert.deepEqual(
    buy.steps.filter((step) => !step.passed).map((step) => step.key),
    ["open", "policy"]
  );
  assert.equal(agentJobsCheck({ pages: [] }).status, "unknown");
});

test("a service page that marks up its price or review stars is not a shop, so agents aren't asked to buy there", () => {
  const home = page("https://agency.example/", '<a href="/seo/">SEO</a><a href="/contact/">Contact</a>', {
    schemaTypes: ["Organization", "WebSite"]
  });
  const offerService = page("https://agency.example/seo/", "<h1>SEO services</h1>", {
    schemaTypes: ["Service", "Offer", "UnitPriceSpecification"]
  });
  const starsService = page("https://agency.example/ppc/", "<h1>PPC management</h1>", {
    schemaTypes: ["Product", "Service", "AggregateRating"]
  });
  const pages = [home, offerService, starsService];
  assert.equal(siteKind(pages), "content");
  assert.equal(sellsGoods(offerService, true), false);
  assert.equal(sellsGoods(starsService), false);
  const check = agentJobsCheck({ pages }, { kind: siteKind(pages) });
  assert.equal(
    check.jobs.some((job) => job.job === "buy"),
    false
  );
  const shop = page("https://shop.example/p/mug/", "<h1>Mug</h1>", { schemaTypes: ["Product", "Offer"] });
  assert.equal(siteKind([home, shop]), "store");
});

test("booking a sales call isn't held to a paid appointment's cancellation terms and booking markup", () => {
  const home = page("https://agency.example/", '<a href="/book-a-call/">Book a strategy call</a>');
  const call = page("https://agency.example/book-a-call/", "<h1>Book a strategy call</h1>");
  const callCheck = agentJobsCheck({ pages: [home, call] }, { kind: "content" }).jobs.find((job) => job.job === "book");
  assert.deepEqual(
    callCheck.steps.map((step) => step.key),
    ["linked", "open", "captcha", "named", "frame"]
  );
  assert.equal(callCheck.ready, true);
  const salon = page("https://salon.example/", '<a href="/book/">Book an appointment</a>');
  const slots = page("https://salon.example/book/", "<h1>Book an appointment</h1>");
  const salonCheck = agentJobsCheck({ pages: [salon, slots] }, { kind: "content" }).jobs.find(
    (job) => job.job === "book"
  );
  assert.ok(salonCheck.steps.some((step) => step.key === "policy"));
  assert.equal(salonCheck.ready, false);
});

test("a quote form that asks about payment features is a contact form, and a Proceed to Payment form is a purchase", () => {
  assert.equal(
    formKind(
      '<form><input type="email" name="email"><label><input type="checkbox" name="features"><span>Online payments</span></label><textarea name="message"></textarea><button>Send my project</button></form>'
    ),
    "contact"
  );
  assert.equal(
    formKind(
      '<form id="order"><input type="email" name="email"><input name="website_url"><button type="submit">Proceed to Payment</button></form>'
    ),
    "buy"
  );
  assert.equal(formKind('<form action="/checkout"><input name="email"><button>Continue</button></form>'), "buy");
});

test("a booking page named only Schedule still counts as a sales call when the homepage links to it as one", () => {
  const home = page(
    "https://agency.example/",
    '<a href="/schedule/">Book a call</a><a href="/schedule/">Book a consult</a>'
  );
  const schedule = page("https://agency.example/schedule/", "<h1>Schedule</h1>");
  const check = agentJobsCheck({ pages: [home, schedule] }, { kind: "content" }).jobs.find((job) => job.job === "book");
  assert.equal(check.ready, true);
});
