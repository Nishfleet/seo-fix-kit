import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const ENTRY = "src/pages/beta/BetaApp.jsx";
const HEADINGS = /^(h[1-4]|summary|legend|caption)$/;
const CONTROLS = /^(button|a|Link|BusyButton|DownloadLink)$/;
const SILENT = /^(HelpLink|Icon|StatusLabel|Badge|svg|small)$/;
const MOST = 32;

function imported(from, spec) {
  if (!spec?.startsWith(".")) return "";
  const path = resolve(dirname(from), spec);
  return (
    [path, `${path}.js`, `${path}.jsx`].find(
      (file) => /\.jsx?$/.test(file) && existsSync(file) && statSync(file).isFile()
    ) || ""
  );
}

function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc" || key === "extra") continue;
    if (Array.isArray(value)) value.forEach((child) => walk(child, visit));
    else if (value && typeof value === "object") walk(value, visit);
  }
}

const join = (lists) =>
  lists.reduce((all, next) => all.flatMap((start) => next.map((end) => start + end)).slice(0, MOST), [""]);

/** @param {any} node @returns {string[]} every reading of the words a node can draw; what only the data knows is blank */
function readings(node) {
  if (!node) return [""];
  switch (node.type) {
    case "JSXText":
    case "StringLiteral":
      return [node.value];
    case "TemplateLiteral":
      return join(
        node.quasis.flatMap((quasi, at) => [
          [quasi.value.cooked],
          ...(node.expressions[at] ? [readings(node.expressions[at])] : [])
        ])
      );
    case "JSXExpressionContainer":
      return readings(node.expression);
    case "ConditionalExpression":
      return [...readings(node.consequent), ...readings(node.alternate)];
    case "LogicalExpression":
      return node.operator === "&&" ? [...readings(node.right), ""] : [...readings(node.left), ...readings(node.right)];
    case "CallExpression":
      return /^(forCount|plural)$/.test(node.callee.name || "") ? node.arguments.slice(1).flatMap(readings) : [""];
    case "JSXElement":
      return SILENT.test(node.openingElement.name.name || "") ? [""] : join(node.children.map(readings));
    case "JSXFragment":
      return join(node.children.map(readings));
    default:
      return [""];
  }
}

const words = (text) =>
  (
    String(text)
      .replace(/&[a-z]+;/g, "’")
      .match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || []
  )
    .map((word) => word.replace(/[.'’-]+$/, ""))
    .filter((word) => /\p{L}/u.test(word));

const attribute = (element, name) =>
  element.openingElement.attributes.find((item) => item.type === "JSXAttribute" && item.name.name === name);

/** @param {any} element @param {string} tag @returns {{ kind: string, node: any } | null} */
function named(element, tag) {
  if (HEADINGS.test(tag)) return { kind: tag, node: { type: "JSXFragment", children: element.children } };
  if (CONTROLS.test(tag)) {
    const classes = attribute(element, "className")?.value?.value || "";
    return classes.split(" ").includes("app-button")
      ? { kind: "action", node: { type: "JSXFragment", children: element.children } }
      : null;
  }
  const title = /^[A-Z]/.test(tag) && (attribute(element, "title") || attribute(element, "heading"));
  return title && title.value ? { kind: `${tag} title`, node: title.value } : null;
}

/** @returns {Map<string, string>} each source file the signed-in app loads, by path from the root */
export function signedInSources() {
  const found = new Map();
  const queue = [resolve(ROOT, ENTRY)];
  while (queue.length) {
    const file = queue.pop();
    const path = relative(ROOT, file);
    if (found.has(path)) continue;
    const source = readFileSync(file, "utf8");
    found.set(path, source);
    walk(parse(source, { sourceType: "module", plugins: ["jsx"] }).program, (node) => {
      const spec =
        node.type === "ImportExpression"
          ? node.source
          : node.type === "CallExpression" && node.callee.type === "Import"
            ? node.arguments[0]
            : node.source;
      const next = imported(file, spec?.value);
      if (next && next.startsWith(resolve(ROOT, "src"))) queue.push(next);
    });
  }
  return found;
}

/** @param {string} source @returns {{ kind: string, line: number, names: string[], expression: string }[]} every
 * heading, drawer or card title and main action in the source. `names` holds each wording as plain words; it is empty
 * when the words come from data alone, and `expression` then says from what */
export function headingsIn(source) {
  const list = [];
  walk(parse(source, { sourceType: "module", plugins: ["jsx"] }).program, (element) => {
    if (element.type !== "JSXElement") return;
    const found = named(element, element.openingElement.name.name || "");
    if (!found) return;
    const names = [...new Set(readings(found.node).map((text) => words(text).join(" ")))].filter(
      (text) => text.length > 1
    );
    list.push({
      kind: found.kind,
      line: element.loc.start.line,
      names,
      expression: source.slice(found.node.start ?? element.start, found.node.end ?? element.end).replace(/\s+/g, " ")
    });
  });
  return list;
}

/** @param {string} source @returns {number} how many tab strips the source draws */
export const tabStripsIn = (source) => source.match(/role="tablist"/g)?.length || 0;
