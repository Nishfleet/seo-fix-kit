import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";

class FakeNode {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attributes = {};
    this.className = "";
    this.dataset = {};
    this.own = "";
  }
  set textContent(value) {
    this.children = [];
    this.own = String(value);
  }
  get textContent() {
    return this.own + this.children.map((child) => child.textContent).join("");
  }
  appendChild(child) {
    this.children.push(child);
    return child;
  }
  append(...children) {
    for (const child of children) this.children.push(typeof child === "string" ? text(child) : child);
  }
  replaceChildren(...children) {
    this.children = [];
    this.own = "";
    this.append(...children);
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  getAttribute(name) {
    return this.attributes[name] ?? null;
  }
  addEventListener() {}
  matches(selector) {
    if (selector.startsWith(".")) return this.className.split(/\s+/).includes(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }
  all(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node.children || []) {
        if (child.tagName && child.matches(selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  querySelector(selector) {
    return this.all(selector)[0] || null;
  }
  focus(options) {
    globalThis.document.activeElement = this;
    this.focusOptions = options;
  }
  scrollIntoView(options) {
    this.scrolledWith = options;
  }
}

const text = (value) => ({ nodeType: 3, textContent: String(value), children: [] });

globalThis.document = {
  createElement: (tag) => new FakeNode(tag),
  createTextNode: text,
  getElementById: () => null,
  activeElement: null
};

const { crawlerSummary, renderResult, revealResult } = await import("../shared/public-check/client.js");

const finding = (severity, title) => ({ severity, title, why: "Why", fix: "Fix", evidence: "Seen", scoreGain: 0 });
const payload = (findings, crawlers = []) => ({
  checkedUrl: "https://example.com/",
  finalUrl: "https://example.com/",
  score: 92,
  measured: {},
  findings,
  guards: [],
  crawlers
});
const tallies = (card) =>
  card.querySelector(".result-tally").children.map((pill) => ({ text: pill.textContent, className: pill.className }));

test("notices alone get a neutral pill, not a red count of problems to fix", () => {
  const card = renderResult(payload([finding("notice", "Description is short"), finding("notice", "No alt text")]));
  assert.deepEqual(tallies(card)[0], { text: "2 notices to review", className: "tally notice" });
  assert.equal(card.all(".bad").length, 0);
  assert.doesNotMatch(card.textContent, /problems? to fix/i);
  assert.ok(card.all("h3").some((heading) => heading.textContent === "Notices to review"));

  const mixed = renderResult(payload([finding("critical", "Noindex"), finding("notice", "Short title")]));
  assert.deepEqual(tallies(mixed).slice(0, 2), [
    { text: "1 problem to fix", className: "tally bad" },
    { text: "1 notice to review", className: "tally notice" }
  ]);
  assert.deepEqual(tallies(renderResult(payload([])))[0], { text: "No problems found", className: "tally good" });
});

test("screen readers get one sentence for the crawler list, and each chip says allowed or blocked in words", () => {
  const crawlers = Array.from({ length: 21 }, (_, index) => ({
    agent: `Bot${index + 1}`,
    product: `Product ${index + 1}`,
    allowed: index >= 7,
    purpose: index < 2 ? "training" : "answers"
  }));
  assert.equal(crawlerSummary(crawlers), "7 of 21 crawlers blocked: Bot1, Bot2, Bot3, Bot4, Bot5, Bot6, Bot7.");
  assert.equal(
    crawlerSummary(crawlers.map((bot) => ({ ...bot, allowed: true }))),
    "All 21 crawlers we check can read this page."
  );
  const card = renderResult(payload([], crawlers));
  assert.equal(card.querySelector(".crawler-summary").textContent, crawlerSummary(crawlers));
  const chips = card.querySelector(".crawler-list").children;
  assert.equal(chips.length, 21);
  assert.equal(chips[0].textContent, "✕ Bot1, blocked");
  assert.equal(chips[20].textContent, "✓ Bot21, allowed");
  for (const chip of chips) {
    assert.equal(chip.getAttribute("aria-label"), null, "no aria-label on a list item");
    assert.equal(chip.children[0].getAttribute("aria-hidden"), "true", "the tick or cross is hidden");
  }

  const unread = renderResult({ ...payload([]), crawlers: null });
  const note = unread.all("p").find((p) => /robots\.txt/.test(p.textContent));
  assert.equal(note.className, "crawler-note", "an unreadable robots.txt isn't shown as a success");
});

test("a finished check scrolls into view, without motion when asked, and moves focus to the result heading", () => {
  const card = renderResult(payload([finding("warning", "Missing H1")]));
  const result = new FakeNode("div");
  result.appendChild(card);
  const heading = card.querySelector("h2");
  assert.equal(heading.tabIndex, -1);

  revealResult(result, { matchMedia: () => ({ matches: true }) });
  assert.deepEqual(result.scrolledWith, { behavior: "auto", block: "start" });
  assert.equal(globalThis.document.activeElement, heading);
  assert.deepEqual(heading.focusOptions, { preventScroll: true });

  revealResult(result, { matchMedia: () => ({ matches: false }) });
  assert.equal(result.scrolledWith.behavior, "smooth");
});

test("the homepage case-study counter shows its final score without JavaScript and to screen readers", async () => {
  const vite = await createServer({
    root: process.cwd(),
    configFile: false,
    plugins: [react()],
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false }
  });
  try {
    const { ProofTicker } = await vite.ssrLoadModule("/src/pages/LandingPage.jsx");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const element = ProofTicker();
    assert.match(
      renderToStaticMarkup(element),
      /85 → <strong>100<\/strong>/,
      "the counter renders its final state with no client-side state to flash from 100 to 85"
    );
    const { render } = await vite.ssrLoadModule("/src/entry-server.jsx");
    const ticker = render("/").match(/<a class="hero-ticker[\s\S]*?<\/a>/)?.[0] || "";
    assert.match(ticker, /<span class="sr-only">Score went from 85 to 100\.<\/span>/);
    assert.match(ticker, /<span aria-hidden="true" class="hero-ticker-value">85 → <strong>100<\/strong><\/span>/);
  } finally {
    await vite.close();
  }
});

test("a failed check moves focus to the failure card, which can take focus", async () => {
  const result = new FakeNode("div");
  const form = Object.assign(new FakeNode("form"), { listeners: {} });
  form.addEventListener = (type, handler) => (form.listeners[type] = handler);
  const input = Object.assign(new FakeNode("input"), { value: "example.com" });
  const button = new FakeNode("button");
  const elements = { "check-form": form, "url-input": input, "check-button": button, result };
  const saved = { fetch: globalThis.fetch, location: globalThis.location, getById: globalThis.document.getElementById };
  globalThis.document.getElementById = (id) => elements[id] || null;
  globalThis.location = { search: "", origin: "https://seofixkit.example" };
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  globalThis.fetch = async () => ({ status: 400, json: async () => ({ code: "BAD_URL", error: "Nope" }) });
  result.classList = { add() {}, remove() {} };
  try {
    const { mount } = await import("../shared/public-check/client.js");
    mount();
    await form.listeners.submit({ preventDefault() {} });
    const card = result.querySelector(".error-box");
    assert.ok(card, "a failure card is shown");
    assert.equal(card.tabIndex, -1, "the failure card can take focus");
    assert.equal(globalThis.document.activeElement, card);
  } finally {
    globalThis.fetch = saved.fetch;
    globalThis.location = saved.location;
    globalThis.document.getElementById = saved.getById;
    delete globalThis.window;
  }
});

test("/check?url= only fills the box and marks the button when someone else links to it, without moving focus; it runs only after our own form sends you", async () => {
  const { mount } = await import("../shared/public-check/client.js");
  const setup = (referrer) => {
    const form = new FakeNode("form");
    form.submitted = 0;
    form.requestSubmit = () => (form.submitted += 1);
    const input = Object.assign(new FakeNode("input"), { value: "" });
    const button = new FakeNode("button");
    const result = new FakeNode("div");
    const elements = { "check-form": form, "url-input": input, "check-button": button, result };
    globalThis.document.getElementById = (id) => elements[id] || null;
    globalThis.document.referrer = referrer;
    globalThis.location = { search: "?url=%20shop.example%2Fpricing%20", origin: "https://seofixkit.example" };
    mount();
    return { form, input, button };
  };
  const saved = { location: globalThis.location, getById: globalThis.document.getElementById };
  try {
    for (const referrer of ["", "https://elsewhere.example/post", "not a url"]) {
      const { form, input } = setup(referrer);
      assert.equal(input.value, "shop.example/pricing", "the page to check is filled in");
      assert.equal(form.submitted, 0, `no check runs on load from ${referrer || "no referrer"}`);
    }
    globalThis.document.activeElement = null;
    const { button } = setup("https://elsewhere.example/");
    assert.equal(globalThis.document.activeElement, null, "focus stays at the top of the page");
    assert.equal(button.getAttribute("data-ready"), "", "the button is marked ready for the click");
    const own = setup("https://seofixkit.example/");
    assert.equal(own.form.submitted, 1, "the homepage form's own submit still runs the check at once");
  } finally {
    globalThis.location = saved.location;
    globalThis.document.getElementById = saved.getById;
    delete globalThis.document.referrer;
  }
});

test("screen readers hear a short line when a check starts and ends, not the whole report", async () => {
  const { mount, resultSummary } = await import("../shared/public-check/client.js");
  assert.equal(
    resultSummary(payload([finding("critical", "A"), finding("notice", "B")])),
    "Check finished for example.com. Score 92 out of 100. 1 problem to fix."
  );
  const form = Object.assign(new FakeNode("form"), { listeners: {} });
  form.addEventListener = (type, handler) => (form.listeners[type] = handler);
  const input = Object.assign(new FakeNode("input"), { value: "" });
  const button = new FakeNode("button");
  const result = Object.assign(new FakeNode("div"), { classList: { add() {}, remove() {} } });
  const live = new FakeNode("p");
  const elements = { "check-form": form, "url-input": input, "check-button": button, result, "check-live": live };
  const saved = { fetch: globalThis.fetch, location: globalThis.location, getById: globalThis.document.getElementById };
  globalThis.document.getElementById = (id) => elements[id] || null;
  globalThis.location = { search: "", origin: "https://seofixkit.example" };
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  globalThis.fetch = async () => ({ status: 400, json: async () => ({ code: "BAD_URL", error: "Nope" }) });
  try {
    mount();
    input.value = "not a url";
    await form.listeners.submit({ preventDefault() {} });
    const box = result.querySelector(".error-box");
    assert.ok(box, "the typing mistake is shown");
    assert.equal(input.getAttribute("aria-invalid"), "true", "the box is marked invalid");
    assert.equal(input.getAttribute("aria-describedby"), box.id, "and points at the message");
    assert.equal(globalThis.document.activeElement, box);
    input.value = "example.com";
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, ...payload([finding("critical", "A")]) })
    });
    await form.listeners.submit({ preventDefault() {} });
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.ok(live.textContent.length > 0, "the result is announced in the small live region");
    assert.ok(live.textContent.length < 160, "as one short line");
  } finally {
    globalThis.fetch = saved.fetch;
    globalThis.location = saved.location;
    globalThis.document.getElementById = saved.getById;
    delete globalThis.window;
  }
});

test("a failed check is read out once, from the card that takes focus, not again from an alert or the live region", async () => {
  const form = Object.assign(new FakeNode("form"), { listeners: {} });
  form.addEventListener = (type, handler) => (form.listeners[type] = handler);
  const input = Object.assign(new FakeNode("input"), { value: "example.com" });
  const button = new FakeNode("button");
  const result = Object.assign(new FakeNode("div"), { classList: { add() {}, remove() {} } });
  const live = new FakeNode("p");
  const elements = { "check-form": form, "url-input": input, "check-button": button, result, "check-live": live };
  const saved = { fetch: globalThis.fetch, location: globalThis.location, getById: globalThis.document.getElementById };
  globalThis.document.getElementById = (id) => elements[id] || null;
  globalThis.location = { search: "", origin: "https://seofixkit.example" };
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  globalThis.fetch = async () => ({
    ok: false,
    status: 500,
    json: async () => ({ code: "CHECK_FAILED", error: "The check failed on our side." })
  });
  try {
    const { mount } = await import("../shared/public-check/client.js");
    mount();
    await form.listeners.submit({ preventDefault() {} });
    await new Promise((resolve) => setTimeout(resolve, 80));
    const card = result.querySelector(".error-box");
    assert.ok(card, "the failure card is shown");
    assert.equal(globalThis.document.activeElement, card, "focus reads the card once");
    assert.equal(card.getAttribute("role"), null, "the card is not also an alert");
    assert.equal(live.textContent, "", "and the live region does not repeat its title");
  } finally {
    globalThis.fetch = saved.fetch;
    globalThis.location = saved.location;
    globalThis.document.getElementById = saved.getById;
    delete globalThis.window;
  }
});
