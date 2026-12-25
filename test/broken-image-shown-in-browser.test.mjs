import assert from "node:assert/strict";
import test from "node:test";
import { pageResourceFindings } from "../shared/audit/rules/page-resources.js";

function findingsFor(imageChecks, images) {
  const issues = [];
  const page = { url: "https://site.example/", linkChecks: [], imageChecks };
  pageResourceFindings({
    add: () => {},
    externalChecks: [],
    externalNoAnswer: 0,
    externalUnreachable: false,
    finalUrlObject: new URL("https://site.example/"),
    isBrokenInternal: () => false,
    issue: (severity, title, why, evidence) => issues.push({ severity, title, evidence }),
    label: "home",
    page,
    pagePerformance: null,
    pages: [page],
    performance: {},
    refusedByBotWall: () => false,
    rendered: { images },
    sitewideBrokenUrls: new Set()
  });
  return issues.filter((row) => row.title === "Broken images");
}

const noAnswer = (url) => ({ url, ok: false, status: null, error: "fetch failed", redirectChain: [] });

test("an image the browser drew is not broken just because our own request to its host got no answer", () => {
  const url = "https://cdn.site.example/logo.png";
  assert.deepEqual(findingsFor([noAnswer(url)], [{ src: url, naturalWidth: 320 }]), []);
});

test("an image that got no answer and never drew, or that answered 404, is still broken", () => {
  const blank = "https://cdn.site.example/missing.png";
  const gone = "https://site.example/gone.png";
  const [finding] = findingsFor(
    [noAnswer(blank), { url: gone, ok: false, status: 404, redirectChain: [] }],
    [
      { src: blank, naturalWidth: 0 },
      { src: gone, naturalWidth: 320 }
    ]
  );
  assert.match(finding.evidence, /missing\.png/);
  assert.match(finding.evidence, /gone\.png returned 404/);
});
