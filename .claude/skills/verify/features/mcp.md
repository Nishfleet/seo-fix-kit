# MCP server

An owner's AI assistant connects to `/mcp` with an API key and calls tools: list and start audits, read issues, preview and apply fixes. Each call goes through the same access checks, quotas and database writes as the app. Prove a tool with `e2e/drive.mjs`, which runs one call against a fresh test server and prints the answer and every database row it wrote.

## Sub-features

- `mcp-list` `tools/list` names every tool an API key can call.
- `mcp-call` a `tools/call` answers with the tool's result and records `mcp_call` in `product_events` and the call in `api_latency`.
- `mcp-read-only` a read-only key sees only the read tools. Calling a write tool with it answers JSON-RPC error -32602 `Tool <name> not found`.
- `mcp-auth` `/mcp` without a key answers 401 with the OAuth hint.

## How to get to it (user POV)

- Alerts & API in the app: create an API key, then add `https://seofixkit.com/mcp` with that key to an MCP client.

## Driving it with Playwright

The MCP server has no screen, so it is driven from the command line, not Playwright. `npm run build` first, like every e2e run.

- **List the tools.** `node e2e/drive.mjs mcp tools`. Expect `HTTP 200, ok` and the tool names.
- **Call a tool.** `node e2e/drive.mjs mcp <tool> '<json arguments>'`, for example `node e2e/drive.mjs mcp start_audit '{"url":"https://example.com"}'`. The output has the call, the answer text, then `database rows this call wrote`, one `+` (added), `~` (changed) or `-` (removed) line per row. The script exits 1 when the call fails or the tool answers `isError`.
- **Read-only key.** Add `--read-only` to mint a read-only key for the call.
- **With a report.** Add `--seed-report` to seed a report for the owner first (`POST /__e2e/reports`); its id is on the `seeded` line.
- **A fixed owner.** Add `--email owner@example.com`. By default each run signs in a new `drive-<random>@example.com`.

Each run starts its own test server on a free port, signs in through `/api/access/request`, the emailed link and `/api/access/verify`, mints the key through `POST /api/developer/tokens`, and stops the server at the end. Paste the output as the run proof in a PR.

## Gotchas

- Hashes, secrets and ciphertext in the printed rows show as `[redacted]`.
- The database starts empty each run, so a tool that needs a verified site or a finished audit answers with that error. The error and its `code` are the proof that the guard works. Seed what the tool needs first.
- The rows come from `GET /__e2e/db/dump`, which exists only on the test server.
- Bookkeeping rows (`api_latency`, `product_events`, `audit_usage`, `api_tokens.last_used_at`) change on every call. They are expected.
