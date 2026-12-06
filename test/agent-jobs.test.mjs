import assert from "node:assert/strict";
import test from "node:test";
import { addAgentJobRepairs, agentFormFacts, agentJobsCheck, formKind } from "../shared/agent-jobs.js";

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
