import assert from "node:assert/strict";
import test from "node:test";
import { portalLoginHtml, proposalHtml } from "../shared/agency-kit.js";
import { buildWhiteLabelReportHtml } from "../shared/white-label-report.js";
import { CLIENT_DARK, CLIENT_LOOK_CSS, darkReadable } from "../shared/client-look.js";
import { colorContrast } from "../shared/email-layout.js";

const proposal = { title: "Plan", host: "a.example", items: [], priceCents: 100, bookingUrl: "https://cal.example/x" };

test("the client proposal follows the viewer's dark setting, and says so to the browser", () => {
  const html = proposalHtml({ branding: { agencyName: "Northlight" }, proposal });
  assert.match(html, /<html [^>]*data-scheme="auto"/);
  assert.match(html, /<meta name="color-scheme" content="light dark" \/>/);
  assert.match(html, /--brand-ink: #[0-9a-f]{6};/);
  assert.match(
    CLIENT_LOOK_CSS,
    /@media screen and \(prefers-color-scheme: dark\) \{\s*:root\[data-look="new"\]\[data-scheme="auto"\] \{ color-scheme: dark;/
  );
});

test("printing a proposal stays light: every dark rule is for screens only", () => {
  const selector = ':root[data-look="new"][data-scheme="auto"]';
  const media = CLIENT_LOOK_CSS.indexOf(
    "@media screen and (prefers-color-scheme: dark) {",
    CLIENT_LOOK_CSS.indexOf(selector)
  );
  const close = CLIENT_LOOK_CSS.indexOf("\n  }", media);
  assert.ok(media > 0 && close > media);
  const uses = [...CLIENT_LOOK_CSS.matchAll(/\[data-scheme="auto"\]/g)].map((match) => match.index);
  assert.ok(uses.length > 5);
  const [first, ...rest] = uses;
  assert.match(CLIENT_LOOK_CSS.slice(first, CLIENT_LOOK_CSS.indexOf("}", first)), /color-scheme: light dark;\s*$/);
  for (const at of rest) assert.ok(at > media && at < close, CLIENT_LOOK_CSS.slice(at - 40, at + 60));
});

test("reports, portals and other client pages keep their light page", () => {
  for (const html of [
    portalLoginHtml({ branding: {}, action: "/portal/x/login" }),
    buildWhiteLabelReportHtml({ branding: {}, report: { url: "https://a.example/", score: 70 } })
  ]) {
    assert.doesNotMatch(html, /<html[^>]*data-scheme=/);
    assert.match(html, /<meta name="color-scheme" content="light" \/>/);
  }
});

test("the dark palette is the app's dark tokens and every text colour is AA on the dark page", () => {
  assert.deepEqual(CLIENT_DARK, {
    page: "#0b131e",
    ink: "#e8edf4",
    muted: "#b0bccb",
    line: "#2a3749",
    soft: "#0f1825"
  });
  assert.ok(colorContrast(CLIENT_DARK.ink, CLIENT_DARK.page) >= 4.5);
  assert.ok(colorContrast(CLIENT_DARK.muted, CLIENT_DARK.page) >= 4.5);
  assert.ok(colorContrast(CLIENT_DARK.muted, CLIENT_DARK.soft) >= 4.5);
});

test("any agency brand colour is lifted until it reads on the dark page, and a light one is kept as it is", () => {
  for (const brand of ["#163f5f", "#000000", "#5b3cc4", "#c23a2f", "#00704a", "#1a2b42", "#ff00ff", "#123456"]) {
    const ink = darkReadable(brand);
    assert.ok(colorContrast(ink, CLIENT_DARK.page) >= 4.5, `${brand} -> ${ink}`);
  }
  assert.equal(darkReadable("#9be7c4"), "#9be7c4");
  assert.equal(darkReadable("not a colour"), "#ffffff");
  const html = proposalHtml({ branding: { brandColor: "#163f5f", accentColor: "#0f9f6e" }, proposal });
  const ink = html.match(/--brand-ink: (#[0-9a-f]{6});/)[1];
  assert.notEqual(ink, "#163f5f");
  assert.ok(colorContrast(ink, CLIENT_DARK.page) >= 4.5);
  assert.ok(colorContrast("#163f5f", "#ffffff") >= 4.5, "the button keeps its white label on the brand colour");
});
