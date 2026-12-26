import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { applyFixes, previewFixes, rollbackFixes } from "../shared/fix-apply/engine.js";
import { createShopifyAdapter, SHOPIFY_ROBOTS_FILE } from "../shared/fix-apply/shopify.js";
import { createWordPressAdapter } from "../shared/fix-apply/wordpress.js";
import { fakeShopify, SHOP } from "./support/fake-shopify.mjs";
import { hasPhp, SITE, wordpressPluginHost } from "./support/wordpress-plugin-host.mjs";

/** @description Stateful model of the connected-site fix engine: random interleavings of preview, apply, undo and the
 * customer's own edits, with the change records kept the way worker/routes/cms-fixes/ keeps them. The model is one
 * value per field on the platform ("base"): what the store held before we touched it, or what the customer last typed.
 * Every step must leave the platform and the engine's answer telling the same story, and undoing every application
 * newest first must end at base. A customer edit can also land in the middle of an apply or an undo: where the
 * platform can check a version the edit must survive, and where it can't (docs/cms-fixes.md, "Edits made while we
 * write") it may be overwritten. */
const SEED = 20261226;

/** @typedef {{ id: string, checked: boolean }} Touched */

/** @description Faults and customer edits that land while the engine is writing. */
function writeControl() {
  const control = {
    /** @type {{ id: string, value: string | null } | null} */
    race: null,
    /** @type {(Touched & { value: string | null }) | null} */
    raced: null,
    /** @type {{ after: number, once: boolean } | null} */
    fault: null,
    writes: 0,
    reset() {
      Object.assign(control, { race: null, raced: null, fault: null, writes: 0 });
    },
    /** @param {Touched[]} touched
     * @param {(id: string, value: string | null) => unknown} edit
     * @returns {Response | null | Promise<Response | null>} */
    before(touched, edit) {
      const hit = control.race && touched.find((each) => each.id === control.race.id);
      if (!hit) return control.answer();
      const { value } = control.race;
      control.race = null;
      control.raced = { ...hit, value };
      const edited = edit(hit.id, value);
      return edited instanceof Promise ? edited.then(() => control.answer()) : control.answer();
    },
    answer() {
      const n = control.writes++;
      const fault = control.fault;
      if (fault && (fault.once ? n === fault.after : n >= fault.after))
        return Response.json({ message: "Database error", errors: "Database error" }, { status: 500 });
      return null;
    }
  };
  return control;
}

/** @param {string | null | undefined} value */
const plain = (value) => (value === undefined || value === null || value === "" ? null : String(value).trim());
/** @param {string} id
 * @param {string | null | undefined} value */
const normal = (id, value) =>
  id === "jsonLd" && plain(value) ? JSON.stringify(JSON.parse(String(value))) : plain(value);

const thing = (name) => JSON.stringify({ "@type": "Thing", name });
const texts = (A, B) => ({ A, B, customer: (n) => `Customer ${n}` });

/** @param {"none" | "yoast"} plugin */
function wordpressPlatform(plugin) {
  const PAGE = `${SITE}/about`;
  const ROBOTS = `${SITE}/robots.txt`;
  const TEAM = `${SITE}/img/team.jpg`;
  const VAN = `${SITE}/img/van.jpg`;
  const WIDGETS = `${SITE}/widgets`;
  const meta = {
    title: plugin === "yoast" ? "_yoast_wpseo_title" : "_seofixkit_title",
    description: plugin === "yoast" ? "_yoast_wpseo_metadesc" : "_seofixkit_description",
    jsonLd: "_seofixkit_json_ld"
  };
  const options = {
    robotsTxt: "seofixkit_robots_txt",
    indexNowKey: "seofixkit_indexnow_key",
    contentSignal: "seofixkit_content_signal"
  };
  const TEAM_IMG = /<img\b[^>]*team\.jpg[^>]*>/;
  const LINK = /<a\b[^>]*href="https:\/\/acme\.example\/widgets"[^>]*>([^<]*)<\/a>/;
  const PROSE = /<p class="prose">([^<]*)<\/p>/;
  const BODY = ["teamAlt", "link", "prose"];

  const fields = {
    title: { key: "title", page: PAGE, ...texts("Title A", "Title B") },
    description: { key: "description", page: PAGE, ...texts("Description A", "Description B") },
    jsonLd: { key: "jsonLd", page: PAGE, A: thing("A"), B: thing("B"), customer: (n) => thing(`Customer ${n}`) },
    teamAlt: { key: `alt:${TEAM}`, page: PAGE, ...texts("Team A", "Team B") },
    vanAlt: { key: `alt:${VAN}`, page: PAGE, ...texts("Van A", "Van B") },
    link: { key: `link:${WIDGETS}`, page: PAGE, ...texts("steel widgets", "every workshop") },
    prose: { customer: (n) => `Customer ${n}` },
    redirect: { key: "redirect", page: PAGE, A: `${SITE}/a`, B: `${SITE}/b`, customer: (n) => `${SITE}/c${n}` },
    robotsTxt: {
      key: "robotsTxt",
      page: ROBOTS,
      A: "User-agent: *\nDisallow: /a",
      B: "User-agent: *\nDisallow: /b",
      customer: (n) => `User-agent: *\nDisallow: /customer-${n}`
    },
    indexNowKey: {
      key: "indexNowKey",
      page: ROBOTS,
      A: "aaaaaaaa11111111",
      B: "bbbbbbbb22222222",
      customer: (n) => `customer${String(n).padStart(8, "0")}`
    },
    contentSignal: {
      key: "contentSignal",
      page: ROBOTS,
      A: "search=yes",
      B: "ai-train=no",
      customer: (n) => ["ai-input=yes", "ai-input=no"][n % 2]
    }
  };
  const original = () => ({
    posts: {
      12: {
        type: "page",
        title: "About",
        url: PAGE,
        post_content: `<p>We make steel widgets for every workshop.</p>\n<img src="${TEAM}"/>\n<p class="prose">Since 1990.</p>`
      },
      30: { type: "attachment", title: "Van", url: VAN, post_content: "" }
    },
    meta: { 12: { [meta.title]: "Old title" } },
    options: { seofixkit_redirects: { "/about": { to: `${SITE}/old`, code: 302 } } },
    aioseo: {}
  });

  const read = (db) => {
    const content = db.posts[12].post_content;
    const values = {
      teamAlt: / alt="([^"]*)"/.exec(TEAM_IMG.exec(content)?.[0] || "")?.[1],
      vanAlt: db.meta[30]?._wp_attachment_image_alt,
      link: LINK.exec(content)?.[1],
      prose: PROSE.exec(content)?.[1],
      redirect: db.options.seofixkit_redirects?.["/about"]?.to
    };
    for (const [id, name] of Object.entries(meta)) values[id] = db.meta[12]?.[name];
    for (const [id, name] of Object.entries(options)) values[id] = db.options[name];
    return Object.fromEntries(Object.entries(values).map(([id, value]) => [id, normal(id, value)]));
  };

  const object = (value) => (Array.isArray(value) ? {} : value || {});
  const write = (db, id, value) => {
    const content = db.posts[12].post_content;
    const put = (bag, name) => (value === null ? delete bag[name] : (bag[name] = value));
    db.meta = object(db.meta);
    db.options = object(db.options);
    if (meta[id]) put((db.meta[12] = object(db.meta[12])), meta[id]);
    else if (options[id]) put(db.options, options[id]);
    else if (id === "vanAlt") put((db.meta[30] = object(db.meta[30])), "_wp_attachment_image_alt");
    else if (id === "redirect") {
      const rules = object(db.options.seofixkit_redirects);
      if (value === null) delete rules["/about"];
      else rules["/about"] = { to: value, code: 301 };
      db.options.seofixkit_redirects = rules;
    } else if (id === "teamAlt")
      db.posts[12].post_content = content.replace(
        TEAM_IMG,
        `<img src="${TEAM}"${value === null ? "" : ` alt="${value}"`}/>`
      );
    else if (id === "prose") db.posts[12].post_content = content.replace(PROSE, `<p class="prose">${value ?? ""}</p>`);
    else if (LINK.test(content))
      db.posts[12].post_content = content.replace(LINK, (whole, text) =>
        value === null ? text : whole.replace(`>${text}<`, `>${value}<`)
      );
    else if (value !== null) db.posts[12].post_content = `${content}\n<p><a href="${WIDGETS}">${value}</a></p>`;
    return db;
  };
  /** @param {any} db */
  const comparable = (db) => {
    const copy = structuredClone(db);
    copy.meta = Object.fromEntries(
      Object.entries(object(copy.meta)).filter(([, bag]) => Object.keys(object(bag)).length)
    );
    copy.options = object(copy.options);
    delete copy.options.seofixkit_404_log;
    for (const name of Object.values(options)) if (!copy.options[name]) delete copy.options[name];
    if (!Object.keys(object(copy.options.seofixkit_crawl_cleanup)).length) delete copy.options.seofixkit_crawl_cleanup;
    copy.aioseo = object(copy.aioseo);
    const rule = copy.options.seofixkit_redirects?.["/about"];
    if (rule) copy.options.seofixkit_redirects = { "/about": { to: rule.to, code: rule.code } };
    return copy;
  };

  const control = writeControl();
  let host;
  const edit = async (id, value) => host.load(write(await host.dump(), id, value));
  const touched = (route, body) => {
    const check = (id, checked) => ({ id, checked });
    if (route.endsWith("/seofixkit/v1/redirects")) return [check("redirect", "expect" in body.redirects[0])];
    if (route.endsWith("/seofixkit/v1/site-settings"))
      return Object.keys(options)
        .filter((id) => id in body)
        .map((id) => check(id, id in (body.expected || {})));
    if (route.endsWith("/seofixkit/v1/fields"))
      return Object.keys(body.fields).map((key) =>
        check(Object.keys(fields).find((id) => fields[id].key === key) || key, key in (body.expected || {}))
      );
    return BODY.map((id) => check(id, "seofixkit_content_sha256" in body));
  };
  const request = async (url, init = {}) => {
    if (init.method === "POST") {
      const broken = await control.before(touched(new URL(url).pathname, JSON.parse(init.body)), edit);
      if (broken) return broken;
    }
    return host.request(url, init);
  };
  return {
    fields,
    control,
    edit,
    connection: {
      provider: "wordpress",
      siteHost: "acme.example",
      meta: { restRoot: `${SITE}/wp-json/` },
      credentials: { userLogin: "editor", appPassword: "secret" }
    },
    adapter: () => createWordPressAdapter({ request }),
    async reset() {
      host ||= wordpressPluginHost(plugin);
      control.reset();
      await host.load(original());
    },
    truth: async () => read(await host.dump()),
    snapshot: async () => comparable(await host.dump()),
    close: () => host?.close()
  };
}

function shopifyPlatform() {
  const PRODUCT = `${SHOP}/products/widget`;
  const FRENCH = `${SHOP}/fr/products/widget`;
  const OLD = `${SHOP}/old`;
  const ROBOTS = `${SHOP}/robots.txt`;
  const INDEX_NOW = "https://seofixkit.com/indexnow/";
  const metafields = {
    title: "global.title_tag",
    description: "global.description_tag",
    jsonLd: "seofixkit.json_ld"
  };
  const translated = { frTitle: "meta_title", frDescription: "meta_description" };

  const fields = {
    title: { key: "title", page: PRODUCT, ...texts("Title A", "Title B") },
    description: { key: "description", page: PRODUCT, ...texts("Description A", "Description B") },
    jsonLd: { key: "jsonLd", page: PRODUCT, A: thing("A"), B: thing("B"), customer: (n) => thing(`Customer ${n}`) },
    alt: { key: "alt:https://cdn.shopify.com/s/files/shirt.jpg", page: PRODUCT, ...texts("Shirt A", "Shirt B") },
    frTitle: { key: "title", page: FRENCH, ...texts("Titre A", "Titre B") },
    frDescription: { key: "description", page: FRENCH, ...texts("Texte A", "Texte B") },
    redirect: { key: "redirect", page: OLD, A: `${SHOP}/a`, B: `${SHOP}/b`, customer: (n) => `${SHOP}/c${n}` },
    robotsTxt: {
      key: "robotsTxt",
      page: ROBOTS,
      A: "User-agent: *\nDisallow: /a\n",
      B: "User-agent: *\nDisallow: /b\n",
      customer: (n) => `User-agent: *\nDisallow: /customer-${n}\n`
    },

    indexNowKey: { key: "indexNowKey", page: ROBOTS, A: "aaaaaaaa11111111", B: "aaaaaaaa11111111" }
  };

  const control = writeControl();
  let store;
  const idOf = (name) =>
    name === "alt"
      ? "alt"
      : name === "robots"
        ? "robotsTxt"
        : name === "redirect:/old"
          ? "redirect"
          : /^redirect:.*\.txt$/.test(name)
            ? "indexNowKey"
            : Object.keys(metafields).find((id) => metafields[id] === name) ||
              Object.keys(translated).find((id) => `fr.${translated[id]}` === name);
  const edit = (id, value) => {
    const { state } = store;
    const put = (bag, name, next) => (next === null ? delete bag[name] : (bag[name] = next));
    if (metafields[id])
      put(
        state.metafields,
        metafields[id],
        value === null ? null : { value, type: id === "jsonLd" ? "multi_line_text_field" : "single_line_text_field" }
      );
    else if (translated[id]) put(state.translations, translated[id], value);
    else if (id === "alt") state.media[0].alt = value ?? "";
    else if (id === "robotsTxt") put(state.files, SHOPIFY_ROBOTS_FILE, value);
    else {
      const mine = (rule) => (id === "redirect" ? rule.path === "/old" : rule.target.startsWith(INDEX_NOW));
      state.redirects = state.redirects.filter((rule) => !mine(rule));
      if (value !== null)
        state.redirects.push(
          id === "redirect"
            ? { id: `c${++state.seq}`, path: "/old", target: new URL(value).pathname }
            : { id: `c${++state.seq}`, path: `/${value}.txt`, target: `${INDEX_NOW}${value}.txt` }
        );
    }
  };
  const truth = async () => {
    const { state } = store;
    const redirect = state.redirects.find((rule) => rule.path === "/old");
    const indexNow = state.redirects.find((rule) => rule.target.startsWith(INDEX_NOW));
    const values = {
      alt: state.media[0].alt,
      robotsTxt: state.files[SHOPIFY_ROBOTS_FILE]?.replace(/\{% (end)?raw %\}\n?/g, ""),
      redirect: redirect && new URL(redirect.target, SHOP).href,
      indexNowKey: indexNow?.path.slice(1, -4)
    };
    for (const [id, name] of Object.entries(metafields))
      values[id] = state.metafields[name]?.value.replace(/\\u003c/g, "<").replace(/\\u003e/g, ">");
    for (const [id, name] of Object.entries(translated)) values[id] = state.translations[name];
    return Object.fromEntries(Object.entries(values).map(([id, value]) => [id, normal(id, value)]));
  };
  return {
    fields,
    control,
    edit,
    connection: {
      provider: "shopify",
      siteHost: "acme-widgets.example",
      meta: { shop: "acme.myshopify.com" },
      credentials: { accessToken: "t" }
    },
    adapter: () => createShopifyAdapter({ request: store.request, themeWrites: true, translationWrites: true }),
    async reset() {
      control.reset();
      store = fakeShopify({
        onMutation: (mutation) => {
          const touched = mutation.map(({ name, checked }) => ({ id: idOf(name), checked }));
          return /** @type {Response | null} */ (control.before(touched, edit));
        }
      });
      store.state.metafields[metafields.title] = { value: "Old title", type: "single_line_text_field" };
      store.state.media = [{ id: "m1", url: "https://cdn.shopify.com/s/files/shirt.jpg", alt: "Old alt" }];
      store.state.redirects = [{ id: "r0", path: "/old", target: "/old-target" }];
    },
    truth,
    snapshot: async () => store.snapshot(),
    close() {}
  };
}

/** @param {any} platform
 * @param {any[]} steps */
async function run(platform, steps) {
  await platform.reset();
  const { fields, control, connection } = platform;
  const ids = Object.keys(fields);
  const idOf = (change) =>
    ids.find((id) => fields[id].key === change.key && fields[id].page === change.pageUrl) ||
    assert.fail(`unknown change ${change.pageUrl} ${change.key}`);
  /** @type {Record<string, string | null>} */
  const base = await platform.truth();
  const original = await platform.snapshot();
  /** @type {{ changes: any[], status: string }[]} */
  const applications = [];
  const previews = {};
  const log = [];
  let customerEdits = 0;
  let edited = false;

  /** @description Fields where an older application was undone while a newer one for the same field was still in place.
   * Each record only knows its own before and after, so such an undo can put back, or count as already put back, a
   * value the newer one relies on, and undoing the rest may then stop short of the start. Every step is still
   * checked. */
  const shadowed = new Set();
  const where = (text) => `${text}\nafter: ${log.join("; ")}`;

  const opsFor = (batch, picked) =>
    picked
      .filter((id) => fields[id].key)
      .map((id) => ({ pageUrl: fields[id].page, key: fields[id].key, value: fields[id][batch] }));
  const arm = ({ race, fault }) => {
    control.reset();
    control.fault = fault;
    if (race) control.race = { id: race.id, value: nextValue(race.id, race.clear) };
  };
  const nextValue = (id, clear) =>
    clear || !fields[id].customer ? null : normal(id, fields[id].customer(++customerEdits));
  /** @description The edit that landed mid-write, if it changed anything: clearing an empty field is no edit. */
  const landed = (before) => {
    const { raced } = control;
    if (!raced || raced.value === before[raced.id]) return null;
    edited = true;
    return raced;
  };

  /** @description A write-time edit is the customer's newest value, unless the platform could not check for it. */
  const settle = (raced, after) => {
    if (!raced) return;
    if (raced.checked) assert.equal(after[raced.id], raced.value, where(`${raced.id}: overwrote an edit`));
    if (after[raced.id] === raced.value) base[raced.id] = raced.value;
  };

  async function apply({ batch, picked, preview, race, fault, crash }) {
    const ops = opsFor(batch, picked);
    if (!ops.length) return;
    const rows = preview ? previews[`${batch} ${picked}`] : undefined;
    const before = await platform.truth();
    arm({ race, fault: crash ? { after: crash.after, once: false } : fault });
    let snapshot = null;
    const result = await applyFixes(platform.adapter(), connection, ops, {
      ...(rows && { expectedBefore: rows }),
      sleep: async () => {},
      saveSnapshot: async (changes) => {
        snapshot = JSON.stringify(changes);
      }
    });
    const faulted = control.fault;
    const raced = landed(before);
    const after = await platform.truth();
    const stale =
      rows?.some((row) => {
        const id = idOf(row);
        return id !== "link" && normal(id, row.before) !== before[id];
      }) || false;
    if (stale) {
      assert.equal(result.code, "CMS_CHANGED_SINCE_PREVIEW", where("a stale preview was applied"));
      assert.deepEqual(after, before, where("a refused apply wrote"));
      return;
    }
    if (!raced && !faulted) assert.equal(result.ok, true, where(result.error));
    const changes = result.changes || [];
    const byId = new Map(changes.map((change) => [idOf(change), change]));
    for (const id of ids) {
      const change = byId.get(id);
      if (change) assert.equal(normal(id, change.before), before[id], where(`${id}: wrong before recorded`));
      if (raced?.id === id) continue;
      if (result.ok && change) assert.equal(after[id], normal(id, change.after), where(`${id}: wrong after`));
      if (before[id] === after[id]) continue;
      assert.ok(change, where(`${id}: changed without a record (${before[id]} -> ${after[id]})`));
      assert.equal(after[id], normal(id, change.after), where(`${id}: holds neither before nor after`));
      assert.ok(result.ok || !result.rolledBack, where(`${id}: reported as put back`));
    }
    settle(raced, after);
    /** @description What recordedApply stores; a crash leaves the snapshot taken before the first write. */
    if (!snapshot || result.noop) return;

    if (crash && !result.ok) applications.push({ changes: JSON.parse(snapshot), status: "partially_applied" });
    else
      applications.push({
        changes: result.changes ? structuredClone(result.changes) : JSON.parse(snapshot),
        status: result.ok ? "applied" : result.rolledBack ? "rolled_back" : "partially_applied"
      });
  }

  /** @description rollbackCmsFix answers an undone change without calling the engine. */
  async function undo(application, { race = null, fault = null } = {}) {
    if (application.status === "rolled_back") return;
    const before = await platform.truth();
    arm({ race, fault });
    const changes = structuredClone(application.changes);
    const result = await rollbackFixes(platform.adapter(), connection, changes, { sleep: async () => {} });
    const faulted = control.fault;
    const raced = landed(before);
    const after = await platform.truth();
    const lists = { restored: result.restored, already: result.alreadyRestored, moved: result.changedSince };
    lists.failed = result.failed;
    const listed = new Map();
    for (const [list, entries] of Object.entries(lists))
      for (const entry of entries) {
        const id = idOf(entry);
        assert.ok(!listed.has(id), where(`${id}: listed twice`));
        listed.set(id, { list, entry });
      }
    const byId = new Map(changes.map((change) => [idOf(change), change]));
    assert.deepEqual([...listed.keys()].sort(), [...byId.keys()].sort(), where("a change is missing from the result"));
    if (!raced && !faulted) assert.deepEqual(result.failed, [], where("undo failed"));
    for (const id of ids) {
      const change = byId.get(id);
      if (!change) {
        if (raced?.id !== id) assert.equal(after[id], before[id], where(`${id}: undo touched another field`));
        continue;
      }
      const { list, entry } = listed.get(id);
      const was = normal(id, change.before);
      const ours = normal(id, change.after);
      const newer = applications.slice(applications.indexOf(application) + 1);
      const open = (each) => each.status !== "rolled_back" && each.changes.some((other) => idOf(other) === id);
      if (list !== "moved" && newer.some(open)) shadowed.add(id);
      if (raced?.id === id) continue;
      if (list === "restored") {
        assert.equal(before[id], ours, where(`${id}: undo overwrote a value that wasn't ours`));
        assert.equal(after[id], was, where(`${id}: said restored`));
      } else if (list === "already") {
        assert.equal(after[id], was, where(`${id}: said already restored`));
        assert.equal(before[id], was, where(`${id}: already restored, but undo wrote it`));
      } else if (list === "moved") {
        assert.equal(after[id], before[id], where(`${id}: said left alone`));
        assert.ok(before[id] !== was && before[id] !== ours, where(`${id}: said changed since`));
        assert.equal(normal(id, entry.current), before[id], where(`${id}: wrong current value`));
      } else if (after[id] !== before[id]) {
        assert.equal(before[id], ours, where(`${id}: failed undo overwrote a value`));
        assert.equal(after[id], was, where(`${id}: failed undo left a third value`));
      }
    }
    settle(raced, after);
    assert.equal(result.ok, !result.failed.length && !result.changedSince.length, where("ok disagrees"));
    application.status = result.ok ? "rolled_back" : "partially_rolled_back";
  }

  for (const step of steps) {
    log.push(JSON.stringify(step));
    if (step.type === "preview") {
      const ops = opsFor(step.batch, step.picked);
      const before = await platform.truth();
      control.reset();
      const preview = await previewFixes(platform.adapter(), connection, ops);
      assert.deepEqual(preview.unsupported, [], where("preview"));
      for (const row of preview.rows) {
        const id = idOf(row);
        if (id !== "link") assert.equal(normal(id, row.before), before[id], where(`${id}: preview before`));
      }
      previews[`${step.batch} ${step.picked}`] = preview.rows;
    } else if (step.type === "apply") await apply(step);
    else if (step.type === "edit") {
      const value = nextValue(step.id, step.clear);
      control.reset();
      const was = (await platform.truth())[step.id];
      await platform.edit(step.id, value);
      const now = (await platform.truth())[step.id];
      if (was !== now) {
        edited = true;
        base[step.id] = now;
      }
    } else if (step.type === "undo") {
      if (!applications.length) continue;

      const application = applications[applications.length - 1 - (step.back % applications.length)];
      const open = application.status !== "rolled_back";
      await undo(application, step);
      if (step.twice && open) {
        application.status = "partially_rolled_back";
        await undo(application);
      }
    } else for (const application of [...applications].reverse()) await undo(application);
  }

  log.push("undo everything, newest first");
  for (const application of [...applications].reverse()) await undo(application);
  const compared = (values) => Object.fromEntries(ids.filter((id) => !shadowed.has(id)).map((id) => [id, values[id]]));
  const end = await platform.truth();
  assert.deepEqual(compared(end), compared(base), where("undoing everything did not end where the customer left it"));
  if (!edited && !shadowed.size)
    assert.deepEqual(await platform.snapshot(), original, where("original state not restored"));
}

/** @param {Record<string, any>} fields */
function stepsFor(fields) {
  const all = Object.keys(fields);
  const written = all.filter((id) => fields[id].key);
  const batch = fc.constantFrom("A", "B");

  const picked = fc.oneof(fc.constant(written), fc.subarray(written, { minLength: 1, maxLength: 3 }));
  const race = fc.option(fc.record({ id: fc.constantFrom(...all), clear: fc.boolean() }), { freq: 5 });
  const fault = fc.option(fc.record({ after: fc.nat(3), once: fc.boolean() }), { freq: 7 });
  const step = fc.oneof(
    { weight: 2, arbitrary: fc.record({ type: fc.constant("preview"), batch, picked: fc.constant(written) }) },
    {
      weight: 5,
      arbitrary: fc.record({
        type: fc.constant("apply"),
        batch,
        picked: fc.oneof(fc.constant(written), picked),
        preview: fc.boolean(),
        race,
        fault,
        crash: fc.option(fc.record({ after: fc.nat(3) }), { freq: 9 })
      })
    },
    {
      weight: 5,
      arbitrary: fc.record({ type: fc.constant("edit"), id: fc.constantFrom(...all), clear: fc.boolean() })
    },
    {
      weight: 5,
      arbitrary: fc.record({ type: fc.constant("undo"), back: fc.nat(3), twice: fc.boolean(), race, fault })
    },
    { weight: 1, arbitrary: fc.constant({ type: "undoAll" }) }
  );
  return fc.array(step, { minLength: 2, maxLength: 12, size: "max" });
}

const applyAll = {
  type: "apply",
  batch: "A",
  picked: ["title", "link", "redirect"],
  preview: false,
  race: null,
  fault: null,
  crash: null
};

const LINK_REGRESSIONS = [
  ["while we were applying", [{ ...applyAll, race: { id: "link", clear: false } }]],
  [
    "after an apply was interrupted",
    [
      { ...applyAll, crash: { after: 0 } },
      { type: "edit", id: "link", clear: false },
      { type: "undo", back: 0, twice: false, race: null, fault: null }
    ]
  ]
];

for (const [when, steps] of LINK_REGRESSIONS)
  test(`WordPress: a link the customer adds ${when} stays`, { skip: !hasPhp && "php is not installed" }, async (t) => {
    const platform = wordpressPlatform("none");
    t.after(() => platform.close());
    await run(platform, steps);
    assert.equal((await platform.truth()).link, "Customer 1");
  });

const platforms = [
  ["WordPress with no SEO plugin", () => wordpressPlatform("none"), { numRuns: 60 }],
  ["WordPress with Yoast", () => wordpressPlatform("yoast"), { numRuns: 40 }],
  ["Shopify", shopifyPlatform, { numRuns: 300 }]
];

for (const [name, make, settings] of platforms) {
  const skip = name.startsWith("WordPress") && !hasPhp ? "php is not installed" : false;
  test(`${name}: interleaved applies, edits and undos never lose an edit or misreport`, { skip }, async (t) => {
    const platform = make();
    t.after(() => platform.close());
    await fc.assert(
      fc.asyncProperty(stepsFor(platform.fields), (steps) => run(platform, steps)),
      { seed: SEED, includeErrorInReport: true, ...settings }
    );
  });
}
