import assert from "node:assert/strict";
import test from "node:test";
import { findingFixPrompt, reportFixPrompt } from "../shared/ai-fix-prompt.js";
import { buildFixKitFiles } from "../shared/fix-kit-files.js";
import { fixTopic, verifyCommand } from "../shared/fix-guidance.js";

const withFramework = (framework, extra = {}) => ({
  url: "https://shop.example/",
  score: 64,
  pages: [{ static: { framework } }],
  ...extra
});

const finding = {
  title: "Missing meta description",
  pageUrl: "https://shop.example/pricing",
  evidence: "No meta description found in the rendered page.",
  fix: "Add a meta description of 1 to 2 sentences that says what this page offers.",
  snippet:
    '<meta name="description" content="[Describe this page in 120 to 155 characters: what it offers and who it is for]" />'
};
const plan = { title: finding.title, acceptance: "The page has one meta description of about 70 to 165 characters." };

test("the prompt names the framework's own API, the acceptance check, a verify command and the rerun", () => {
  const prompt = findingFixPrompt(finding, withFramework({ id: "nuxt", name: "Nuxt", family: "nuxt" }), plan);
  assert.match(prompt, /built with Nuxt\./);
  assert.match(prompt, /Where to change it in Nuxt: Set it with `useSeoMeta\(\{ \.\.\. \}\)`/);
  assert.match(prompt, /Done when: The page has one meta description of about 70 to 165 characters\./);
  assert.match(prompt, /`curl -sL 'https:\/\/shop\.example\/pricing' \| grep -ioE '<meta\[\^>\]\*name=/);
  assert.match(prompt, /SEO Fix Kit MCP tool page_check with url https:\/\/shop\.example\/pricing/);
  assert.match(prompt, /smallest change/);
  assert.match(prompt, /Never invent facts, reviews, ratings, prices/);
  assert.match(prompt, /\[brackets\] is a placeholder/);
  assert.match(prompt, /in the HTML the server sends/);
});

test("content that needs JavaScript is fixed by server rendering or prerendering, not by adding text", () => {
  const spa = withFramework({
    id: "vite-spa",
    name: "Vite + React (built with Lovable)",
    family: "vite-spa",
    builder: "lovable"
  });
  const prompt = findingFixPrompt(
    {
      title: "AI Answer Readiness: page text needs JavaScript, so AI crawlers see an empty page",
      pageUrl: "https://shop.example/",
      evidence: "The HTML has 0 words; the rendered page has 812."
    },
    spa
  );
  assert.match(prompt, /Prerender the routes at build time/);
  assert.match(prompt, /adding more text to components does not fix this/);
  assert.match(prompt, /grep -ioE '<h1\[\^<\]\*\|<p\[\^<\]\{20,\}'/);
});

test("CMS sites are pointed at their admin fields when no framework was stored", () => {
  const prompt = findingFixPrompt(finding, {
    url: "https://blog.example/",
    platformSeoAudit: { summary: { detectedPlatformNames: ["WordPress"] } }
  });
  assert.match(prompt, /Where to change it in WordPress: Set it per post or page in the SEO plugin's fields/);
});

test("the report prompt reads naturally for one problem and keeps one rerun line", () => {
  const report = withFramework(
    { id: "next-app", name: "Next.js (app router)", family: "next" },
    { findings: [finding], repairPlan: [{ ...plan, pageUrl: finding.pageUrl, proof: finding.evidence }] }
  );
  const prompt = reportFixPrompt(report);
  assert.match(prompt, /Please fix this problem\./);
  assert.match(prompt, /`export const metadata`/);
  assert.equal((prompt.match(/page_check/g) || []).length, 1);
});

test("FIXES.md tells each fix where it goes in the framework and how to check it", () => {
  const report = withFramework(
    { id: "sveltekit", name: "SvelteKit", family: "sveltekit" },
    {
      findings: [finding],
      repairPlan: [{ ...plan, pageUrl: finding.pageUrl, priority: 1, severity: "warning", snippet: finding.snippet }]
    }
  );
  const fixes = buildFixKitFiles(report).find((file) => file.path === "FIXES.md").content;
  assert.match(fixes, /- Where in SvelteKit: Set it inside `<svelte:head>`/);
  assert.match(fixes, /- Check: `curl -sL 'https:\/\/shop\.example\/pricing'/);
});

test("finding titles map to fix topics, and verify commands quote the URL for the shell", () => {
  assert.equal(fixTopic("Long title"), "title");
  assert.equal(fixTopic("Structured data opportunity on /"), "schema");
  assert.equal(fixTopic("Robots.txt not found"), "robots-txt");
  assert.equal(fixTopic("Your llms.txt isn't linked the way llms.txt v2 asks"), "llms");
  assert.equal(fixTopic("Open Graph title missing"), "social");
  assert.equal(
    verifyCommand("canonical", "https://a.example/it's"),
    "curl -sL 'https://a.example/it'\\''s' | grep -ioE '<link[^>]*rel=[\"'\\'']?canonical[^>]*>'"
  );
  assert.equal(verifyCommand("title", "not a url"), "");
});
