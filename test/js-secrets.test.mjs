import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { auditUrl } from "../server/audit/engine.js";
import { jsSecretFindings, redactSecret, scanForSecrets, sourceMapCandidate } from "../shared/js-secrets.js";

const body = (length) => "Qw7rT2pL9mZ4kB8nV3cX6hJ1fD5sA0gY".repeat(8).slice(0, length);
const stripe = ["sk", "live", body(32)].join("_");
const anthropic = `sk-ant-api03-${body(90)}`;
const openai = `sk-proj-${body(30)}${"T3Blbk"}FJ${body(30)}`;
const gemini = `AIza${body(35)}`;
const contentful = body(43);
const sanity = `sk${body(160)}`;

test("secret keys are found by shape and context, and only a redacted prefix is kept", () => {
  const kinds = (text) => scanForSecrets(text, "app.js").map((hit) => hit.kind);
  assert.deepEqual(kinds(`const s = "${stripe}"`), ["stripe-live"]);
  assert.deepEqual(kinds(`headers: { "x-api-key": "${anthropic}" }`), ["anthropic"]);
  assert.deepEqual(kinds(`new OpenAI({ apiKey: "${openai}" })`), ["openai"]);
  assert.deepEqual(kinds(`fetch("https://generativelanguage.googleapis.com/v1beta?key=${gemini}")`), ["google-ai"]);
  assert.deepEqual(
    kinds(`firebase.initializeApp({ apiKey: "${gemini}" })`),
    [],
    "a Maps or Firebase browser key is public"
  );
  assert.deepEqual(kinds(`createClient({ previewAccessToken: "${contentful}" })`), ["contentful-preview"]);
  assert.deepEqual(kinds(`host: "preview.contentful.com", accessToken: "${contentful}"`), ["contentful-preview"]);
  assert.deepEqual(
    kinds(`host: "cdn.contentful.com", accessToken: "${contentful}"`),
    [],
    "the delivery token is public"
  );
  assert.deepEqual(kinds(`storyblokInit({ accessToken: "${body(24)}" }); getStory({ version: "draft" })`), [
    "storyblok-preview"
  ]);
  assert.deepEqual(kinds(`storyblokInit({ accessToken: "${body(24)}" }); getStory({ version: "published" })`), []);
  assert.deepEqual(
    kinds(`createClient({ projectId: "abc", dataset: "production" /* sanity */, token: "${sanity}" })`),
    ["sanity-token"]
  );
  assert.deepEqual(kinds(`const key = "${["sk", "live", "x".repeat(28)].join("_")}"`), [], "placeholders are ignored");

  const [hit] = scanForSecrets(`"${stripe}"`, "https://shop.example/app.js");
  assert.equal(hit.prefix, `${stripe.slice(0, 8)}… (${stripe.length} characters)`);
  assert.ok(
    !JSON.stringify(jsSecretFindings({ secrets: [hit] })).includes(stripe),
    "the full key never reaches the report"
  );
  assert.match(redactSecret("abcdefghij"), /^abcd… \(10 characters\)$/);
});

test("source map candidates come from the sourceMappingURL comment, or the .map next to the file", () => {
  assert.equal(
    sourceMapCandidate("x()\n//# sourceMappingURL=main.abc.js.map", "https://a.example/assets/main.abc.js"),
    "https://a.example/assets/main.abc.js.map"
  );
  assert.equal(sourceMapCandidate("x()", "https://a.example/assets/app.js"), "https://a.example/assets/app.js.map");
  assert.equal(
    sourceMapCandidate("x()\n//# sourceMappingURL=data:application/json;base64,e30=", "https://a.example/a.js"),
    ""
  );
});

test("a real audit flags a live key in a first-party script and its public source map", async () => {
  const files = {
    "/": `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shop | Acme</title>
      <script src="/assets/app.js"></script></head><body><main><h1>Shop</h1>
      <p>${"Acme sells sturdy widgets for every home. ".repeat(30)}</p></main></body></html>`,
    "/assets/app.js": `window.pay = () => fetch("/charge", { headers: { authorization: "Bearer ${stripe}" } });\n//# sourceMappingURL=app.js.map`,
    "/assets/app.js.map": JSON.stringify({ version: 3, sources: ["src/pay.ts"], mappings: "AAAA" })
  };
  const server = http.createServer((request, response) => {
    const file = files[request.url];
    const type =
      request.url === "/" ? "text/html" : request.url.endsWith(".map") ? "application/json" : "text/javascript";
    response.writeHead(file ? 200 : 404, { "content-type": file ? type : "text/plain" });
    response.end(file || "Not found");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const report = await auditUrl(`${origin}/`, { maxPages: 1, pageSpeed: false, renderedCrawlTarget: 0 });
    const secret = report.findings.find(
      (item) => item.title === "Secret keys are exposed in the site's public JavaScript"
    );
    assert.equal(secret?.severity, "critical");
    assert.match(
      secret.evidence,
      new RegExp(`Stripe live secret key sk_live_… \\(${stripe.length} characters\\) in ${origin}/assets/app\\.js`)
    );
    assert.ok(!JSON.stringify(report).includes(stripe), "the full key is nowhere in the saved report");
    const maps = report.findings.find((item) => item.title === "JavaScript source maps are publicly downloadable");
    assert.match(maps.evidence, new RegExp(`${origin}/assets/app\\.js\\.map`));
  } finally {
    server.close();
  }
});

test("cloud, code host, chat, email and private key formats are caught", () => {
  const kinds = (text) => scanForSecrets(text, "app.js").map((hit) => hit.kind);
  const hex = (length) => "9f3a7c1e5b2d8046".repeat(8).slice(0, length);
  const upper = (length) =>
    body(length)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "Q");
  const alnum = (length) => body(length).replace(/[^A-Za-z0-9]/g, "q");
  const samples = {
    "aws-access-key": `const id = "${["AK", "IA"].join("")}${upper(16)}";`,
    "aws-secret-key": `secretAccessKey: "${alnum(36)}a/b+"`,
    "azure-storage-key": `"DefaultEndpointsProtocol=https;AccountName=shop;Account${"Key"}=${alnum(86)}==;"`,
    "github-token": `token: "${["gh", "p_"].join("")}${alnum(36)}"`,
    "gitlab-token": `"${["gl", "pat-"].join("")}${alnum(20)}"`,
    "slack-token": `"${["xo", "xb-"].join("")}1234567890-${alnum(24)}"`,
    "discord-webhook": `"https://discord.com/api/web${"hooks"}/123456789012345678/${alnum(68)}"`,
    "telegram-bot": `"123456789:${"AA"}${alnum(33)}"`,
    sendgrid: `"${["S", "G."].join("")}${alnum(22)}.${alnum(43)}"`,
    mailgun: `mailgun.client({ key: "${["ke", "y-"].join("")}${hex(32)}" })`,
    mailchimp: `"${hex(32)}-${"us"}21"`,
    brevo: `"${["xkey", "sib-"].join("")}${hex(64)}-${alnum(16)}"`,
    resend: `new Resend("${["r", "e_"].join("")}${alnum(8)}_${alnum(24)}")`,
    "private-key": `const pem = "${["-----BEGIN", "PRIVATE KEY-----"].join(" ")}\\nMIIEv...";`
  };
  for (const [kind, text] of Object.entries(samples)) assert.deepEqual(kinds(text), [kind], kind);
  assert.deepEqual(kinds(`"${["ke", "y-"].join("")}${hex(32)}"`), [], "a bare key- value needs Mailgun nearby");
  assert.deepEqual(kinds(`"${["AK", "IA"].join("")}IOSFODNN7EXAMPLE"`), [], "documentation keys are skipped");
  assert.deepEqual(kinds(`"${["gh", "p_"].join("")}${"x".repeat(36)}"`), [], "placeholders are skipped");
  const [finding] = jsSecretFindings({ secrets: scanForSecrets(samples["github-token"], "app.js") });
  assert.match(finding.fix, /Revoke the token in GitHub/);
  assert.doesNotMatch(finding.evidence, new RegExp(alnum(36)));
});
