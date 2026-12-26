export const LANGUAGES = [
  { id: "curl", label: "curl" },
  { id: "javascript", label: "JavaScript" },
  { id: "python", label: "Python" }
];

const KEY = "SEOFIXKIT_KEY";

const shellQuote = (text) => `'${text.replace(/'/g, `'\\''`)}'`;

const indentAfterFirst = (text, pad) => text.replace(/\n/g, `\n${pad}`);

const pythonValue = (value, depth = 0) => {
  const pad = "    ".repeat(depth + 1);
  const close = "    ".repeat(depth);
  if (value === null) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    return `[\n${value.map((item) => `${pad}${pythonValue(item, depth + 1)},`).join("\n")}\n${close}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value);
    if (!entries.length) return "{}";
    return `{\n${entries.map(([key, item]) => `${pad}${JSON.stringify(key)}: ${pythonValue(item, depth + 1)},`).join("\n")}\n${close}}`;
  }
  return JSON.stringify(value);
};

export const atSlashes = (code = "") => code.split(/(?<=\/)(?=[^/\s])/);

const curlSnippet = ({ method, url, body }) =>
  [
    `curl${method === "get" ? "" : ` -X ${method.toUpperCase()}`} "${url}" \\`,
    `  -H "Authorization: Bearer $${KEY}"${body === undefined ? "" : " \\"}`,
    ...(body === undefined
      ? []
      : [
          `  -H "content-type: application/json" \\`,
          `  -d ${shellQuote(indentAfterFirst(JSON.stringify(body, null, 2), "  "))}`
        ])
  ].join("\n");

const javascriptSnippet = ({ method, url, body, text }) => {
  const headers =
    body === undefined
      ? `  headers: { Authorization: \`Bearer \${process.env.${KEY}}\` }`
      : `  headers: {\n    Authorization: \`Bearer \${process.env.${KEY}}\`,\n    "content-type": "application/json"\n  },\n  body: JSON.stringify(${indentAfterFirst(JSON.stringify(body, null, 2), "  ")})`;
  return [
    `const response = await fetch("${url}", {`,
    ...(method === "get" ? [] : [`  method: "${method.toUpperCase()}",`]),
    headers,
    "});",
    `const data = await response.${text ? "text" : "json"}();`
  ].join("\n");
};

const pythonSnippet = ({ method, url, body, text }) =>
  [
    "import os",
    "import requests",
    "",
    `response = requests.${method}(`,
    `    "${url}",`,
    `    headers={"Authorization": f"Bearer {os.environ['${KEY}']}"},`,
    ...(body === undefined ? [] : [`    json=${pythonValue(body, 1)},`]),
    ")",
    "response.raise_for_status()",
    `data = response.${text ? "text" : "json()"}`
  ].join("\n");

const BUILDERS = { curl: curlSnippet, javascript: javascriptSnippet, python: pythonSnippet };

export function requestSnippet(language, request) {
  const build = BUILDERS[language];
  if (!build) throw new Error(`Unknown language: ${language}`);
  return build(request);
}

export function requestFromCurl(curl, { text = false } = {}) {
  const head = curl.match(/^curl(?: -X ([A-Z]+))? "([^"]+)"/);
  if (!head) return null;
  const data = curl.match(/\n {2}-d '((?:[^']|'\\'')*)'$/);
  const request = { method: (head[1] || "GET").toLowerCase(), url: head[2], text };
  if (data) request.body = JSON.parse(data[1].replace(/'\\''/g, "'"));
  return request;
}
