import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);

export function mcpToolFiles() {
  const parts = readdirSync(new URL("worker/routes/mcp/", root))
    .filter((name) => name.endsWith(".js"))
    .sort()
    .map((name) => `worker/routes/mcp/${name}`);
  return ["worker/routes/mcp.js", ...parts];
}

export function mcpToolSource() {
  return mcpToolFiles()
    .map((file) => readFileSync(new URL(file, root), "utf8"))
    .join("\n");
}
