import assert from "node:assert/strict";
import test from "node:test";
import { proposalHtml } from "../shared/agency-kit.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";

const branding = { agencyName: "Northlight Digital", brandColor: "#5b3cc4" };

test("client pages keep the logo initials readable and long domains inside their boxes", () => {
  const report = buildWhiteLabelReportHtml({
    branding,
    report: { url: "https://brightsmilefamilydental.example/", score: 71 }
  });
  assert.match(report, /\.brand-lockup \.brand-logo \{ color: #fff;/);
  assert.match(
    report,
    /<h1 class="long-title" data-domain style="--cl-len: 31">brightsmilefamilydental\.<wbr>example<\/h1>/
  );
  const short = buildWhiteLabelReportHtml({ branding, report: { url: "https://a.example/", score: 71 } });
  assert.match(short, /<h1 data-domain style="--cl-len: 9">a\.<wbr>example<\/h1>/);
  const proposal = proposalHtml({
    branding,
    proposal: { title: "Plan", host: "brightsmilefamilydental.example", items: [], priceCents: 100, score: 71 }
  });
  assert.match(proposal, /<div class="metric metric-long"><strong>brightsmilefamilydental\.<wbr>example<\/strong>/);
  assert.match(proposal, /<div class="metric"><strong>71\/100<\/strong>/);
});
