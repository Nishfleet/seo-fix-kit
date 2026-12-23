import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const OUTPUT = fileURLToPath(new URL("../test/fixtures/route-table.txt", import.meta.url));

const isMiddleware = (route) => route.handler.length >= 2;

function sampleSegment(segment) {
  if (segment === "*") return "x";
  if (!segment.startsWith(":")) return segment;
  const ext = segment.match(/\\\.([a-z0-9]+)\}$/i);
  return ext ? `ab12.${ext[1]}` : "p1";
}

export function probeFor(path) {
  return path.split("/").map(sampleSegment).join("/").replace(/\/\*$/, "/x");
}

const label = (route) => (route.method === "ALL" ? route.path : `${route.method} ${route.path}`);

export function routeTable(app) {
  const endpoints = new Map();
  for (const route of app.routes) {
    if (isMiddleware(route)) continue;
    const key = `${route.method} ${route.path}`;
    endpoints.set(key, (endpoints.get(key) || 0) + 1);
  }
  const lines = [...endpoints.keys()].sort().map((key) => {
    const [method, path] = key.split(" ");
    const [matches] = app.router.match(method === "ALL" ? "GET" : method, probeFor(path));
    const chain = matches.map(([[, route]]) => label(route));
    return `${key} <- ${chain.join(" > ")}`;
  });
  const duplicates = [...endpoints].filter(([, count]) => count > 1).map(([key]) => key);
  return { text: `${lines.join("\n")}\n`, duplicates };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { app } = await import("../worker/index.js");
  writeFileSync(OUTPUT, routeTable(app).text);
  console.log(`Wrote ${OUTPUT}`);
}
