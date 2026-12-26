import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { cloudflareApi, dumpRowCounts, newestBackup, runRestoreDrill } from "../server/restore-drill.mjs";

const NOW = new Date("2026-12-25T12:00:00Z");
const DUMP = Buffer.from("CREATE TABLE fix_requests (id TEXT);\nINSERT INTO fix_requests VALUES ('a');\n");

function fakeApi({
  backups = [{ key: "d1/backup-2026-12-25.sql", last_modified: "2026-12-25T00:05:00Z" }],
  quickCheck = "ok",
  restoredMigrations = 290,
  liveMigrations = 291,
  orders = 21,
  importError = "",
  badUpload = false,
  restoredRows = 1
} = {}) {
  const calls = [];
  const api = {
    async listBackups(bucket) {
      calls.push(["list", bucket]);
      return backups;
    },
    async downloadBackup(bucket, key) {
      calls.push(["download", key]);
      return DUMP;
    },
    async createDatabase(name) {
      calls.push(["create", name]);
      return "scratch-id";
    },
    async deleteDatabase(id) {
      calls.push(["delete", id]);
    },
    async query(id, sql) {
      calls.push(["query", id, sql]);
      if (sql.startsWith("PRAGMA")) return [{ quick_check: quickCheck }];
      if (sql.startsWith("SELECT (SELECT")) return [{ fix_requests: restoredRows }];
      if (sql.includes("d1_migrations")) return [{ n: id === "live-id" ? liveMigrations : restoredMigrations }];
      if (sql.includes("fix_requests")) return [{ n: orders }];
      return [];
    },
    async importStep(id, payload) {
      calls.push(["import", id, payload.action]);
      if (payload.action === "init") return { upload_url: "https://upload.example/x", filename: "f.sql" };
      if (payload.action === "ingest") return { at_bookmark: "b1" };
      return importError ? { error: importError } : { success: true };
    },
    async upload() {
      return badUpload ? "wrong" : createHash("md5").update(DUMP).digest("hex");
    }
  };
  return { api, calls };
}

const drill = (api, extra = {}) =>
  runRestoreDrill({
    api,
    bucket: "backups",
    liveDatabaseId: "live-id",
    now: NOW,
    runId: "7",
    wait: async () => {},
    ...extra
  });

test("a fresh backup restores into a new database, passes its checks, and the database is deleted", async () => {
  const { api, calls } = fakeApi();
  const result = await drill(api);
  assert.equal(result.ok, true, result.steps.join("\n"));
  assert.deepEqual(
    calls.find((call) => call[0] === "create"),
    ["create", "seofixkit-restore-drill-7"]
  );
  assert.deepEqual(calls.at(-1), ["delete", "scratch-id"]);
  assert.match(result.steps.join("\n"), /290 of 291 migrations\nall 1 tables hold as many rows as the backup/);
});

test("the drill writes nothing to production and only counts its migrations", async () => {
  const { api, calls } = fakeApi();
  await drill(api);
  const live = calls.filter((call) => call.includes("live-id"));
  assert.deepEqual(live, [["query", "live-id", "SELECT COUNT(*) AS n FROM d1_migrations"]]);
});

test("no backup at all fails without creating a database", async () => {
  const { api, calls } = fakeApi({ backups: [] });
  const result = await drill(api);
  assert.equal(result.ok, false);
  assert.match(result.steps.at(-1), /no backup under r2:\/\/backups\/d1\//);
  assert.equal(
    calls.some((call) => call[0] === "create"),
    false
  );
});

test("a backup older than the limit fails because the daily backup has stopped", async () => {
  const { api } = fakeApi({ backups: [{ key: "d1/old.sql", last_modified: "2026-10-18T00:00:00Z" }] });
  const result = await drill(api);
  assert.equal(result.ok, false);
  assert.match(result.steps.join("\n"), /daily backup isn't running/);
});

test("a corrupt restore fails and the drill database is still deleted", async () => {
  const { api, calls } = fakeApi({ quickCheck: "row 3 missing from index" });
  const result = await drill(api);
  assert.equal(result.ok, false);
  assert.match(result.steps.join("\n"), /quick_check: row 3 missing/);
  assert.deepEqual(calls.at(-1), ["delete", "scratch-id"]);
  assert.equal(result.steps.at(-1), "deleted the drill database");
});

test("a restore far behind production's migrations fails", async () => {
  const { api } = fakeApi({ restoredMigrations: 250 });
  const result = await drill(api);
  assert.equal(result.ok, false);
  assert.match(result.steps.join("\n"), /41 migrations behind production/);
});

test("a restore with no orders fails", async () => {
  const { api } = fakeApi({ orders: 0 });
  assert.equal((await drill(api)).ok, false);
});

test("an upload whose checksum doesn't match stops the import and deletes the drill database", async () => {
  const { api, calls } = fakeApi({ badUpload: true });
  await assert.rejects(drill(api), /checksum doesn't match/);
  assert.deepEqual(calls.at(-1), ["delete", "scratch-id"]);
});

test("an import error from Cloudflare fails the drill", async () => {
  const { api, calls } = fakeApi({ importError: "syntax error near line 4" });
  await assert.rejects(drill(api), /import: syntax error near line 4/);
  assert.deepEqual(calls.at(-1), ["delete", "scratch-id"]);
});

test("the newest SQL dump is picked and other objects are ignored", () => {
  const picked = newestBackup([
    { key: "d1/a.sql", last_modified: "2026-12-23T00:00:00Z" },
    { key: "d1/c.sql.tmp", last_modified: "2026-12-26T00:00:00Z" },
    { key: "d1/b.sql", last_modified: "2026-12-24T00:00:00Z" },
    { key: "reports/x.sql", last_modified: "2026-12-27T00:00:00Z" }
  ]);
  assert.equal(picked.key, "d1/b.sql");
});

test("Cloudflare API errors name the call and the reason, and every page of backups is read", async () => {
  const seen = [];
  const pages = [
    { success: true, result: [{ key: "d1/a.sql" }], result_info: { is_truncated: true, cursor: "next" } },
    { success: true, result: [{ key: "d1/b.sql" }], result_info: { is_truncated: false } }
  ];
  const fetcher = async (url) => {
    seen.push(String(url));
    if (String(url).includes("/d1/database")) {
      return new Response(JSON.stringify({ success: false, errors: [{ message: "Authentication error" }] }), {
        status: 403
      });
    }
    return new Response(JSON.stringify(pages.shift()));
  };
  const api = cloudflareApi({ accountId: "acct", token: "t", fetcher });
  assert.deepEqual(
    (await api.listBackups("backups")).map((object) => object.key),
    ["d1/a.sql", "d1/b.sql"]
  );
  assert.match(seen[1], /cursor=next/);
  await assert.rejects(api.createDatabase("x"), /POST \/d1\/database: Authentication error/);
});

test("a restore that lost rows fails and names the table", async () => {
  const { api, calls } = fakeApi({ restoredRows: 0 });
  const result = await drill(api);
  assert.equal(result.ok, false);
  assert.match(result.steps.join("\n"), /differ from the backup in: fix_requests/);
  assert.deepEqual(calls.at(-1), ["delete", "scratch-id"]);
});

test("rows are counted from the dump's statements, not from text inside a row or a comment", () => {
  const counts = dumpRowCounts(
    [
      "PRAGMA defer_foreign_keys=TRUE;",
      "CREATE TABLE notes (body TEXT -- don't; count\n);",
      'CREATE TABLE IF NOT EXISTS "empty" (id TEXT);',
      "INSERT INTO \"notes\" VALUES('it''s;\nINSERT INTO notes VALUES(1);');",
      "-- INSERT INTO notes VALUES('commented');",
      "INSERT INTO notes VALUES('two');",
      "DELETE FROM sqlite_sequence;",
      "INSERT INTO \"sqlite_sequence\" VALUES('notes',2)"
    ].join("\n")
  );
  assert.deepEqual(
    [...counts],
    [
      ["notes", 2],
      ["empty", 0]
    ]
  );
});
