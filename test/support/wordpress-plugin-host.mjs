import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { WORDPRESS_PLUGIN_PHP } from "../../shared/fix-apply/wordpress-plugin.js";

export const hasPhp = spawnSync("php", ["-v"]).status === 0;
export const SITE = "https://acme.example";

/** @param {string} [seoPlugin] */
export function wordpressPluginHost(seoPlugin = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sfk-wp-"));
  const file = path.join(dir, "connector.php");
  fs.writeFileSync(file, WORDPRESS_PLUGIN_PHP.replace(/\nSEOFixKit_Connector::boot\(\);\s*$/, "\n"));
  const child = spawn(
    "php",
    ["-d", "display_errors=stderr", new URL("./wordpress-plugin-host.php", import.meta.url).pathname],
    { env: { ...process.env, SFK_PLUGIN_FILE: file, SFK_SEO_PLUGIN: seoPlugin } }
  );
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let errors = "";
  child.stderr.on("data", (chunk) => (errors += chunk));
  let queue = Promise.resolve();
  const send = (message) => {
    const answer = queue.then(async () => {
      child.stdin.write(`${JSON.stringify(message)}\n`);
      const { value } = await lines.next();
      if (errors || value === undefined) throw new Error(`PHP: ${errors || "stopped"}`);
      return JSON.parse(value);
    });
    queue = answer.catch(() => {});
    return answer;
  };
  return {
    load: (db) => send({ op: "load", db }),
    dump: () => send({ op: "dump" }),
    visit: async (uri) => (await send({ op: "visit", uri })).redirect,
    async request(url, init = {}) {
      const parsed = new URL(url);
      const query = {};
      for (const [key, value] of parsed.searchParams) {
        if (key.endsWith("[]")) (query[key.slice(0, -2)] ||= []).push(value);
        else query[key] = value;
      }
      const { status, body } = await send({
        op: "http",
        method: init.method || "GET",
        route: parsed.pathname.replace(/^\/wp-json\//, ""),
        query,
        body: init.body ? JSON.parse(init.body) : {}
      });
      return Response.json(body, { status });
    },
    close() {
      child.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}
