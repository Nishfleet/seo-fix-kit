import test from "node:test";
import assert from "node:assert/strict";
import { indexabilityOf, robotsMetaNotes } from "../shared/site-audit-rules.js";

test("crawler-specific robots meta tags and rarer rules are checked", () => {
  const page = {
    url: "https://a.test/p",
    status: 200,
    static: { robots: "index,follow", botRobots: { googlebot: "noindex" } },
    rendered: { finalUrl: "https://a.test/p" }
  };
  assert.equal(indexabilityOf(page).reasons[0].label, "Googlebot meta tag says noindex");
  const now = Date.UTC(2026, 11, 5);
  const titles = (input) => robotsMetaNotes({ now, ...input }).map((note) => note.title);
  assert.match(titles({ googlebot: "noindex" })[0], /Googlebot-only/);
  assert.match(titles({ robots: "unavailable_after: 2025-01-01" })[0], /has passed/);
  assert.match(titles({ robots: "unavailable_after: 2027-06-01" })[0], /leave Google on a date/);
  assert.match(titles({ robots: "noimageindex" })[0], /Google Images/);
  assert.match(titles({ robots: "indexifembedded" })[0], /does nothing/);
  assert.deepEqual(titles({ robots: "noindex, indexifembedded" }), []);
  assert.match(titles({ bingbot: "noarchive" })[0], /Copilot/);
  assert.deepEqual(titles({ robots: "index, follow" }), []);
});
