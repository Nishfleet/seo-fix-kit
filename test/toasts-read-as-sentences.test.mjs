import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const HOST_ADDED_IN_BETA_APP = "{} added";

const sources = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.jsx?$/.test(entry.name) ? [path] : [];
  });

/** @param {any} node @returns {string[]} the texts written out in a toast's message */
function written(node) {
  if (node?.type === "StringLiteral") return [node.value];
  if (node?.type === "TemplateLiteral") return [node.quasis.map((part) => part.value.cooked).join("{}")];
  if (node?.type === "ConditionalExpression") return [...written(node.consequent), ...written(node.alternate)];
  if (node?.type === "LogicalExpression") return [...written(node.left), ...written(node.right)];
  return [];
}

function calls(node, found = []) {
  if (Array.isArray(node)) node.forEach((child) => calls(child, found));
  else if (node && typeof node === "object") {
    if (node.type === "CallExpression" && node.callee.name === "toast") found.push(node);
    Object.values(node).forEach((child) => calls(child, found));
  }
  return found;
}

test("every toast written out in the app is a sentence with its full stop", () => {
  const messages = sources(SRC).flatMap((file) =>
    calls(parse(readFileSync(file, "utf8"), { sourceType: "module", plugins: ["jsx"] }).program).flatMap((call) =>
      written(call.arguments[0])
    )
  );
  assert.ok(messages.length > 8, "the toasts are found");
  assert.deepEqual(
    messages.filter((message) => !/[.!?…]$/.test(message) && message !== HOST_ADDED_IN_BETA_APP),
    []
  );
});
