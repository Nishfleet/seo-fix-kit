/** @param {unknown} value */
const quoteCsv = (value) => (/[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
/** @param {string} value */
const regexEscape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {string} path */
const routePattern = (path) => path.replace(/[\\()[\]{}:*+?!]/g, "\\$&");

/** @param {string} path */
const decodedPath = (path) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};
/** @param {string} path */
const nginxLocation = (path) => {
  const plain = decodedPath(path);
  return /[\s"'{};]/.test(plain) ? `"${plain.replace(/(["\\])/g, "\\$1")}"` : plain;
};
/** @param {string} path */
const apachePattern = (path) =>
  `^${regexEscape(decodedPath(path).replace(/^\//, "")).replace(/[\s"]/g, (char) => `\\x{${char.codePointAt(0)?.toString(16)}}`)}$`;
/** @param {string} value */
const nginxString = (value) => `"${value.replace(/(["\\])/g, "\\$1")}"`;
/** @param {string} url */
const nginxTarget = (url) => {
  const literal = url.replaceAll("$", "%24");
  return /[\s"'{};\\]/.test(literal) ? nginxString(literal) : literal;
};
/** @param {string} from */
const nginxQueryTest = (from) =>
  from.includes("$") ? `~ ${nginxString(`^${regexEscape(from)}$`)}` : `= ${nginxString(from)}`;
/** @param {string} url */
const destinationPattern = (url) => {
  const [, origin = "", path, rest] = /** @type {RegExpExecArray} */ (
    /^([a-z]+:\/\/[^/?#]*)?([^?#]*)(.*)$/is.exec(url)
  );
  return `${origin}${routePattern(path)}${rest}`;
};
/** @param {string} from */
const hasQuery = (from) => from.includes("?");
/** @param {string} from */
const splitQuery = (from) => {
  const at = from.indexOf("?");
  return at < 0 ? [from, ""] : [from.slice(0, at), from.slice(at + 1)];
};
/** @param {string} from */
const routeMatch = (from) => {
  const [path, query] = splitQuery(from);
  const has = [...new URLSearchParams(query)].map(([key, value]) => ({
    type: "query",
    key,
    value: regexEscape(value)
  }));
  if (hasQuery(from) && (!has.length || has.some((entry) => !entry.value))) return null;
  return { source: routePattern(path), ...(has.length ? { has } : {}) };
};
/** @param {string} from @param {string} to */
const netlifyRule = (from, to) => {
  const [path, query] = splitQuery(from);
  const pairs = query.split("&").filter(Boolean);
  if (hasQuery(from) && (!pairs.length || pairs.some((pair) => !/^[^=]+=./.test(pair))))
    return `# Not added: ${from} has a query value that _redirects cannot match`;
  return [path, ...pairs, to, 301].join(" ");
};
/** @param {string} url */
const apacheTarget = (url) => url.replace(/[\\%$]/g, "\\$&");

/** @typedef {{ from: string, to?: string, fromUrl?: string, toUrl?: string, confidence?: string, reason?: string, clicks?: number, backlinks?: number }} RedirectRow */

/** @param {{ rows?: RedirectRow[], sameSite?: boolean }} [map] @param {string} [format] @returns {string} */
export function redirectExport(map = {}, format = "csv") {
  const rows = (map.rows || []).filter((row) => row.to && row.to !== row.from);
  /** @param {RedirectRow} row */
  const target = (row) => (map.sameSite ? row.to : row.toUrl || row.to) || "";
  const queriesFirst = [...rows].sort((a, b) => Number(hasQuery(b.from)) - Number(hasQuery(a.from)));
  const routes = queriesFirst.flatMap((row) => {
    const match = routeMatch(row.from);
    return match ? [{ ...match, destination: destinationPattern(target(row)), permanent: true }] : [];
  });
  if (format === "nginx") {
    return rows
      .map((row) =>
        row.from.includes("?")
          ? `# ${row.from} has a query string; nginx matches it with $request_uri\nif ($request_uri ${nginxQueryTest(row.from)}) { return 301 ${nginxTarget(target(row))}; }`
          : `location = ${nginxLocation(row.from)} { return 301 ${nginxTarget(target(row))}; }`
      )
      .join("\n");
  }
  if (format === "apache") {
    return [
      "RewriteEngine On",
      ...queriesFirst.map((row) => {
        const [path, query] = splitQuery(row.from);
        const condition = query ? `RewriteCond %{QUERY_STRING} ^${regexEscape(query)}$\n` : "";
        const to = target(row);
        const flags = /[%#]/.test(to) ? "R=301,L,NE" : "R=301,L";
        return `${condition}RewriteRule ${apachePattern(path)} ${apacheTarget(to)}${query && !hasQuery(to) ? "?" : ""} [${flags}]`;
      })
    ].join("\n");
  }
  if (format === "shopify")
    return ["Redirect from,Redirect to", ...rows.map((row) => [row.from, target(row)].map(quoteCsv).join(","))].join(
      "\n"
    );
  if (format === "vercel") return JSON.stringify({ redirects: routes }, null, 2);
  if (format === "next")
    return [
      "// next.config.js",
      "module.exports = {",
      "  async redirects() {",
      "    return [",
      ...routes.map(
        ({ source, has, destination }) =>
          `      { source: ${JSON.stringify(source)}, ${has ? `has: ${JSON.stringify(has)}, ` : ""}destination: ${JSON.stringify(destination)}, permanent: true },`
      ),
      "    ];",
      "  }",
      "};"
    ].join("\n");
  if (format === "netlify") return queriesFirst.map((row) => netlifyRule(row.from, target(row))).join("\n");
  if (format === "cloudflare") {
    return rows
      .filter((row) => !hasQuery(row.from))
      .map((row) => [row.fromUrl, row.toUrl, 301].map(quoteCsv).join(","))
      .join("\n");
  }
  return [
    "old_url,new_url,confidence,reason,clicks,backlinks",
    ...(map.rows || []).map((row) =>
      [row.fromUrl, row.toUrl, row.confidence, row.reason, row.clicks || 0, row.backlinks || 0].map(quoteCsv).join(",")
    )
  ].join("\n");
}
