import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { compareBacklinkImports, compareKeywordImports } from "../shared/import-history.js";
import { importHistoryForAudit } from "../worker/lib/import-history.js";
import { persistBacklinkImportHistory } from "../worker/routes/audits/jobs.js";
import { createTestD1 } from "./support/d1.mjs";

test("backlink imports compare linking sites with the previous export", () => {
  const edge = (url) => ({ source_url: url, source_host: "" });
  const result = compareBacklinkImports(
    [edge("https://a.com/x"), edge("https://www.b.com/y"), edge("https://c.com/")],
    [edge("https://a.com/z"), edge("https://b.com/y"), edge("https://d.com/")],
    "2026-11-01T00:00:00.000Z"
  );
  assert.deepEqual(
    [result.newDomains, result.lostDomains, result.previousDomains, result.domains],
    [["d.com"], ["c.com"], 3, 3]
  );
  assert.equal(compareBacklinkImports([], [edge("https://a.com/")]), null);
});

test("backlink imports count a site once whether its stored host has www or not", () => {
  const edge = (url) => ({ source_url: url, source_host: new URL(url).hostname.toLowerCase() });
  const result = compareBacklinkImports(
    [edge("https://www.b.com/y"), edge("https://A.com/x")],
    [edge("https://b.com/y"), edge("https://www.b.com/z"), edge("https://a.com/x")],
    "2026-11-01T00:00:00.000Z"
  );
  assert.deepEqual([result.newDomains, result.lostDomains, result.previousDomains, result.domains], [[], [], 2, 2]);
});

test("keyword imports show new, gone, risen and fallen queries and the click change", () => {
  const row = (query, clicks, position) => ({ normalized_query: query, query, clicks, position });
  const result = compareKeywordImports(
    [row("crm", 10, 9), row("crm pricing", 5, 4), row("old term", 2, 20), row("crm", 3, 30)],
    [row("crm", 30, 3), row("crm pricing", 1, 12), row("new term", 4, 8)],
    "2026-11-01T00:00:00.000Z"
  );
  assert.deepEqual(result.improved, [{ query: "crm", from: 9, to: 3 }]);
  assert.deepEqual(result.declined, [{ query: "crm pricing", from: 4, to: 12 }]);
  assert.deepEqual([result.newQueries, result.lostQueries], [["new term"], ["old term"]]);
  assert.deepEqual([result.previousClicks, result.clicks], [17, 35]);
});

test("property: new plus kept equals the current sites, gone plus kept the previous", () => {
  const domains = fc.array(fc.constantFrom("a.com", "b.com", "c.com", "d.com", "e.com", "f.com"), { minLength: 1 });
  fc.assert(
    fc.property(domains, domains, (before, after) => {
      const edges = (list) => list.map((host) => ({ source_url: `https://${host}/p`, source_host: host }));
      const result = compareBacklinkImports(edges(before), edges(after));
      const kept = result.domains - result.newCount;
      assert.equal(result.previousDomains - result.lostCount, kept);
      assert.ok(kept >= 0);
    })
  );
});

test("an audit with imported rows reads the batch before it for the same site and owner only", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const batch = (table, id, owner, at, extra) =>
    db.insert(table, {
      id,
      owner_email: owner,
      target_host: "site.com",
      source: "audit-import",
      row_count: 1,
      imported_at: at,
      created_at: at,
      ...extra
    });
  const linkBatch = { live_count: 0, lost_count: 0, risky_count: 0 };
  batch("backlink_import_batches", "b1", "o@x.co", "2026-11-01T00:00:00.000Z", linkBatch);
  batch("backlink_import_batches", "b2", "o@x.co", "2026-12-01T00:00:00.000Z", linkBatch);
  batch("backlink_import_batches", "b3", "other@x.co", "2026-11-15T00:00:00.000Z", linkBatch);
  const edge = (id, batchId, host) =>
    db.insert("backlink_edges", {
      id,
      owner_email: "o@x.co",
      target_host: "site.com",
      import_batch_id: batchId,
      source_url: `https://${host}/`,
      source_host: host,
      target_url: "https://site.com/",
      status: "imported",
      source_status: 0,
      target_status: 0,
      live: 0,
      risky_signals_json: "[]",
      proof_json: "{}",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z"
    });
  edge("e1", "b1", "old.com");
  edge("e2", "b1", "kept.com");
  edge("e3", "b2", "kept.com");
  edge("e4", "b2", "fresh.com");
  edge("e5", "b3", "spy.com");
  const job = { owner_email: "o@x.co", target_url: "https://site.com/", created_at: "2026-12-01T00:00:00.000Z" };
  const history = await importHistoryForAudit(env, job, { backlinks: true, keywords: true });
  assert.deepEqual([history.backlinks.newDomains, history.backlinks.lostDomains], [["fresh.com"], ["old.com"]]);
  assert.equal(history.backlinks.previousImportedAt, "2026-11-01T00:00:00.000Z");
  assert.equal(history.keywords, undefined);
  assert.equal(await importHistoryForAudit(env, job, {}), null);
  assert.equal(
    await importHistoryForAudit(env, { ...job, created_at: "2026-11-02T00:00:00.000Z" }, { backlinks: true }),
    null
  );
});

test("a linking site in both imports is neither new nor lost, even when the link carries anchor text", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const access = { ownerEmail: "o@x.co" };
  const rows = (hosts) =>
    hosts.map((host) => ({ sourceUrl: `https://${host}/p`, targetUrl: "https://site.com/", anchorText: "seo audit" }));
  await persistBacklinkImportHistory(env, access, "https://site.com/", rows(["kept.com", "also.com", "old.com"]));
  await db.prepare("UPDATE backlink_import_batches SET imported_at = ?").bind("2026-11-01T00:00:00.000Z").run();
  await persistBacklinkImportHistory(env, access, "https://site.com/", rows(["kept.com", "also.com", "fresh.com"]));
  const job = { owner_email: "o@x.co", target_url: "https://site.com/", created_at: new Date().toISOString() };
  const { backlinks } = await importHistoryForAudit(env, job, { backlinks: true });
  assert.deepEqual(
    [backlinks.newDomains, backlinks.lostDomains, backlinks.previousDomains, backlinks.domains],
    [["fresh.com"], ["old.com"], 3, 3]
  );
});
