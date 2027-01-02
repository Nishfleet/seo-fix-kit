import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";
import { collapse, uiPatternOf, uiStringOf } from "../shared/ui-language.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SOURCES = ["src"];
const EXTRA_FILES = [
  "shared/site-nav.js",
  "shared/offers.js",
  "shared/cancel-reasons.js",
  "shared/support-answers.js",
  "worker/lib/plan-pricing.js",
  "shared/pricing-flags.js",
  "worker/lib/lifecycle-emails.js",
  "worker/lib/team-emails.js",
  "worker/lib/account-emails.js",
  "shared/fix-pack-emails.js",
  "shared/email-layout-text.js",
  "shared/agent-jobs.js",
  "shared/ai-access-policy.js",
  "shared/autopilot.js",
  "shared/report-teaser.js",
  "worker/lib/audit-emails.js",
  "worker/lib/activation-emails.js",
  "worker/lib/autopilot-emails.js",
  "worker/lib/feedback-emails.js",
  "worker/lib/account-deletion.js"
];
const SQL = /^(SELECT|INSERT|UPDATE|DELETE|WHERE|AND|OR|FROM|ORDER|GROUP|LIMIT|EXISTS|NOT)\b|\bIS (NOT )?NULL\b|= \?/;
const SKIP = /(^|\/)(admin|entry-server\.jsx|env\.d\.ts)/;
const ATTRIBUTES = new Set(["placeholder", "aria-label", "title", "alt", "label", "aria-description", "data-label"]);
export const UI_STRINGS_FILE = join(ROOT, "shared/ui-strings.json");

function files(dir) {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.(jsx|js)$/.test(entry.name) && !SKIP.test(path) ? [path] : [];
  });
}

function walk(node, visit, parents = []) {
  if (!node || typeof node.type !== "string") return;
  visit(node, parents);
  const next = [...parents, node];
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "start" || key === "end" || key === "extra") continue;
    const value = node[key];
    if (Array.isArray(value)) value.forEach((child) => walk(child, visit, next));
    else if (value && typeof value === "object") walk(value, visit, next);
  }
}

const insideJsx = (parents) => parents.some((parent) => parent.type.startsWith("JSX"));
const isClassName = (parents) => {
  const attribute = [...parents].reverse().find((parent) => parent.type === "JSXAttribute");
  return Boolean(
    attribute && /^(className|class|id|key|href|src|type|name|role|htmlFor|rel)$/.test(attribute.name?.name)
  );
};
const isModuleCode = (parents) =>
  parents.some((parent) => ["ImportDeclaration", "ExportAllDeclaration", "CallExpression"].includes(parent.type)) &&
  parents.some(
    (parent) =>
      parent.type === "CallExpression" && /^(import|require|fetch|apiRequest|json)$/.test(parent.callee?.name || "")
  );

const sentenceText = (parents) => {
  const index = parents.findLastIndex((parent) => parent.type === "JSXAttribute");
  return index > 0 && parents[index].name?.name === "text" && parents[index - 1].name?.name === "Sentence";
};

export function extractStrings(source, path = "file.jsx") {
  const ast = parse(source, { sourceType: "module", plugins: ["jsx"], errorRecovery: true });
  const found = new Set();
  const add = (value) => {
    const text = uiStringOf(value);
    if (text && !SQL.test(text)) found.add(text);
  };
  walk(ast.program, (node, parents) => {
    if (node.type === "StringLiteral" && sentenceText(parents)) {
      const text = collapse(node.value);
      if (uiStringOf(text.replace(/\{\d\}/g, "Name"))) found.add(text);
    } else if (node.type === "JSXText") add(node.value);
    else if (node.type === "JSXAttribute" && ATTRIBUTES.has(node.name?.name) && node.value?.type === "StringLiteral") {
      add(node.value.value);
    } else if (node.type === "StringLiteral" && !isClassName(parents) && !isModuleCode(parents)) {
      if (parents.at(-1)?.type === "JSXAttribute") return;
      if (insideJsx(parents) || /\.(js|jsx)$/.test(path)) add(node.value);
    } else if (node.type === "TemplateElement" && !isClassName(parents)) {
      add(node.value.cooked);
    } else if (node.type === "TemplateLiteral" && node.expressions.length && !isClassName(parents)) {
      const pattern = uiPatternOf(node.quasis.map((quasi) => quasi.value.cooked));
      if (pattern && !SQL.test(pattern)) found.add(pattern);
    }
  });
  return [...found];
}

export function collectUiStrings() {
  const all = new Set();
  for (const dir of SOURCES) {
    for (const path of files(dir)) {
      for (const text of extractStrings(readFileSync(join(ROOT, path), "utf8"), relative(ROOT, path))) all.add(text);
    }
  }
  for (const path of EXTRA_FILES) {
    for (const text of extractStrings(readFileSync(join(ROOT, path), "utf8"), path)) all.add(text);
  }
  return [...all].sort((a, b) => a.localeCompare(b, "en"));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const strings = collectUiStrings();
  writeFileSync(UI_STRINGS_FILE, `${JSON.stringify(strings, null, 2)}\n`);
  console.log(`Wrote ${strings.length} UI strings to shared/ui-strings.json`);
}
