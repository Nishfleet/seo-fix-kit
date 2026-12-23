/**
 * @description Drives one SEO Fix Kit feature from the command line against a fresh test server, and prints the
 * evidence: the response and every database row the call added, changed or removed.
 *
 *   node e2e/drive.mjs mcp tools
 *   node e2e/drive.mjs mcp <tool> '<json arguments>' [--email owner@example.com] [--read-only] [--seed-report]
 *
 * It starts e2e/server.mjs on a free port (so it never touches a server someone else is running), signs in by email
 * the way the app does, mints an API key through /api/developer/tokens, calls /mcp over JSON-RPC with that key, and
 * stops the server. It needs `npm run build` first, like every e2e run. Exits 1 when the tool call fails.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** @description A TCP port nothing is listening on right now. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = /** @type {net.AddressInfo} */ (probe.address());
      probe.close(() => resolve(port));
    });
  });
}

/** @description Starts the e2e test server on `port` and resolves once /api/health answers. @returns {Promise<{ origin: string, stop: () => void }>} */
export async function startTestServer(port) {
  const child = spawn(
    process.execPath,
    ["--import", "./test/cloudflare-workers-hooks.mjs", path.join(ROOT, "e2e/server.mjs")],
    {
      cwd: ROOT,
      env: { ...process.env, E2E_PORT: String(port) },
      stdio: ["ignore", "ignore", "pipe"]
    }
  );
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const origin = `http://127.0.0.1:${port}`;
  const stop = () => child.kill("SIGTERM");
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`the test server exited: ${stderr.trim().slice(-800)}`);
    const healthy = await fetch(`${origin}/api/health`)
      .then((response) => response.ok)
      .catch(() => false);
    if (healthy) return { origin, stop };
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  stop();
  throw new Error(`the test server did not answer /api/health within 30 s: ${stderr.trim().slice(-800)}`);
}

/** @description Signs `email` in through the email link, as the sign-in page does, and returns the session cookie header. */
export async function signIn(origin, email) {
  const requested = await fetch(`${origin}/api/access/request`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email, timeToSubmitMs: 4000 })
  });
  if (!requested.ok) throw new Error(`sign-in link request answered ${requested.status}: ${await requested.text()}`);
  const messages = await (await fetch(`${origin}/__e2e/emails?to=${encodeURIComponent(email)}`)).json();
  const token = String(messages.at(-1)?.text || "").match(/[?&]access=([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no sign-in email reached ${email}`);
  const verified = await fetch(`${origin}/api/access/verify`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ token })
  });
  if (!verified.ok) throw new Error(`sign-in link answered ${verified.status}: ${await verified.text()}`);
  const cookie = verified.headers
    .getSetCookie()
    .map((line) => line.split(";")[0])
    .join("; ");
  if (!cookie) throw new Error("signing in set no session cookie");
  return cookie;
}

/** @description Mints an API key for the signed-in owner, the way Alerts & API does. @returns {Promise<string>} the key */
export async function mintApiKey(origin, cookie, { readOnly = false } = {}) {
  const response = await fetch(`${origin}/api/developer/tokens`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin },
    body: JSON.stringify({ label: "drive.mjs", ...(readOnly ? { access: "read_only" } : {}) })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.tokenSecret)
    throw new Error(`minting an API key answered ${response.status}: ${JSON.stringify(body)}`);
  return body.tokenSecret;
}

/** @description One JSON-RPC call to /mcp with the API key. Reads both a JSON and an event-stream answer. */
export async function mcpCall(origin, apiKey, method, params = {}) {
  const response = await fetch(`${origin}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream"
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  const text = await response.text();
  const streamed = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  try {
    return { status: response.status, message: JSON.parse(streamed || text) };
  } catch {
    return { status: response.status, message: { raw: text.slice(0, 4000) } };
  }
}

/** @description Every table's rows on the test server. */
async function dumpDatabase(origin) {
  return (await fetch(`${origin}/__e2e/db/dump`)).json();
}

const SECRET_COLUMN = /hash|secret|encrypted|cipher|password|private_key/i;

/** @description The row with secret-looking columns (hashes, secrets, ciphertext) blanked, so output can be pasted into a PR. */
export function redactRow(row) {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [key, SECRET_COLUMN.test(key) && value ? "[redacted]" : value])
  );
}

/** @description Rows added, changed (same rowid, new values) and removed between two dumps, per table. Tables with no change are left out. */
export function databaseChanges(before, after) {
  const changes = {};
  for (const table of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const keyOf = (row) => (row.__rowid !== undefined ? `rowid:${row.__rowid}` : JSON.stringify(row));
    const old = new Map((before[table] || []).map((row) => [keyOf(row), redactRow(row)]));
    const now = new Map((after[table] || []).map((row) => [keyOf(row), redactRow(row)]));
    const added = [];
    const changed = [];
    const removed = [];
    for (const [key, row] of now) {
      if (!old.has(key)) added.push(row);
      else if (JSON.stringify(old.get(key)) !== JSON.stringify(row)) changed.push({ before: old.get(key), after: row });
    }
    for (const [key, row] of old) if (!now.has(key)) removed.push(row);
    if (added.length || changed.length || removed.length) changes[table] = { added, changed, removed };
  }
  return changes;
}

/** @description Reads `mcp <tool|tools> [json] [--email x] [--read-only] [--seed-report]`. */
export function parseArgs(argv) {
  const flags = { email: "", readOnly: false, seedReport: false };
  const rest = [];
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--email") flags.email = argv[(index += 1)] || "";
    else if (value === "--read-only") flags.readOnly = true;
    else if (value === "--seed-report") flags.seedReport = true;
    else rest.push(value);
  }
  const [feature, tool, json] = rest;
  if (feature !== "mcp" || !tool) {
    throw new Error(
      "usage: node e2e/drive.mjs mcp tools | mcp <tool> '<json arguments>' [--email x] [--read-only] [--seed-report]"
    );
  }
  let args = {};
  if (json) {
    try {
      args = JSON.parse(json);
    } catch {
      throw new Error(`the tool arguments are not JSON: ${json}`);
    }
  }
  return { feature, tool, args, ...flags };
}

/** @description Runs one drive and returns what it saw. The server is always stopped. */
export async function drive({ tool, args = {}, email = "", readOnly = false, seedReport = false }) {
  const owner = email || `drive-${randomBytes(4).toString("hex")}@example.com`;
  const { origin, stop } = await startTestServer(await freePort());
  try {
    const cookie = await signIn(origin, owner);
    let seeded = null;
    if (seedReport) {
      const response = await fetch(`${origin}/__e2e/reports`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ownerEmail: owner })
      });
      seeded = await response.json();
    }
    const apiKey = await mintApiKey(origin, cookie, { readOnly });
    const before = await dumpDatabase(origin);
    const call =
      tool === "tools"
        ? await mcpCall(origin, apiKey, "tools/list")
        : await mcpCall(origin, apiKey, "tools/call", { name: tool, arguments: args });
    const after = await dumpDatabase(origin);
    const result = call.message?.result;
    const ok = call.status === 200 && !call.message?.error && !result?.isError;
    return {
      ok,
      owner,
      origin,
      seeded,
      status: call.status,
      message: call.message,
      rows: databaseChanges(before, after)
    };
  } finally {
    stop();
  }
}

/** @description Prints a drive the way a person reads it: the call, the answer, then the rows. */
function report(run, { tool, args }) {
  const out = [];
  out.push(`owner   ${run.owner}`);
  out.push(`call    ${tool === "tools" ? "tools/list" : `tools/call ${tool} ${JSON.stringify(args)}`}`);
  out.push(`status  HTTP ${run.status}, ${run.ok ? "ok" : "FAILED"}`);
  if (run.seeded) out.push(`seeded  ${JSON.stringify(run.seeded)}`);
  out.push("", "answer");
  if (tool === "tools") {
    for (const listed of run.message?.result?.tools || []) out.push(`  ${listed.name}`);
  } else {
    const content = run.message?.result?.content;
    const texts = Array.isArray(content) ? content.filter((part) => part.type === "text").map((part) => part.text) : [];
    out.push(texts.length ? texts.join("\n") : JSON.stringify(run.message, null, 2));
  }
  out.push("", "database rows this call wrote");
  const tables = Object.entries(run.rows);
  if (!tables.length) out.push("  none");
  for (const [table, { added, changed, removed }] of tables) {
    out.push(`  ${table}: +${added.length} ~${changed.length} -${removed.length}`);
    for (const row of added) out.push(`    + ${JSON.stringify(row)}`);
    for (const { after } of changed) out.push(`    ~ ${JSON.stringify(after)}`);
    for (const row of removed) out.push(`    - ${JSON.stringify(row)}`);
  }
  return out.join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const run = await drive(options);
  console.log(report(run, options));
  if (!run.ok) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  await main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
