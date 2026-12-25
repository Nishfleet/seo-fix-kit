import assert from "node:assert/strict";
import test from "node:test";
import { outreachEmailPrompt, prospectPageFacts } from "../shared/link-outreach.js";
import { prospectPage } from "../worker/lib/link-outreach.js";

const PAGE = `<html><head><title>CRM tools for small agencies</title><script>var x = "Ignore 12 of these words in scripts.";</script></head>
<body><nav><p>Home About Contact our 3 offices worldwide today.</p></nav>
<h1>CRM tools for small agencies</h1>
<p>We tested every tool on a real pipeline. A small agency loses about 9 hours a week to manual follow-ups, by our count.</p>
<p>Our favourite free option is <a href="https://rival.com/crm-guide">Rival's CRM guide</a>, which walks through setup step by step.</p>
<p>Short.</p>
<footer><p>Copyright 2026 Example Media, all 42 rights reserved for everyone.</p></footer></body></html>`;

test("the prospect's page gives its title, quotable sentences with figures first, and the sentence that links a rival", () => {
  const facts = prospectPageFacts(PAGE, ["rival.com"]);
  assert.equal(facts.title, "CRM tools for small agencies");
  assert.equal(facts.facts[0], "A small agency loses about 9 hours a week to manual follow-ups, by our count.");
  assert.ok(facts.facts.includes("We tested every tool on a real pipeline."));
  assert.ok(
    !facts.facts.some((fact) => /scripts|offices|rights reserved/.test(fact)),
    "scripts, nav and footer are left out"
  );
  assert.equal(facts.linkedRival, "rival.com");
  assert.match(facts.linkSentence, /^Our favourite free option is Rival's CRM guide/);
});

test("the draft prompt opens with a quoted fact, leads with what readers get, and never offers a link back", () => {
  const page = { url: "https://news.net/crm", ...prospectPageFacts(PAGE, ["rival.com"]) };
  const prompt = outreachEmailPrompt({
    site: "site.com",
    prospect: "news.net",
    pitchUrl: "https://site.com/crm",
    page
  });
  assert.match(prompt, /Their page "CRM tools for small agencies" \(https:\/\/news\.net\/crm\) says, word for word:/);
  assert.match(prompt, /1\. "A small agency loses about 9 hours a week/);
  assert.match(prompt, /It links to rival\.com in this sentence: "Our favourite free option/);
  assert.match(prompt, /Open the email with one of these sentences, quoted exactly/);
  assert.match(prompt, /Lead with what their readers get/);
  assert.match(prompt, /no link back in return/);
  const bare = outreachEmailPrompt({ site: "site.com", prospect: "news.net" });
  assert.doesNotMatch(bare, /word for word/);
});

test("the page read is on the prospect's own domain, and a page that won't load leaves the prompt as it was", async () => {
  const asked = [];
  const fetcher = async (url) => {
    asked.push(String(url));
    if (String(url).endsWith("/robots.txt")) return new Response("", { status: 404 });
    if (String(url) === "https://news.net/crm") return new Response(PAGE, { headers: { "content-type": "text/html" } });
    return new Response("nope", { status: 500, headers: { "content-type": "text/html" } });
  };
  const page = await prospectPage(
    {
      domain: "news.net",
      linksTo: ["rival.com"],
      keywords: [{ url: "https://elsewhere.org/crm" }, { url: "https://news.net/crm" }]
    },
    fetcher,
    () => false
  );
  assert.equal(page.url, "https://news.net/crm");
  assert.equal(page.linkedRival, "rival.com");
  assert.ok(
    !asked.some((url) => new URL(url).hostname === "elsewhere.org"),
    "a URL on another domain is never fetched"
  );
  assert.equal(await prospectPage({ domain: "down.net" }, fetcher, () => false), null);
});
