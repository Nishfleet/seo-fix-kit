import { cleanBriefOverrides, customiseBrief } from "../../shared/brief-overrides.js";
import { currentAccountEmail } from "./email-change.js";

/** @typedef {{ token: string, mode: string, createdAt: string }} BriefShare */
/** @typedef {{ id: string, keyword: string, market?: unknown, site?: string | null, checkedAt?: string | null, status?: string, score?: number | null, updatedAt?: string, draftAt?: string, from?: string, reportId?: string, customised?: boolean, share?: BriefShare | null }} BriefEntry A brief in the owner's index */
/** @typedef {{ title: string, body: string, updatedAt: string, by?: string, client?: string }} BriefDraft */
/** @typedef {{ at: number, updatedAt: string, keptAt: string, by: string, client?: string, title: string, words: number, cut?: boolean }} DraftVersion An entry in a draft's version history */
/** @typedef {{ ownerEmail: string, id: string, mode: string, reportId: string }} BriefShareRecord */
/** @typedef {{ keyword: string, market?: unknown, site?: string | null, checkedAt?: string, benchmark?: import("../../shared/brief-overrides.js").Brief["benchmark"], overrides?: import("../../shared/brief-overrides.js").Brief["overrides"] }} StoredBrief A brief as saved in R2 */

export const BRIEF_INDEX_KEEP = 1000;
const ACTIVE_MS = 30 * 86400000;
export const BRIEF_STATUSES = ["planned", "writing", "done"];
export const BRIEF_SHARE_MODES = ["edit", "view"];
const DRAFT_TITLE_MAX = 300;
export const DRAFT_BODY_MAX = 400_000;
export const DRAFT_HISTORY_KEEP = 20;
const HISTORY_GAP_MS = 10 * 60000;
const CUT_GAP_MS = 2 * 60000;
const SHRINK_SHARE = 0.3;
const SHRINK_MIN_WORDS = 20;

/** @param {string} text */
export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {unknown} ownerEmail */
export const briefFolder = async (ownerEmail) =>
  `content-briefs/${(await sha256Hex(String(ownerEmail).toLowerCase())).slice(0, 32)}`;
/** @param {unknown} ownerEmail @param {string} id */
export const contentBriefKey = async (ownerEmail, id) => `${await briefFolder(ownerEmail)}/${id}.json`;
/** @param {unknown} ownerEmail @param {string} id */
const draftKey = async (ownerEmail, id) => `${await briefFolder(ownerEmail)}/${id}.draft.json`;
/** @param {unknown} ownerEmail @param {string} id */
const historyKey = async (ownerEmail, id) => `${await briefFolder(ownerEmail)}/${id}.history.json`;
/** @param {unknown} ownerEmail @param {string} id @param {number | string} at */
const versionKey = async (ownerEmail, id, at) => `${await briefFolder(ownerEmail)}/${id}.draft.${at}.json`;
/** @param {unknown} ownerEmail @param {string} id */
const entryKey = async (ownerEmail, id) => `${await briefFolder(ownerEmail)}/${id}.entry.json`;
/** @param {unknown} ownerEmail */
export const briefIndexKey = async (ownerEmail) => `${await briefFolder(ownerEmail)}/index.json`;
/** @param {string} token */
const shareKey = async (token) => `content-briefs/shares/${await sha256Hex(token)}.json`;
/** @param {unknown} value */
export const cleanBriefId = (value) => (/^[a-f0-9]{20}$/.test(String(value || "")) ? String(value) : "");
/** @param {unknown} value */
const cleanToken = (value) => (/^[a-f0-9]{40}$/.test(String(value || "")) ? String(value) : "");

/** @param {unknown} ownerEmail @param {unknown} market @param {string} keyword @param {string[]} [urls] */
export const briefIdFor = async (ownerEmail, market, keyword, urls = []) =>
  (await sha256Hex([String(ownerEmail).toLowerCase(), market, keyword.toLowerCase(), ...urls].join("\n"))).slice(0, 20);

/** @template T @param {Env} env @param {string} key @param {{ strict?: boolean }} [options] @returns {Promise<T | null>} */
export async function readJson(env, key, { strict = false } = {}) {
  const object = await env.REPORTS?.get(key);
  if (!object) return null;
  return strict ? object.json() : object.json().catch(() => null);
}

/** @param {Env} env @param {string} key @param {unknown} body */
export const putJson = (env, key, body) =>
  env.REPORTS?.put(key, JSON.stringify(body), { httpMetadata: { contentType: "application/json" } });

/** @param {unknown} value */
export const cleanKeyword = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

/** @param {Env} env @param {unknown} ownerEmail @returns {Promise<BriefEntry[]>} */
export async function readBriefIndex(env, ownerEmail) {
  const briefs = /** @type {{ briefs?: unknown } | null} */ (await readJson(env, await briefIndexKey(ownerEmail)))
    ?.briefs;
  return Array.isArray(briefs) ? briefs : [];
}

/** @param {BriefEntry} entry @param {number} now */
const kept = (entry, now) =>
  Boolean(entry.share?.token) || now - Date.parse(String(entry.draftAt || entry.updatedAt || 0)) < ACTIVE_MS;

/** @param {Env} env @param {unknown} ownerEmail @param {BriefEntry[]} briefs @param {number} [now] */
async function writeBriefIndex(env, ownerEmail, briefs, now = Date.now()) {
  let list = briefs;
  if (list.length > BRIEF_INDEX_KEEP) {
    const spare = list.length - BRIEF_INDEX_KEEP;
    /** @type {Set<number>} */
    const drop = new Set();
    /** @type {((entry: BriefEntry) => boolean)[]} */
    const spareables = [(entry) => !kept(entry, now), (entry) => !entry.share?.token, () => true];
    for (const spareable of spareables)
      for (let at = list.length - 1; at >= 0 && drop.size < spare; at -= 1) if (spareable(list[at])) drop.add(at);
    list = list.filter((_, at) => !drop.has(at));
  }
  await putJson(env, await briefIndexKey(ownerEmail), { briefs: list });
}

/** @param {Env} env @param {unknown} ownerEmail @param {BriefEntry} entry */
const saveEntry = async (env, ownerEmail, entry) => putJson(env, await entryKey(ownerEmail, entry.id), entry);

/** @param {Env} env @param {unknown} ownerEmail @param {BriefEntry} entry @param {number} [now] @returns {Promise<BriefEntry>} */
export async function upsertBriefEntry(env, ownerEmail, entry, now = Date.now()) {
  const index = await readBriefIndex(env, ownerEmail);
  /** @type {Partial<BriefEntry>} */
  const before =
    index.find((item) => item.id === entry.id) || (await readJson(env, await entryKey(ownerEmail, entry.id))) || {};
  const merged = { ...before, ...entry, updatedAt: new Date(now).toISOString() };
  if (!(/** @type {readonly unknown[]} */ (BRIEF_STATUSES).includes(merged.status))) merged.status = "planned";
  await writeBriefIndex(env, ownerEmail, [merged, ...index.filter((item) => item.id !== entry.id)], now);
  await saveEntry(env, ownerEmail, merged);
  return merged;
}

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @returns {Promise<BriefEntry | null>} */
export async function findBriefEntry(env, ownerEmail, id) {
  const clean = cleanBriefId(id);
  if (!clean) return null;
  const index = await readBriefIndex(env, ownerEmail);
  const listed = index.find((item) => item.id === clean);
  if (listed) return listed;
  /** @type {BriefEntry | null} */
  let entry = await readJson(env, await entryKey(ownerEmail, clean));
  if (!entry) {
    /** @type {StoredBrief | null} */
    const brief = await readJson(env, await contentBriefKey(ownerEmail, clean));
    if (!brief?.benchmark) return null;
    entry = {
      id: clean,
      keyword: brief.keyword,
      market: brief.market,
      site: brief.site || null,
      checkedAt: brief.checkedAt,
      status: "writing",
      score: null
    };
  }
  await writeBriefIndex(env, ownerEmail, [entry, ...index]);
  await saveEntry(env, ownerEmail, entry);
  return entry;
}

/** @param {Env} env @param {unknown} ownerEmail @param {string} id @param {Partial<BriefEntry>} patch @param {number} [now] */
async function patchEntry(env, ownerEmail, id, patch, now = Date.now()) {
  const entry = await findBriefEntry(env, ownerEmail, id);
  if (!entry) return null;
  const index = await readBriefIndex(env, ownerEmail);
  const next = { ...entry, ...patch, updatedAt: new Date(now).toISOString() };
  await writeBriefIndex(
    env,
    ownerEmail,
    index.map((item) => (item.id === next.id ? next : item)),
    now
  );
  await saveEntry(env, ownerEmail, next);
  return next;
}

/** @param {Env} env @param {string} ownerEmail
 * @param {{ keyword?: unknown, market?: unknown, site?: string | null, reportId?: string, from?: unknown }} input
 * @param {number} [now]
 * @returns {Promise<{ status: 400, error: "Enter the search term to plan a brief for." } | { entry: BriefEntry, existed: boolean, status?: undefined, error?: undefined }>} */
export async function planBrief(env, ownerEmail, { keyword, market, site = null, reportId = "", from = "" }, now) {
  const clean = cleanKeyword(keyword);
  if (!clean) return { status: 400, error: "Enter the search term to plan a brief for." };
  const id = await briefIdFor(ownerEmail, market, clean);
  const existing = await findBriefEntry(env, ownerEmail, id);
  if (existing) return { entry: existing, existed: true };
  const entry = await upsertBriefEntry(
    env,
    ownerEmail,
    {
      id,
      keyword: clean,
      market,
      site,
      checkedAt: null,
      status: "planned",
      score: null,
      ...(reportId ? { reportId } : {}),
      ...(from ? { from: String(from).slice(0, 40) } : {})
    },
    now
  );
  return { entry, existed: false };
}

/** @param {{ title?: unknown, body?: unknown, html?: unknown, text?: unknown } | null | undefined} input */
export const cleanDraft = (input) => ({
  title: String(input?.title || "").slice(0, DRAFT_TITLE_MAX),
  body: String(input?.body ?? input?.html ?? input?.text ?? "").slice(0, DRAFT_BODY_MAX)
});

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @param {{ strict?: boolean }} [options] @returns {Promise<BriefDraft | null>} */
export async function readBriefDraft(env, ownerEmail, id, { strict = false } = {}) {
  const clean = cleanBriefId(id);
  if (!clean) return null;
  /** @type {BriefDraft | null} */
  const draft = await readJson(env, await draftKey(ownerEmail, clean), { strict });
  return draft && typeof draft.body === "string" ? draft : null;
}

/** @param {unknown} body */
const draftWords = (body) =>
  String(body || "")
    .replace(/<[^>]*>/g, " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @returns {Promise<DraftVersion[]>} */
export async function readDraftHistory(env, ownerEmail, id) {
  const clean = cleanBriefId(id);
  const versions = clean
    ? /** @type {{ versions?: unknown } | null} */ (await readJson(env, await historyKey(ownerEmail, clean)))?.versions
    : null;
  return Array.isArray(versions) ? versions : [];
}

/** @param {unknown} at */
const cleanStamp = (at) => (/^\d{1,15}$/.test(String(at || "")) ? String(at) : "");

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @param {unknown} at @returns {Promise<BriefDraft | null>} */
export async function readDraftVersionBody(env, ownerEmail, id, at) {
  const clean = cleanBriefId(id);
  const stamp = cleanStamp(at);
  if (!clean || !stamp) return null;
  /** @type {BriefDraft | null} */
  const draft = await readJson(env, await versionKey(ownerEmail, clean, stamp));
  return draft && typeof draft.body === "string" ? draft : null;
}

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @param {unknown} at */
export async function readDraftVersion(env, ownerEmail, id, at) {
  const stamp = cleanStamp(at);
  if (!stamp || !(await readDraftHistory(env, ownerEmail, id)).some((version) => String(version.at) === stamp))
    return null;
  return readDraftVersionBody(env, ownerEmail, id, stamp);
}

/** @param {unknown} value */
export const cleanDraftClient = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "")
    .slice(0, 40);

/** @param {{ by?: string, client?: string } | null | undefined} draft */
const writerOf = (draft) => `${draft?.by || "owner"}:${draft?.client || ""}`;

/** @param {number} oldWords @param {number} newWords */
const shrinksALot = (oldWords, newWords) =>
  oldWords >= SHRINK_MIN_WORDS && oldWords - newWords >= oldWords * SHRINK_SHARE;

/** @param {Env} env @param {unknown} ownerEmail @param {string} id @param {BriefDraft} old @param {BriefDraft} next @param {{ now: number, always: boolean }} options */
async function keepDraftVersion(env, ownerEmail, id, old, next, { now, always }) {
  const history = await readDraftHistory(env, ownerEmail, id);
  const latest = history[0];
  if (latest?.updatedAt === old.updatedAt) return;
  const words = draftWords(old.body);
  const writer = writerOf(old);
  const cut = shrinksALot(words, draftWords(next.body));
  /** @param {DraftVersion | undefined} item */
  const since = (item) => (item ? now - Date.parse(String(item.keptAt || 0)) : Infinity);
  const throttled = cut
    ? since(history.find((item) => item.cut && writerOf(item) === writer)) < CUT_GAP_MS
    : since(latest) < HISTORY_GAP_MS;
  if (!always && writer === writerOf(next) && throttled) return;
  const at = Date.parse(old.updatedAt) || now;
  /** @type {DraftVersion} */
  const version = {
    at,
    updatedAt: old.updatedAt || new Date(at).toISOString(),
    keptAt: new Date(now).toISOString(),
    by: old.by || "owner",
    ...(old.client ? { client: old.client } : {}),
    title: old.title || "",
    words,
    ...(cut ? { cut: true } : {})
  };
  const versions = [version, ...history.filter((item) => item.at !== at)];
  await putJson(env, await versionKey(ownerEmail, id, at), {
    title: old.title,
    body: old.body,
    updatedAt: old.updatedAt,
    by: old.by,
    ...(old.client ? { client: old.client } : {})
  });
  const { kept, dropped } = trimVersions(versions);
  await putJson(env, await historyKey(ownerEmail, id), { versions: kept });
  await Promise.all(dropped.map(async (item) => env.REPORTS?.delete(await versionKey(ownerEmail, id, item.at))));
}

/** @param {DraftVersion[]} versions @returns {{ kept: DraftVersion[], dropped: DraftVersion[] }} */
function trimVersions(versions) {
  if (versions.length <= DRAFT_HISTORY_KEEP) return { kept: versions, dropped: [] };
  /** @type {Set<number>} */
  const newestOfWriter = new Set();
  /** @type {Set<string>} */
  const seen = new Set();
  for (const item of versions) {
    const writer = writerOf(item);
    if (seen.has(writer)) continue;
    seen.add(writer);
    newestOfWriter.add(item.at);
  }
  /** @type {Set<number>} */
  const drop = new Set();
  for (let index = versions.length - 1; index >= 0 && versions.length - drop.size > DRAFT_HISTORY_KEEP; index -= 1)
    if (!newestOfWriter.has(versions[index].at)) drop.add(versions[index].at);
  for (let index = versions.length - 1; index >= 0 && versions.length - drop.size > DRAFT_HISTORY_KEEP; index -= 1)
    drop.add(versions[index].at);
  return {
    kept: versions.filter((item) => !drop.has(item.at)),
    dropped: versions.filter((item) => drop.has(item.at))
  };
}

/** @param {unknown} value */
const cleanScore = (value) =>
  Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Math.round(Number(value)))) : null;

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @param {{ title?: unknown, body?: unknown, html?: unknown, text?: unknown, baseUpdatedAt?: unknown, keepPrevious?: unknown, score?: unknown } | null | undefined} input @param {{ by?: string, client?: unknown, now?: number }} [options]
 * @returns {Promise<{ status: 404, error: "Brief not found." } | { status: 409, error: "This draft changed since you opened it.", draft: BriefDraft } | { status?: string, error?: undefined, draft: BriefDraft, score: number | null }>} */
export async function saveBriefDraft(env, ownerEmail, id, input, { by = "owner", client = "", now = Date.now() } = {}) {
  const clean = cleanBriefId(id);
  const entry = await findBriefEntry(env, ownerEmail, clean);
  if (!entry) return { status: 404, error: "Brief not found." };
  const current = await readBriefDraft(env, ownerEmail, clean);
  const base = input?.baseUpdatedAt;
  if (base !== undefined && current && current.updatedAt !== base)
    return {
      status: 409,
      error: "This draft changed since you opened it.",
      draft: current
    };
  const writer = cleanDraftClient(client);
  /** @type {BriefDraft} */
  const draft = {
    ...cleanDraft(input),
    updatedAt: new Date(now).toISOString(),
    by,
    ...(writer ? { client: writer } : {})
  };
  if (current && (current.body !== draft.body || current.title !== draft.title))
    await keepDraftVersion(env, ownerEmail, clean, current, draft, { now, always: input?.keepPrevious === true });
  await putJson(env, await draftKey(ownerEmail, clean), draft);
  const score = input?.score === undefined ? entry.score : cleanScore(input.score);
  const status = entry.status === "planned" && draft.body.trim() ? "writing" : entry.status;
  if (score !== entry.score || status !== entry.status || entry.draftAt !== draft.updatedAt)
    await patchEntry(env, ownerEmail, clean, { score: score ?? null, status, draftAt: draft.updatedAt }, now);
  return { draft, score: score ?? null, status };
}

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @param {Record<string, unknown>} input @param {number} [now]
 * @returns {Promise<{ status: 404 | 400, error: string, brief?: undefined } | { brief: NonNullable<ReturnType<typeof customiseBrief>>, status?: undefined, error?: undefined }>} */
export async function saveBriefOverrides(env, ownerEmail, id, input, now = Date.now()) {
  const clean = cleanBriefId(id);
  const key = await contentBriefKey(ownerEmail, clean);
  /** @type {StoredBrief | null} */
  const brief = clean ? await readJson(env, key) : null;
  if (!brief?.benchmark)
    return { status: 404, error: "Open the brief once so it reads the top pages, then change it." };
  const cleaned = cleanBriefOverrides(input, brief.overrides);
  if (cleaned.error) return { status: 400, error: cleaned.error };
  const saved = { ...brief, overrides: cleaned.overrides };
  await putJson(env, key, saved);
  await patchEntry(env, ownerEmail, clean, { customised: true }, now);
  return { brief: customiseBrief(saved) };
}

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} fromId @param {unknown} toId @param {number} [now] @param {{ customised?: boolean }} [options] */
export async function carryBriefDraft(env, ownerEmail, fromId, toId, now = Date.now(), { customised = false } = {}) {
  const from = cleanBriefId(fromId);
  const to = cleanBriefId(toId);
  if (!from || !to || from === to) return;
  const [old, current] = await Promise.all([
    readBriefDraft(env, ownerEmail, from),
    readBriefDraft(env, ownerEmail, to)
  ]);
  await carryDraftHistory(env, ownerEmail, from, to);
  let draft = current;
  if (old && !current) {
    draft = { ...old, updatedAt: new Date(now).toISOString() };
    await putJson(env, await draftKey(ownerEmail, to), draft);
  } else if (old && current && (old.body !== current.body || old.title !== current.title))
    await keepDraftVersion(env, ownerEmail, to, old, current, { now, always: true });
  const entry = await findBriefEntry(env, ownerEmail, from);
  /** @type {Partial<BriefEntry>} */
  const patch = {
    ...(entry?.status === "done" ? { status: "done" } : {}),
    ...(draft?.updatedAt ? { draftAt: draft.updatedAt } : {}),
    ...(customised ? { customised: true } : {})
  };
  if (Object.keys(patch).length) await patchEntry(env, ownerEmail, to, patch, now);
  await removeBrief(env, ownerEmail, from);
}

/** @param {Env} env @param {unknown} ownerEmail @param {string} from @param {string} to */
async function carryDraftHistory(env, ownerEmail, from, to) {
  const [older, newer] = await Promise.all([
    readDraftHistory(env, ownerEmail, from),
    readDraftHistory(env, ownerEmail, to)
  ]);
  if (!older.length) return;
  const taken = new Set(newer.map((item) => item.at));
  const moved = older.filter((item) => !taken.has(item.at));
  const versions = trimVersions([...newer, ...moved].sort((a, b) => b.at - a.at)).kept;
  const kept = new Set(versions.map((item) => item.at));
  await Promise.all(
    moved
      .filter((item) => kept.has(item.at))
      .map(async (item) => {
        const draft = await readJson(env, await versionKey(ownerEmail, from, item.at));
        if (draft) await putJson(env, await versionKey(ownerEmail, to, item.at), draft);
      })
  );
  await Promise.all(
    newer
      .filter((item) => !kept.has(item.at))
      .map(async (item) => env.REPORTS?.delete(await versionKey(ownerEmail, to, item.at)))
  );
  await putJson(env, await historyKey(ownerEmail, to), { versions });
}

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @param {string} status @param {number} [now]
 * @returns {Promise<{ status: 400, error: "Status must be planned, writing or done." } | { status: 404, error: "Brief not found." } | { entry: BriefEntry, status?: undefined, error?: undefined }>} */
export async function setBriefStatus(env, ownerEmail, id, status, now) {
  if (!BRIEF_STATUSES.includes(status)) return { status: 400, error: "Status must be planned, writing or done." };
  const entry = await patchEntry(env, ownerEmail, cleanBriefId(id), { status }, now);
  return entry ? { entry } : { status: 404, error: "Brief not found." };
}

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id
 * @returns {Promise<{ status: 404, error: "Brief not found.", ok?: undefined } | { ok: true, status?: undefined, error?: undefined }>} */
export async function removeBrief(env, ownerEmail, id) {
  const clean = cleanBriefId(id);
  const entry = await findBriefEntry(env, ownerEmail, clean);
  if (!entry) return { status: 404, error: "Brief not found." };
  const index = await readBriefIndex(env, ownerEmail);
  await writeBriefIndex(
    env,
    ownerEmail,
    index.filter((item) => item.id !== clean)
  );
  const versions = await readDraftHistory(env, ownerEmail, clean);
  await Promise.all([
    ...versions.map(async (item) => env.REPORTS?.delete(await versionKey(ownerEmail, clean, item.at))),
    env.REPORTS?.delete(await historyKey(ownerEmail, clean)),
    env.REPORTS?.delete(await entryKey(ownerEmail, clean)),
    entry.share?.token ? env.REPORTS?.delete(await shareKey(entry.share.token)) : null,
    env.REPORTS?.delete(await draftKey(ownerEmail, clean)),
    env.REPORTS?.delete(await contentBriefKey(ownerEmail, clean))
  ]);
  return { ok: true };
}

const randomToken = () =>
  [...crypto.getRandomValues(new Uint8Array(20))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @param {string} mode @param {{ reportId?: string, now?: number }} [options]
 * @returns {Promise<{ status: 400 | 404 | 409, error: string, share?: undefined } | { share: BriefShare, status?: undefined, error?: undefined }>} */
export async function shareBrief(env, ownerEmail, id, mode, { reportId = "", now = Date.now() } = {}) {
  if (!BRIEF_SHARE_MODES.includes(mode)) return { status: 400, error: "Share as edit or view." };
  const clean = cleanBriefId(id);
  const entry = await findBriefEntry(env, ownerEmail, clean);
  if (!entry) return { status: 404, error: "Brief not found." };
  if (!entry.checkedAt) return { status: 409, error: "Open the brief once so it reads the top pages, then share it." };
  if (entry.share?.token) await env.REPORTS?.delete(await shareKey(entry.share.token));
  const token = randomToken();
  const share = { token, mode, createdAt: new Date(now).toISOString() };
  await putJson(env, await shareKey(token), {
    ownerEmail: String(ownerEmail).toLowerCase(),
    id: clean,
    mode,
    reportId: reportId || entry.reportId || ""
  });
  await patchEntry(env, ownerEmail, clean, { share }, now);
  return { share };
}

/** @param {Env} env @param {unknown} ownerEmail @param {unknown} id @param {number} [now]
 * @returns {Promise<{ status: 404, error: "Brief not found.", ok?: undefined } | { ok: true, status?: undefined, error?: undefined }>} */
export async function revokeBriefShare(env, ownerEmail, id, now) {
  const clean = cleanBriefId(id);
  const entry = await findBriefEntry(env, ownerEmail, clean);
  if (!entry) return { status: 404, error: "Brief not found." };
  if (entry.share?.token) await env.REPORTS?.delete(await shareKey(entry.share.token));
  await patchEntry(env, ownerEmail, clean, { share: null }, now);
  return { ok: true };
}

/** @param {Env} env @param {unknown} token */
export async function resolveBriefShare(env, token) {
  const clean = cleanToken(token);
  if (!clean) return null;
  /** @type {BriefShareRecord | null} */
  const record = await readJson(env, await shareKey(clean));
  if (!record?.ownerEmail || !cleanBriefId(record.id)) return null;
  let ownerEmail = record.ownerEmail;
  let entry = await findBriefEntry(env, ownerEmail, record.id);
  if (!entry) {
    const moved = await currentAccountEmail(env, ownerEmail);
    if (moved && moved !== ownerEmail) {
      ownerEmail = moved;
      entry = await findBriefEntry(env, ownerEmail, record.id);
    }
  }
  if (!entry?.share?.token || entry.share.token !== clean) return null;
  return { ...record, ownerEmail, mode: entry.share.mode, entry };
}

/** @param {BriefEntry} entry @param {string} origin */
export const appBriefEntry = (entry, origin) => ({
  id: entry.id,
  keyword: entry.keyword,
  market: entry.market,
  site: entry.site || null,
  checkedAt: entry.checkedAt || null,
  status: /** @type {readonly unknown[]} */ (BRIEF_STATUSES).includes(entry.status)
    ? entry.status
    : entry.checkedAt
      ? "writing"
      : "planned",
  score: entry.score ?? null,
  updatedAt: entry.updatedAt || entry.checkedAt || null,
  draftAt: entry.draftAt || null,
  from: entry.from || null,
  share: entry.share?.token
    ? { mode: entry.share.mode, url: `${origin}/beta/brief/${entry.share.token}`, createdAt: entry.share.createdAt }
    : null
});

/** @param {BriefEntry} entry */
export const apiBriefEntry = (entry) => {
  const { share, ...rest } = appBriefEntry(entry, "");
  return { ...rest, shared: share?.mode || null };
};

/** @param {Env} env @param {unknown} ownerEmail */
export async function deleteOwnerBriefs(env, ownerEmail) {
  if (!env.REPORTS?.list) return 0;
  const index = await readBriefIndex(env, ownerEmail);
  const keys = await Promise.all(
    index
      .filter((item) => item.share?.token)
      .map((item) => shareKey(/** @type {BriefShare} the filter keeps only shared entries */ (item.share).token))
  );
  const prefix = `${await briefFolder(ownerEmail)}/`;
  /** @type {string | undefined} */
  let cursor;
  do {
    const page = await env.REPORTS.list({ prefix, cursor });
    for (const { key } of page.objects || []) {
      keys.push(key);
      if (!key.endsWith(".entry.json")) continue;
      const token = /** @type {Partial<BriefEntry> | null} */ (await readJson(env, key))?.share?.token;
      if (token) keys.push(await shareKey(token));
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  for (let at = 0; at < keys.length; at += 1000) await env.REPORTS.delete(keys.slice(at, at + 1000));
  return keys.length;
}
