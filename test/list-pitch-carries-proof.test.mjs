import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_TEMPLATES,
  PROOF_FALLBACK,
  fillTemplate,
  pitchVariables,
  proofLines,
  unfilledFields
} from "../shared/outreach-mail.js";

const listTemplate = DEFAULT_TEMPLATES.find((row) => row.id === "ai-cited-list");
const opportunity = { domain: "lists.example", listUrl: "https://lists.example/best-crm", prompts: ["best crm"] };

test("the cited-list pitch carries a login to try, today's pricing and one unique number", () => {
  const variables = pitchVariables(opportunity, {
    site: "acme.example",
    myName: "Sam",
    proof: {
      testLogin: "a free account at acme.example/try",
      pricing: "from $29 a month",
      number: "1,240 shops switched this year"
    }
  });
  const body = fillTemplate(listTemplate.body, variables);
  assert.match(body, /So you can judge it without asking:/);
  assert.match(body, /To try it yourself: a free account at acme\.example\/try/);
  assert.match(body, /Current pricing: from \$29 a month/);
  assert.match(body, /One number you won't find elsewhere: 1,240 shops switched this year/);
  assert.deepEqual(unfilledFields(body), []);
});

test("only the filled proof lines go in, and none falls back to the plain offer", () => {
  assert.equal(
    proofLines({ pricing: "  $10 a month " }),
    "So you can judge it without asking:\nCurrent pricing: $10 a month"
  );
  assert.equal(proofLines({}), PROOF_FALLBACK);
  const body = fillTemplate(listTemplate.body, pitchVariables(opportunity, { site: "acme.example", myName: "Sam" }));
  assert.match(body, /Happy to send anything that helps you judge it\./);
});

test("the email composer asks for the proof on the list pitch, and fills in what was saved for the site", async () => {
  const { createServer } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const vite = await createServer({
    root: process.cwd(),
    configFile: false,
    plugins: [react()],
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false }
  });
  const saved = globalThis.window;
  try {
    const { OutreachComposer } = await vite.ssrLoadModule("/src/pages/report/OutreachComposer.jsx");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const mailbox = { templates: [...DEFAULT_TEMPLATES], followUps: [], providers: {}, mailbox: null };
    const render = (row) =>
      renderToStaticMarkup(
        createElement(OutreachComposer, {
          reportId: "r1",
          site: "acme.example",
          opportunity: row,
          mailbox,
          onSent() {},
          onClose() {}
        })
      );
    globalThis.window = {
      localStorage: {
        getItem: (key) =>
          key === "outreach-proof:acme.example" ? JSON.stringify({ pricing: "from $29 a month" }) : null
      }
    };
    const list = render(opportunity);
    assert.match(list, /What lets the writer say yes/);
    assert.match(list, /value="from \$29 a month"/);
    assert.match(list, /Current pricing: from \$29 a month/);
    const plain = render({ domain: "blog.example", linksTo: ["rival.example"], keywords: [{ keyword: "crm" }] });
    assert.doesNotMatch(plain, /What lets the writer say yes/);
  } finally {
    globalThis.window = saved;
    await vite.close();
  }
});
