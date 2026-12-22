import assert from "node:assert/strict";
import test from "node:test";
import { portalLoginHtml, proposalHtml } from "../shared/agency-kit.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";
import { CLIENT_LOOK_SCRIPT } from "../shared/client-look.js";

const branding = { agencyName: "Northlight Digital", brandColor: "#5b3cc4", accentColor: "#d9488f" };

test("client pages carry the new look only behind the browser's own preview, never a link", () => {
  assert.match(CLIENT_LOOK_SCRIPT, /localStorage\.getItem\("seofixkit-look"\)==="new"/);
  assert.doesNotMatch(CLIENT_LOOK_SCRIPT, /location|search|URLSearchParams/);
  assert.match(CLIENT_LOOK_SCRIPT, /nonce="__SFK_NONCE__"/);
  const pages = [
    portalLoginHtml({ branding, action: "/portal/x/login" }),
    proposalHtml({ branding, proposal: { title: "Plan", host: "a.example", items: [], priceCents: 100 } }),
    buildWhiteLabelReportHtml({ branding, report: { url: "https://a.example/", score: 70 } }),
    buildWhiteLabelReportHtml({ branding, locked: true, share: { id: "s1" } })
  ];
  for (const html of pages) {
    assert.ok(html.includes(CLIENT_LOOK_SCRIPT));
    assert.ok(html.includes("--brand: #5b3cc4"));
    assert.ok(html.indexOf(CLIENT_LOOK_SCRIPT) < html.indexOf("</head>"));
    assert.doesNotMatch(html, /<html[^>]*data-look/);
  }
});
