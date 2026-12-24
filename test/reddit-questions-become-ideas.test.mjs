import assert from "node:assert/strict";
import test from "node:test";
import { forumQuestion, promptIdeas } from "../shared/ai-visibility-depth.js";

test("a cited forum thread's title gives its question, without the forum's suffix", () => {
  assert.equal(
    forumQuestion("What CRM do you use for a 5 person agency? : r/agency"),
    "What CRM do you use for a 5 person agency?"
  );
  assert.equal(forumQuestion("Best invoicing app for freelancers? - Reddit"), "Best invoicing app for freelancers?");
  assert.equal(forumQuestion("How do I stop chargebacks on Stripe - Quora"), "How do I stop chargebacks on Stripe");
  assert.equal(forumQuestion("My review of Acme after a year : r/saas"), "");
});

test("questions from forum threads AI answers cite become question ideas, after the other sources", () => {
  const ideas = promptIdeas({
    tracked: ["best crm for agencies"],
    brandNames: ["Acme"],
    peopleAlsoAsk: [{ text: "Is a CRM worth it for a small agency?" }],
    forumThreads: [
      { title: "What CRM do you use for a 5 person agency? : r/agency", forum: "Reddit" },
      { title: "Is Acme any good? : r/agency", forum: "Reddit" },
      { title: "Best CRM for agencies? : r/agency", forum: "Reddit" },
      { title: "Show and tell: our stack : r/agency", forum: "Reddit" }
    ]
  });
  assert.deepEqual(
    ideas.map((idea) => [idea.text, idea.source]),
    [
      ["Is a CRM worth it for a small agency?", "people_also_ask"],
      ["What CRM do you use for a 5 person agency?", "forum"]
    ],
    "brand questions, tracked questions and non-questions are left out"
  );
  assert.equal(ideas[1].detail, "Reddit thread AI answers cite");
});
