import * as acorn from "acorn";

const LISTED = new Set(["critical", "warning", "notice"]);
const SAME_ITEMS = new Set(["filter", "slice", "sort", "toSorted", "reverse", "toReversed"]);
const ITERATORS = new Set(["map", "flatMap", "forEach", "filter", "find", "some", "every"]);

class Unresolved extends Error {}

const isFunction = (node) => /Function/.test(node?.type || "");
const keyName = (property) => property.key?.name ?? property.key?.value;

function walk(node, visit, ancestors = []) {
  if (!node || typeof node.type !== "string") return;
  visit(node, ancestors);
  const inside = [...ancestors, node];
  for (const value of Object.values(node))
    if (Array.isArray(value)) for (const child of value) walk(child, visit, inside);
    else if (value && typeof value.type === "string") walk(value, visit, inside);
}

function pathTo(pattern, name, path = []) {
  if (!pattern) return null;
  if (pattern.type === "Identifier") return pattern.name === name ? path : null;
  if (pattern.type === "AssignmentPattern") return pathTo(pattern.left, name, path);
  if (pattern.type === "RestElement") return pathTo(pattern.argument, name, path);
  const parts =
    pattern.type === "ObjectPattern"
      ? pattern.properties.map((property) =>
          property.type === "RestElement" ? [null, property.argument] : [keyName(property), property.value]
        )
      : pattern.type === "ArrayPattern"
        ? pattern.elements.map((element, index) => [index, element])
        : [];
  for (const [key, child] of parts) {
    const found = pathTo(child, name, key === null ? path : [...path, key]);
    if (found) return found;
  }
  return null;
}

const statementsOf = (node) =>
  node.type === "Program" || node.type === "BlockStatement"
    ? node.body
    : node.type === "SwitchCase"
      ? node.consequent
      : [];

/** @description The nearest declaration of `name` seen from a node with these ancestors. */
function binding(name, ancestors) {
  for (let at = ancestors.length - 1; at >= 0; at -= 1) {
    const scope = ancestors[at];
    const outer = ancestors.slice(0, at + 1);
    if (isFunction(scope))
      for (const [index, param] of scope.params.entries()) {
        const path = pathTo(param, name);
        if (path) return { kind: "param", fn: scope, index, path, ancestors: ancestors.slice(0, at) };
      }
    if (scope.type === "ForOfStatement" && scope.left.type === "VariableDeclaration") {
      const path = pathTo(scope.left.declarations[0].id, name);
      if (path) return { kind: "item", of: scope.right, path, ancestors: ancestors.slice(0, at) };
    }
    for (let statement of statementsOf(scope)) {
      if (statement.type === "ExportNamedDeclaration" && statement.declaration) statement = statement.declaration;
      if (statement.type === "FunctionDeclaration" && statement.id.name === name)
        return { kind: "value", node: statement, path: [], ancestors: outer };
      if (statement.type === "ImportDeclaration") {
        const specifier = statement.specifiers.find((item) => item.local.name === name);
        if (specifier) return { kind: "import", from: statement.source.value, name: specifier.imported?.name };
      }
      if (statement.type !== "VariableDeclaration") continue;
      for (const declarator of statement.declarations) {
        const path = pathTo(declarator.id, name);
        if (path) return { kind: "value", node: declarator.init, path, ancestors: outer };
      }
    }
  }
  return null;
}

/** @description The values a node can take, each with the conditions it depends on. Throws `Unresolved` when the
 * value comes from data the source does not spell out. */
function values(node, ancestors, context, depth = 0) {
  if (!node || depth > 12) throw new Unresolved();
  const again = (next, nextAncestors = ancestors, nextContext = context) =>
    values(next, nextAncestors, nextContext, depth + 1);
  const here = [{ node, ancestors, context, when: {} }];
  if (["Literal", "TemplateLiteral", "ObjectExpression", "ArrayExpression"].includes(node.type)) return here;
  if (isFunction(node)) return here;
  if (node.type === "ChainExpression") return again(node.expression);
  if (node.type === "ConditionalExpression") {
    const test = context.source.slice(node.test.start, node.test.end);
    return [node.consequent, node.alternate].flatMap((branch, index) =>
      again(branch).map((value) => ({ ...value, when: { ...value.when, [test]: index } }))
    );
  }
  if (node.type === "LogicalExpression") return [...again(node.left), ...again(node.right)];
  if (node.type === "Identifier") {
    const found = binding(node.name, [...ancestors]);
    if (found?.kind === "import") {
      const other = context.load(found.from);
      return again({ type: "Identifier", name: found.name }, [other.ast], other);
    }
    if (found?.kind === "item") return dig(items(again(found.of, found.ancestors), depth), found.path, depth);
    if (found?.kind === "value") return dig(again(found.node, found.ancestors), found.path, depth);
    if (found?.kind === "param") {
      const call = found.ancestors.at(-1);
      if (call?.type === "CallExpression" && ITERATORS.has(call.callee.property?.name) && found.index === 0)
        return dig(items(again(call.callee.object, found.ancestors.slice(0, -1)), depth), found.path, depth);
    }
    throw new Unresolved();
  }
  if (node.type === "MemberExpression") {
    const key = node.computed ? (node.property.type === "Literal" ? node.property.value : null) : node.property.name;
    return dig(again(node.object), [key], depth);
  }
  if (node.type === "CallExpression") {
    const { callee } = node;
    const method = callee.property?.name;
    if (callee.object?.name === "Object" && method === "freeze") return again(node.arguments[0]);
    if (callee.object?.name === "Object" && (method === "values" || method === "entries"))
      return again(node.arguments[0]).map((value) => ({
        ...value,
        node: {
          type: "ArrayExpression",
          elements: value.node.properties.map((property) =>
            method === "values"
              ? property.value
              : {
                  type: "ArrayExpression",
                  elements: [{ type: "Literal", value: keyName(property) }, property.value]
                }
          )
        }
      }));
    if (SAME_ITEMS.has(method)) return again(callee.object);
    return again(callee).flatMap((target) => {
      if (!isFunction(target.node)) throw new Unresolved();
      return returns(target.node).flatMap(([result, inside]) =>
        again(result, [...target.ancestors, target.node, ...inside], target.context).map((value) => ({
          ...value,
          when: { ...target.when, ...value.when }
        }))
      );
    });
  }
  throw new Unresolved();
}

function returns(fn) {
  if (fn.body.type !== "BlockStatement") return [[fn.body, []]];
  const found = [];
  walk(fn.body, (node, ancestors) => {
    if (node.type === "ReturnStatement" && node.argument && !ancestors.some(isFunction))
      found.push([node.argument, ancestors]);
  });
  return found;
}

function items(arrays, depth) {
  return arrays.flatMap((array) => {
    if (array.node.type !== "ArrayExpression") throw new Unresolved();
    return array.node.elements
      .filter(Boolean)
      .flatMap((element) =>
        element.type === "SpreadElement"
          ? items(values(element.argument, array.ancestors, array.context, depth + 1), depth + 1)
          : values(element, array.ancestors, array.context, depth + 1)
      );
  });
}

function dig(found, path, depth) {
  let current = found;
  for (const key of path) {
    current = current.flatMap((value) => {
      const { node, ancestors, context, when } = value;
      const keep = (child) =>
        values(child, ancestors, context, depth + 1).map((item) => ({ ...item, when: { ...when, ...item.when } }));
      if (node.type === "ArrayExpression") {
        if (typeof key === "number") return keep(node.elements[key]);
        if (key === null) return items([value], depth);
      }
      if (node.type === "Literal" && node.value === null) return [];
      if (node.type !== "ObjectExpression") throw new Unresolved();
      if (key === null)
        return node.properties.flatMap((property, index) =>
          property.type === "Property"
            ? keep(property.value).map((item) => ({
                ...item,
                when: { ...item.when, [`${context.file}:${node.start}`]: index }
              }))
            : []
        );
      const property = node.properties.find((item) => item.type === "Property" && keyName(item) === key);
      return property ? keep(property.value) : [];
    });
  }
  return current;
}

const templateText = (parts) => parts.map((part) => part.value.raw).join("${x}");

/** @description The titles an expression can produce, as source text with `${x}` where a value is filled in. */
function titles(node, ancestors, context) {
  return values(node, ancestors, context).flatMap((value) => {
    const { node: found, when } = value;
    if (found.type === "Literal") return typeof found.value === "string" ? [{ text: found.value, when }] : [];
    if (found.type !== "TemplateLiteral") throw new Unresolved();
    if (found.quasis[0].value.raw === "" && found.expressions.length) {
      try {
        const rest = templateText(found.quasis.slice(1));
        return titles(found.expressions[0], value.ancestors, value.context).map((head) => ({
          text: `${head.text}${rest}`,
          when: { ...when, ...head.when }
        }));
      } catch (error) {
        if (!(error instanceof Unresolved)) throw error;
      }
    }
    const text = templateText(found.quasis);
    if (!/[a-z]{3}/i.test(text.replace(/\$\{x\}/g, ""))) throw new Unresolved();
    return [{ text, when }];
  });
}

const words = (node, ancestors, context) =>
  values(node, ancestors, context).flatMap((value) =>
    value.node.type === "Literal" ? [{ text: value.node.value, when: value.when }] : []
  );

const property = (object, name) =>
  object.properties.find((item) => item.type === "Property" && keyName(item) === name)?.value;

const titleOf = (object) => ({
  type: "MemberExpression",
  object,
  property: { type: "Identifier", name: "title" },
  start: object.start,
  end: object.end
});

/** @description The parameter a builder's title or severity is taken from, or null when the node is not one. */
function fromParam(node, ancestors) {
  const expression = node?.type === "TemplateLiteral" && !node.quasis[0].value.raw ? node.expressions[0] : node;
  const name =
    expression?.type === "Identifier"
      ? expression.name
      : expression?.type === "MemberExpression" && expression.computed && expression.property.type === "Identifier"
        ? expression.property.name
        : "";
  if (!name) return null;
  const found = binding(name, ancestors);
  if (found?.kind !== "param" || found.path.length) return null;
  const call = found.ancestors.at(-1);
  if (call?.type === "CallExpression" && ITERATORS.has(call.callee.property?.name)) return null;
  return { fn: found.fn, index: found.index, table: expression.type === "MemberExpression" ? expression.object : null };
}

const functionName = (fn, ancestors) =>
  fn.id?.name || (ancestors.at(-1)?.type === "VariableDeclarator" ? ancestors.at(-1).id.name : "");

/** @description Every finding a set of rule sources can build: an object with a `title` and a `severity`, or a call
 * to a function that builds one from its arguments. A title or severity the source does not spell out is returned
 * in `unresolved`, so a new way of building a finding cannot drop out unnoticed.
 * @param {Map<string, string>} sources file name to source */
export function findingSites(sources) {
  const contexts = new Map();
  const load = (file) => {
    if (!contexts.has(file)) {
      const source = sources.get(file);
      if (source === undefined) throw new Unresolved();
      const resolve = (from) => new URL(from, `file:///${file}`).pathname.slice(1);
      contexts.set(file, {
        file,
        source,
        ast: acorn.parse(source, { ecmaVersion: "latest", sourceType: "module" }),
        resolve,
        load: (from) => load(resolve(from))
      });
    }
    return contexts.get(file);
  };
  const builders = new Map();
  const found = [];
  const unresolved = [];
  const source = (context, node) => context.source.slice(node.start, node.end).replace(/\s+/g, " ");

  function site(context, titleNode, severityNode, ancestors) {
    let severities;
    try {
      severities = words(severityNode, ancestors, context);
      if (severities.length && !severities.some((item) => LISTED.has(item.text))) return;
    } catch (error) {
      if (!(error instanceof Unresolved)) throw error;
    }
    let names;
    try {
      names = titles(titleNode, ancestors, context);
    } catch (error) {
      if (!(error instanceof Unresolved)) throw error;
      unresolved.push({ file: context.file, title: source(context, titleNode) });
      return;
    }
    if (!severities) {
      unresolved.push({ file: context.file, title: source(context, titleNode), severity: true });
      return;
    }
    for (const name of names)
      for (const severity of severities) {
        const agree = Object.entries(name.when).every(([test, branch]) => (severity.when[test] ?? branch) === branch);
        if (agree && LISTED.has(severity.text))
          found.push({ file: context.file, title: name.text, severity: severity.text });
      }
  }

  /** @description Registers the named function a parameter belongs to as a builder. */
  function register(context, named, severityNode, inside) {
    const owner = inside.lastIndexOf(named.fn);
    const name = functionName(named.fn, inside.slice(0, owner));
    const key = `${context.file}:${name}`;
    if (!name || builders.has(key)) return Boolean(name);
    const graded = fromParam(severityNode, inside);
    builders.set(key, {
      name,
      title: named.index,
      severity: graded?.fn === named.fn ? graded.index : null,
      fixed: severityNode,
      table: named.table,
      context,
      inside
    });
    return true;
  }

  function builderFor(context, name, ancestors) {
    const declared = binding(name, ancestors);
    if (declared?.kind === "import") return builders.get(`${context.resolve(declared.from)}:${declared.name}`);
    if (declared?.kind === "param")
      return name === "issue" ? [...builders.values()].find((builder) => builder.name === name) : undefined;
    return builders.get(`${context.file}:${name}`);
  }

  function visit(context, node, ancestors) {
    const inside = [...ancestors, node];
    if (node.type === "ObjectExpression") {
      const spread = node.properties.find((item) => item.type === "SpreadElement");
      const severity = property(node, "severity");
      const title = property(node, "title") || (severity && spread && titleOf(spread.argument));
      if (!title || !severity || isFunction(title)) return;
      const named = fromParam(title, inside);
      if (!named) site(context, title, severity, inside);
      else if (!register(context, named, severity, inside))
        unresolved.push({ file: context.file, title: source(context, title) });
      return;
    }
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier") return;
    const builder = builderFor(context, node.callee.name, [...ancestors]);
    if (!builder) {
      const [first, second] = node.arguments;
      if (second && node.arguments.length > 3 && isSeverity(first, ancestors, context))
        unresolved.push({ file: context.file, title: source(context, node).slice(0, 120) });
      return;
    }
    const argument = node.arguments[builder.title];
    if (!argument) return;
    const severity = builder.severity === null ? builder.fixed : node.arguments[builder.severity];
    const named = fromParam(argument, [...ancestors]);
    if (named) {
      if (!register(context, named, severity, inside))
        unresolved.push({ file: context.file, title: source(context, argument) });
      return;
    }
    if (!builder.table) return site(context, argument, severity, ancestors);
    const entry = { type: "MemberExpression", object: builder.table, property: argument, computed: true };
    for (const name of titles(entry, builder.inside, builder.context))
      site(context, { type: "Literal", value: name.text }, severity, ancestors);
  }

  let known = -1;
  while (known !== builders.size) {
    known = builders.size;
    found.length = 0;
    unresolved.length = 0;
    for (const file of sources.keys()) {
      const context = load(file);
      walk(context.ast, (node, ancestors) => visit(context, node, ancestors));
    }
  }

  function isSeverity(node, ancestors, context) {
    try {
      const found = words(node, ancestors, context);
      return found.length > 0 && found.every((item) => LISTED.has(item.text));
    } catch (error) {
      if (!(error instanceof Unresolved)) throw error;
      return false;
    }
  }

  return { found, unresolved };
}
