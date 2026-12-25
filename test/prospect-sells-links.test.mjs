import assert from "node:assert/strict";
import test from "node:test";
import { contactsFromHtml } from "../shared/link-outreach.js";
import { contactsFor } from "../worker/lib/link-outreach.js";

test("a prospect that sells posts or links is flagged with the URL that shows it", () => {
  const sponsored = contactsFromHtml(
    `<a href="/sponsored-posts">Sponsored posts</a> <a href="/write-for-us">Write for us</a> <a href="/contact">Contact</a>`,
    "https://blog.org/"
  );
  assert.deepEqual(sponsored.sellsLinks, [{ label: "sponsored-post page", href: "https://blog.org/sponsored-posts" }]);
  assert.equal(sponsored.guestPostPage, "https://blog.org/write-for-us");

  const priced = contactsFromHtml(
    "<p>Get a dofollow link on our blog. Guest post: $150 per post, published in 48 hours.</p>",
    "https://cheap.net/advertise"
  );
  assert.equal(priced.sellsLinks.length, 1);
  assert.equal(priced.sellsLinks[0].href, "https://cheap.net/advertise");
  assert.match(priced.sellsLinks[0].label, /^prices for posts or links \("\$150 per post"\)$/);
});

test("an ordinary publication with a guest post page or prices for its own product is not flagged", () => {
  const plain = contactsFromHtml(
    `<a href="/write-for-us">Write for us</a> <a href="/advertise">Advertise</a>
     <p>Our course costs $49 per month. We tested 12 tools for 30 days. Never buy backlinks.</p>`,
    "https://news.org/"
  );
  assert.deepEqual(plain.sellsLinks, []);
  assert.equal(plain.writeForUs, true);
});

test("the contact lookup merges the signs from the home page and contact pages, once each", async () => {
  const pages = {
    "https://shop.io/": `<a href="/contact">Contact</a> <a href="/sponsored-post">Sponsored post</a>`,
    "https://shop.io/contact": `<p>Email ads@shop.io. Sponsored articles from $90 per article.</p> <a href="/sponsored-post">Sponsored post</a>`
  };
  const fetcher = async (url) => {
    const html = pages[String(url)];
    if (String(url).endsWith("/robots.txt") || !html) return new Response("", { status: 404 });
    return new Response(html, { headers: { "content-type": "text/html" } });
  };
  const contacts = await contactsFor({}, "shop.io", { fetcher, privateAddressResolver: () => false });
  assert.deepEqual(
    contacts.sellsLinks.map((row) => row.label),
    ["sponsored-post page", 'prices for posts or links ("$90 per article")']
  );
  assert.equal(contacts.sellsLinks[1].href, "https://shop.io/contact");
});
