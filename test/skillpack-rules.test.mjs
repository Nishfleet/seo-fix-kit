import assert from "node:assert/strict";
import test from "node:test";
import { agentToolFacts } from "../shared/agent-readiness.js";
import { agenticBrowsingOf } from "../shared/audit-engine.js";
import { contentSignalGroups, parseContentSignal, rslLicenseOf } from "../shared/robots-access.js";
import { historyFacts, skillpackFindings } from "../shared/skillpack-rules.js";

const page = (path, extra = {}) => ({
  url: `https://s.de${path}`,
  finalUrl: `https://s.de${path}`,
  status: 200,
  static: { hygiene: {}, hreflangs: [], ...(extra.static || {}) },
  ...extra.rest
});
const titles = (findings) => findings.map((finding) => finding.title);

test("WebMCP flags navigator-only tools and risky tools without a confirm step", () => {
  const facts = agentToolFacts(
    `<script>navigator.modelContext.registerTool({name:"place_order",execute(){}});</script>`
  );
  assert.equal(facts.webmcpNavigatorOnly, true);
  assert.deepEqual(facts.riskyTools, ["place_order"]);
  const safe = agentToolFacts(
    `<script>document.modelContext.registerTool({name:"delete_account",async execute(i,c){await c.requestUserInteraction()}});</script>`
  );
  assert.equal(safe.webmcpNavigatorOnly, false);
  assert.deepEqual(safe.riskyTools, []);
});

test("Content-Signal is read per group and RSL License is found", () => {
  assert.deepEqual(parseContentSignal("search=yes, ai-train=no"), { search: true, "ai-train": false });
  const body =
    "User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: /\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /x\n\nLicense: https://s.de/license.xml\n";
  const groups = contentSignalGroups(body);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups[1].agents.map((a) => a.toLowerCase()),
    ["gptbot", "claudebot"]
  );
  assert.equal(groups[1].signal, null);
  assert.deepEqual(rslLicenseOf(body), ["https://s.de/license.xml"]);
  const findings = skillpackFindings({
    robots: { ok: true, body },
    rslProbe: { status: 200, body: '<rsl xmlns="https://rslstandard.org/rsl"><content/></rsl>' }
  });
  const signal = findings.find((finding) => finding.title.includes("Content-Signal"));
  assert.match(signal.evidence, /training no/);
  assert.match(signal.evidence, /Missing in: GPTBot, ClaudeBot/);
  const rsl = findings.find((finding) => finding.title.includes("RSL"));
  assert.equal(rsl.severity, "info");
  const broken = skillpackFindings({ robots: { ok: true, body }, rslProbe: { status: 404, body: "" } });
  assert.ok(titles(broken).includes("The RSL licence file in robots.txt can't be read"));
});

test("Agentic Browsing is reported as X/N, never a percent", () => {
  const parsed = agenticBrowsingOf({
    categories: { "agentic-browsing": { auditRefs: [{ id: "a" }, { id: "b" }, { id: "c" }] } },
    audits: {
      a: { title: "Names", score: 1 },
      b: { title: "Layout shift", score: 0 },
      c: { title: "WebMCP", score: null, scoreDisplayMode: "notApplicable" }
    }
  });
  assert.equal(parsed.passed, 1);
  assert.equal(parsed.total, 2);
  const [finding] = skillpackFindings({ performance: { agenticBrowsing: parsed } });
  assert.equal(finding.title, "Lighthouse Agentic Browsing: 1/2 checks pass");
  assert.doesNotMatch(JSON.stringify(finding), /%/);
  assert.match(finding.evidence, /Layout shift/);
});

test("back-button traps are flagged, ordinary routing is not", () => {
  assert.equal(
    historyFacts(`<script>window.addEventListener("popstate",()=>{location.href="/offer"})</script>`).backTrap,
    true
  );
  assert.equal(
    historyFacts(`<script>for(let i=0;i<5;i++){history.pushState({},"","#"+i)}</script>`).stackedHistory,
    true
  );
  const plain = historyFacts(`<script>link.onclick=()=>history.pushState({},"","/next")</script>`);
  assert.deepEqual(plain, { backTrap: false, stackedHistory: false });
  const findings = skillpackFindings({
    pages: [page("/", { static: { hygiene: { history: { backTrap: true, stackedHistory: false } } } })]
  });
  assert.deepEqual(titles(findings), ["Scripts may hijack the back button"]);
});

test("currency must match the hreflang region and alternates keep parity", () => {
  const alternates = [
    { hreflang: "en-GB", href: "https://s.de/uk/" },
    { hreflang: "de-DE", href: "https://s.de/de/" }
  ];
  const headings = (count) => Array.from({ length: count }, (_, i) => ({ level: "h2", text: `S${i}` }));
  const uk = page("/uk/", {
    static: { hreflangs: alternates, wordCount: 1000, headings: headings(6) },
    rest: { storeFacts: { products: [{ currency: "EUR" }] } }
  });
  const de = page("/de/", {
    static: { hreflangs: alternates, wordCount: 300, headings: headings(2) },
    rest: { storeFacts: { products: [{ currency: "EUR" }] } }
  });
  const findings = skillpackFindings({ pages: [uk, de] });
  const currency = findings.find((finding) => finding.title.startsWith("Prices"));
  assert.match(currency.evidence, /\/uk\/ \(en-GB: prices in EUR, expected GBP\)/);
  assert.doesNotMatch(currency.evidence, /\/de\//);
  const parity = findings.find((finding) => finding.title.startsWith("Language versions"));
  assert.match(parity.evidence, /\/de\/ has 300 words and 2 sections vs 1000 and 6 on \/uk\//);
});
