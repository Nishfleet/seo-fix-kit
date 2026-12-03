import { renderChanges } from "./site-audit-rules.js";

export const TEMPLATE_SAMPLES = 3;

const EMPTY_MOUNT =
  /<div\b[^>]*\bid=["'](?:root|app|__next|__nuxt|svelte|q-app|ember-application)["'][^>]*>\s*<\/div>/i;
const NOSCRIPT_JS = /<noscript\b[^>]*>[\s\S]{0,400}?\b(enable|requires?|turn on)\b[\s\S]{0,60}?javascript/i;

export function templateKey(url = "") {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return String(url);
  }
  const segments = parsed.pathname.split("/").filter(Boolean);
  const query = parsed.search ? "?" : "";
  if (segments.length <= 1) return `/${segments.join("/")}${query}`;
  return `/${segments[0]}${"/*".repeat(segments.length - 1)}${query}`;
}

export function looksJavaScriptBuilt(html = "", staticFacts = {}) {
  if (EMPTY_MOUNT.test(html) || NOSCRIPT_JS.test(html)) return true;
  const scripts = staticFacts.scripts?.length || /<script\b/i.test(html);
  if (!scripts) return false;
  return (staticFacts.wordCount || 0) < 50 || (!staticFacts.title && !(staticFacts.h1s || []).length);
}

export function changedByJavaScript(staticFacts = {}, rendered = {}) {
  if (rendered.source !== "rendered-dom") return false;
  if (renderChanges(staticFacts, rendered).length) return true;
  const gained = (field) => !staticFacts[field] && Boolean(rendered[field]);
  if (["title", "description", "canonical", "viewport", "robots"].some(gained)) return true;
  if (!(staticFacts.h1s || []).length && (rendered.h1s || []).length) return true;
  if (!(staticFacts.schemaTypes || []).length && (rendered.schemaTypes || []).length) return true;
  const staticWords = staticFacts.wordCount || 0;
  if ((rendered.wordCount || 0) > staticWords * 1.25 + 50) return true;
  const staticLinks = new Set((staticFacts.internalLinks || []).map((link) => link.href));
  const renderedLinks = [...new Set((rendered.internalLinks || []).map((link) => link.href))];
  const added = renderedLinks.filter((href) => !staticLinks.has(href)).length;
  return added >= 3 && added >= renderedLinks.length * 0.1;
}

export function createRenderPlan({ renderAll = false, startKey = "", state = null } = {}) {
  const escalated = new Set(state?.escalated || []);
  const trusted = new Set(state?.trusted || []);
  const groups = new Map();
  const groupFor = (key) => {
    if (!groups.has(key)) groups.set(key, { samples: [] });
    return groups.get(key);
  };

  return {
    early(url, key) {
      return renderAll || key === startKey || escalated.has(templateKey(url));
    },
    async decide({ key, finalUrl, html, staticFacts }) {
      if (renderAll) return { render: true, reason: "every-page" };
      if (key === startKey) return { render: true, reason: "start-page" };
      if (looksJavaScriptBuilt(html, staticFacts)) return { render: true, reason: "javascript-built" };
      const template = templateKey(finalUrl);
      if (escalated.has(template)) return { render: true, reason: "template-changes-after-javascript", template };
      if (trusted.has(template)) return { render: false, reason: "template-matches-samples", template };
      const group = groupFor(template);
      if (group.samples.length < TEMPLATE_SAMPLES) {
        let settle;
        group.samples.push(new Promise((resolve) => (settle = resolve)));
        return { render: true, reason: "template-sample", template, settle };
      }
      const outcomes = await Promise.all(group.samples);
      if (outcomes.includes("changed") || !outcomes.includes("same")) {
        escalated.add(template);
        return { render: true, reason: "template-changes-after-javascript", template };
      }
      trusted.add(template);
      return { render: false, reason: "template-matches-samples", template };
    },
    snapshot() {
      return { escalated: [...escalated], trusted: [...trusted] };
    }
  };
}

export function renderCoverage(pages = []) {
  const rendered = pages.filter((page) => page.renderMode !== "raw");
  const raw = pages.filter((page) => page.renderMode === "raw");
  const templates = new Map();
  for (const page of raw) {
    const key = page.renderTemplate || templateKey(page.finalUrl || page.url);
    templates.set(key, (templates.get(key) || 0) + 1);
  }
  return {
    pages: pages.length,
    rendered: rendered.length,
    raw: raw.length,
    rawTemplates: [...templates].map(([template, count]) => ({ template, pages: count }))
  };
}
