import assert from "node:assert/strict";
import test from "node:test";
import { verticalFacts, verticalFindings } from "../shared/vertical-rules.js";

const page = (url, node) => ({ url, status: 200, verticalFacts: verticalFacts([JSON.stringify(node)]) });
const post = (extra = {}) => ({
  "@context": "https://schema.org",
  "@type": "DiscussionForumPosting",
  headline: "Thread",
  text: "Body",
  author: { "@type": "Person", name: "ana" },
  datePublished: "2026-12-01T10:00:00Z",
  dateModified: "2026-12-02T10:00:00Z",
  interactionStatistic: { "@type": "InteractionCounter", userInteractionCount: 4 },
  ...extra
});
const question = (extra = {}) => ({
  "@context": "https://schema.org",
  "@type": "QAPage",
  mainEntity: {
    "@type": "Question",
    name: "How?",
    author: { "@type": "Person", name: "bo" },
    dateCreated: "2026-12-01",
    dateModified: "2026-12-03",
    answerCount: 1,
    suggestedAnswer: { "@type": "Answer", text: "Like this", upvoteCount: 3 },
    ...extra
  }
});
const titles = (pages) =>
  verticalFindings({ pages, hostname: "forum.example" })
    .filter((finding) => /UGC Fresh Data/.test(finding.title))
    .map((finding) => [finding.title, finding.evidence]);

test("UGC Fresh Data readiness: complete forum markup is ready, gaps are named, one page stays quiet", () => {
  const ready = titles([page("https://forum.example/t/1", post()), page("https://forum.example/q/2", question())]);
  assert.equal(ready.length, 1);
  assert.match(ready[0][0], /can apply/);

  const gaps = titles([
    page("https://forum.example/t/1", post({ dateModified: undefined, interactionStatistic: undefined })),
    page("https://forum.example/q/2", question({ answerCount: undefined }))
  ]);
  assert.equal(gaps.length, 1);
  assert.match(gaps[0][0], /isn't ready/);
  assert.match(gaps[0][1], /no dateModified on \/t\/1/);
  assert.match(gaps[0][1], /no upvoteCount or interactionStatistic on \/t\/1/);
  assert.match(gaps[0][1], /no answerCount on the question on \/q\/2/);
  assert.doesNotMatch(gaps[0][1], /no author/);

  assert.deepEqual(titles([page("https://forum.example/t/1", post())]), [], "a single thread page is not a forum");
});
