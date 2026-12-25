import assert from "node:assert/strict";
import test from "node:test";
import { buildLinkOpportunities } from "../shared/link-opportunities.js";
import { REPLY_KINDS, classifyReply, replyDraft } from "../shared/outreach-replies.js";

test("a link outreach reply is sorted into yes, conditions, money, not now or no", () => {
  const cases = [
    ["Sure, happy to add it to the post.", "yes"],
    ["Done, I've added the link to the resources section.", "yes"],
    ["Happy to, as long as you can send a quote from your team for the article.", "conditions"],
    ["We could add it if you can link to our guide in return.", "conditions"],
    ["Our fee for a link in an existing article is $150.", "money"],
    ["We only do sponsored posts, here is our price list.", "money"],
    ["We don't charge anything, but we don't accept links to commercial pages either.", "no"],
    ["Not interested, thanks.", "no"],
    ["Please remove me from your list.", "no"],
    ["Swamped right now, can you circle back in January?", "not_now"],
    ["We're revising that page next quarter.", "not_now"],
    ["Who are you?", ""],
    ["", ""]
  ];
  for (const [text, kind] of cases) assert.equal(classifyReply(text), kind, text);
});

test("every kind gets a short draft that never offers money or a link swap", () => {
  for (const kind of Object.keys(REPLY_KINDS)) {
    const draft = replyDraft(kind, { firstName: "Ed", myPage: "https://site.com/guide", myName: "Sam" });
    assert.match(draft, /^Hi Ed,\n\n/);
    assert.match(draft, /\n\nSam$/);
    assert.ok(draft.split(/\s+/).length <= 70, `${kind} stays short`);
    assert.doesNotMatch(draft, /\b(we('ll| will) pay|link (back|to you) in return|in exchange)\b/i, kind);
  }
  assert.match(replyDraft("money"), /We don't pay for links/);
  assert.match(replyDraft("conditions"), /don't swap or pay for links/);
  assert.match(replyDraft("yes", { myPage: "https://site.com/guide" }), /https:\/\/site\.com\/guide/);
  assert.equal(replyDraft(""), "");
});

test("a sorted reply reaches the outreach pipeline with its draft and the policy note", () => {
  const result = buildLinkOpportunities({
    site: "site.com",
    outreach: [
      {
        prospect_domain: "blog.net",
        status: "replied",
        reply_kind: "money",
        reply_snippet: "Our fee is $150.",
        updated_at: "2026-12-20T00:00:00.000Z"
      },
      { prospect_domain: "other.net", status: "contacted", reply_kind: "", updated_at: "2026-12-19T00:00:00.000Z" }
    ]
  });
  const [money, waiting] = result.outreach;
  assert.equal(money.replyKind, "money");
  assert.equal(money.replySnippet, "Our fee is $150.");
  assert.match(money.replyDraft, /We don't pay for links/);
  assert.match(money.replyNote, /rel="sponsored"/);
  assert.equal(waiting.replyKind, undefined);
});
