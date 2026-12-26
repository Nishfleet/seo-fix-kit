import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { buildBuyingPsychology } from "../shared/buying-psychology.js";
import { phoneFirstScreenFacts } from "../shared/audit/page-facts.browser.js";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());

const tall = `<div style="height:1400px">Our story</div>`;

async function phoneFacts(body) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.setContent(`<!doctype html><html><body style="margin:0">${body}</body></html>`);
    return await page.evaluate(phoneFirstScreenFacts);
  } finally {
    await page.close();
  }
}

test("a phone first screen with a tap-to-call number, a booking button and a rating is read as complete", async () => {
  const facts = await phoneFacts(
    `<header><a href="tel:+15551234567">Call (555) 123-4567</a> <a class="btn" href="/book">Book a service</a></header>
     <p>4.9 ★ from 212 Google reviews</p>${tall}`
  );
  assert.equal(facts.width, 390);
  assert.equal(facts.call, "Call (555) 123-4567");
  assert.equal(facts.book, "Book a service");
  assert.match(facts.proof, /4\.9 ★|212 Google reviews/);
});

test("a number, button and rating below the phone fold, or hidden on phones, don't count", async () => {
  const facts = await phoneFacts(
    `<h1>Plumbers in Leeds</h1>${tall}
     <a href="tel:+15551234567">Call us</a> <a href="/book">Book now</a> <p>Rated 4.8 out of 5</p>
     <a href="tel:+15550000000" style="display:none">Call</a>`
  );
  assert.deepEqual({ call: facts.call, book: facts.book, proof: facts.proof }, { call: "", book: "", proof: "" });
});

/** @param {object} phoneFirstScreen @param {object} [rendered] */
const homePage = (phoneFirstScreen, rendered = { phoneHrefs: ["+15551234567"] }) => ({
  url: "https://plumber.example/",
  finalUrl: "https://plumber.example/",
  rendered: { ...rendered, phoneFirstScreen },
  buying: {
    kind: "home",
    url: "https://plumber.example/",
    h1: "Emergency plumbers in Leeds, open 24 hours",
    heroCtas: ["Book now"],
    ctaCount: 1,
    proof: true,
    proofSample: "212 reviews",
    proofNearCta: true,
    prices: 0,
    priceSample: [],
    distinctPrices: 0,
    pricesWithPeriod: 0,
    hiddenPrice: false,
    recommended: false,
    included: 0,
    riskReversal: false,
    riskSample: "",
    riskNearPrice: false,
    faq: false,
    trial: false,
    cardStated: false,
    afterTrialStated: false,
    recurring: false,
    forms: [],
    darkPatterns: [],
    datedDeadlines: []
  }
});
const titles = (pages) => buildBuyingPsychology({ pages }).findings.map((finding) => finding.title);

test("a local business whose phone first screen has no number, no booking and no rating gets both findings", () => {
  const found = titles([homePage({ width: 390, fold: 844, call: "", book: "", proof: "" })]);
  assert.ok(found.includes("Phone visitors can't call or book from the first screen on home"), found.join("\n"));
  assert.ok(found.includes("No rating or reviews on the phone first screen on home"));
  assert.ok(!found.some((title) => title.startsWith("No tap-to-call number")), "the warning already covers it");
});

test("a booking button without a number gets the quieter call finding; a complete first screen gets none", () => {
  const partial = titles([homePage({ width: 390, fold: 844, call: "", book: "Book now", proof: "4.9 ★" })]);
  assert.deepEqual(
    partial.filter((title) => /phone first screen|from the first screen/.test(title)),
    ["No tap-to-call number on the phone first screen on home"]
  );
  const full = titles([homePage({ width: 390, fold: 844, call: "Call us", book: "Book now", proof: "4.9 ★" })]);
  assert.equal(full.filter((title) => /phone first screen|from the first screen/.test(title)).length, 0);
});

test("a site with no phone number and no local business markup isn't judged as a local business", () => {
  const found = titles([homePage({ width: 390, fold: 844, call: "", book: "", proof: "" }, { phoneHrefs: [] })]);
  assert.equal(found.filter((title) => /phone first screen|from the first screen/.test(title)).length, 0);
  const marked = titles([
    homePage({ width: 390, fold: 844, call: "", book: "", proof: "" }, { phoneHrefs: [], schemaTypes: ["Plumber"] })
  ]);
  assert.ok(marked.includes("Phone visitors can't call or book from the first screen on home"));
});

test("a real render reads the home page's phone first screen last, and leaves other pages alone", async () => {
  const { extractRenderedFacts } = await import("../shared/audit/render-page.js");
  const http = await import("node:http");
  const server = http.createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/html" });
    response.end(
      `<!doctype html><html><head><title>Leeds Plumbing</title></head><body style="margin:0">
       <h1>Emergency plumbers in Leeds</h1><div style="height:1500px"></div>
       <a href="tel:+15551234567">Call us</a></body></html>`
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  try {
    const home = await extractRenderedFacts(browser, `http://127.0.0.1:${port}/`, { urlGuard: () => ({ ok: true }) });
    assert.deepEqual(home.phoneFirstScreen, { width: 390, fold: 844, call: "", book: "", proof: "" });
    assert.deepEqual(home.phoneHrefs, ["+15551234567"]);
    const inner = await extractRenderedFacts(browser, `http://127.0.0.1:${port}/about`, {
      urlGuard: () => ({ ok: true })
    });
    assert.equal(inner.phoneFirstScreen, undefined);
  } finally {
    server.close();
  }
});
