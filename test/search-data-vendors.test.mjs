import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  AI_FAN_OUT_CLAUSE,
  AI_FAN_OUT_GOOGLE_DATA,
  AI_VISIBILITY_GOOGLE_DATA,
  AI_VISIBILITY_GOOGLE_DATA_SENTENCE,
  GOOGLE_DATA_VENDORS,
  GOOGLE_DATA_VENDOR_SENTENCE,
  SEARCH_DATA_SUBPROCESSORS
} from "../shared/subprocessors.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { mcpToolFiles, mcpToolSource } from "./support/mcp-source.mjs";

const NOT_GOOGLE_DATA = {
  "worker/lib/google-ads.js": "talks only to the customer's own Google Ads account",
  "worker/lib/review-themes.js": "sends Serper a rival's public place id, never Business Profile data"
};

const walk = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".js") ? [`${dir}/${entry.name}`] : []
    );

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const searchConsoleData =
  /searchConsoleRows|searchConsoleKeywordMoves|from "(?:\.\/|\.\.\/lib\/)google\.js"|import \* as googleApi/;
const vendorCall = new RegExp(
  [...GOOGLE_DATA_VENDORS.flatMap((row) => row.hosts).map(escape), "googleSerp\\(", "googleAdsCaller\\("].join("|")
);

test("every worker file that sends Search Console data to a search data vendor is disclosed", () => {
  const disclosed = new Set(GOOGLE_DATA_VENDORS.flatMap((row) => row.modules));
  for (const file of walk("worker")) {
    const source = fs.readFileSync(file, "utf8");
    if (!searchConsoleData.test(source) || !vendorCall.test(source) || NOT_GOOGLE_DATA[file]) continue;
    assert.ok(
      disclosed.has(file),
      `${file} sends Search Console queries to a search data vendor, so GOOGLE_DATA_VENDORS must list it`
    );
  }
  for (const file of disclosed) assert.ok(fs.existsSync(file), `${file} is listed but missing`);
});

const NOT_A_RECIPIENT = {
  "oauth2.googleapis.com": "signs in to our own Google Ads account",
  "login.microsoftonline.com": "signs in to our own Microsoft Advertising account",
  "ads.microsoft.com": "an OAuth scope name, never called",
  "seofixkit.com": "our own site, linked from rank alert emails"
};

test("every outside host in a disclosed file is a named vendor", () => {
  const named = new Set(GOOGLE_DATA_VENDORS.flatMap((row) => row.hosts));
  for (const file of new Set(GOOGLE_DATA_VENDORS.flatMap((row) => row.modules))) {
    const hosts = new Set([...fs.readFileSync(file, "utf8").matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]));
    for (const host of hosts)
      assert.ok(
        named.has(host) || NOT_A_RECIPIENT[host],
        `${file} calls ${host}, so GOOGLE_DATA_VENDORS must name it as a vendor that can receive Search Console queries`
      );
  }
});

test("/privacy, /dpa, /security and llms.txt name the vendors that receive Search Console queries", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const get = async (path) => (await app.fetch(new Request(`https://seofixkit.com${path}`), env, ctx)).text();
  const [privacy, dpa, security, llms] = await Promise.all(["/privacy", "/dpa", "/security", "/llms.txt"].map(get));
  assert.doesNotMatch(privacy, /we send them keywords only/);
  for (const library of ["Ads Transparency Center", "Meta and TikTok ad libraries", "ScrapeCreators"])
    assert.ok(privacy.includes(library), `/privacy names ${library} under public data we read`);
  assert.ok(privacy.includes(GOOGLE_DATA_VENDOR_SENTENCE), "/privacy states which vendors get Search Console queries");
  for (const { vendor } of GOOGLE_DATA_VENDORS) assert.ok(privacy.includes(vendor), `/privacy names ${vendor}`);
  for (const { name } of SEARCH_DATA_SUBPROCESSORS) {
    assert.ok(dpa.includes(`${name}: `), `/dpa lists ${name} as a subprocessor`);
    assert.ok(security.includes(name), `/security names ${name}`);
    assert.ok(llms.includes(name), `llms.txt names ${name}`);
  }
});

test("/privacy says how ChatGPT and Gemini are asked and names the traffic rank sources", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const privacy = await (await app.fetch(new Request("https://seofixkit.com/privacy"), env, ctx)).text();
  assert.doesNotMatch(privacy, /through their APIs, and stores the answers/);
  assert.ok(privacy.includes("ChatGPT and Gemini questions can be asked in their public apps through DataForSEO"));
  for (const source of ["Tranco", "Cloudflare Radar"]) assert.ok(privacy.includes(source), `/privacy names ${source}`);
});

test("Search Console queries offered as AI visibility questions are disclosed where they are offered and on /privacy", async () => {
  const listed = new Set([...AI_VISIBILITY_GOOGLE_DATA.modules, ...AI_FAN_OUT_GOOGLE_DATA.modules]);
  for (const file of walk("worker")) {
    const source = fs.readFileSync(file, "utf8");
    const ideas = /promptIdeas\(/.test(source) && /keywordRankAudit|searchConsoleRows/.test(source);
    const seeds = /fanOutSeeds\(/.test(source) && /askEngine\(|scrapeAnswerLive\(/.test(source);
    if (ideas || seeds) assert.ok(listed.has(file), `${file} sends Search Console queries to AI engines, so list it`);
  }
  for (const file of listed) assert.ok(fs.existsSync(file), `${file} is listed but missing`);
  assert.match(
    fs.readFileSync("src/pages/beta/AiVisibilityDepth.jsx", "utf8"),
    /Adding one sends it to the AI engines you\s+track,\s+including the ChatGPT and Gemini apps/
  );
  const env = { WAITLIST_DB: createTestD1() };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const privacy = await (await app.fetch(new Request("https://seofixkit.com/privacy"), env, ctx)).text();
  assert.ok(privacy.includes(AI_VISIBILITY_GOOGLE_DATA_SENTENCE.slice(0, 80)));
  assert.ok(privacy.includes("run the AI follow-up search check on a report"));
  assert.ok(privacy.includes("top Search Console query of up to 5 report pages"));
  assert.match(fs.readFileSync("src/pages/report/FanOutPanel.jsx", "utf8"), /top Search Console search/);
  assert.doesNotMatch(privacy, /never personal data, email addresses or Google user data/);
  assert.doesNotMatch(fs.readFileSync("docs/ai-directories.md", "utf8"), /no AI provider trains on what we send/);
});

test("/dpa, /security, llms.txt and the agent tools say an added Search Console question or the AI follow-up check reaches the AI engines", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const get = async (path) => (await app.fetch(new Request(`https://seofixkit.com${path}`), env, ctx)).text();
  const [privacy, dpa, security, llms] = await Promise.all(["/privacy", "/dpa", "/security", "/llms.txt"].map(get));
  assert.match(dpa, /answering the AI visibility questions you track[^<]*Search Console queries if you add it/);
  assert.match(security, /one of your Search Console queries if you add it as one/);
  assert.match(llms, /AI answer engines \(including the ChatGPT and Gemini apps via DataForSEO\) when the owner adds/);
  for (const [name, page] of Object.entries({ dpa, security, llms })) {
    assert.ok(page.includes(AI_FAN_OUT_CLAUSE), `${name} names the AI follow-up search check`);
    assert.doesNotMatch(page, /only when the owner adds/, `${name} has no "only when added" claim`);
  }
  assert.ok(privacy.includes("run the AI follow-up search check on a report"));
  for (const file of ["shared/openapi.js", ...mcpToolFiles()]) {
    assert.doesNotMatch(fs.readFileSync(file, "utf8"), /simulated (?:from the latest report|follow-ups)/, file);
  }
  const mcp = mcpToolSource();
  assert.match(mcp, /Add the ones the owner picks with update_ai_visibility\. \$\{AI_VISIBILITY_SEARCH_IDEA_NOTE\}/);
  assert.match(fs.readFileSync("shared/openapi.js", "utf8"), /AI_VISIBILITY_SEARCH_IDEA_NOTE,/);
});
