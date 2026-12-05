import test from "node:test";
import assert from "node:assert/strict";
import { imageDimensions } from "../shared/image-size.js";
import { storeMarkupFindings, smallProductImages } from "../shared/store-markup.js";
import { imageProbeTargets, readImageMetadata } from "../shared/vertical-rules.js";
import { connectionBrokenMessage, BROKEN_CONNECTIONS, runConnectionAlerts } from "../worker/lib/connection-alerts.js";
import { createTestD1 } from "./support/d1.mjs";
import { slackMessage } from "../worker/lib/slack.js";

const png = (w, h) => {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, w);
  new DataView(bytes.buffer).setUint32(20, h);
  return bytes;
};
const jpeg = (w, h) =>
  new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0,
    16,
    ...new Array(14).fill(0),
    0xff,
    0xc0,
    0,
    17,
    8,
    h >> 8,
    h & 255,
    w >> 8,
    w & 255,
    3,
    ...new Array(9).fill(0)
  ]);
const gif = (w, h) => new Uint8Array([...Buffer.from("GIF89a"), w & 255, w >> 8, h & 255, h >> 8, 0, 0, 0]);
const webp = (w, h) => {
  const bytes = new Uint8Array(30);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WEBPVP8X"), 8);
  const put24 = (at, value) => bytes.set([value & 255, (value >> 8) & 255, (value >> 16) & 255], at);
  put24(24, w - 1);
  put24(27, h - 1);
  return bytes;
};

test("image sizes are read from PNG, JPEG, GIF and WebP headers", () => {
  assert.deepEqual(imageDimensions(png(400, 300)), { format: "png", width: 400, height: 300 });
  assert.deepEqual(imageDimensions(jpeg(1600, 1200)), { format: "jpeg", width: 1600, height: 1200 });
  assert.deepEqual(imageDimensions(gif(120, 80)), { format: "gif", width: 120, height: 80 });
  assert.deepEqual(imageDimensions(webp(2000, 1500)), { format: "webp", width: 2000, height: 1500 });
  assert.equal(imageDimensions(new Uint8Array([1, 2, 3])), null);
  assert.equal(readImageMetadata(png(640, 480)).width, 640);
});

test("product images under 500 x 500 are flagged for Google Shopping, and only on stores", () => {
  const page = {
    url: "https://shop.example/p/mug",
    storeFacts: {
      products: [{ name: "Mug", image: "/img/mug.jpg", hasOffer: true }],
      groups: [],
      org: {}
    }
  };
  const targets = imageProbeTargets([page]);
  assert.deepEqual(
    targets.map((target) => [target.url, target.kind]),
    [["https://shop.example/img/mug.jpg", "product"]]
  );
  const probes = [{ ...targets[0], ok: true, meta: { width: 400, height: 400 } }];
  assert.equal(smallProductImages(probes).length, 1);
  assert.equal(smallProductImages([{ ...probes[0], meta: { width: 1500, height: 1500 } }]).length, 0);
  const before = storeMarkupFindings({ pages: [page], imageProbes: probes, now: Date.UTC(2026, 11, 5) });
  const flagged = before.find((item) => /500 x 500/.test(item.title));
  assert.equal(flagged.severity, "notice");
  assert.match(flagged.evidence, /400 x 400/);
  const after = storeMarkupFindings({ pages: [page], imageProbes: probes, now: Date.UTC(2027, 1, 1) });
  assert.equal(after.find((item) => /500 x 500/.test(item.title)).severity, "warning");
  const notStore = { ...page, storeFacts: { ...page.storeFacts, products: [{ name: "Mug", image: "/x.jpg" }] } };
  assert.ok(
    !storeMarkupFindings({ pages: [notStore], imageProbes: probes }).some((item) => /500 x 500/.test(item.title))
  );
});

test("a broken connection explains what stops and links to reconnect", () => {
  const message = connectionBrokenMessage(BROKEN_CONNECTIONS[0], "Google access was revoked or expired. Reconnect.", {
    appOrigin: "https://seofixkit.com",
    unsubscribeUrl: "https://seofixkit.com/email/unsubscribe/t"
  });
  assert.equal(message.subject, "Google disconnected from SEO Fix Kit");
  assert.match(message.text, /scheduled client reports/);
  assert.match(message.html, /Reconnect Google/);
  const slack = slackMessage("connection.broken", { connection: { service: "Bing Webmaster Tools" } });
  assert.match(JSON.stringify(slack), /Bing Webmaster Tools disconnected/);
});

test("a broken connection alerts a paying owner once per break", async () => {
  const db = createTestD1();
  const sent = [];
  const env = {
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  };
  const at = "2026-12-05T10:00:00.000Z";
  for (const owner of ["paid@example.com", "free@example.com"])
    db.insert("google_connections", {
      owner_email: owner,
      refresh_token_enc: "x",
      status: "needs_reconnect",
      last_error: "Google access was revoked or expired. Reconnect.",
      created_at: at,
      updated_at: at
    });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "paid@example.com",
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const first = await runConnectionAlerts(env, Date.parse("2026-12-05T11:00:00Z"));
  assert.deepEqual(first.map((row) => row.outcome).sort(), ["alerted", "skipped"]);
  assert.deepEqual(await runConnectionAlerts(env, Date.parse("2026-12-05T12:00:00Z")), []);
  await db
    .prepare("UPDATE google_connections SET updated_at = ? WHERE owner_email = ?")
    .bind("2026-12-06T09:00:00.000Z", "paid@example.com")
    .run();
  const again = await runConnectionAlerts(env, Date.parse("2026-12-06T10:00:00Z"));
  assert.deepEqual(again, [{ service: "Google", outcome: "alerted" }]);
});
