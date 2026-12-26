import assert from "node:assert/strict";
import test from "node:test";
import { applyFixes, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { hasPhp, SITE, wordpressPluginHost } from "./support/wordpress-plugin-host.mjs";

const needsPhp = { skip: hasPhp ? false : "php is not installed" };
const connection = {
  provider: "wordpress",
  siteHost: "acme.example",
  meta: { restRoot: `${SITE}/wp-json/` },
  credentials: { userLogin: "editor", appPassword: "secret" }
};
const PAGE = `${SITE}/about`;
const ROBOTS = `${SITE}/robots.txt`;

/** @param {number} seed */
function random(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, pick: (list) => list[Math.floor(next() * list.length)] };
}

const WORDS = [
  "Widgets",
  "Über uns",
  "価格表",
  "مرحبا",
  "crème brûlée",
  '"quoted"',
  "it's",
  "back\\slash",
  "C:\\new\\table",
  "&amp; &#8217;",
  "R&D",
  "100% sure",
  "%%date%%",
  "%%category%% %%sep%%",
  "50%fa",
  "a < b",
  "🚲",
  "$1 \\0"
];
const stored = (rng, breaks = false) =>
  Array.from({ length: 1 + Math.floor(rng.next() * 6) }, () => rng.pick(WORDS)).join(
    rng.pick(breaks ? [" ", "  ", "\n", " \r\n"] : [" ", "  ", " | "])
  );
const fresh = (rng, limit) => `${stored(rng)} ${rng.next() < 0.1 ? "long ".repeat(limit) : ""}`.slice(0, limit).trim();
const url = (rng) =>
  `${SITE}/${rng.pick(["a", "%C3%BCber", "x?p=1&q=%22", "deep/path/"])}${Math.floor(rng.next() * 99)}`;

const KEYS = {
  "": [
    "_seofixkit_title",
    "_seofixkit_description",
    "_seofixkit_canonical",
    "_seofixkit_og_title",
    "_seofixkit_og_description",
    "_seofixkit_og_image"
  ],
  yoast: [
    "_yoast_wpseo_title",
    "_yoast_wpseo_metadesc",
    "_yoast_wpseo_canonical",
    "_yoast_wpseo_opengraph-title",
    "_yoast_wpseo_opengraph-description",
    "_yoast_wpseo_opengraph-image"
  ],
  rankmath: [
    "rank_math_title",
    "rank_math_description",
    "rank_math_canonical_url",
    "rank_math_facebook_title",
    "rank_math_facebook_description",
    "rank_math_facebook_image"
  ],
  seopress: [
    "_seopress_titles_title",
    "_seopress_titles_desc",
    "_seopress_robots_canonical",
    "_seopress_social_fb_title",
    "_seopress_social_fb_desc",
    "_seopress_social_fb_img"
  ],
  tsf: [
    "_genesis_title",
    "_genesis_description",
    "_genesis_canonical_uri",
    "_open_graph_title",
    "_open_graph_description",
    "_social_image_url"
  ],
  aioseo: ["title", "description", "canonical_url", "og_title", "og_description", "og_image_custom_url"]
};
const FIELDS = ["title", "description", "canonical", "og:title", "og:description", "og:image"];
const ROBOTS_STATES = {
  "": [{ _seofixkit_robots: "noindex, follow" }],
  yoast: [{ "_yoast_wpseo_meta-robots-noindex": "1", "_yoast_wpseo_meta-robots-nofollow": "0" }],
  rankmath: [
    { rank_math_robots: ["index"] },
    { rank_math_robots: ["noindex", "noarchive"] },
    { rank_math_robots: ["index", "nofollow", "nosnippet"] },
    { rank_math_robots: ["noimageindex"] }
  ],
  seopress: [{ _seopress_robots_index: "yes" }, { _seopress_robots_follow: "yes" }],
  tsf: [{ _genesis_noindex: "1" }, { _genesis_nofollow: "1" }],
  aioseo: []
};

const image = (name) => `${SITE}/img/${name}.jpg`;
const IMAGE_ATTRS = ["", ' alt=""', ' alt="Old &amp; alt"', ' alt="Über 100%"'];

function site(rng, plugin) {
  const meta = {};
  const aioseo = {};
  FIELDS.forEach((field, index) => {
    if (rng.next() < 0.4) return;
    const value = field === "canonical" || field === "og:image" ? url(rng) : stored(rng, /description/.test(field));
    (plugin === "aioseo" ? aioseo : meta)[KEYS[plugin][index]] = value;
  });
  if (rng.next() < 0.5)
    meta._seofixkit_json_ld = rng.pick(['{"@type":"Thing","name":"Über","x":{}}', '[{"@type":"A","l":[]}]']);
  if (ROBOTS_STATES[plugin].length && rng.next() < 0.6) Object.assign(meta, rng.pick(ROBOTS_STATES[plugin]));
  const alts = [rng.pick(IMAGE_ATTRS), rng.pick(IMAGE_ATTRS)];
  const content = `<!-- wp:paragraph -->\n<p>We make steel widgets\\ for every workshop.</p>\n<!-- /wp:paragraph -->\n<img src="${image("team")}"${alts[0]}/>\n<img src="${image("team")}"${alts[1]}/>`;
  const db = {
    posts: {
      12: { type: "page", title: 'About "us"', url: PAGE, post_content: content },
      30: { type: "attachment", title: "Van", url: image("van"), post_content: "" }
    },
    meta: { 12: { ...meta } },
    options: {},
    aioseo: Object.keys(aioseo).length ? { 12: { post_id: 12, ...aioseo } } : {}
  };
  if (rng.next() < 0.5) db.meta[30] = { _wp_attachment_image_alt: stored(rng) };
  if (rng.next() < 0.5)
    db.options.seofixkit_redirects = {
      "/about": { to: `${SITE}/old`, code: rng.pick([301, 302]), source: "url-change", created: "2026-01-01" }
    };
  if (rng.next() < 0.5) db.options.seofixkit_robots_txt = "User-agent: *\nDisallow: /privé";
  if (rng.next() < 0.5) db.options.seofixkit_crawl_cleanup = ["feeds"];
  if (rng.next() < 0.5) db.options.seofixkit_indexnow_key = "abcdefgh12345678";
  if (rng.next() < 0.5) db.options.seofixkit_content_signal = "search=yes, ai-train=no";
  return db;
}

function ops(rng) {
  const op = (key, value, pageUrl = PAGE) => ({ pageUrl, key, value });
  const all = [
    op("title", fresh(rng, 300)),
    op("description", fresh(rng, 1000)),
    op("canonical", url(rng)),
    op("og:title", fresh(rng, 300)),
    op("og:description", fresh(rng, 1000)),
    op("og:image", url(rng)),
    op("jsonLd", JSON.stringify({ "@type": "Organization", name: stored(rng), empty: {}, list: [] })),
    op("robots", rng.pick(["noindex, follow", "index, nofollow", "noindex, nofollow"])),
    op(`alt:${image("team")}`, fresh(rng, 250)),
    op(`alt:${image("van")}`, fresh(rng, 250)),
    op("link:https://acme.example/widgets", "steel widgets"),
    op("redirect", `${SITE}/new-%C3%BC`),
    op("robotsTxt", `User-agent: *\nDisallow: /tmp\n# ${stored(rng)}`, ROBOTS),
    op("crawlCleanup", "replytocom, attachments", ROBOTS),
    op("indexNowKey", "0123456789abcdef", ROBOTS),
    op("contentSignal", "ai-train=no, search=yes", ROBOTS)
  ];
  return all.filter(() => rng.next() < 0.7);
}

function comparable(db) {
  const copy = structuredClone(db);
  for (const table of ["meta", "options", "aioseo"]) if (!Object.keys(copy[table]).length) copy[table] = {};
  for (const [id, meta] of Object.entries(copy.meta)) if (!Object.keys(meta).length) delete copy.meta[id];
  for (const row of Object.values(copy.aioseo))
    for (const [key, value] of Object.entries(row))
      if (value === null || key === "post_id" || (key.startsWith("robots_") && value !== false)) delete row[key];
  for (const post of Object.values(copy.posts))
    post.post_content = post.post_content.replace(/<img\b[^>]*>/g, (tag) => tag.replace(/\s+/g, " "));
  for (const [id, row] of Object.entries(copy.aioseo)) {
    delete row.robots_default;
    delete row.robots_noindex;
    delete row.robots_nofollow;
    if (!Object.keys(row).length) delete copy.aioseo[id];
  }
  if (Array.isArray(copy.options)) copy.options = {};
  if (copy.options.seofixkit_redirects && !Object.keys(copy.options.seofixkit_redirects).length)
    delete copy.options.seofixkit_redirects;
  delete copy.options.seofixkit_404_log;
  return copy;
}

for (const plugin of Object.keys(KEYS)) {
  test(`preview, apply and undo round trip over random pages (${plugin || "no SEO plugin"})`, needsPhp, async (t) => {
    const host = wordpressPluginHost(plugin || "none");
    t.after(() => host.close());
    const adapter = createWordPressAdapter({ request: host.request });
    for (let seed = 1; seed <= 25; seed += 1) {
      const rng = random(seed);
      const db = site(rng, plugin);
      await host.load(db);
      const original = comparable(await host.dump());
      const batch = ops(rng);
      const where = `seed ${seed}`;
      const preview = await previewFixes(adapter, connection, batch);
      assert.deepEqual(preview.unsupported, [], where);
      for (const row of preview.rows) {
        const field = FIELDS.indexOf(row.key);
        if (field === -1) continue;
        const at = plugin === "aioseo" ? db.aioseo[12] : db.meta[12];
        assert.equal(row.before, at?.[KEYS[plugin][field]] ?? null, `${where} ${row.key} before`);
      }
      const applied = await applyFixes(adapter, connection, batch, { expectedBefore: preview.rows });
      assert.equal(applied.ok, true, `${where} ${applied.error}`);
      const after = await host.dump();
      for (const change of applied.changes) {
        const row = preview.rows.find((item) => item.key === change.key);
        assert.equal(change.before, row.before, `${where} ${change.key}`);
        if (change.key === "jsonLd")
          assert.deepEqual(JSON.parse(after.meta[12]._seofixkit_json_ld), JSON.parse(row.after), `${where} jsonLd`);
        if (change.key === "robotsTxt")
          assert.equal(after.options.seofixkit_robots_txt, row.after.trimEnd(), `${where} robotsTxt`);
        const field = FIELDS.indexOf(change.key);
        if (field === -1) continue;
        const at = plugin === "aioseo" ? after.aioseo[12] : after.meta[12];
        assert.equal(at[KEYS[plugin][field]], row.after, `${where} ${change.key} stored what preview showed`);
        assert.equal(change.requested, undefined, `${where} ${change.key}`);
      }
      const undone = await rollbackFixes(adapter, connection, applied.changes);
      assert.equal(undone.ok, true, `${where} ${JSON.stringify([undone.failed, undone.changedSince])}`);
      assert.deepEqual(comparable(await host.dump()), original, where);
    }
  });
}

const titles = (rng) => ({
  posts: Object.fromEntries(
    [12, 13, 14].map((id) => [id, { type: "page", title: "P", url: `${SITE}/p${id}`, post_content: "" }])
  ),
  meta: Object.fromEntries([12, 13].map((id) => [id, { _yoast_wpseo_title: stored(rng) }]))
});
const titleOps = [12, 13, 14].map((id) => ({ pageUrl: `${SITE}/p${id}`, key: "title", value: `New ${id}` }));

test("an edit made in WordPress after the preview or after the apply is never overwritten", needsPhp, async (t) => {
  const host = wordpressPluginHost("yoast");
  t.after(() => host.close());
  const adapter = createWordPressAdapter({ request: host.request });
  const db = titles(random(7));
  await host.load(db);
  const preview = await previewFixes(adapter, connection, titleOps);
  const edited = structuredClone(db);
  edited.meta[13]._yoast_wpseo_title = "Owner's edit";
  await host.load(edited);
  const refused = await applyFixes(adapter, connection, titleOps, { expectedBefore: preview.rows });
  assert.equal(refused.code, "CMS_CHANGED_SINCE_PREVIEW");
  assert.deepEqual((await host.dump()).meta, edited.meta);

  await host.load(db);
  const applied = await applyFixes(adapter, connection, titleOps);
  const later = await host.dump();
  later.meta[14]._yoast_wpseo_title = "Owner's later edit";
  await host.load(later);
  const undone = await rollbackFixes(adapter, connection, applied.changes);
  assert.deepEqual(
    undone.changedSince.map((change) => change.current),
    ["Owner's later edit"]
  );
  const end = await host.dump();
  assert.equal(end.meta[14]._yoast_wpseo_title, "Owner's later edit");
  assert.equal(end.meta[12]._yoast_wpseo_title, db.meta[12]._yoast_wpseo_title);
});

test("a write that fails halfway through a batch leaves every page as it was", needsPhp, async (t) => {
  const host = wordpressPluginHost("yoast");
  t.after(() => host.close());
  let writes = 0;
  const adapter = createWordPressAdapter({
    request: (address, init) =>
      init?.method === "POST" && ++writes === 2
        ? Promise.resolve(Response.json({ message: "Database error" }, { status: 500 }))
        : host.request(address, init)
  });
  const db = titles(random(11));
  await host.load(db);
  const before = await host.dump();
  const failed = await applyFixes(adapter, connection, titleOps);
  assert.equal(failed.rolledBack, true);
  assert.deepEqual(await host.dump(), before);
});

test("a PHP warning in front of the answer is an error, not an empty page", needsPhp, async (t) => {
  const host = wordpressPluginHost("yoast");
  t.after(() => host.close());
  const adapter = createWordPressAdapter({
    request: async (address, init) => {
      const answer = await host.request(address, init);
      return /\/fields\?/.test(address) ? new Response(`Warning: x<br>${await answer.text()}`) : answer;
    }
  });
  await host.load(titles(random(3)));
  const preview = await previewFixes(adapter, connection, titleOps);
  assert.deepEqual(preview.rows, []);
  assert.match(preview.unsupported[0].reason, /could not read/);
  assert.equal((await applyFixes(adapter, connection, titleOps).catch(() => ({ ok: false }))).ok, false);
});

test("redirects: a changed 302 stays 302 and a non-English address matches", needsPhp, async (t) => {
  const host = wordpressPluginHost("none");
  t.after(() => host.close());
  const adapter = createWordPressAdapter({ request: host.request });
  await host.load({ options: { seofixkit_redirects: { "/old": { to: `${SITE}/a`, code: 302 } } } });
  const applied = await applyFixes(adapter, connection, [
    { pageUrl: `${SITE}/old`, key: "redirect", value: `${SITE}/b` }
  ]);
  assert.equal(applied.ok, true);
  assert.equal((await host.dump()).options.seofixkit_redirects["/old"].code, 302);

  await applyFixes(adapter, connection, [{ pageUrl: `${SITE}/über`, key: "redirect", value: `${SITE}/b` }]);
  for (const uri of ["/%C3%BCber", "/%c3%bcber/"]) assert.equal(await host.visit(uri), `301 ${SITE}/b`, uri);
});

test("a long non-English robots.txt is stored whole", needsPhp, async (t) => {
  const host = wordpressPluginHost("none");
  t.after(() => host.close());
  const adapter = createWordPressAdapter({ request: host.request });
  await host.load({});
  const value = `User-agent: *\n# ${"é".repeat(31000)}\n`;
  const applied = await applyFixes(adapter, connection, [{ pageUrl: ROBOTS, key: "robotsTxt", value }]);
  assert.equal(applied.ok, true, applied.error);
  assert.equal((await host.dump()).options.seofixkit_robots_txt, value.trimEnd());
});

test("Undo leaves an image with no alt text without one, and keeps the other copy's own", needsPhp, async (t) => {
  const host = wordpressPluginHost("none");
  t.after(() => host.close());
  const adapter = createWordPressAdapter({ request: host.request });
  const db = site(random(1), "");
  const content = `<img src="${image("team")}"/><img src="${image("team")}" alt="The second one"/>`;
  db.posts[12].post_content = content;
  db.meta = {};
  await host.load(db);
  const applied = await applyFixes(adapter, connection, [
    { pageUrl: PAGE, key: `alt:${image("team")}`, value: "Team" },
    { pageUrl: PAGE, key: `alt:${image("van")}`, value: "Van" }
  ]);
  const undone = await rollbackFixes(adapter, connection, applied.changes);
  assert.equal(undone.ok, true);
  const end = await host.dump();
  assert.equal(end.posts[12].post_content.replace(/ +/g, " "), content);
  assert.equal(end.meta[30]?._wp_attachment_image_alt, undefined);
});

test("Rank Math's other robots settings survive apply and Undo", needsPhp, async (t) => {
  const host = wordpressPluginHost("rankmath");
  t.after(() => host.close());
  const adapter = createWordPressAdapter({ request: host.request });
  const db = site(random(1), "rankmath");
  db.meta = { 12: { rank_math_robots: ["noarchive"] } };
  await host.load(db);
  const applied = await applyFixes(adapter, connection, [{ pageUrl: PAGE, key: "robots", value: "noindex, follow" }]);
  assert.deepEqual((await host.dump()).meta[12].rank_math_robots, ["noindex", "noarchive"]);
  await rollbackFixes(adapter, connection, applied.changes);
  assert.deepEqual((await host.dump()).meta[12].rank_math_robots, ["noarchive"]);
});

test("an empty object in structured data stays an object", needsPhp, async (t) => {
  const host = wordpressPluginHost("none");
  t.after(() => host.close());
  const adapter = createWordPressAdapter({ request: host.request });
  await host.load(site(random(1), ""));
  const value = '{"@type":"Organization","address":{}}';
  const applied = await applyFixes(adapter, connection, [{ pageUrl: PAGE, key: "jsonLd", value }]);
  assert.equal((await host.dump()).meta[12]._seofixkit_json_ld, value);
  assert.equal(applied.changes[0].requested, undefined);
});
