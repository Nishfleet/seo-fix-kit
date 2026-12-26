import test from "node:test";
import assert from "node:assert/strict";
import { listPageCandidates, listPageMentions, listStanding } from "../shared/ai-visibility-depth.js";

const RIVALS = [{ name: "Rival", host: "rival.com" }, { name: "Other" }];

test("a numbered list gives each tracked brand its number, skipping headings that aren't entries", () => {
  const html = `<h2>How we chose</h2><h2>1. Rival</h2><h3>Pricing</h3><h2>2. Acme</h2><p>Acme is fine.</p><h2>3. Other</h2>`;
  const result = listPageMentions(html, ["Acme"], RIVALS);
  assert.equal(result.includesYou, true);
  assert.equal(result.yourSpot, 2);
  assert.equal(result.spotsNumbered, true);
  assert.deepEqual(result.rivalSpots, [
    { name: "Rival", spot: 1 },
    { name: "Other", spot: 3 }
  ]);
});

test("an unnumbered list ranks brands by the order their headings appear, and says it isn't numbered", () => {
  const result = listPageMentions(`<h2>Other review</h2><h2>Acme</h2><h2>Rival</h2>`, ["Acme"], RIVALS);
  assert.equal(result.yourSpot, 2);
  assert.equal(result.spotsNumbered, false);
  assert.deepEqual(result.rivalSpots[0], { name: "Other", spot: 1 });
});

test("a brand named only in running text is on the list without a spot, and script text doesn't count", () => {
  const named = listPageMentions(`<h2>1. Rival</h2><p>Also worth a look: Acme.</p>`, ["Acme"], RIVALS);
  assert.equal(named.includesYou, true);
  assert.equal(named.yourSpot, null);
  const hidden = listPageMentions(`<h2>1. Rival</h2><script>"<h2>2. Acme</h2>"</script>`, ["Acme"], RIVALS);
  assert.equal(hidden.includesYou, false);
  assert.equal(hidden.yourSpot, null);
});

test("standing across lists: how many list you, the average spot, and a 1, 1/2, 1/3 score", () => {
  assert.deepEqual(
    listStanding([
      { includesYou: true, yourSpot: 1 },
      { includesYou: true, yourSpot: 4 },
      { includesYou: true, yourSpot: null },
      { includesYou: false, yourSpot: null },
      { url: "not read yet" }
    ]),
    { checked: 4, onLists: 3, ranked: 2, averageSpot: 2.5, score: 1.25 }
  );
  assert.equal(listStanding([{ url: "not read yet" }]), null);
});

test("cited lists are sorted by how many questions cite them, then by citations", () => {
  const sample = (prompt, url) => ({ prompt, provider: "openai", citations: [{ url, title: "Best tools" }] });
  const samples = [
    sample("q1", "https://a.example/best-tools"),
    sample("q1", "https://a.example/best-tools"),
    sample("q1", "https://a.example/best-tools"),
    sample("q1", "https://b.example/best-tools"),
    sample("q2", "https://b.example/best-tools")
  ];
  const pages = listPageCandidates(samples, (citation) => new URL(citation.url).hostname, {
    ownHost: "acme.com",
    matches: (a, b) => a === b
  });
  assert.deepEqual(
    pages.map((page) => [page.host, page.questions, page.count]),
    [
      ["b.example", 2, 2],
      ["a.example", 1, 3]
    ]
  );
});

test("standing says who most of the cited lists put first, because answers side with most lists", () => {
  const lists = [
    { includesYou: true, yourSpot: 3, rivalSpots: [{ name: "Rival", spot: 1 }] },
    { includesYou: true, yourSpot: 2, rivalSpots: [{ name: "Rival", spot: 1 }] },
    { includesYou: true, yourSpot: 1, rivalSpots: [{ name: "Rival", spot: 2 }] },
    { includesYou: false, yourSpot: null, rivalSpots: [{ name: "Other", spot: 4 }] }
  ];
  assert.deepEqual(listStanding(lists).firstPick, { name: "Rival", you: false, lists: 2, of: 3 });
  assert.deepEqual(listStanding(lists.slice(2)).firstPick, undefined, "one list with a first pick isn't a poll");
  const youLead = [
    { includesYou: true, yourSpot: 1, rivalSpots: [] },
    { includesYou: true, yourSpot: 1, rivalSpots: [{ name: "Rival", spot: 2 }] },
    { includesYou: true, yourSpot: 2, rivalSpots: [{ name: "Rival", spot: 1 }] }
  ];
  assert.deepEqual(listStanding(youLead).firstPick, { name: "", you: true, lists: 2, of: 3 });
});
