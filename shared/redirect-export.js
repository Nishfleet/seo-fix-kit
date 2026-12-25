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
const apachePattern = (path) => {
  const pattern = `^${regexEscape(decodedPath(path).replace(/^\//, ""))}$`;
  return /[\s"]/.test(pattern) ? `"${pattern.replace(/"/g, '\\"')}"` : pattern;
};
/** @param {string} url */
const apacheTarget = (url) => url.replace(/[%$]/g, "\\$&");

/** @typedef {{ from: string, to?: string, fromUrl?: string, toUrl?: string, confidence?: string, reason?: string, clicks?: number, backlinks?: number }} RedirectRow */

/** @param {{ rows?: RedirectRow[], sameSite?: boolean }} [map] @param {string} [format] @returns {string} */
export function redirectExport(map = {}, format = "csv") {
  const rows = (map.rows || []).filter((row) => row.to && row.to !== row.from);
  /** @param {RedirectRow} row */
  const target = (row) => (map.sameSite ? row.to : row.toUrl || row.to);
  if (format === "nginx") {
    return rows
      .map((row) =>
        row.from.includes("?")
          ? `# ${row.from} has a query string; nginx matches it with $request_uri\nif ($request_uri = "${row.from}") { return 301 ${target(row)}; }`
          : `location = ${nginxLocation(row.from)} { return 301 ${target(row)}; }`
      )
      .join("\n");
  }
  if (format === "apache") {
    return [
      "RewriteEngine On",
      ...rows.map((row) => {
        const [path, query] = row.from.split("?");
        const condition = query ? `RewriteCond %{QUERY_STRING} ^${regexEscape(query)}$\n` : "";
        const to = target(row) || "";
        const flags = to.includes("%") ? "R=301,L,NE" : "R=301,L";
        return `${condition}RewriteRule ${apachePattern(path)} ${apacheTarget(to)}${query ? "?" : ""} [${flags}]`;
      })
    ].join("\n");
  }
  if (format === "shopify")
    return ["Redirect from,Redirect to", ...rows.map((row) => [row.from, target(row)].map(quoteCsv).join(","))].join(
      "\n"
    );
  if (format === "vercel")
    return JSON.stringify(
      {
        redirects: rows
          .filter((row) => !row.from.includes("?"))
          .map((row) => ({
            source: routePattern(row.from),
            destination: target(row),
            permanent: true
          }))
      },
      null,
      2
    );
  if (format === "next")
    return [
      "// next.config.js",
      "module.exports = {",
      "  async redirects() {",
      "    return [",
      ...rows
        .filter((row) => !row.from.includes("?"))
        .map(
          (row) =>
            `      { source: ${JSON.stringify(routePattern(row.from))}, destination: ${JSON.stringify(target(row))}, permanent: true },`
        ),
      "    ];",
      "  }",
      "};"
    ].join("\n");
  if (format === "netlify") return rows.map((row) => `${row.from} ${target(row)} 301`).join("\n");
  if (format === "cloudflare") {
    return [
      "source_url,target_url,status_code",
      ...rows.map((row) => [row.fromUrl, row.toUrl, 301].map(quoteCsv).join(","))
    ].join("\n");
  }
  return [
    "old_url,new_url,confidence,reason,clicks,backlinks",
    ...(map.rows || []).map((row) =>
      [row.fromUrl, row.toUrl, row.confidence, row.reason, row.clicks || 0, row.backlinks || 0].map(quoteCsv).join(",")
    )
  ].join("\n");
}
