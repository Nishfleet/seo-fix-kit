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

const TOOL_START = /(?:registerTool|[a-z]+Tool)\(\s*"([a-z]+_[a-z_]+)"/g;

export function mcpToolBlocks() {
  return mcpToolFiles().flatMap((file) => {
    const source = readFileSync(new URL(file, root), "utf8");
    const starts = [...source.matchAll(TOOL_START)];
    return starts.map((match, index) => ({
      name: match[1],
      file,
      body: source.slice(match.index, starts[index + 1]?.index ?? source.length)
    }));
  });
}
