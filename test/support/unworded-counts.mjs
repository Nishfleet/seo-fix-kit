import { parse } from "@babel/parser";

const NOUN = /^[a-z-]+s$|^(people|children|Pins|[A-Z]{2,}s)$/;
const NOT_NOUNS =
  /(ss|us|is)$|^(has|was|as|this|its|does|goes|says|yes|gets|shows|means|comes|takes|makes|needs|uses|asks|reads|runs|stays|holds|keeps|opens|starts|ends|lists|sits|vs|ms)$/;
const STOP = /^(is|was|has|of|to|in|on|and|or|for|from|with|at|by|the|a)$/;
const PLURAL_VERB =
  /^\s+(are|were|have|do|add|link|list|point|put|register|score|send|share|show|use|write)\b|^\s+now rank\b/;
const AGAINST_ONE = /(===|!==|==|!=|>|<=)\s*-?1\b/;

const nounAfter = (text) => {
  const words = text.match(/^\s+((?:[A-Za-z’'-]+\s+){0,3}[A-Za-z’'-]+)/)?.[1].split(/\s+/) || [];
  for (const word of words) {
    if (NOUN.test(word) && !NOT_NOUNS.test(word)) return word;
    if (STOP.test(word)) return "";
  }
  return "";
};

/** @param {string} source @returns {string[]} every `count noun` pair whose plural noun is written for any count, and every `plural()` subject followed by a plural verb */
export function unwordedCounts(source) {
  const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
  const found = new Set();
  const code = (node) => source.slice(node.start, node.end).replace(/\s+/g, " ");
  const counted = (node) => {
    if (node.type === "CallExpression") {
      const name = node.callee.name || node.callee.property?.name;
      if (name === "toLocaleString") return counted(node.callee.object);
      if (/^(formatCount|number|count|format)$/.test(name) && node.arguments.length) return counted(node.arguments[0]);
    }
    if (node.type === "LogicalExpression" && node.operator !== "&&" && node.right.value === 0)
      return counted(node.left);
    return code(node);
  };
  const worded = (parents) =>
    parents.some(
      (node) =>
        (node.type === "CallExpression" && node.callee.name === "forCount") ||
        ((node.type === "ConditionalExpression" || node.type === "IfStatement") && AGAINST_ONE.test(code(node.test))) ||
        (node.type === "LogicalExpression" && />\s*1\b/.test(code(node.left)))
    );
  const report = (value, text, parents) => {
    const noun = nounAfter(text);
    const count = counted(value);
    if (noun && !worded(parents) && !/^(forCount\(.*|[A-Z0-9_]+(\.\w+)*|\d+)$/.test(count))
      found.add(`${count} ${noun}`);
  };
  const jsxChildren = (node, parents) => {
    let last = null;
    for (const child of node.children) {
      if (child.type === "JSXText") {
        if (last) report(last, ` ${child.value.trimStart()}`, parents);
        if (child.value.trim()) last = null;
      } else if (child.type === "JSXExpressionContainer") {
        const { expression } = child;
        if (expression.type === "StringLiteral") {
          if (!expression.value.trim()) continue;
          if (last) report(last, ` ${expression.value.trim()}`, parents);
          last = null;
        } else if (expression.type !== "JSXEmptyExpression") {
          if (last && expression.type === "TemplateLiteral") {
            report(last, ` ${expression.quasis[0].value.raw.trim()}`, parents);
          }
          last = expression;
        }
      } else if (child.type === "JSXElement") {
        const inner = child.children.filter((part) => part.type !== "JSXText" || part.value.trim()).at(-1);
        last =
          inner?.type === "JSXExpressionContainer" && inner.expression.type !== "StringLiteral"
            ? inner.expression
            : null;
      }
    }
  };
  const walk = (node, parents) => {
    if (!node || typeof node.type !== "string") return;
    const inside = [...parents, node];
    if (node.type === "TemplateLiteral") {
      node.expressions.forEach((value, index) => {
        const after = node.quasis[index + 1].value.raw;
        report(value, after, inside);
        const verb = value.type === "CallExpression" && value.callee.name === "plural" && after.match(PLURAL_VERB);
        if (verb) found.add(`${code(value)} ${verb[0].trim()}`);
      });
    }
    if (node.type === "JSXElement" || node.type === "JSXFragment") jsxChildren(node, inside);
    if (node.type === "BinaryExpression" && node.operator === "+" && node.right.type === "StringLiteral") {
      if (node.left.type !== "StringLiteral") report(node.left, node.right.value, inside);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "loc" || key === "extra") continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child === "object") walk(child, inside);
      }
    }
  };
  walk(ast.program, []);
  return [...found];
}
