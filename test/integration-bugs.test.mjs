import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import fc from "fast-check";
import { readZipEntries } from "../shared/zip-read.js";
import { freshGitLabConfig, loadGitLabConfig, trackerSealContext } from "../worker/lib/gitlab.js";
import { sealJson } from "../worker/lib/secret-box.js";
import { recordedApply } from "../worker/routes/cms-fixes.js";
import { createTestD1 } from "./support/d1.mjs";

function zipOf(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, content, declaredSize = content.length } of entries) {
    const nameBytes = Buffer.from(name);
    const compressed = deflateRawSync(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(declaredSize, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(declaredSize, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, compressed);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + compressed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

test("a zip that lies about its size cannot inflate past the cap", async () => {
  const bomb = zipOf([{ name: "a.csv", content: Buffer.alloc(5_000_000), declaredSize: 10 }]);
  await assert.rejects(readZipEntries(bomb, { maxBytes: 1_000_000 }), /too large/);
});

test("honest zips read back exactly, and the total stays under the cap", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.record({ name: fc.stringMatching(/^[a-z]{1,8}\.txt$/), text: fc.string({ maxLength: 400 }) }), {
        minLength: 1,
        maxLength: 5
      }),
      fc.integer({ min: 0, max: 3000 }),
      async (files, maxBytes) => {
        const unique = [...new Map(files.map((file) => [file.name, file])).values()];
        const zip = zipOf(unique.map((file) => ({ name: file.name, content: Buffer.from(file.text) })));
        const total = unique.reduce((sum, file) => sum + Buffer.byteLength(file.text), 0);
        if (total > maxBytes) {
          await assert.rejects(readZipEntries(zip, { maxBytes }), /too large/);
          return;
        }
        const entries = await readZipEntries(zip, { maxBytes });
        for (const file of unique) assert.equal(Buffer.from(entries.get(file.name)).toString(), file.text);
      }
    ),
    { numRuns: 60 }
  );
});

test("two GitLab refreshes at once both succeed and nothing is marked broken", async () => {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
    GITLAB_CLIENT_ID: "id",
    GITLAB_CLIENT_SECRET: "secret"
  };
  const owner = "o@example.com";
  const config = {
    site: "gitlab.com",
    token: "old",
    refreshToken: "rt-1",
    expiresAt: Date.now() - 1000,
    project: "g/p"
  };
  db.insert("tracker_connections", {
    owner_email: owner,
    provider: "gitlab",
    config_sealed: await sealJson(env, config, trackerSealContext(owner, "gitlab")),
    label: "g/p",
    created_at: new Date().toISOString()
  });
  const used = new Set();
  let issued = 0;
  const fetcher = async (_url, init) => {
    const refreshToken = new URLSearchParams(init.body).get("refresh_token");
    if (used.has(refreshToken)) return Response.json({ error: "invalid_grant" }, { status: 400 });
    used.add(refreshToken);
    issued += 1;
    return Response.json({ access_token: `at-${issued}`, refresh_token: `rt-${issued + 1}`, expires_in: 7200 });
  };
  const request = new Request("https://seofixkit.com/api/x");
  const stored = await loadGitLabConfig(env, owner);
  const results = await Promise.allSettled([
    freshGitLabConfig(env, request, owner, stored, fetcher),
    freshGitLabConfig(env, request, owner, { ...stored }, fetcher)
  ]);
  assert.ok(
    results.every((result) => result.status === "fulfilled"),
    JSON.stringify(results.map((r) => r.reason?.message))
  );
  assert.equal(issued, 1);
  assert.equal(db.rows("SELECT 1 FROM broken_connections WHERE owner_email = ?", owner).length, 0);
});

test("a CMS change that half-applied and could not be restored stays undoable", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const store = { "/a": { title: "Old A" }, "/b": { title: "Old B" } };
  let down = false;
  const adapter = {
    label: "FakeCMS",
    resolve: async (_c, url) => ({ ok: true, target: { path: new URL(url).pathname, label: url } }),
    supportedKeys: () => ["title"],
    read: async (_c, target) => ({ ...store[target.path] }),
    write: async (_c, target, values) => {
      if (down || target.path === "/b") {
        down = true;
        throw new Error("HTTP 429 rate limited");
      }
      Object.assign(store[target.path], values);
    }
  };
  const connection = { id: "conn-1", provider: "wordpress", siteHost: "example.com", meta: {}, credentials: {} };
  const ops = [
    { pageUrl: "https://example.com/a", key: "title", value: "New A", issueIds: ["i1"] },
    { pageUrl: "https://example.com/b", key: "title", value: "New B", issueIds: ["i2"] }
  ];
  const { applicationId } = await recordedApply(env, {
    ownerEmail: "o@example.com",
    reportId: "r1",
    connection,
    adapter,
    ops
  });
  assert.equal(store["/a"].title, "New A");
  const [row] = db.rows("SELECT status FROM fix_applications WHERE id = ?", applicationId);
  assert.equal(row.status, "partially_applied");
});
